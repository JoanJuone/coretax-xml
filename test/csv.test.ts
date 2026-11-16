import { describe, expect, test } from 'vitest'
import { batchFromCsv, CsvError, parseCsv } from '../src/csv'
import { buildTaxInvoiceXml, validateTaxInvoices } from '../src/index'

const FAKTUR_HEADER =
  'Baris,Tanggal Faktur,Jenis Faktur,Kode Transaksi,Keterangan Tambahan,Dokumen Pendukung,Period Dok Pendukung,Referensi,Cap Fasilitas,ID TKU Penjual,NPWP/NIK Pembeli,Jenis ID Pembeli,Negara Pembeli,Nomor Dokumen Pembeli,Nama Pembeli,Alamat Pembeli,Email Pembeli,ID TKU Pembeli'
const DETAIL_HEADER =
  'Baris,Barang/Jasa,Kode Barang Jasa,Nama Barang/Jasa,Nama Satuan Ukur,Harga Satuan,Jumlah Barang Jasa,Total Diskon,DPP,DPP Nilai Lain,Tarif PPN,PPN,Tarif PPnBM,PPnBM'

// The two rows of DJP's Excel sample, as CSV.
const faktur = [
  FAKTUR_HEADER,
  '1,08/04/2025,Normal,04,,,,testes1,,1090000000002325000000,3174061502560010,TIN,IDN,-,Kongsi PPN,Jalan Jakarta,a2@some.com,1090000000002325000000',
  '2,08/04/2025,Normal,04,,,,testes2,,1090000000002325000000,1090000000002365,TIN,IDN,-,Justin,"Jalan Bandung, No. 1",a2@some.com,1090000000002365000000',
  'END',
].join('\r\n')
const detail = [
  DETAIL_HEADER,
  '1,A,000000,Barang ABC,UM.0002,12000000,10,0,120000000,110000000,12,13200000,10,11000000',
  '2,A,000000,Barang EFG,UM.0002,12000000,10,0,120000000,110000000,12,13200000,12,13200000',
  'END',
].join('\r\n')
const sellerTin = '1090000000002325'

describe('parseCsv', () => {
  test('reads quoted fields, doubled quotes, embedded commas and newlines', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n"line1\nline2",z\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['line1\nline2', 'z'],
    ])
  })

  test('drops a BOM and blank lines, keeps empty cells', () => {
    expect(parseCsv('﻿a,b\n\n1,\n,\n')).toEqual([
      ['a', 'b'],
      ['1', ''],
    ])
  })

  test('uses semicolons when the header has no comma', () => {
    expect(parseCsv('a;b\n"1;5";2,5\n')).toEqual([
      ['a', 'b'],
      ['1;5', '2,5'],
    ])
  })

  test('rejects an unterminated quote', () => {
    expect(() => parseCsv('a,b\n"x,y\n')).toThrow(CsvError)
  })
})

describe('batchFromCsv', () => {
  test('joins the two sheets on Baris', () => {
    const batch = batchFromCsv(faktur, detail, sellerTin)
    expect(batch.sellerTin).toBe(sellerTin)
    expect(batch.invoices).toHaveLength(2)
    expect(batch.invoices[0]).toMatchObject({
      date: '2025-04-08',
      type: 'Normal',
      transactionCode: '04',
      reference: 'testes1',
      buyerIdType: 'TIN',
      buyerCountry: 'IDN',
      buyerName: 'Kongsi PPN',
    })
    expect(batch.invoices[0]?.additionalInfo).toBeUndefined()
    expect(batch.invoices[0]?.buyerDocumentNumber).toBeUndefined()
    expect(batch.invoices[1]?.buyerAddress).toBe('Jalan Bandung, No. 1')
    expect(batch.invoices[1]?.items).toEqual([
      { kind: 'A', code: '000000', name: 'Barang EFG', unit: 'UM.0002', price: '12000000', quantity: '10', totalDiscount: '0', taxBase: '120000000', otherTaxBase: '110000000', vatRate: '12', vat: '13200000', stlgRate: '12', stlg: '13200000' },
    ])
  })

  test("DJP's Excel sample rows validate and build", () => {
    const batch = batchFromCsv(faktur, detail, sellerTin)
    expect(validateTaxInvoices(batch).filter((i) => i.severity === 'error')).toEqual([])
    expect(buildTaxInvoiceXml(batch).match(/<TaxInvoice>/g)).toHaveLength(2)
  })

  test('accepts ISO dates, a lost leading zero, and decimal commas with semicolons', () => {
    const f = [FAKTUR_HEADER.replace(/,/g, ';'), '1;2025-04-08;Normal;4;;;;;;1090000000002325000000;1090000000002365;TIN;IDN;-;Justin;Jalan Bandung;;1090000000002365000000'].join('\n')
    const d = [DETAIL_HEADER.replace(/,/g, ';'), '1;B;;Jasa;UM.0030;1500,5;2;0;3001;3001;11;330,11;0;0'].join('\n')
    const batch = batchFromCsv(f, d, sellerTin)
    expect(batch.invoices[0]).toMatchObject({ date: '2025-04-08', transactionCode: '04' })
    expect(batch.invoices[0]?.items[0]).toMatchObject({ price: '1500.5', vat: '330.11', code: undefined })
    expect(validateTaxInvoices(batch)).toEqual([])
  })

  test('column order and letter case do not matter, unknown columns are ignored', () => {
    const f = 'baris,Catatan,TANGGAL FAKTUR,Kode Transaksi,ID TKU Penjual,NPWP/NIK Pembeli,Jenis ID Pembeli,Negara Pembeli,Nama Pembeli,Alamat Pembeli,ID TKU Pembeli\n1,x,08/04/2025,04,1090000000002325000000,1090000000002365,TIN,IDN,Justin,Jalan Bandung,1090000000002365000000'
    const batch = batchFromCsv(f, detail.split('\r\n').slice(0, 2).join('\n'), sellerTin)
    expect(batch.invoices[0]?.date).toBe('2025-04-08')
    expect(validateTaxInvoices(batch)).toEqual([])
  })

  test('reports a missing column by name', () => {
    expect(() => batchFromCsv(faktur.replace('Kode Transaksi', 'Kode'), detail, sellerTin)).toThrow(
      /kolom "Kode Transaksi"/,
    )
    expect(() => batchFromCsv(faktur, detail.replace('DPP Nilai Lain', 'X'), sellerTin)).toThrow(CsvError)
  })

  test('reports a detail row that points at no invoice, with its line', () => {
    const orphan = `${DETAIL_HEADER}\n9,A,000000,Barang,UM.0002,1,1,0,1,1,12,0.12,0,0`
    expect(() => batchFromCsv(faktur, orphan, sellerTin)).toThrow(/baris 2.*Baris "9"/s)
  })

  test('reports a repeated or empty Baris', () => {
    const repeated = [FAKTUR_HEADER, faktur.split('\r\n')[1], faktur.split('\r\n')[1]].join('\n')
    expect(() => batchFromCsv(repeated, detail, sellerTin)).toThrow(/Baris "1" muncul lebih dari sekali/)
    const empty = [FAKTUR_HEADER, faktur.split('\r\n')[1]?.replace(/^1,/, ',')].join('\n')
    expect(() => batchFromCsv(empty, detail, sellerTin)).toThrow(CsvError)
  })

  test('an invoice with no detail rows is left for the validator to report', () => {
    const one = detail.split('\r\n').slice(0, 2).join('\n')
    const batch = batchFromCsv(faktur, one, sellerTin)
    expect(batch.invoices[1]?.items).toEqual([])
    expect(validateTaxInvoices(batch).map((i) => i.code)).toContain('items.empty')
  })

  test('an empty file is an error', () => {
    expect(() => batchFromCsv('', detail, sellerTin)).toThrow(CsvError)
  })
})
