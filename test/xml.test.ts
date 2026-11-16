import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { buildTaxInvoiceXml, CoretaxValidationError, validateTaxInvoices } from '../src/index'
import type { TaxInvoiceBatch } from '../src/index'

// DJP's own sample file, unchanged, from ConverterEfakturCoretax__v1.6.zip.
const fixture = readFileSync(new URL('./fixtures/sample-faktur-pk-v1.4.xml', import.meta.url), 'utf8')

/** The data in DJP's sample file. */
const sample: TaxInvoiceBatch = {
  sellerTin: '1091031210912281',
  invoices: [
    {
      date: '2025-02-02',
      type: 'Normal',
      transactionCode: '07',
      additionalInfo: 'TD.00502',
      supportingDocument: '00004092893220241216000270',
      supportingDocumentPeriod: '122024',
      facilityStamp: 'TD.01102',
      sellerIdTku: '1091031210912281000000',
      buyerTin: '1091031210912281',
      buyerIdType: 'TIN',
      buyerCountry: 'IND',
      buyerEmail: 'someemail@gmail.com',
      buyerIdTku: '1091031210912281000000',
      items: [
        {
          kind: 'A',
          code: '000000',
          name: 'Barang',
          unit: 'UM.0001',
          price: 15000,
          quantity: 200,
          totalDiscount: 100000,
          taxBase: 2900000,
          otherTaxBase: 2900000,
          vatRate: 11,
          vat: 319000,
          stlgRate: 20,
          stlg: 580000,
        },
      ],
    },
  ],
}

const lines = (xml: string) => xml.replace(/\r\n/g, '\n').trimEnd()

describe('buildTaxInvoiceXml', () => {
  test("reproduces DJP's sample file character for character", () => {
    expect(lines(buildTaxInvoiceXml(sample))).toBe(lines(fixture))
  })

  test("DJP's sample data passes validation with warnings only", () => {
    // DJP's sample XML writes IND (India) as the country of a buyer with an NPWP.
    expect(validateTaxInvoices(sample).map((i) => `${i.code}:${i.severity}`)).toEqual([
      'country.notIndonesia:warning',
      'buyerName.empty:warning',
      'buyerAddress.empty:warning',
    ])
  })

  test('ends with a newline and uses LF only', () => {
    const xml = buildTaxInvoiceXml(sample)
    expect(xml.endsWith('</TaxInvoiceBulk>\n')).toBe(true)
    expect(xml).not.toContain('\r')
  })

  test('applies defaults for type and item code', () => {
    const invoice = { ...sample.invoices[0]!, type: undefined }
    const item = { ...invoice.items[0]!, code: undefined }
    const xml = buildTaxInvoiceXml({ ...sample, invoices: [{ ...invoice, items: [item] }] })
    expect(xml).toContain('<TaxInvoiceOpt>Normal</TaxInvoiceOpt>')
    expect(xml).toContain('<Code>000000</Code>')
  })

  test('escapes markup characters in text', () => {
    const invoice = { ...sample.invoices[0]!, buyerName: 'PT A & B <Tbk>', buyerAddress: 'Jl. "Satu" > Dua' }
    const xml = buildTaxInvoiceXml({ ...sample, invoices: [invoice] })
    expect(xml).toContain('<BuyerName>PT A &amp; B &lt;Tbk&gt;</BuyerName>')
    expect(xml).toContain('<BuyerAdress>Jl. "Satu" &gt; Dua</BuyerAdress>')
  })

  test('writes amounts without float noise or trailing zeros', () => {
    const item = { ...sample.invoices[0]!.items[0]!, price: '15000.50', quantity: '2.00', totalDiscount: 0, taxBase: 30001, otherTaxBase: '30001.00', vat: 3300.11, stlgRate: 0, stlg: 0 }
    const xml = buildTaxInvoiceXml({ ...sample, invoices: [{ ...sample.invoices[0]!, items: [item] }] })
    expect(xml).toContain('<Price>15000.5</Price>')
    expect(xml).toContain('<Qty>2</Qty>')
    expect(xml).toContain('<OtherTaxBase>30001</OtherTaxBase>')
    expect(xml).toContain('<VAT>3300.11</VAT>')
  })

  test('writes several invoices and items in order', () => {
    const first = sample.invoices[0]!
    const second = { ...first, reference: 'INV-2', items: [first.items[0]!, { ...first.items[0]!, name: 'Barang 2' }] }
    const xml = buildTaxInvoiceXml({ ...sample, invoices: [first, second] })
    expect(xml.match(/<TaxInvoice>/g)).toHaveLength(2)
    expect(xml.match(/<GoodService>/g)).toHaveLength(3)
    expect(xml.indexOf('<RefDesc/>')).toBeLessThan(xml.indexOf('<RefDesc>INV-2</RefDesc>'))
    expect(xml.indexOf('<Name>Barang</Name>')).toBeLessThan(xml.indexOf('<Name>Barang 2</Name>'))
  })

  test('throws with the list of issues when the data has errors', () => {
    const broken = { ...sample, invoices: [{ ...sample.invoices[0]!, transactionCode: '99' }] }
    let caught: unknown
    try {
      buildTaxInvoiceXml(broken)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(CoretaxValidationError)
    const error = caught as CoretaxValidationError
    expect(error.issues.some((i) => i.code === 'transactionCode.unknown')).toBe(true)
    expect(error.message).toMatch(/invoices\[0\]\.transactionCode/)
  })

  test('warnings alone do not stop generation', () => {
    expect(() => buildTaxInvoiceXml(sample)).not.toThrow()
  })

  test('validation can be skipped, but unrepresentable text still fails', () => {
    const broken = { ...sample, invoices: [{ ...sample.invoices[0]!, transactionCode: '99' }] }
    expect(buildTaxInvoiceXml(broken, { validate: false })).toContain('<TrxCode>99</TrxCode>')
    const control = { ...sample, invoices: [{ ...sample.invoices[0]!, buyerName: 'A\u0000B' }] }
    expect(() => buildTaxInvoiceXml(control, { validate: false })).toThrow(TypeError)
  })
})
