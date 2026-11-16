# Changelog

## 0.1.0

Rilis pertama, berstatus percobaan. Cakupan: Faktur Pajak Keluaran.

- `validateTaxInvoices`: pemeriksaan menurut aturan templat Excel DJP v1.6.1.
- `buildTaxInvoiceXml`: XML dengan bentuk yang sama seperti contoh DJP untuk templat v1.4.
- `batchFromCsv` dan `parseCsv`: masukan CSV dengan kolom seperti lembar `Faktur` dan `DetailFaktur`.
- Alat baris perintah `coretax-xml` dengan perintah `faktur` dan `validate`.
- Data rujukan: satuan ukur, kode transaksi, jenis identitas pembeli, negara, keterangan tambahan, dan cap fasilitas.
