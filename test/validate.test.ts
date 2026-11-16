import { describe, expect, test } from 'vitest'
import type { GoodService, TaxInvoice, TaxInvoiceBatch } from '../src/types'
import { validateTaxInvoices } from '../src/validate'

const item = (over: Partial<GoodService> = {}): GoodService => ({
  kind: 'A',
  code: '000000',
  name: 'Barang ABC',
  unit: 'UM.0018',
  price: 15000,
  quantity: 200,
  totalDiscount: 100000,
  taxBase: 2900000,
  otherTaxBase: 2900000,
  vatRate: 11,
  vat: 319000,
  stlgRate: 0,
  stlg: 0,
  ...over,
})

const invoice = (over: Partial<TaxInvoice> = {}): TaxInvoice => ({
  date: '2025-02-02',
  transactionCode: '01',
  sellerIdTku: '1091031210912281000000',
  buyerTin: '1090000000002365',
  buyerIdType: 'TIN',
  buyerCountry: 'IDN',
  buyerName: 'PT Pembeli',
  buyerAddress: 'Jalan Jakarta',
  buyerIdTku: '1090000000002365000000',
  items: [item()],
  ...over,
})

const batch = (over: Partial<TaxInvoice> = {}, itemOver?: Partial<GoodService>): TaxInvoiceBatch => ({
  sellerTin: '1091031210912281',
  invoices: [invoice(itemOver ? { items: [item(itemOver)], ...over } : over)],
})

const codes = (input: unknown, severity?: 'error' | 'warning') =>
  validateTaxInvoices(input)
    .filter((issue) => !severity || issue.severity === severity)
    .map((issue) => `${issue.path}:${issue.code}`)

describe('validateTaxInvoices', () => {
  test('a correct batch has no issues', () => {
    expect(validateTaxInvoices(batch())).toEqual([])
  })

  test('issues carry a path, a code, an Indonesian message and a severity', () => {
    const [issue] = validateTaxInvoices(batch({ transactionCode: '99' }))
    expect(issue).toMatchObject({
      path: 'invoices[0].transactionCode',
      code: 'transactionCode.unknown',
      severity: 'error',
    })
    expect(issue?.message).toMatch(/Kode transaksi/)
  })

  test('rejects input that is not a batch', () => {
    expect(codes(null)).toEqual([':batch.type'])
    expect(codes([])).toEqual([':batch.type'])
    expect(codes({ sellerTin: '1091031210912281' })).toContain('invoices:invoices.empty')
    expect(codes({ sellerTin: '1091031210912281', invoices: [] })).toContain('invoices:invoices.empty')
    expect(codes({ sellerTin: '1091031210912281', invoices: [null] })).toContain('invoices[0]:invoice.type')
  })

  test('seller identifiers', () => {
    expect(codes({ ...batch(), sellerTin: '123' })).toContain('sellerTin:tin.format')
    expect(codes({ ...batch(), sellerTin: 1091031210912281 })).toContain('sellerTin:tin.format')
    expect(codes(batch({ sellerIdTku: '109103121091228100000' }))).toContain('invoices[0].sellerIdTku:idTku.format')
    expect(codes(batch({ sellerIdTku: '9999999999999999000000' }))).toContain(
      'invoices[0].sellerIdTku:sellerIdTku.mismatch',
    )
  })

  test('dates must be real YYYY-MM-DD dates', () => {
    for (const date of ['02/02/2025', '2025-2-2', '2025-02-30', '2025-13-01', '']) {
      expect(codes(batch({ date }))).toContain('invoices[0].date:date.format')
    }
  })

  test('only the Normal invoice type exists', () => {
    expect(codes(batch({ type: 'Pengganti' as 'Normal' }))).toContain('invoices[0].type:type.unknown')
  })

  test('codes 07 and 08 need additional info and a facility stamp from their own list', () => {
    expect(codes(batch({ transactionCode: '07' }))).toEqual(
      expect.arrayContaining(['invoices[0].additionalInfo:additionalInfo.required', 'invoices[0].facilityStamp:facilityStamp.required']),
    )
    expect(
      codes(batch({ transactionCode: '07', additionalInfo: 'TD.00531', facilityStamp: 'TD.01131' }), 'error'),
    ).toEqual([])
    expect(codes(batch({ transactionCode: '08', additionalInfo: 'TD.00531', facilityStamp: 'TD.01131' }))).toEqual(
      expect.arrayContaining(['invoices[0].additionalInfo:additionalInfo.unknown', 'invoices[0].facilityStamp:facilityStamp.unknown']),
    )
    expect(codes(batch({ transactionCode: '01', additionalInfo: 'TD.00501' }))).toContain(
      'invoices[0].additionalInfo:additionalInfo.notAllowed',
    )
    expect(codes(batch({ transactionCode: '01', facilityStamp: 'TD.01101' }))).toContain(
      'invoices[0].facilityStamp:facilityStamp.notAllowed',
    )
  })

  test('supporting document period is MMYYYY', () => {
    expect(codes(batch({ supportingDocumentPeriod: '122024' }))).toEqual([])
    for (const period of ['202412', '132024', '12-2024', '1224']) {
      expect(codes(batch({ supportingDocumentPeriod: period }))).toContain(
        'invoices[0].supportingDocumentPeriod:period.format',
      )
    }
  })

  test('buyer with an NPWP', () => {
    expect(codes(batch({ buyerTin: '123' }))).toContain('invoices[0].buyerTin:tin.format')
    expect(codes(batch({ buyerIdTku: '000000' }))).toContain('invoices[0].buyerIdTku:idTku.format')
    expect(codes(batch({ buyerCountry: 'XXX' }))).toContain('invoices[0].buyerCountry:country.unknown')
    expect(codes(batch({ buyerIdType: 'KTP' as 'TIN' }))).toContain('invoices[0].buyerIdType:buyerIdType.unknown')
  })

  test('buyer name and address are prefilled by Coretax for NPWP buyers, so missing ones only warn', () => {
    const issues = validateTaxInvoices(batch({ buyerName: undefined, buyerAddress: '' }))
    expect(issues.map((i) => `${i.path}:${i.code}:${i.severity}`)).toEqual([
      'invoices[0].buyerName:buyerName.empty:warning',
      'invoices[0].buyerAddress:buyerAddress.empty:warning',
    ])
  })

  test('buyer without an NPWP', () => {
    const passport = {
      buyerIdType: 'Passport' as const,
      buyerTin: '0000000000000000',
      buyerDocumentNumber: 'X1234567',
      buyerIdTku: '000000',
      buyerCountry: 'SGP',
    }
    expect(codes(batch(passport))).toEqual([])
    expect(codes(batch({ ...passport, buyerTin: '1090000000002365' }))).toContain('invoices[0].buyerTin:buyerTin.notZero')
    expect(codes(batch({ ...passport, buyerDocumentNumber: undefined }))).toContain(
      'invoices[0].buyerDocumentNumber:required',
    )
    expect(codes(batch({ ...passport, buyerDocumentNumber: '-' }))).toContain('invoices[0].buyerDocumentNumber:required')
    expect(codes(batch({ ...passport, buyerIdTku: '1090000000002365000000' }))).toContain(
      'invoices[0].buyerIdTku:buyerIdTku.notZero',
    )
    // Keterangan: Coretax prefills the name for Passport buyers, but not for National ID.
    expect(codes(batch({ ...passport, buyerName: '' }), 'warning')).toContain('invoices[0].buyerName:buyerName.empty')
    expect(codes(batch({ ...passport, buyerIdType: 'National ID', buyerName: '' }), 'error')).toContain(
      'invoices[0].buyerName:required',
    )
  })

  test('an invoice needs at least one item', () => {
    expect(codes(batch({ items: [] }))).toContain('invoices[0].items:items.empty')
    expect(codes(batch({ items: undefined as unknown as GoodService[] }))).toContain('invoices[0].items:items.empty')
  })

  test('item reference checks', () => {
    expect(codes(batch({}, { kind: 'C' as 'A' }))).toContain('invoices[0].items[0].kind:kind.unknown')
    expect(codes(batch({}, { unit: 'UM.9999' }))).toContain('invoices[0].items[0].unit:unit.unknown')
    expect(codes(batch({}, { unit: 'Unit' }))).toContain('invoices[0].items[0].unit:unit.unknown')
    expect(codes(batch({}, { name: ' ' }))).toContain('invoices[0].items[0].name:required')
    expect(codes(batch({}, { code: 'ABC' }))).toContain('invoices[0].items[0].code:itemCode.format')
    expect(codes(batch({}, { code: undefined }))).toEqual([])
  })

  test('amounts must be plain values with at most two decimals', () => {
    expect(codes(batch({}, { price: 15000.123 }))).toContain('invoices[0].items[0].price:amount.format')
    expect(codes(batch({}, { quantity: '-1' }))).toContain('invoices[0].items[0].quantity:amount.format')
    expect(codes(batch({}, { vat: 0.1 + 0.2 }))).toContain('invoices[0].items[0].vat:amount.format')
    expect(codes(batch({}, { stlg: undefined as unknown as number }))).toContain('invoices[0].items[0].stlg:amount.format')
    expect(codes(batch({}, { vatRate: 101 }))).toContain('invoices[0].items[0].vatRate:rate.range')
  })

  test('strings and numbers are interchangeable for amounts', () => {
    expect(
      codes(batch({}, { price: '15000.00', quantity: '200', totalDiscount: '100000', taxBase: '2900000', otherTaxBase: '2900000', vatRate: '11', vat: '319000', stlgRate: '0', stlg: '0' })),
    ).toEqual([])
  })

  test('tax base that does not follow price, quantity and discount is a warning', () => {
    expect(validateTaxInvoices(batch({}, { taxBase: 3000000, otherTaxBase: 2900000 }))).toMatchObject([
      { path: 'invoices[0].items[0].taxBase', code: 'taxBase.mismatch', severity: 'warning' },
    ])
    expect(codes(batch({}, { totalDiscount: 4000000 }))).toContain('invoices[0].items[0].totalDiscount:discount.tooLarge')
  })

  test('VAT must equal rate × other tax base for codes 01, 04 and 09', () => {
    for (const transactionCode of ['01', '04', '09']) {
      expect(validateTaxInvoices(batch({ transactionCode }, { vat: 320500 }))).toMatchObject([
        { path: 'invoices[0].items[0].vat', code: 'vat.mismatch', severity: 'error' },
      ])
    }
    expect(validateTaxInvoices(batch({ transactionCode: '02' }, { vat: 320500 }))).toMatchObject([
      { code: 'vat.mismatch', severity: 'warning' },
    ])
  })

  test('VAT is computed on the other tax base, as in the DJP sample', () => {
    // DPP 120,000,000; DPP Nilai Lain 110,000,000; 12 % → 13,200,000
    const sample = { price: 12000000, quantity: 10, totalDiscount: 0, taxBase: 120000000, otherTaxBase: 110000000, vatRate: 12, vat: 13200000 }
    expect(codes(batch({ transactionCode: '04' }, sample))).toEqual([])
    expect(codes(batch({ transactionCode: '04' }, { ...sample, vat: 14400000 }))).toContain(
      'invoices[0].items[0].vat:vat.mismatch',
    )
  })

  test('a difference below one rupiah is accepted as rounding', () => {
    // 11 % × 33,333 = 3,666.63
    const base = { price: 33333, quantity: 1, totalDiscount: 0, taxBase: 33333, otherTaxBase: 33333 }
    expect(codes(batch({}, { ...base, vat: 3666.63 }))).toEqual([])
    expect(codes(batch({}, { ...base, vat: 3667 }))).toEqual([])
    expect(codes(batch({}, { ...base, vat: 3666 }))).toEqual([])
    expect(codes(batch({}, { ...base, vat: 3668 }))).toContain('invoices[0].items[0].vat:vat.mismatch')
  })

  test('luxury tax mismatch is only a warning', () => {
    expect(validateTaxInvoices(batch({}, { stlgRate: 20, stlg: 1 }))).toMatchObject([
      { path: 'invoices[0].items[0].stlg', code: 'stlg.mismatch', severity: 'warning' },
    ])
    expect(codes(batch({}, { stlgRate: 20, stlg: 580000 }))).toEqual([])
  })

  test('control characters in text are rejected', () => {
    expect(codes(batch({ buyerName: 'PT \u0000 X' }))).toContain('invoices[0].buyerName:text.control')
    expect(codes(batch({}, { name: 'Barang\u0007' }))).toContain('invoices[0].items[0].name:text.control')
    expect(codes(batch({ buyerAddress: 'Jl. A & B <Blok C>' }))).toEqual([])
  })

  test('a doubtful email is a warning', () => {
    expect(validateTaxInvoices(batch({ buyerEmail: 'bukan-email' }))).toMatchObject([
      { path: 'invoices[0].buyerEmail', code: 'email.format', severity: 'warning' },
    ])
    expect(codes(batch({ buyerEmail: 'a2@some.com' }))).toEqual([])
  })

  test('reports every invoice and item by index', () => {
    const input = {
      sellerTin: '1091031210912281',
      invoices: [invoice(), invoice({ items: [item(), item({ unit: 'X' })] })],
    }
    expect(codes(input)).toEqual(['invoices[1].items[1].unit:unit.unknown'])
  })

  test('wrongly typed fields are reported, not thrown', () => {
    const broken = { sellerTin: '1091031210912281', invoices: [{ date: 20250202, items: [42, { kind: 'A' }] }] }
    const result = codes(broken)
    expect(result).toContain('invoices[0].date:date.format')
    expect(result).toContain('invoices[0].items[0]:item.type')
    expect(result).toContain('invoices[0].items[1].name:required')
  })
})
