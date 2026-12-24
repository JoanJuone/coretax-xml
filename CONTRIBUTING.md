# Ikut mengembangkan

Terima kasih sudah mau membantu.

## Yang paling dibutuhkan

**Laporan hasil impor ke Coretax.** Kalau Anda sudah mengimpor berkas hasil pustaka ini, buka isu dan sebutkan:

- berhasil atau ditolak,
- kode transaksi yang dipakai,
- bila ditolak, pesan galat dari Coretax.

Hapus dulu NPWP, nama, alamat, dan nilai transaksi yang asli sebelum menempelkan data.

## Menyiapkan

```bash
git clone https://github.com/JoanJuone/coretax-xml.git
cd coretax-xml
npm install
npm test
```

Perintah lain: `npm run typecheck` dan `npm run build`.

## Memperbarui data rujukan

Daftar kode di `src/reference/` dibangkitkan dari lembar rujukan templat Excel DJP, jadi jangan disunting dengan tangan.

1. Unduh templat terbaru dari [halaman DJP](https://www.pajak.go.id/reformdjp/coretax/template-xml-dan-converter-excel-ke-xml).
2. Salin isi lembar `REF-General`, `REF-KetTambahan`, `REF-CapFasilitas`, dan `REF-KodeNegara` ke berkas JSON baru di `data/`, dengan bentuk yang sama seperti `data/djp-reference-v1.6.1.json`.
3. Jalankan `node scripts/generate-reference.mjs data/<berkas-baru>.json`.
4. Sesuaikan jumlah di `test/reference.test.ts`, `REFERENCE_VERSION` di `src/reference/index.ts`, dan tabel di `README.md`.

## Mengubah aturan pemeriksaan

- Setiap aturan harus punya sumber: templat DJP, peraturan, atau pesan galat Coretax yang dilaporkan.
- Tulis tesnya dulu, lalu kodenya.
- Pesan untuk pemakai ditulis dalam bahasa Indonesia dan menyebut apa yang harus diperbaiki.
- Bila templat menyatakan suatu nilai "bisa diisi dengan nilai lain", jadikan peringatan, bukan galat.

## Mengubah bentuk XML

Tes di `test/xml.test.ts` membandingkan keluaran dengan berkas contoh DJP di `test/fixtures`. Berkas itu tidak boleh diubah. Bila DJP menerbitkan contoh baru, tambahkan sebagai berkas baru.

## Hal lain

- Jangan menambah dependensi runtime.
- Awalan pesan commit: `feat:`, `fix:`, `data:`, `docs:`, `chore:`.

---

**English:** import reports are the most useful contribution; strip real tax IDs, names and amounts first. Reference data is generated from DJP's template, never edited by hand. Every validation rule needs a source, and the DJP sample fixture must not be changed.
