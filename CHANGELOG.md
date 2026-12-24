# Changelog

## 0.2.1

Perbaikan panduan. Kode pustaka tidak berubah.

- Contoh kode di README memakai nama paket yang benar, `@joanjuone/coretax-xml`.
- Lencana, tautan isu, dan alamat `git clone` mengarah ke `JoanJuone/coretax-xml`.
- Tanda baca yang rusak di panduan, misalnya `×` dan `…`, sudah benar.

## 0.2.0

- Paket diterbitkan sebagai `@joanjuone/coretax-xml`. Fungsi dan hasilnya sama dengan 0.1.0.

## 0.1.0

Rilis pertama, berstatus percobaan. Cakupan: Faktur Pajak Keluaran.

- `validateTaxInvoices`: pemeriksaan menurut aturan templat Excel DJP v1.6.1.
- `buildTaxInvoiceXml`: XML dengan bentuk yang sama seperti contoh DJP untuk templat v1.4.
- `batchFromCsv` dan `parseCsv`: masukan CSV dengan kolom seperti lembar `Faktur` dan `DetailFaktur`, termasuk baris `NPWP Penjual` di atas judul kolom. Tanggal tanpa nol di depan (`4/8/2025`) ditolak agar hari dan bulan tidak tertukar.
- Alat baris perintah `coretax-xml` dengan perintah `faktur` dan `validate`.
- Data rujukan: satuan ukur, kode transaksi, jenis identitas pembeli, negara, keterangan tambahan, dan cap fasilitas.
