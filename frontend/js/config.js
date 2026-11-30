/* ============================================================
   config.js - Konfigurasi runtime frontend KosKu.

   File ini dimuat sebelum js/app.js. Nilai KOSKU_API_URL dapat
   ditimpa lebih awal melalui inline script di index.html, sehingga
   tidak perlu mengubah source saat frontend di-deploy.
   Contoh penimpaan sebelum config.js:
     <script>window.KOSKU_API_URL = 'https://api.example.com';</script>
   ============================================================ */

if (typeof window.KOSKU_API_URL !== 'string' || !window.KOSKU_API_URL) {
  window.KOSKU_API_URL = 'http://127.0.0.1:5000';
}
