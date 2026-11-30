# Handoff pengembang

Buka [prototipe](prototype/index.html) dari disk di Chrome atau Edge desktop. Mulai dengan Sortir Tomat. [Panduan desain](DESIGN.md) memuat alur, pintasan, kontras dan aturan splitter. [Galeri PNG](screenshots/) adalah acuan visual. Nama produk di UI berasal dari satu nilai di [config.js](prototype/config.js).

## Pemetaan layar ke implementasi

| Layar | Komponen prototipe | Integrasi aplikasi |
| --- | --- | --- |
| a · Projects | `home`, daftar proyek, pemilih templat, Open/Save | Folder proyek lokal, migrasi versi berkas, penyimpanan atomik |
| b · Workbench | `header`, `rail`, `library`, `workspace`, `dock`, `inspector`, `bindingStrip` | Satu store proyek. Panel membaca seleksi dan keadaan runtime yang sama. Simpan splitter dan tab sebagai preferensi tampilan |
| c · World | `worldPane`, `cameraModel`, inspector Transform/Physics/Joint | Scene graph, seleksi, rigid body, joint, zona dan pelat sensor. Gunakan ID objek stabil |
| d · Circuit | `circuitPane`, pustaka komponen, `pinAction` | Elemen SVG/Web Components orisinal seperti ilustrasi prototipe. Model komponen dan pin mendasari renderer, tabel koneksi dan adapter simulator |
| e · Bindings | `bindingStrip`, `bindings`, `bindingDialog` | Validasi endpoint, arah, unit dan rentang. Tampilkan status saat endpoint hilang |
| f · Assistant | `assistant`, `propose`, `applyAI`, kartu diff per domain | Adapter CLI lokal, pilihan konteks, preview dan izin. Apply satu kartu mengirim satu transaksi ke riwayat proyek |
| g · Compile error | `codePane`, dock Build output, diagnostik inline | Monaco menampilkan marker galat. Adapter arduino-cli mengompilasi sketch, lalu Upload memuat hasil ke simulator |
| h · Running | `sensors`, `plotPane`, `serialText`, run controls | Runtime menerbitkan waktu dan sampel. Serial dan plot membaca ring buffer yang sama. Override manual memiliki nilai, satuan dan status aktif |
| i · Settings | `settings`, AI providers, Toolchain dan Appearance | Deteksi CLI lokal, konfigurasi toolchain, board, tema, bahasa dan kredensial perangkat |
| j · Design | `cadLibrary`, `cadPlane`, `shapeInspector`, `shapeAction` | Pustaka parametrik, seleksi jamak, Solid/Hole, pohon operand, grid/snap mm dan penempatan ke World |
| k · History | `historyControls`, `historyPanel`, `commitEdit`, `restoreStep`, `undoNotice` | Dispatcher perintah bersama, posisi saat ini, posisi tersimpan dan cabang redo |
| l · Camera | `cameraBar`, `viewCube`, `cameraHUD`, event pointer/keyboard | Orbit, pan, dua proyeksi, Fly dan pemulihan fokus saat unlock |
| m · Import | `importDialog`, `parseModel`, `commitImport`, ekspor pada `shapeAction` | Loader lokal, konversi unit, pratinjau dimensi, skala dan posisi akhir, ekspor STL/OBJ |

## Pilihan teknis

**Viewport dan koordinat.** Gunakan three.js dengan Z-up sesuai workplane. Simpan mm sebagai satuan proyek dan konversi ke unit mesin fisika pada adapter. `OrbitControls` menangani orbit/pan/zoom. Petakan tombol kanan ke rotate dan tengah ke pan. `TransformControls` menggerakkan objek dengan snapping sesuai pilihan grid. Nonaktifkan orbit selama drag gizmo. Pertahankan target saat beralih kamera perspektif/ortografik. [OrbitControls](https://threejs.org/docs/pages/OrbitControls.html) · [TransformControls](https://threejs.org/docs/pages/TransformControls.html)

**Kamera bebas.** Gunakan `PointerLockControls` untuk mouse look dan integrasikan WASD berdasarkan delta waktu. Q/E mengubah elevasi dan Shift mengalikan kecepatan. Minta pointer lock melalui klik kanvas setelah Fly dipilih. Lepaskan input saat unlock atau berpindah panel. Fit selection dan Fit all memakai batas geometri setelah transformasi. [PointerLockControls](https://threejs.org/docs/pages/PointerLockControls.html)

**Operasi Solid/Hole.** Group menggabungkan Solid lalu mengurangkan setiap Hole. Simpan sumber dan matriks setiap operand agar Ungroup memulihkan ukuran serta orientasi. Rekomendasi awal adalah `manifold-3d` (WASM, Apache-2.0) di worker. `three-bvh-csg` adalah kandidat untuk preview interaktif. Uji lubang menembus, muka berimpit, mirror dan input non-manifold sebelum menetapkan backend ekspor. Cache mesh berdasarkan revisi geometri. [Manifold](https://github.com/elalish/manifold) · [three-bvh-csg](https://github.com/gkjohnson/three-bvh-csg)

**Kode dan blok.** Gunakan Monaco dengan model per URI `sketch.ino`, marker baris/kolom dan pintasan Undo/Redo yang meneruskan perintah ke dispatcher proyek. Gunakan Blockly untuk blok, serialisasi workspace dan generator Arduino. Tetapkan subset yang dapat dikonversi balik sebelum membuka pergantian mode setelah edit teks bebas. [Monaco Editor](https://microsoft.github.io/monaco-editor/) · [Blockly](https://docs.blockly.com/)

**Impor dan ekspor.** Bundle loader STL/OBJ/3MF secara lokal. Baca STL ASCII dan biner, triangulasikan face OBJ, terapkan satuan dan transform komponen/build 3MF tepat satu kali. Konversi ke mm, terapkan skala, lalu tempatkan pusat alas mesh pada XYZ tujuan. Tampilkan dimensi hasil sebelum commit. Prototipe menerima 3MF dengan satu berkas model lokal dan kompresi store/deflate. Batas pratinjau adalah 8 MB dan 12.000 segitiga. Ekspor menggunakan mesh hasil transformasi.

## Satu riwayat lintas-domain

Gunakan **command pattern**. Setiap command memiliki nama yang dapat diterjemahkan, domain, ID entitas terdampak, payload, operasi maju dan operasi balik. Dispatcher memvalidasi prasyarat dan menerapkan seluruh perubahan sebelum memperbarui kursor. Melompat ke baris History harus menghasilkan keadaan yang sama dengan undo/redo berurutan. Edit baru sesudah undo membuang cabang redo.

- Satukan satu drag menjadi satu transaksi. Simpan transform awal saat pointer turun, render preview saat bergerak, lalu commit saat pointer dilepas.
- Satukan ketikan berdekatan sampai jeda, perpindahan fokus atau save. Demo memakai jeda 800 ms. Posisi tersimpan menjadi batas penggabungan agar indikator dirty akurat.
- Satu Apply AI, Group, impor atau Array adalah satu langkah, termasuk operand, perubahan fisika dan binding terkait. Tombol Undo pada toast merujuk ke transaksi yang ditampilkan. Tutup toast ketika transaksi lain dimulai.
- Pemulihan proyek menginvalidasi hasil build terkait. Kamera, waktu simulasi, sampel serial, fokus dan kredensial adalah keadaan sesi terpisah.
- Prototipe menggunakan snapshot untuk mendemonstrasikan perilaku. Untuk aplikasi, simpan delta dan referensi mesh yang dapat digunakan ulang, dengan checkpoint berkala.

## Data dan penyimpanan

| Cakupan | Data |
| --- | --- |
| `project.json` | Versi skema, nama, board, referensi sketch/scene, instance komponen, koneksi antarpin, binding dengan ID endpoint, arah, unit dan rentang |
| `sketch.ino` dan data blok | Sumber Arduino UTF-8, mode editor terakhir, versi generator, serialisasi Blockly dan hash sketch yang terakhir dikompilasi |
| `scene.json` dan aset | ID dan hierarki objek, jenis bentuk dan parameter, dimensi/transform Z-up, material, massa/gesekan, joint/zona, operand Group, mesh impor dan unit sumber. Simpan mesh besar sebagai aset lokal beralamat relatif |
| Pustaka pengguna | My shapes menyimpan bentuk dan operand untuk digunakan lintas proyek. Beri salinan ID baru. Place in world menempatkan salinan terpisah dari model Design |
| Preferensi perangkat | Tema, bahasa, CLI, izin, lebar panel, tab dan kamera bila diperlukan. Gunakan penyimpanan aman sistem operasi untuk kredensial |
| Sesi | Kursor undo/redo, proposal tertunda, seleksi, posisi kamera, pointer lock, timer, build aktif, override dan buffer serial/plot |

Demo mengekspor `project.json` mandiri serta `sketch.ino` dan `scene.json` untuk inspeksi. Proyek terbaru dan My shapes disimpan di browser. Proyek lama tanpa `shapes` tetap dapat dibuka. Status provider, build, logika blok dan pembacaan sensor memperagakan perilaku UI. Koneksi CLI, eksekusi Arduino/fisika dan rendering produksi menjadi pekerjaan fase aplikasi.

## Keputusan produk yang masih terbuka

1. **Retensi History.** Demo memulai riwayat baru saat membuka proyek. Putuskan apakah Undo perlu bertahan setelah proyek dibuka kembali dan berapa batas ruang disk per proyek.
2. **Pertukaran CAD.** STL, OBJ dan 3MF tersedia pada alur awal. Prioritas STEP bergantung pada kebutuhan pengguna membawa model parametrik dan perakitan.
3. **Peralihan teks/blok.** Tentukan subset Arduino yang dapat dikonversi balik dan perlakuan pada sketch dengan pustaka atau sintaks di luar subset.

## Verifikasi

Dari folder `design`, jalankan `node qa/capture.mjs` dengan Node yang menyediakan WebSocket global dan Chrome desktop. Skrip membuka file lokal pada profil khusus dan menulis 18 PNG. Pengujian mencakup galat konsol, akses jaringan halaman, ukuran dokumen 1366×768, alur dari templat sampai simulasi, Undo lintas-domain, volume setelah pemotongan, penempatan bentuk, kontrol kamera serta impor dan ekspor mesh. Ukuran utama adalah 1440×900, dengan Workbench tambahan di 1366×768 untuk kedua tema.
