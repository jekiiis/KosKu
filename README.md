# KosKu

KosKu adalah aplikasi web manajemen kos berbasis REST API. Backend dibangun dengan Flask dan menyimpan seluruh data di memori (`list`/`dict` Python), sehingga **tidak menggunakan database**. Frontend memakai HTML, CSS, dan JavaScript modular tanpa framework.

> Catatan: backend saat ini di-deploy ke Azure App Service (`kosku-backend-jek`). Konfigurasi Render di bawah hanya dokumentasi cadangan; AWS tidak dipakai.

## Teknologi

- Python 3
- Flask 3.1.3
- flask-cors 6.0.5
- Gunicorn 23.0.0 (untuk menjalankan Flask di lingkungan produksi)
- Werkzeug (`generate_password_hash` / `check_password_hash`) untuk hashing password
- HTML5, CSS3, JavaScript ES Modules, `fetch()` API
- Penyimpanan data: memori proses (tanpa database, SQLite, ORM, atau file JSON permanen)

## Fitur utama

- Autentikasi login/logout dengan token Bearer yang disimpan di memori JavaScript.
- Role **Admin** dan **Penghuni** dengan pembatasan akses pada endpoint.
- Manajemen kamar: lihat, tambah, ubah, hapus.
- Manajemen penghuni: lihat, tambah, ubah, hapus, check-in, check-out.
- Manajemen pembayaran: lihat, tambah, ubah, hapus, konfirmasi pembayaran.
- Laporan pembayaran terlambat (`/reports/overdue`) dan pendapatan (`/reports/income`).
- Validasi request dan response error JSON yang konsisten (400/401/403/404/405/409/500).
- CORS dapat dikonfigurasi lewat environment variable.
- Kredensial Admin demo tidak ditulis di source/frontend; diambil dari environment variable.

Karena datanya berada di memori, semua perubahan akan kembali ke data awal setiap kali backend di-restart.

## Struktur folder

```text
KOSKU/
├── backend/
│   ├── app.py               # REST API Flask, validasi, auth, role, CORS, endpoint
│   ├── store.py             # Data awal di memori + helper penyimpanan
│   └── requirements.txt     # Dependensi Python (Flask, flask-cors, Gunicorn)
├── frontend/
│   ├── index.html           # Halaman utama + pemuat config.js
│   ├── css/
│   │   └── style.css        # Styling antarmuka
│   └── js/
│       ├── config.js        # Window.KOSKU_API_URL + fallback lokal
│       ├── api.js           # Satu-satunya lapisan komunikasi HTTP ke backend
│       ├── app.js           # Logika halaman, navigasi, dan binding UI
│       └── ui.js            # Helper render/modal/toast
├── .gitignore               # Mengabaikan bytecode, venv, .env, file sementara
└── README.md
```

## Menjalankan backend secara lokal

Prasyarat: Python 3 terpasang.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Set kredensial demo di lingkungan lokal Anda (nilainya tidak disimpan di file ini):

```powershell
$env:KOSKU_ADMIN_EMAIL = "<email admin demo Anda>"
$env:KOSKU_ADMIN_PASSWORD = "<password admin demo Anda>"
$env:KOSKU_TENANT_PASSWORD = "<password penghuni demo Anda>"
python app.py
```

Backend berjalan di `http://127.0.0.1:5000`. Variabel `PORT` juga didukung: jika diset, `python app.py` akan memakai nilai tersebut; jika tidak, fallback `5000`.

Pengecekan cepat:

```powershell
curl http://127.0.0.1:5000/
```

## Menjalankan frontend secara lokal

Dari folder `frontend`:

```powershell
cd frontend
python -m http.server 8080
```

Buka `http://127.0.0.1:8080` di browser. Secara default `frontend/js/config.js` mengarahkan API ke `http://127.0.0.1:5000`.

Untuk mengarahkan frontend ke backend lain (misalnya saat deploy), sisipkan baris berikut **sebelum** tag `config.js` di `frontend/index.html`:

```html
<script>window.KOSKU_API_URL = 'https://<backend-host>';</script>
<script src="js/config.js"></script>
```

`config.js` tidak akan menimpa nilai yang sudah diset lebih awal. Semua modul lain membaca alamat API dari `window.KOSKU_API_URL`.

## Deploy ke Azure App Service (aktif)

- Web App: `kosku-backend-jek`, Linux, Python 3.12, App Service Plan Free F1.
- Root aplikasi: akar repository.
- `requirements.txt` **harus ada di root repository** agar Oryx menginstall Flask, flask-cors, dan Gunicorn. `backend/requirements.txt` tetap dipakai untuk pengembangan lokal.
- App setting wajib: `SCM_DO_BUILD_DURING_DEPLOYMENT = 1`. Tanpa ini, build automation untuk ZIP deploy tidak jalan dan dependency tidak terinstall.
- Startup Command:

```text
gunicorn --chdir backend app:app --bind 0.0.0.0 --workers 1 --timeout 120
```

- Environment variables di Azure: `KOSKU_ADMIN_EMAIL`, `KOSKU_ADMIN_PASSWORD`, `KOSKU_TENANT_PASSWORD`, dan opsional `KOSKU_CORS_ORIGINS`. Nilainya tidak boleh ditulis ke repository.
- Endpoint pengecekan backend: `GET /` mengembalikan JSON `{"app": "KosKu Backend", ...}` dengan HTTP 200.
- Frontend **tidak** di-host di Web App ini. Untuk memakainya, jalankan folder `frontend/` dengan static server dan set `window.KOSKU_API_URL` ke URL backend Azure.

Jika perlu melihat error startup di Log stream Azure, tambahkan `--access-logfile - --error-logfile -` pada Startup Command di portal.

## Konfigurasi Render (persiapan saja)

### Backend Web Service

- Runtime: Python 3
- Root Directory: akar repository (`KOSKU`)
- Build Command:

```text
pip install -r backend/requirements.txt
```

- Start Command:

```text
gunicorn --chdir backend app:app --bind 0.0.0.0:$PORT --workers 1 --timeout 120
```

`--workers 1` digunakan karena penyimpanan berupa memori proses. Beberapa worker akan memiliki data dan token yang terpisah.

Gunicorn ditujukan untuk lingkungan Linux seperti Render. Di Windows, untuk pengembangan lokal tetap gunakan `python app.py` seperti di atas.

### Frontend Static Site

- Root Directory: akar repository (`KOSKU`)
- Publish Directory: `frontend`
- Sebelum publish, set `window.KOSKU_API_URL` ke URL backend Render melalui inline script sebelum `config.js`, seperti contoh di atas.

### Environment variable yang perlu diisi di Render

| Nama | Diperlukan | Keterangan |
| --- | --- | --- |
| `PORT` | Otomatis | Disediakan Render dan dipakai Gunicorn. `app.py` juga membacanya saat dijalankan langsung, dengan fallback `5000`. |
| `KOSKU_CORS_ORIGINS` | Ya untuk deploy | Daftar origin frontend yang diizinkan, dipisah koma. Contoh bentuk: `https://<frontend-host>,https://<frontend-host-alt>`. Kosongkan tidak disarankan di produksi. |
| `KOSKU_ADMIN_EMAIL` | Ya | Email untuk akun Admin demo. Isi di dashboard Render, jangan ditulis di source atau README. |
| `KOSKU_ADMIN_PASSWORD` | Ya | Password untuk akun Admin demo. Isi di dashboard Render, jangan ditulis di source atau README. |
| `KOSKU_TENANT_PASSWORD` | Ya | Password untuk akun Penghuni demo. Isi di dashboard Render, jangan ditulis di source atau README. |

Nilai default CORS untuk pengembangan lokal adalah `http://127.0.0.1:8080` dan `http://localhost:8080`. Untuk produksi, ganti seluruhnya dengan origin frontend Render Anda.

## Catatan

- Jangan menyimpan password, token, atau file `.env` ke repository. `.gitignore` sudah mengabaikan pola tersebut.
- Token login hanya berlaku selama proses backend berjalan dan hilang setelah restart.
- Perubahan data tidak persisten karena tidak ada database.
- File PDF/docx tugas tidak diubah oleh konfigurasi ini.
