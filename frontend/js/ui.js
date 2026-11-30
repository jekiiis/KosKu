/* ============================================================
   ui.js - Komponen reusable: card, button helper, table, form,
   modal, toast, dan loading indicator.
   ============================================================ */

/* ---------- Escape & format ---------- */
export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function rupiah(value) {
  const number = Number(value) || 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(number);
}

export function badge(status) {
  const map = {
    available: 'badge-success',
    occupied: 'badge-primary',
    maintenance: 'badge-warning',
    active: 'badge-success',
    checked_out: 'badge-muted',
    paid: 'badge-success',
    pending: 'badge-warning',
    overdue: 'badge-danger',
  };
  const label = String(status || '-').replace(/_/g, ' ');
  return `<span class="badge ${map[status] || 'badge-muted'}">${esc(label)}</span>`;
}

/* ---------- Loading (pakai counter agar aman saat paralel) ---------- */
let loadingCount = 0;
export function showLoading() {
  loadingCount += 1;
  document.getElementById('loadingOverlay').classList.remove('hidden');
}
export function hideLoading() {
  loadingCount = Math.max(0, loadingCount - 1);
  if (loadingCount === 0) {
    document.getElementById('loadingOverlay').classList.add('hidden');
  }
}

/* ---------- Toast ---------- */
export function toast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast toast-${type === 'error' ? 'error' : 'success'}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

/* ---------- Card ---------- */
export function card(title, subtitle, bodyHtml, actionHtml = '') {
  return `
    <section class="card">
      <div class="card-header">
        <div>
          <h3>${esc(title)}</h3>
          ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
        </div>
        ${actionHtml}
      </div>
      <div class="card-body">${bodyHtml}</div>
    </section>`;
}

export function statCard(label, value, foot = '', tone = '') {
  return `
    <div class="stat-card ${tone ? 'tone-' + tone : ''}">
      <div class="stat-label">${esc(label)}</div>
      <div class="stat-value">${esc(value)}</div>
      <div class="stat-foot">${esc(foot)}</div>
    </div>`;
}

/* ---------- Table ---------- */
export function table(columns, rows, emptyMessage = 'Tidak ada data.') {
  if (!rows.length) {
    return `<div class="empty">${esc(emptyMessage)}</div>`;
  }
  const head = columns.map((c) => `<th>${esc(c)}</th>`).join('');
  const body = rows
    .map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
    .join('');
  return `
    <div class="table-wrapper">
      <table>
        <thead><tr>${head}</tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
}

/* ---------- Tombol aksi kecil ---------- */
export function actionButton(action, id, label, style = 'btn-secondary') {
  return `<button type="button" class="btn btn-sm ${style}"
            data-action="${action}" data-id="${id}">${esc(label)}</button>`;
}

/* ---------- Modal generik ---------- */
export function openModal({ title, bodyHtml, confirmText = 'Simpan', onConfirm }) {
  const root = document.getElementById('modalRoot');
  root.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header"><h3>${esc(title)}</h3></div>
        <form class="modal-form">
          <div class="modal-body">
            ${bodyHtml}
            <div class="modal-error hidden"></div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" data-close>Batal</button>
            <button type="submit" class="btn btn-primary">${esc(confirmText)}</button>
          </div>
        </form>
      </div>
    </div>`;

  const backdrop = root.querySelector('.modal-backdrop');
  const form = root.querySelector('.modal-form');
  const errorBox = root.querySelector('.modal-error');

  const close = () => { root.innerHTML = ''; };
  root.querySelector('[data-close]').addEventListener('click', close);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.classList.add('hidden');
    showLoading();
    try {
      const result = await onConfirm(form);
      if (result === false) return; // jangan tutup modal
      close();
      toast((result && result.message) || 'Perubahan berhasil disimpan', 'success');
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.classList.remove('hidden');
      // Jika 401 sudah mengakhiri sesi, pesan ditampilkan oleh handler auth.
      const authVisible = !document.getElementById('authView').classList.contains('hidden');
      if (!authVisible) toast(err.message, 'error');
    } finally {
      hideLoading();
    }
  });
}

export function confirmModal({ title, message, confirmText = 'Ya, lanjutkan', onConfirm }) {
  openModal({
    title,
    bodyHtml: `<p>${esc(message)}</p>`,
    confirmText,
    onConfirm: async () => {
      const result = await onConfirm();
      return result || { message: 'Berhasil dihapus' };
    },
  });
}

/* ---------- Bungkus fetch dengan loading ---------- */
export async function withLoading(fn) {
  showLoading();
  try {
    return await fn();
  } finally {
    hideLoading();
  }
}
