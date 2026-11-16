import { formatCents, toCents } from './money'
import type { Amount } from './money'
import type { GoodService, Issue, TaxInvoice, TaxInvoiceBatch } from './types'
import { validateTaxInvoices } from './validate'
import { UNREPRESENTABLE } from './chars'

/** Thrown by `buildTaxInvoiceXml` when the data has error-severity issues. */
export class CoretaxValidationError extends Error {
  /** Every issue found, warnings included. */
  readonly issues: Issue[]

  constructor(issues: Issue[]) {
    const errors = issues.filter((issue) => issue.severity === 'error')
    const shown = errors.slice(0, 5).map((issue) => `  ${issue.path || '(masukan)'}: ${issue.message}`)
    const more = errors.length > shown.length ? `\n  … dan ${errors.length - shown.length} lainnya` : ''
    super(`coretax-xml: data faktur memuat ${errors.length} galat.\n${shown.join('\n')}${more}`)
    this.name = 'CoretaxValidationError'
    this.issues = issues
  }
}

export interface BuildOptions {
  /** Validate first and throw on errors. Default `true`. */
  validate?: boolean
}

function text(value: unknown): string {
  if (value === undefined || value === null) return ''
  const raw = String(value)
  if (UNREPRESENTABLE.test(raw)) {
    throw new TypeError('coretax-xml: teks memuat karakter kontrol yang tidak dapat ditulis ke XML.')
  }
  // A raw CR would be turned into a line feed by any XML parser.
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;')
}

const isBlank = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '')

const orDefault = (value: unknown, fallback: string): unknown => (isBlank(value) ? fallback : value)

function amount(value: Amount): string {
  const cents = toCents(value)
  return cents === null ? text(value) : formatCents(cents)
}

function element(indent: string, name: string, value: string): string {
  return value === '' ? `${indent}<${name}/>` : `${indent}<${name}>${value}</${name}>`
}

function goodService(item: GoodService): string[] {
  const t = '\t\t\t\t\t'
  return [
    '\t\t\t\t<GoodService>',
    element(t, 'Opt', text(item.kind)),
    element(t, 'Code', text(orDefault(item.code, '000000'))),
    element(t, 'Name', text(item.name)),
    element(t, 'Unit', text(item.unit)),
    element(t, 'Price', amount(item.price)),
    element(t, 'Qty', amount(item.quantity)),
    element(t, 'TotalDiscount', amount(item.totalDiscount)),
    element(t, 'TaxBase', amount(item.taxBase)),
    element(t, 'OtherTaxBase', amount(item.otherTaxBase)),
    element(t, 'VATRate', amount(item.vatRate)),
    element(t, 'VAT', amount(item.vat)),
    element(t, 'STLGRate', amount(item.stlgRate)),
    element(t, 'STLG', amount(item.stlg)),
    '\t\t\t\t</GoodService>',
  ]
}

function taxInvoice(invoice: TaxInvoice): string[] {
  const t = '\t\t\t'
  // The template asks for "-" here when the buyer has an NPWP; DJP's sample XML leaves it empty.
  const documentNumber =
    invoice.buyerIdType === 'TIN' && invoice.buyerDocumentNumber?.trim() === '-' ? undefined : invoice.buyerDocumentNumber
  return [
    '\t\t<TaxInvoice>',
    element(t, 'TaxInvoiceDate', text(invoice.date)),
    element(t, 'TaxInvoiceOpt', text(orDefault(invoice.type, 'Normal'))),
    element(t, 'TrxCode', text(invoice.transactionCode)),
    element(t, 'AddInfo', text(invoice.additionalInfo)),
    element(t, 'CustomDoc', text(invoice.supportingDocument)),
    element(t, 'CustomDocMonthYear', text(invoice.supportingDocumentPeriod)),
    element(t, 'RefDesc', text(invoice.reference)),
    element(t, 'FacilityStamp', text(invoice.facilityStamp)),
    element(t, 'SellerIDTKU', text(invoice.sellerIdTku)),
    element(t, 'BuyerTin', text(invoice.buyerTin)),
    element(t, 'BuyerDocument', text(invoice.buyerIdType)),
    element(t, 'BuyerCountry', text(invoice.buyerCountry)),
    element(t, 'BuyerDocumentNumber', text(documentNumber)),
    element(t, 'BuyerName', text(invoice.buyerName)),
    // "BuyerAdress" is the spelling Coretax expects.
    element(t, 'BuyerAdress', text(invoice.buyerAddress)),
    element(t, 'BuyerEmail', text(invoice.buyerEmail)),
    element(t, 'BuyerIDTKU', text(invoice.buyerIdTku)),
    `${t}<ListOfGoodService>`,
    ...(invoice.items ?? []).flatMap(goodService),
    `${t}</ListOfGoodService>`,
    '\t\t</TaxInvoice>',
  ]
}

/**
 * Build the XML file Coretax imports for output tax invoices (Faktur Pajak
 * Keluaran). Element names and order follow DJP's sample for template v1.4.
 *
 * The data is validated first; error-severity issues throw
 * `CoretaxValidationError`. Use `validateTaxInvoices` to see warnings too.
 */
export function buildTaxInvoiceXml(batch: TaxInvoiceBatch, options?: BuildOptions): string {
  if (options?.validate !== false) {
    const issues = validateTaxInvoices(batch)
    if (issues.some((issue) => issue.severity === 'error')) throw new CoretaxValidationError(issues)
  }
  return [
    '<?xml version="1.0" encoding="utf-8" ?>',
    '<TaxInvoiceBulk xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="TaxInvoice.xsd">',
    element('\t', 'TIN', text(batch.sellerTin)),
    '\t<ListOfTaxInvoice>',
    ...(batch.invoices ?? []).flatMap(taxInvoice),
    '\t</ListOfTaxInvoice>',
    '</TaxInvoiceBulk>',
    '',
  ].join('\n')
}
