import type { Amount } from './money'

/** One import file: a seller and the invoices to create. */
export interface TaxInvoiceBatch {
  /** NPWP penjual, 16 digit. */
  sellerTin: string
  invoices: TaxInvoice[]
}

export type BuyerIdType = 'TIN' | 'National ID' | 'Passport' | 'Other ID'

/** One Faktur Pajak Keluaran. Field comments give the DJP Excel column name. */
export interface TaxInvoice {
  /** Tanggal Faktur, `YYYY-MM-DD`. */
  date: string
  /** Jenis Faktur. Always `'Normal'`, which is also the default. */
  type?: 'Normal'
  /** Kode Transaksi, `'01'` to `'10'`. */
  transactionCode: string
  /** Keterangan Tambahan, `TD.005xx`. Required for transaction codes 07 and 08. */
  additionalInfo?: string
  /** Dokumen Pendukung. */
  supportingDocument?: string
  /** Period Dok Pendukung, `MMYYYY`. */
  supportingDocumentPeriod?: string
  /** Referensi. */
  reference?: string
  /** Cap Fasilitas, `TD.011xx`. Required for transaction codes 07 and 08. */
  facilityStamp?: string
  /** ID TKU Penjual, 22 digit. */
  sellerIdTku: string
  /** NPWP/NIK Pembeli, 16 digit. All zeros unless `buyerIdType` is `'TIN'`. */
  buyerTin: string
  /** Jenis ID Pembeli. */
  buyerIdType: BuyerIdType
  /** Negara Pembeli, as listed in `COUNTRIES`. */
  buyerCountry: string
  /** Nomor Dokumen Pembeli. Required unless `buyerIdType` is `'TIN'`. */
  buyerDocumentNumber?: string
  /** Nama Pembeli. */
  buyerName?: string
  /** Alamat Pembeli. */
  buyerAddress?: string
  /** Email Pembeli. */
  buyerEmail?: string
  /** ID TKU Pembeli: 22 digit for `'TIN'`, otherwise `'000000'`. */
  buyerIdTku: string
  items: GoodService[]
}

/** One line of DetailFaktur. */
export interface GoodService {
  /** Barang/Jasa: `'A'` for goods, `'B'` for services. */
  kind: 'A' | 'B'
  /** Kode Barang Jasa. Default `'000000'`. */
  code?: string
  /** Nama Barang/Jasa. */
  name: string
  /** Nama Satuan Ukur, `UM.xxxx`. */
  unit: string
  /** Harga Satuan. */
  price: Amount
  /** Jumlah Barang Jasa. */
  quantity: Amount
  /** Total Diskon. Use `0` when there is none. */
  totalDiscount: Amount
  /** DPP. */
  taxBase: Amount
  /** DPP Nilai Lain. Same as `taxBase` when not used. */
  otherTaxBase: Amount
  /** Tarif PPN, in percent. */
  vatRate: Amount
  /** PPN. */
  vat: Amount
  /** Tarif PPnBM, in percent. `0` when there is none. */
  stlgRate: Amount
  /** PPnBM. `0` when there is none. */
  stlg: Amount
}

export interface Issue {
  /** Where the problem is, for example `invoices[0].items[2].vat`. */
  path: string
  /** Stable identifier of the rule, for example `vat.mismatch`. */
  code: string
  /** Explanation in Indonesian. */
  message: string
  /** An `error` blocks XML generation; a `warning` does not. */
  severity: 'error' | 'warning'
}
