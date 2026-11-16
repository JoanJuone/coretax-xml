import { batchFromCsv, CsvError } from './csv'
import type { Issue } from './types'
import { validateTaxInvoices } from './validate'
import { VERSION } from './version'
import { buildTaxInvoiceXml } from './xml'

/** Everything the CLI touches outside itself, so tests can stand in for it. */
export interface Io {
  readFile(path: string): string
  writeFile(path: string, content: string): void
  stdout(text: string): void
  stderr(text: string): void
}

const HELP = `coretax-xml ${VERSION}
Periksa data Faktur Pajak Keluaran dan buat berkas XML untuk impor ke Coretax DJP.

Pemakaian:
  coretax-xml faktur <masukan.json> [-o keluaran.xml]
  coretax-xml faktur --faktur <faktur.csv> --detail <detail.csv> [--npwp <NPWP 16 digit>] [-o keluaran.xml]
  coretax-xml validate <masukan.json>
  coretax-xml validate --faktur <faktur.csv> --detail <detail.csv> [--npwp <NPWP 16 digit>]

Perintah:
  faktur      Periksa data lalu tulis XML. Tanpa -o, XML ditulis ke layar.
  validate    Periksa data saja dan tampilkan semua masalah.

Pilihan:
  -o, --output <berkas>   Berkas XML keluaran
  --faktur <berkas>       CSV dengan kolom seperti lembar "Faktur" templat Excel DJP
  --detail <berkas>       CSV dengan kolom seperti lembar "DetailFaktur"
  --npwp <angka>          NPWP penjual, 16 digit, bila CSV faktur tidak
                          diawali baris "NPWP Penjual"
  -h, --help              Tampilkan bantuan ini
  -v, --version           Tampilkan versi

Kode keluar: 0 berhasil, 1 data memuat galat, 2 perintah atau berkas tidak dapat diproses.
`

/** A problem with how the command was invoked, as opposed to with the data. */
class UsageError extends Error {}

const VALUE_OPTIONS: Record<string, string> = {
  '-o': 'output',
  '--output': 'output',
  '--faktur': 'faktur',
  '--detail': 'detail',
  '--npwp': 'npwp',
}

interface Parsed {
  command: string | undefined
  positional: string[]
  options: Record<string, string>
  help: boolean
  version: boolean
}

function parseArgs(argv: readonly string[]): Parsed {
  const parsed: Parsed = { command: undefined, positional: [], options: {}, help: false, version: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === '-h' || arg === '--help') {
      parsed.help = true
    } else if (arg === '-v' || arg === '--version') {
      parsed.version = true
    } else if (arg in VALUE_OPTIONS) {
      const value = argv[++i]
      if (value === undefined) throw new UsageError(`${arg} membutuhkan nilai.`)
      parsed.options[VALUE_OPTIONS[arg] as string] = value
    } else if (arg.startsWith('-') && arg !== '-') {
      throw new UsageError(`Pilihan tidak dikenal: ${arg}`)
    } else if (parsed.command === undefined) {
      parsed.command = arg
    } else {
      parsed.positional.push(arg)
    }
  }
  return parsed
}

function read(io: Io, path: string): string {
  try {
    return io.readFile(path)
  } catch {
    throw new UsageError(`Berkas "${path}" tidak dapat dibaca.`)
  }
}

function loadBatch(io: Io, parsed: Parsed): unknown {
  const { faktur, detail, npwp } = parsed.options
  if (parsed.positional.length > 1) {
    throw new UsageError(`Hanya satu berkas masukan; "${parsed.positional[1]}" tidak dipakai.`)
  }
  if (faktur !== undefined || detail !== undefined || npwp !== undefined) {
    if (parsed.positional.length > 0) {
      throw new UsageError('Pilih salah satu: berkas JSON atau --faktur dan --detail, jangan keduanya.')
    }
    if (faktur === undefined || detail === undefined) {
      throw new UsageError('Masukan CSV membutuhkan --faktur dan --detail sekaligus.')
    }
    return batchFromCsv(read(io, faktur), read(io, detail), npwp)
  }
  const input = parsed.positional[0]
  if (input === undefined) throw new UsageError('Berkas masukan belum disebutkan.')
  const text = read(io, input)
  try {
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as unknown
  } catch {
    throw new UsageError(`Berkas "${input}" bukan JSON yang sah.`)
  }
}

function describe(issue: Issue): string {
  const label = issue.severity === 'error' ? 'GALAT     ' : 'PERINGATAN'
  return `${label} ${issue.path || '(masukan)'}: ${issue.message}\n`
}

function summary(issues: readonly Issue[]): string {
  const errors = issues.filter((issue) => issue.severity === 'error').length
  return `${errors} galat, ${issues.length - errors} peringatan.\n`
}

/** Run the CLI and return its exit code. Never throws. */
export function run(argv: readonly string[], io: Io): number {
  try {
    const parsed = parseArgs(argv)
    if (parsed.version) {
      io.stdout(`${VERSION}\n`)
      return 0
    }
    if (parsed.help || parsed.command === undefined) {
      io.stdout(HELP)
      return 0
    }
    if (parsed.command !== 'faktur' && parsed.command !== 'validate') {
      throw new UsageError(`Perintah tidak dikenal: ${parsed.command}`)
    }

    const batch = loadBatch(io, parsed)
    const issues = validateTaxInvoices(batch)
    const hasErrors = issues.some((issue) => issue.severity === 'error')

    if (parsed.command === 'validate') {
      if (issues.length === 0) {
        io.stdout('Tidak ada masalah.\n')
      } else {
        for (const issue of issues) io.stdout(describe(issue))
        io.stdout(summary(issues))
      }
      return hasErrors ? 1 : 0
    }

    for (const issue of issues) io.stderr(describe(issue))
    if (hasErrors) {
      io.stderr(`${summary(issues)}XML tidak dibuat.\n`)
      return 1
    }
    const xml = buildTaxInvoiceXml(batch as Parameters<typeof buildTaxInvoiceXml>[0], { validate: false })
    const output = parsed.options.output
    if (output === undefined) {
      io.stdout(xml)
    } else {
      io.writeFile(output, xml)
      const count = (batch as { invoices: unknown[] }).invoices.length
      io.stderr(`${count} faktur ditulis ke ${output}\n`)
    }
    return 0
  } catch (error) {
    if (error instanceof UsageError || error instanceof CsvError) {
      io.stderr(`${error.message}\nJalankan "coretax-xml --help" untuk cara pakai.\n`)
      return 2
    }
    io.stderr(`coretax-xml: ${error instanceof Error ? error.message : String(error)}\n`)
    return 2
  }
}
