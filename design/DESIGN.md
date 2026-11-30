# Panduan desain meja kerja

Buka [prototipe](prototype/index.html) langsung di browser. Mulai di **Projects → Use template → Create project**. Nama produk di antarmuka dan judul tab berasal dari satu nilai, `PRODUCT.name` di [config.js](prototype/config.js). Nama contoh proyek, alat, dan perangkat memiliki identitas sendiri.

## Prinsip dan identitas visual

1. **Ikuti satu sinyal dari ujung ke ujung.** Angka 01 pada lengan mengacu pada pasangan yang sama di strip Bindings. Ikatan selalu menyebut komponen, objek, arah data, dan besaran fisik. Nomor ini membantu pengguna mengikuti pasangan di dua tampilan.
2. **Pertahankan orientasi saat berpindah tugas.** Projects menyediakan templat. Di Workbench, pengguna dapat merakit, memeriksa properti, membaca kode, dan mengamati hasil sambil melihat proyek yang sama. Panel kanan berganti sesuai tugas.
3. **Gunakan bahasa alat ukur.** Bidang kerja memakai graphite kehijauan, pelat komponen memakai sage, dan kontrol utama memakai kuningan. Merah tomat pada benda uji memisahkannya dari struktur mesin. Jalur kabel, nomor pin, dan label unit tetap dapat dibaca tanpa mengandalkan makna warna.
4. **Tunjukkan kapan perubahan berlaku.** Properti manual berlaku pada proyek saat diedit. Perintah Compile memberi status build. Upload memasang build ke simulator. Kartu asisten menyebut sasaran dan menunggu keputusan sesuai mode izin.

Tanda produk digambar dari bentuk lengan berengsel dengan profil huruf R. Ikon, gambar komponen, papan, kabel, dan konveyor dibuat di [art.js](prototype/art.js). Sudut proyeksi pelat, garis ekstrusi, kisi meja dan nomor penunjuk menjadi identitas visual berulang. Warna utama gelap adalah `#131919` untuk dasar, `#1B2323` untuk panel, `#F0F2E9` untuk teks, `#EFC376` untuk kendali utama, dan `#99D9B1` untuk status terhubung. Tema terang memakai alas hijau pucat dan aksen oker tua.

**Tipografi.** Bahnschrift memberi judul dan nama objek bentuk seperti tulisan pada instrumen. Segoe UI untuk formulir dan navigasi. Consolas meratakan angka, pin, waktu, dan kode. Ketiganya memakai fallback sistem. Berkas font dan unduhan jaringan tidak diperlukan. Ukuran dasar 13 px, label sekunder 11–12 px, judul panel 14–19 px. Angka pin pada gambar dapat dibaca melalui fokus atau hover.

## Arsitektur informasi dan peta layar

| Tujuan pengguna | Lokasi | Representasi dan pintu masuk |
| --- | --- | --- |
| Membuat atau melanjutkan proyek | [Projects](prototype/index.html#home) | Recent projects, Open project, New project, templat Sortir Tomat, Servo sweep, dan Load cell bench |
| Melihat hubungan lintas-domain | [Workbench](prototype/index.html#workspace) | Split menempatkan World dan Circuit berdampingan, di atas ringkasan ikatan dan dock kode |
| Mengatur mesin | [World](prototype/index.html#world) | Library → Objects, Import model, view cube, gizmo, Transform, Physics, Joint atau Sensor zone |
| Merakit komponen | [Circuit](prototype/index.html#circuit) | Cari komponen, Add to circuit, Wire, tooltip pin. Inspector memperlihatkan komponen terpasang |
| Memetakan sinyal | [Bindings](prototype/index.html#bindings) | Manage atau ikon rantai. Edit binding membuka pasangan endpoint beserta unit dan rentangnya |
| Memeriksa usulan | [Assistant](prototype/index.html#assistant) | Rail membuka percakapan. Tautan langsung menampilkan contoh tiga kartu yang menunggu persetujuan |
| Menemukan baris gagal | [Build error](prototype/index.html#error) | Build output → Preview build error. Editor menyorot baris, panel menunjukkan pesan dan Ask assistant |
| Menguji respons | [Running](prototype/index.html#running) | Run membuka Plotter dan Live sensors. Serial Monitor dan kode dapat dibuka selama simulasi |
| Mengatur lingkungan lokal | [Settings](prototype/index.html#settings) | AI providers, Toolchain, Appearance dengan Theme dan Language |
| Merancang komponen mekanis | [Design](prototype/index.html#design) | Klik tab Design. Pustaka 14 bentuk, workplane, handle ukuran, Solid/Hole, perintah Group, inspector dan My shapes |
| Meninjau atau membatalkan edit | [History](prototype/index.html#history) | Tombol History di bilah atas setiap workspace. Tautan langsung membuka contoh enam edit dan toast penghapusan |
| Menjelajahi mesin | [Fly](prototype/index.html#camera) | World → Fly. Tautan langsung membuka tampilan lapang dengan view cube, panduan gerak dan kontrol kamera |
| Membawa model dari luar | [Import model](prototype/index.html#import) | Tombol Import model membuka pemilih file kosong. Tautan langsung membuka contoh roller dengan pratinjau terisi |

**Struktur proyek.** Project memiliki satu board target, satu dokumen kode aktif, rangkaian berisi komponen dan koneksi antarpin, serta dunia berisi objek dan sambungan. Binding menghubungkan dua entitas dari domain berbeda. Konfigurasi penyedia dan kredensial berada pada tingkat perangkat. Layout panel dan bahasa menjadi preferensi pengguna.

## Alur yang dapat dicoba

1. Di Projects pilih **Use template** pada Sortir Tomat, beri nama proyek, lalu **Create project**. Workbench menampilkan tiga ikatan awal dan kontrol penggerak servo.
2. Pilih **Circuit**, cari `motor`, pilih **DC motor → Add to circuit**. Untuk mencoba pengawatan pilih **Wire**, klik dua pin yang berbeda. Nama pin juga muncul lewat Tab. Esc membatalkan kabel yang belum lengkap.
3. Buka **Manage → New binding**. Setelah motor ditambahkan, tersedia **DC motor · D5 → Belt drive**, besaran angular velocity dalam rpm. Atur rentang dan tekan **Save binding**. Tombol **Edit binding** tersedia juga pada pasangan yang sudah ada. Kesalahan rentang ditampilkan di dialog.
4. Buka **World**, pilih **Diverter arm** di tab Objects. Periksa sumbu Z, posisi, massa, dan gesekan. Beralih ke **Color zone** untuk melihat pembacaan warna, atau **Weigh plate** untuk pembacaan beban. Geser pada area gambar dengan Orbit/Pan, gunakan roda untuk zoom, dan Fit untuk mengatur ulang kamera.
5. Buka **Code → Text**, ubah nilai kecil di sketsa, lalu **Compile → Upload**. **Blocks** memperlihatkan contoh representasi logika servo. Pergantian mode mempertahankan teks sketsa pada prototipe.
6. Tekan **Run**. Cocokkan pembacaan Weight dan Color dengan jejak waktunya. Centang **Manual override** sebelum menggeser nilai. **Pause** menahan waktu dan pembacaan, **Run** melanjutkan. **Stop** kembali ke kondisi awal. **Reset** mengulang waktu dan melepas override, mengikuti keadaan jalan saat itu.
7. Untuk mengulangi skenario gagal secara deterministik, hentikan simulasi lalu buka **Build output → Preview build error**. Pilih **Ask assistant** pada galat `diverter.attach(SERVO_PIN)`. Masukkan konteks lewat chip, pilih penyedia terdeteksi dan gunakan **Ask first**.
8. Periksa usulan Sketch, Circuit dan World secara terpisah. Tekan **Apply** pada penambahan titik koma dan **Reject** pada usulan lain bila tidak diperlukan. Buka **History** untuk melihat posisi edit AI dalam riwayat proyek. **Undo** membatalkan perintah terakhir dari domain mana pun. Kompilasi ulang sebelum menjalankan sketsa hasil perbaikan.

### Dari workplane ke mesin

1. Buka **Design**. Pada proyek Sortir Tomat, **Servo mount** adalah braket L dan **Mounting bore** adalah silinder pengurang. Garis putus-putus menunjukkan batas pilihan. Arsiran dan pilihan **Hole** di inspector menandai volume yang akan dilubangi.
2. Klik bentuk di **Shape library**, atau seret ke titik tujuan pada workplane. Pilih **Grid snap** untuk mengatur langkah dalam mm. **Ruler** mengaktifkan skala pada tampak Iso. Klik handle L/W/H untuk mengetik nilai tepat di inspector, atau seret handle. Panah Z menaikkan benda, tiga handle X/Y/Z memutar benda.
3. Pilih **Mounting bore**, lalu Shift-klik **Servo mount** di daftar **Workplane objects**. **Group** menyatukan Solid dan mengurangkan Hole yang memotongnya. **Ungroup** mengembalikan operand sehingga diameter lubang bisa diubah. Gunakan **Align** untuk meratakan tepi atau pusat pada satu sumbu. **Mirror** mencerminkan pada X. **Array** meminta sumbu, jumlah salinan, dan jarak antarasal.
4. Pada solid atau group terpilih, atur material, warna, massa, dan sinyal. **Place in world** menaruh salinan di scene, membawa properti fisika dan sinyal, lalu membingkai salinan di kamera World. **Save to My shapes** menyimpan bentuk untuk proyek lain di browser yang sama. **Export** menghasilkan STL atau OBJ dalam mm.
5. Untuk model dari luar, buka **Import model → Choose file**, pilih STL, OBJ, atau 3MF. Periksa tiga dimensi pratinjau, satuan file, faktor skala dan posisi XYZ. **Import to workplane** membuat satu objek yang bisa diduplikasi, dipadukan atau ditempatkan di World. Dialog menyediakan **Use sample** agar alur bisa dicoba tanpa file.

### Memulihkan langkah proyek

Undo dan Redo berada di dekat nama proyek. Keduanya tetap terlihat ketika library, inspector atau dock dilipat. Pada awal proyek keduanya disabled. **History** membuka panel kanan. Setiap baris menyebut domain, aksi dan posisi **Current**. Klik baris lebih awal untuk memulihkan geometri, koneksi, isi sketch dan keputusan AI pada titik yang sama. Baris sesudahnya tetap bisa dipulihkan sampai pengguna membuat edit baru. Toast **Deleted 3 objects · Undo** memberi jalan singkat ke pemulihan terakhir. Pergerakan kamera, pemilihan tab dan waktu simulasi merupakan keadaan tampilan.

### Kontrak ikatan untuk contoh utama

| Penanda | Sumber | Tujuan | Arah dan unit | Isyarat saat dipilih |
| --- | --- | --- | --- | --- |
| 01 | Servo · D9 | Diverter arm / revolute joint Z | Circuit → World, 0–180° | Nomor pada lengan, properti joint, rentang sudut |
| 02 | Color zone / surface color | TCS3200 · OUT | World → Circuit, kanal warna 0–255. Adapter perangkat mengubah kanal menjadi pulsa | Portal melingkupi lintasan buah, inspector menampilkan bentuk zona |
| 03 | Weigh plate / contact weight | Load cell + HX711 · DT | World → Circuit, 0–500 g. Adapter mengubah nilai fisik menjadi sinyal konverter | Pelat di ujung jalur, pasangan komponen dan pembacaan gram |
| 04 | DC motor · D5 | Belt drive / angular velocity | Circuit → World, 0–120 rpm | Pasangan muncul setelah motor ditambahkan |

Dialog menampilkan endpoint rangkaian di kiri dan endpoint dunia di kanan untuk menjaga orientasi. Baris Direction menyebut arah aktual. Pembacaan sensor mengalir dari dunia. Pada implementasi lengkap, highlight pasangan di kedua viewport saat di-hover/fokus, izinkan mengganti endpoint dengan kandidat kompatibel, dan tampilkan status **Missing endpoint** beserta tindakan perbaikan saat pengguna menghapus sumber.

## Tata letak dan perubahan ukuran

| Bagian | Nilai awal di desktop | Batas / aturan |
| --- | --- | --- |
| Bilah atas, rail, status bawah | 54 px, 49 px, 25 px | Kontrol waktu tetap di atas dan menggunakan angka lebar tetap. Di tinggi ≤810 px bilah atas menjadi 49 px |
| Library | 210 px | Drag 176–315 px. Daftar item dapat digulir sendiri. Tombol Import model tetap di bawah |
| Inspector | 253 px | Drag 223–405 px. Assistant membuka lebar awal minimal 305 px untuk diff |
| Dua viewport | World 57%, Circuit mengisi sisa | Splitter antar-viewport 37–69%. World dan Circuit dapat juga mengisi seluruh pusat |
| Strip Bindings | Dua baris, lebar pusat | Tampilkan tiga pasangan pertama. Manage membuka semua pasangan. Nama panjang dipendekkan dalam kartu |
| Dock bawah | 234 px | Drag dengan batas rancangan 112–390 px. Tinggi aktual dibatasi ruang viewport. Isi editor, serial dan diff bergulir dalam panel masing-masing |
| Dialog | 462 px | Lebar maksimal viewport dikurangi 32 px. Isi dapat bergulir saat tinggi terbatas |

Baca pusat dari atas ke bawah, daftar dan inspector dari kiri ke kanan. Judul objek, unit, dan kontrol angka disejajarkan ke tepi panel yang sama. Pegangan splitter terlihat sebagai garis 1 px dengan area pointer yang diperlebar. Fokus pada separator lalu gunakan panah untuk memindahkannya. Ikon layout di kanan judul Workbench membuka kembali panel yang dilipat. Pada 1366×768 area tengah tetap memiliki kedua viewport dan editor. Target penerimaan produk adalah laptop 1366×768 sampai monitor 1920×1080.

## Inventaris komponen dan keadaan

Setiap kontrol yang dapat difokus mendapat garis fokus 2 px. Perlakuan hover tetap disertai nama atau tooltip pada kontrol ikon. Tanda “—” berarti keadaan tersebut tidak memiliki operasi tersendiri.

| Komponen | Default | Hover / fokus | Aktif / dipilih | Disabled | Error | Loading / menunggu |
| --- | --- | --- | --- | --- | --- | --- |
| Tombol perintah | Outline atau kuningan untuk tindakan utama | Surface-hover, garis fokus | Tekan dengan perubahan luminansi | Opasitas turun, atribut disabled | Pesan dekat hasil perintah | Building… menahan Compile/Upload ganda |
| Navigasi, tab, alat | Ikon + label atau tooltip | Latar satu tingkat lebih terang | Rail bertanda tepi, tab dock diberi garis bawah | Sembunyikan perintah tak relevan | Badge angka pada diagnostik | Isi panel dapat memuat tanpa memindah tab |
| Search dan library | Grup berlabel dengan thumbnail asli | Baris disorot | Nama part dan titik pilihan | Tidak ada kecocokan memberi keadaan kosong | File/objek yang ditolak memberi pesan | Pada aplikasi, progres impor ditampilkan dekat Import model |
| Inspector / angka | Label, nilai, unit terpisah | Input dan outline fokus | Nilai baru melekat pada objek | Properti tak cocok tidak ditawarkan | Validasi angka dan batas | Selama lookup, pertahankan judul objek |
| Pin dan kabel | Pin bersoket, lintasan orthogonal | Tooltip nama pin | Ujung pertama memberi arahan memilih tujuan | Pemasangan menunggu dua endpoint berbeda | Pin sama atau duplikat memberi pesan | Pratinjau sambungan selama pemilihan |
| Binding | Dua endpoint, arah, besaran, unit | Edit binding tersedia dari pasangan | Nomor, status Connected dan rentang | Kandidat sudah terpakai disaring | Maksimum harus melebihi minimum | Simpan sesudah pasangan dan rentang valid |
| Editor dan output | Gutter nomor, token sintaks | Caret dan seleksi teks | Text/Blocks serta tab aktif tampak | Build controls dikunci saat compile | Gelombang bawah, warna, nomor dan teks galat | Status Building…, diikuti hasil |
| Run controls | Ready dan waktu awal | Nama fungsi tampil pada ikon | Running / Paused, label tombol berubah | Stop saat Ready | Build gagal mengarahkan ke editor | Saat implementasi runtime memulai, cegah Run ganda |
| Live sensor | Nilai, unit, checkbox override | Fokus pada checkbox/slider | Checkbox dan nilai manual bersama | Slider terkunci saat input otomatis | Tahan input di min/maks | Sebelum sampel pertama tampilkan “Waiting for data” di runtime |
| Penyedia dan AI | CLI detected/missing dan izin | Kartu penyedia mendapat outline | Radio terpilih dan chip konteks bercentang | Penyedia hilang tidak bisa membuat usulan | Pesan meminta memilih CLI terdeteksi | Kartu Pending sampai Apply/Reject dalam Ask first |
| Diff, riwayat | Tanda +/− atau daftar operasi | Apply atau Reject memperoleh fokus | Applied / Rejected menggantikan tombol | Undo hanya tersedia ketika ada transaksi | History memulihkan edit teks dan AI sesuai urutan | Pada aplikasi, cegah apply ganda selama transaksi |
| Undo / Redo dan History | Tombol berpasangan dan daftar kronologis | Tooltip berisi pintasan, baris bisa difokuskan | Current dan ikon domain | Batas awal/akhir riwayat | Edit baru memutus cabang redo | Transaksi gabungan tampil sebagai satu langkah |
| Bentuk dan workplane | Pustaka bentuk, angka bersatuan mm | Klik tile atau seret ke grid | Batas seleksi, arsir Hole, handle berlabel | Group dan Align perlu beberapa operand | Pengurang yang membuang seluruh solid memberi pesan | Pada runtime, tampilkan progres evaluasi geometri |
| Kamera dan impor | Mode Orbit atau pemilih file kosong | Muka kubus atau label file bisa difokuskan | Fly menampilkan kontrol gerak, file valid menampilkan ukuran | Import sebelum ada geometri valid | Kesalahan mesh, skala, posisi tetap di dialog | Pembacaan file mengunci Import |
| Dialog dan splitter | Fokus berada pada dialog atau separator | Garis tepi berubah | Perubahan ukuran langsung | Dialog mengunci fokus latar | Galat tetap di dalam dialog | Tutup setelah operasi berhasil |

## Keyboard dan aksesibilitas

| Pintasan | Hasil |
| --- | --- |
| Tab / Shift+Tab, Enter / Space | Menelusuri kontrol dan mengaktifkan pilihan. Enter/Space pada pin memilih endpoint |
| 1 / 2 / 3 / 4 | Split / World / Circuit / Design |
| Ctrl+Z, Ctrl+Shift+Z atau Ctrl+Y | Undo, Redo pada riwayat proyek. Di editor sketsa, perintah memakai riwayat yang sama. Kolom formulir memakai undo teks lokal sampai nilai dikonfirmasi |
| Drag kanan / drag tengah / roda | Orbit / pan / zoom di kanvas World |
| World → Fly, lalu klik kanvas | Arah pandang mengikuti mouse. Jika browser membatasi pointer lock, drag kiri mengarahkan pandangan |
| W/A/S/D, Q/E, Shift, Esc | Bergerak maju/kiri/mundur/kanan, turun/naik, mempercepat, keluar dari Fly |
| Top / Front / Right / Iso pada view cube | Memilih tampak kamera. Home mengembalikan pandangan awal, Fit selection membingkai objek, Fit all membingkai scene |
| Shift+klik, Delete pada Design | Tambah atau lepas satu pilihan, hapus semua objek terpilih. Handle dimensi juga bisa difokuskan dan diaktifkan dengan Enter |
| / | Membuka library dan memfokuskan pencarian |
| V / G / R | Select / Move / Rotate |
| B / A | Bindings / Assistant |
| Space | Run / Pause saat fokus di kanvas atau latar workspace |
| Ctrl+Enter, Ctrl+S | Compile sketch, Save project. Cmd didukung pada platform yang memakai Meta |
| Panah pada splitter | Ubah ukuran bertahap 12 px, dikonversi menjadi persentase pada split tengah |
| Esc | Tutup dialog native, atau batalkan pemilihan ujung kabel |

Gunakan Tab untuk tindakan dengan risiko, urutkan fokus dari bilah atas ke navigasi, library, workbench dan inspector. Shortcut huruf tunggal tidak mengambil input editor atau kolom teks. Dialog native menjaga fokus dan memakai judul yang terhubung. Ikon tunggal mempunyai accessible name dan tooltip. Nama pin dapat dibaca tanpa mouse. Pemberitahuan aksi memakai region status. Editor menyediakan label dan teks asli. Nilai sensor memiliki angka dan satuan untuk melengkapi plot. Pada runtime, sediakan alternatif urutan koneksi dalam tabel dan ringkasan data untuk pembaca layar. `prefers-reduced-motion` menghapus transisi dekoratif.

### Kontras yang terukur

Perhitungan memakai luminansi relatif sRGB, dengan `(L_terang + 0.05) / (L_gelap + 0.05)`, pada nilai akhir di [tokens.json](tokens.json). Batas AA untuk teks ukuran normal adalah 4,5:1. [WCAG 2.2, Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

| Pasangan token | Gelap | Terang |
| --- | ---: | ---: |
| text / surface-1 | 14,17:1 | 13,98:1 |
| text-muted / surface-1 | 8,32:1 | 6,69:1 |
| text-subtle / surface-2 | 6,42:1 | 5,71:1 |
| text-muted / surface-3 | 6,40:1 | 5,57:1 |
| text-subtle / surface-hover | 4,57:1 | 4,75:1 |
| accent-ink / accent | 9,53:1 | 6,54:1 |
| danger / danger-wash | 6,79:1 | 5,50:1 |
| live / live-wash | 7,16:1 | 5,82:1 |
| focus / surface-1 | 10,79:1 | 6,54:1 |

## Bahasa dan token

Bahasa bawaan Inggris. Buka [contoh beranda Bahasa Indonesia](prototype/index.html?lang=id#home), atau pilih Settings → Appearance → Language. Katalog di [locale.js](prototype/locale.js) memakai kunci stabil seperti `home.use`, `obj.mass`, `sim.run`, `bind.count`; pesan jumlah memakai parameter `{n}`. Nama proyek, perangkat, identifier pin, source code dan path file dipertahankan. Untuk produk, panggil fungsi pesan berdasarkan kunci pada komponen dan gunakan plural/format angka sesuai locale. Contoh terjemahan lengkap ditargetkan pada beranda.

[tokens.css](tokens.css) mengekspor CSS custom properties. [tokens.json](tokens.json) memuat kamus dasar dan kedua tema dengan nama yang sama. Perbarui pasangan ini bersamaan. Warna ilustrasi benda fisik tetap stabil antar tema, sedangkan latar, grid, kabel interaktif, label, fokus, dan status memakai token semantik.
