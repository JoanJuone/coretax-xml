import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { run } from '../src/cli-main'
import { VERSION } from '../src/version'

const sample = {
  sellerTin: '1090000000002325',
  invoices: [
    {
      date: '2025-04-08',
      transactionCode: '04',
      sellerIdTku: '1090000000002325000000',
      buyerTin: '1090000000002365',
      buyerIdType: 'TIN',
      buyerCountry: 'IDN',
      buyerName: 'Justin',
      buyerAddress: 'Jalan Bandung',
      buyerIdTku: '1090000000002365000000',
      items: [
        { kind: 'A', name: 'Barang ABC', unit: 'UM.0002', price: 12000000, quantity: 10, totalDiscount: 0, taxBase: 120000000, otherTaxBase: 110000000, vatRate: 12, vat: 13200000, stlgRate: 0, stlg: 0 },
      ],
    },
  ],
}

const FAKTUR =
  'Baris,Tanggal Faktur,Kode Transaksi,ID TKU Penjual,NPWP/NIK Pembeli,Jenis ID Pembeli,Negara Pembeli,Nama Pembeli,Alamat Pembeli,ID TKU Pembeli\n1,08/04/2025,04,1090000000002325000000,1090000000002365,TIN,IDN,Justin,Jalan Bandung,1090000000002365000000\n'
const DETAIL =
  'Baris,Barang/Jasa,Nama Barang/Jasa,Nama Satuan Ukur,Harga Satuan,Jumlah Barang Jasa,Total Diskon,DPP,DPP Nilai Lain,Tarif PPN,PPN,Tarif PPnBM,PPnBM\n1,A,Barang ABC,UM.0002,12000000,10,0,120000000,110000000,12,13200000,0,0\n'

function harness(files: Record<string, string>) {
  const written: Record<string, string> = {}
  let stdout = ''
  let stderr = ''
  const io = {
    readFile: (path: string) => {
      const content = files[path]
      if (content === undefined) throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' })
      return content
    },
    writeFile: (path: string, content: string) => {
      written[path] = content
    },
    stdout: (text: string) => {
      stdout += text
    },
    stderr: (text: string) => {
      stderr += text
    },
  }
  return { io, written, out: () => stdout, err: () => stderr }
}

describe('cli', () => {
  test('faktur: JSON in, XML on stdout', () => {
    const h = harness({ 'in.json': JSON.stringify(sample) })
    expect(run(['faktur', 'in.json'], h.io)).toBe(0)
    expect(h.out()).toContain('<TaxInvoiceBulk')
    expect(h.out()).toContain('<TIN>1090000000002325</TIN>')
    expect(h.err()).toBe('')
  })

  test('faktur: -o writes a file and reports on stderr', () => {
    const h = harness({ 'in.json': JSON.stringify(sample) })
    expect(run(['faktur', 'in.json', '-o', 'out.xml'], h.io)).toBe(0)
    expect(h.written['out.xml']).toContain('</TaxInvoiceBulk>')
    expect(h.out()).toBe('')
    expect(h.err()).toMatch(/1 faktur ditulis ke out\.xml/)
  })

  test('faktur: two CSV files and --npwp', () => {
    const h = harness({ 'f.csv': FAKTUR, 'd.csv': DETAIL })
    const code = run(['faktur', '--faktur', 'f.csv', '--detail', 'd.csv', '--npwp', '1090000000002325', '--output', 'out.xml'], h.io)
    expect(h.err()).toMatch(/1 faktur ditulis/)
    expect(code).toBe(0)
    expect(h.written['out.xml']).toContain('<TaxInvoiceDate>2025-04-08</TaxInvoiceDate>')
  })

  test('faktur: errors stop the run, exit code 1, nothing written', () => {
    const broken = { ...sample, invoices: [{ ...sample.invoices[0], transactionCode: '99' }] }
    const h = harness({ 'in.json': JSON.stringify(broken) })
    expect(run(['faktur', 'in.json', '-o', 'out.xml'], h.io)).toBe(1)
    expect(h.err()).toMatch(/GALAT\s+invoices\[0\]\.transactionCode/)
    expect(h.written).toEqual({})
    expect(h.out()).toBe('')
  })

  test('faktur: warnings are shown but do not stop the run', () => {
    const warned = { ...sample, invoices: [{ ...sample.invoices[0], buyerName: undefined }] }
    const h = harness({ 'in.json': JSON.stringify(warned) })
    expect(run(['faktur', 'in.json'], h.io)).toBe(0)
    expect(h.err()).toMatch(/PERINGATAN\s+invoices\[0\]\.buyerName/)
    expect(h.out()).toContain('<BuyerName/>')
  })

  test('validate: prints issues and sets the exit code', () => {
    const ok = harness({ 'in.json': JSON.stringify(sample) })
    expect(run(['validate', 'in.json'], ok.io)).toBe(0)
    expect(ok.out()).toMatch(/Tidak ada masalah/)

    const broken = { ...sample, sellerTin: '1' }
    const bad = harness({ 'in.json': JSON.stringify(broken) })
    expect(run(['validate', 'in.json'], bad.io)).toBe(1)
    expect(bad.out()).toMatch(/GALAT\s+sellerTin/)
  })

  test('explains bad input instead of crashing', () => {
    const cases: Array<[string[], RegExp]> = [
      [['faktur', 'missing.json'], /tidak dapat dibaca/],
      [['faktur', 'bad.json'], /bukan JSON yang sah/],
      [['faktur'], /Berkas masukan belum disebutkan/],
      [['faktur', '--faktur', 'f.csv'], /--faktur, --detail, dan --npwp/],
      [['faktur', 'in.json', '-o'], /-o membutuhkan nilai/],
      [['faktur', 'in.json', '--bogus'], /Pilihan tidak dikenal: --bogus/],
      [['frobnicate'], /Perintah tidak dikenal: frobnicate/],
      [['faktur', '--faktur', 'broken.csv', '--detail', 'd.csv', '--npwp', '1090000000002325'], /kolom "Baris"/],
    ]
    for (const [argv, pattern] of cases) {
      const h = harness({ 'bad.json': '{oops', 'in.json': JSON.stringify(sample), 'f.csv': FAKTUR, 'd.csv': DETAIL, 'broken.csv': 'A,B\n1,2\n' })
      expect(run(argv, h.io), argv.join(' ')).toBe(2)
      expect(h.err(), argv.join(' ')).toMatch(pattern)
    }
  })

  test('--help and --version', () => {
    const help = harness({})
    expect(run(['--help'], help.io)).toBe(0)
    expect(help.out()).toMatch(/coretax-xml faktur/)
    const none = harness({})
    expect(run([], none.io)).toBe(0)
    expect(none.out()).toMatch(/coretax-xml faktur/)
    const version = harness({})
    expect(run(['--version'], version.io)).toBe(0)
    expect(version.out().trim()).toBe(VERSION)
  })

  test('VERSION matches package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
    expect(VERSION).toBe(pkg.version)
  })
})
