/* ============================================================
   app.js - Routing, state, dan semua halaman KosKu.
   Seluruh data diambil dari backend melalui api.js.
   Tidak ada data dummy dan tidak ada localStorage.
   ============================================================ */

import { api } from './api.js';
import {
  esc, rupiah, badge, card, statCard, table, actionButton,
  openModal, confirmModal, withLoading, toast,
} from './ui.js';

const $ = (selector) => document.querySelector(selector);

const state = {
  user: null,
  role: null,
  tenantId: null,
  view: 'dashboard',
  period: currentPeriod(),
  rooms: [],
  tenants: [],
  payments: [],
};

const TITLES = {
  dashboard: ['Ringkasan', 'Seluruh data berasal dari API backend KosKu.'],
  rooms: ['Manajemen Kamar', 'Kelola data kamar dan status ketersediaannya.'],
  tenants: ['Manajemen Penghuni', 'Kelola penghuni, check-in, dan check-out.'],
  payments: ['Manajemen Pembayaran', 'Catat dan verifikasi pembayaran sewa.'],
  overdue: ['Daftar Tunggakan', 'Penghuni aktif yang belum membayar pada periode terpilih.'],
  income: ['Laporan Pendapatan', 'Rekap pembayaran berstatus lunas per periode.'],
  tenant: ['Tagihan Saya', 'Tagihan dan riwayat pembayaran penghuni.'],
};

const ADMIN_VIEWS = ['rooms', 'tenants', 'payments', 'overdue', 'income'];

function currentPeriod() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function roomLabel(roomId) {
  const room = state.rooms.find((r) => r.id === roomId);
  return room ? room.room_number : '-';
}

function tenantLabel(tenantId) {
  const tenant = state.tenants.find((t) => t.id === tenantId);
  return tenant ? tenant.name : '-';
}

/* ============================================================
   INISIALISASI
   ============================================================ */

function init() {
  api.onUnauthorized((message) => {
    finishLogout('Sesi berakhir: ' + message + ' Silakan login kembali.', 'error');
  });
  bindAuth();
  bindShell();
  document.addEventListener('click', handleAction);
  document.addEventListener('change', handleChange);
  $('#apiStatus').textContent = 'API: ' + window.KOSKU_API_URL;
}

function bindAuth() {
  $('#loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const data = await withLoading(() => api.login({
        email: $('#loginEmail').value.trim(),
        password: $('#loginPassword').value,
      }));
      startSession(data);
      toast('Login berhasil. Selamat datang, ' + data.user.name, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('#registerForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const data = await withLoading(() => api.register({
        name: $('#registerName').value.trim(),
        email: $('#registerEmail').value.trim(),
        password: $('#registerPassword').value,
      }));
      $('#registerForm').reset();
      showPanel('login');
      toast('Register berhasil. Silakan login dengan akun baru Anda.', 'success');
      console.log('User terdaftar:', data.user);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('#showRegisterBtn').addEventListener('click', () => showPanel('register'));
  $('#showLoginBtn').addEventListener('click', () => showPanel('login'));
}

function showPanel(which) {
  $('#loginPanel').classList.toggle('hidden', which !== 'login');
  $('#registerPanel').classList.toggle('hidden', which !== 'register');
}

function startSession(data) {
  const user = data.user;

  // Role dan identitas penghuni berasal dari backend, bukan dari email.
  state.user = user;
  state.role = user.role === 'admin' ? 'admin' : 'tenant';
  state.tenantId = user.tenant_id || null;
  api.setToken(data.token);

  $('#authView').classList.add('hidden');
  $('#dashboardView').classList.remove('hidden');
  $('#userName').textContent = user.name;
  $('#userRole').textContent = state.role === 'admin' ? 'Administrator' : 'Penghuni';
  $('#userAvatar').textContent = user.name.charAt(0).toUpperCase();

  document.querySelectorAll('.nav-item').forEach((button) => {
    const view = button.dataset.view;
    if (ADMIN_VIEWS.includes(view)) {
      button.classList.toggle('hidden', state.role !== 'admin');
    }
  });
  document.querySelectorAll('.tenant-only').forEach((button) => {
    button.classList.toggle('hidden', state.role !== 'tenant');
  });

  navigate('dashboard');
}

function finishLogout(message, type = 'success') {
  api.clearToken();
  state.user = null;
  state.role = null;
  state.tenantId = null;
  state.rooms = [];
  state.tenants = [];
  state.payments = [];
  content.innerHTML = '';
  document.getElementById('modalRoot').innerHTML = '';

  $('#dashboardView').classList.add('hidden');
  $('#authView').classList.remove('hidden');
  $('#loginForm').reset();
  $('#registerForm').reset();
  showPanel('login');
  toast(message, type);
}

function bindShell() {
  document.querySelectorAll('.nav-item').forEach((button) => {
    button.addEventListener('click', () => navigate(button.dataset.view));
  });

  $('#menuToggle').addEventListener('click', () => {
    $('#sidebar').classList.toggle('open');
  });

  $('#logoutBtn').addEventListener('click', async () => {
    try {
      await api.logout();
    } catch (err) {
      // Token mungkin sudah kedaluwarsa; logout lokal tetap dilakukan.
    }
    finishLogout('Anda telah keluar.');
  });
}

async function navigate(view) {
  if (!TITLES[view] || !state.user) return;
  // Ringkasan dan semua menu Admin tidak tersedia untuk Penghuni.
  if (state.role === 'tenant' && (view === 'dashboard' || ADMIN_VIEWS.includes(view))) {
    view = 'tenant';
  }

  state.view = view;
  $('#sidebar').classList.remove('open');
  document.querySelectorAll('.nav-item').forEach((button) => {
    button.classList.toggle('active', button.dataset.view === view);
  });
  $('#pageTitle').textContent = TITLES[view][0];
  $('#pageSubtitle').textContent = TITLES[view][1];

  await renderView();
}

async function renderView() {
  try {
    await withLoading(async () => {
      switch (state.view) {
        case 'dashboard': await renderDashboard(); break;
        case 'rooms': await renderRooms(); break;
        case 'tenants': await renderTenants(); break;
        case 'payments': await renderPayments(); break;
        case 'overdue': await renderOverdue(); break;
        case 'income': await renderIncome(); break;
        case 'tenant': await renderTenantDashboard(); break;
      }
    });
  } catch (err) {
    // 401 sudah ditangani handler unauthorized yang mengakhiri sesi.
    if (state.user) {
      toast(err.message, 'error');
      content.innerHTML = `<div class="empty">Gagal memuat data: ${esc(err.message)}</div>`;
    }
  }
}

/* ============================================================
   DASHBOARD ADMIN
   ============================================================ */

async function renderDashboard() {
  const [rooms, tenants, payments, overdue, income] = await Promise.all([
    api.getRooms(), api.getTenants(), api.getPayments(),
    api.getOverdue(state.period), api.getIncome(state.period),
  ]);
  state.rooms = rooms;
  state.tenants = tenants;
  state.payments = payments;

  const occupied = rooms.filter((r) => r.status === 'occupied').length;
  const available = rooms.filter((r) => r.status === 'available').length;
  const maintenance = rooms.filter((r) => r.status === 'maintenance').length;
  const active = tenants.filter((t) => t.status === 'active').length;
  const paidCount = payments.filter((p) => p.status === 'paid' && p.period === state.period).length;

  const roomRows = rooms.map((r) => [
    esc(r.room_number), esc(r.type), rupiah(r.price), badge(r.status),
  ]);
  const recentRows = payments.slice(-5).reverse().map((p) => [
    esc(tenantLabel(p.tenant_id)), esc(roomLabel(p.room_id)), esc(p.period),
    rupiah(p.amount), badge(p.status),
  ]);

  content.innerHTML = `
    <div class="stat-grid">
      ${statCard('Total Kamar', rooms.length, `${available} tersedia`)}
      ${statCard('Kamar Terisi', occupied, `${maintenance} dalam perbaikan`, 'primary')}
      ${statCard('Penghuni Aktif', active, 'dari ' + tenants.length + ' data penghuni', 'success')}
      ${statCard('Tunggakan', overdue.count, 'periode ' + state.period, 'danger')}
    </div>
    <div class="stat-grid">
      ${statCard('Pendapatan ' + state.period, rupiah(income.total), paidCount + ' pembayaran lunas', 'success')}
    </div>
    <div class="grid-2">
      ${card('Status Kamar', 'Ringkasan seluruh kamar', table(['Nomor', 'Tipe', 'Harga', 'Status'], roomRows, 'Belum ada kamar.'))}
      ${card('Pembayaran Terbaru', '5 transaksi terakhir', table(['Penghuni', 'Kamar', 'Periode', 'Jumlah', 'Status'], recentRows, 'Belum ada pembayaran.'))}
    </div>`;
}

/* ============================================================
   KAMAR
   ============================================================ */

async function renderRooms() {
  const rooms = await api.getRooms();
  state.rooms = rooms;

  const rows = rooms.map((r) => [
    esc(r.id), esc(r.room_number), esc(r.type), rupiah(r.price),
    esc((r.facilities || []).join(', ')) || '-', badge(r.status),
    `<div class="action-group">
       ${actionButton('edit-room', r.id, 'Edit')}
       ${actionButton('delete-room', r.id, 'Hapus', 'btn-danger')}
     </div>`,
  ]);

  content.innerHTML = card(
    'Daftar Kamar',
    `${rooms.length} kamar terdaftar`,
    table(['#', 'Nomor', 'Tipe', 'Harga', 'Fasilitas', 'Status', 'Aksi'], rows, 'Belum ada kamar.'),
    `<button type="button" class="btn btn-primary" data-action="add-room">+ Tambah Kamar</button>`
  );
}

function openRoomForm(room = null) {
  const edit = Boolean(room);
  const options = ['available', 'occupied', 'maintenance']
    .map((s) => `<option value="${s}" ${room && room.status === s ? 'selected' : ''}>${s.replace('_', ' ')}</option>`)
    .join('');

  openModal({
    title: edit ? 'Edit Kamar' : 'Tambah Kamar',
    bodyHtml: `
      <div class="form-grid">
        <div class="form-group"><label>Nomor kamar</label>
          <input name="room_number" value="${esc(room ? room.room_number : '')}" required /></div>
        <div class="form-group"><label>Tipe</label>
          <input name="type" value="${esc(room ? room.type : '')}" placeholder="Single / Double" required /></div>
        <div class="form-group"><label>Harga per bulan</label>
          <input name="price" type="number" min="0" value="${room ? room.price : ''}" required /></div>
        <div class="form-group"><label>Status</label>
          <select name="status">${options}</select></div>
        <div class="form-group full"><label>Fasilitas (pisahkan dengan koma)</label>
          <input name="facilities" value="${esc(room ? (room.facilities || []).join(', ') : '')}" placeholder="Kasur, Lemari, WiFi" />
          <small class="form-help">Contoh: Kasur, Lemari, WiFi</small></div>
      </div>`,
    onConfirm: async (form) => {
      const data = new FormData(form);
      const payload = {
        room_number: String(data.get('room_number')).trim(),
        type: String(data.get('type')).trim(),
        price: Number(data.get('price')),
        status: String(data.get('status')),
        facilities: String(data.get('facilities') || '')
          .split(',').map((s) => s.trim()).filter(Boolean),
      };
      if (edit) await api.updateRoom(room.id, payload);
      else await api.createRoom(payload);
      await renderView();
      return { message: edit ? 'Kamar berhasil diperbarui.' : 'Kamar berhasil ditambahkan.' };
    },
  });
}

/* ============================================================
   PENGHUNI + CHECK-IN / CHECK-OUT
   ============================================================ */

async function renderTenants() {
  const [tenants, rooms] = await Promise.all([api.getTenants(), api.getRooms()]);
  state.tenants = tenants;
  state.rooms = rooms;

  const rows = tenants.map((t) => {
    const actions = [];
    if (t.status === 'active' && t.room_id === null) {
      actions.push(actionButton('check-in', t.id, 'Check-in', 'btn-primary'));
    }
    if (t.status === 'active' && t.room_id !== null) {
      actions.push(actionButton('check-out', t.id, 'Check-out'));
    }
    actions.push(actionButton('edit-tenant', t.id, 'Edit'));
    actions.push(actionButton('delete-tenant', t.id, 'Hapus', 'btn-danger'));

    return [
      esc(t.id), esc(t.name), esc(t.phone), esc(t.id_number),
      esc(roomLabel(t.room_id)), esc(t.check_in_date || '-'), badge(t.status),
      `<div class="action-group">${actions.join('')}</div>`,
    ];
  });

  content.innerHTML = card(
    'Daftar Penghuni',
    `${tenants.filter((t) => t.status === 'active').length} penghuni aktif`,
    table(['#', 'Nama', 'No. HP', 'No. KTP', 'Kamar', 'Check-in', 'Status', 'Aksi'], rows, 'Belum ada penghuni.'),
    `<button type="button" class="btn btn-primary" data-action="add-tenant">+ Tambah Penghuni</button>`
  );
}

function openTenantForm(tenant = null) {
  const edit = Boolean(tenant);
  openModal({
    title: edit ? 'Edit Penghuni' : 'Tambah Penghuni',
    bodyHtml: `
      <div class="form-grid">
        <div class="form-group full"><label>Nama lengkap</label>
          <input name="name" value="${esc(tenant ? tenant.name : '')}" required /></div>
        <div class="form-group"><label>No. HP</label>
          <input name="phone" value="${esc(tenant ? tenant.phone : '')}" required /></div>
        <div class="form-group"><label>No. KTP</label>
          <input name="id_number" value="${esc(tenant ? tenant.id_number : '')}" required /></div>
        <div class="form-group full"><label>Tanggal check-in (opsional)</label>
          <input name="check_in_date" type="date" value="${esc(tenant ? (tenant.check_in_date || '') : '')}" />
          <small class="form-help">Kosongkan jika belum check-in.</small></div>
      </div>`,
    onConfirm: async (form) => {
      const data = new FormData(form);
      const payload = {
        name: String(data.get('name')).trim(),
        phone: String(data.get('phone')).trim(),
        id_number: String(data.get('id_number')).trim(),
      };
      const date = String(data.get('check_in_date') || '');
      if (date) payload.check_in_date = date;

      if (edit) await api.updateTenant(tenant.id, payload);
      else await api.createTenant(payload);
      await renderView();
      return { message: edit ? 'Penghuni berhasil diperbarui.' : 'Penghuni berhasil ditambahkan.' };
    },
  });
}

function openCheckInForm(tenant) {
  const available = state.rooms.filter((r) => r.status === 'available');
  if (!available.length) {
    toast('Tidak ada kamar tersedia untuk check-in.', 'error');
    return;
  }
  const options = available
    .map((r) => `<option value="${r.id}">${esc(r.room_number)} - ${esc(r.type)} (${rupiah(r.price)})</option>`)
    .join('');

  openModal({
    title: 'Check-in Penghuni',
    bodyHtml: `
      <p class="form-help">Menempatkan <strong>${esc(tenant.name)}</strong> ke kamar yang tersedia.</p>
      <div class="form-grid" style="margin-top:16px">
        <div class="form-group full"><label>Pilih kamar</label>
          <select name="room_id" required>${options}</select></div>
        <div class="form-group full"><label>Tanggal check-in (opsional)</label>
          <input name="check_in_date" type="date" /></div>
      </div>`,
    confirmText: 'Check-in',
    onConfirm: async (form) => {
      const data = new FormData(form);
      const payload = { room_id: Number(data.get('room_id')) };
      const date = String(data.get('check_in_date') || '');
      if (date) payload.check_in_date = date;
      await api.checkIn(tenant.id, payload);
      await renderView();
      return { message: 'Check-in berhasil. Status kamar menjadi terisi.' };
    },
  });
}

/* ============================================================
   PEMBAYARAN
   ============================================================ */

async function renderPayments() {
  const [payments, tenants, rooms] = await Promise.all([
    api.getPayments({ period: state.period }), api.getTenants(), api.getRooms(),
  ]);
  state.payments = payments;
  state.tenants = tenants;
  state.rooms = rooms;

  const rows = payments.map((p) => [
    esc(p.id), esc(tenantLabel(p.tenant_id)), esc(roomLabel(p.room_id)),
    esc(p.period), rupiah(p.amount), esc(p.paid_date || '-'), badge(p.status),
    `<div class="action-group">
       ${actionButton('edit-payment', p.id, 'Edit')}
       ${actionButton('delete-payment', p.id, 'Hapus', 'btn-danger')}
     </div>`,
  ]);

  const filter = `
    <div class="filter-bar" style="margin-bottom:18px">
      <div class="form-group">
        <label>Periode</label>
        <input id="paymentPeriod" type="month" value="${esc(state.period)}" />
      </div>
      <button type="button" class="btn btn-secondary" data-action="filter-payments">Terapkan</button>
    </div>`;

  content.innerHTML = card(
    'Daftar Pembayaran',
    `${payments.length} transaksi pada periode ${state.period}`,
    filter + table(['#', 'Penghuni', 'Kamar', 'Periode', 'Jumlah', 'Tanggal Bayar', 'Status', 'Aksi'], rows, 'Belum ada pembayaran pada periode ini.'),
    `<button type="button" class="btn btn-primary" data-action="add-payment">+ Catat Pembayaran</button>`
  );
}

function payableTenants() {
  return state.tenants.filter((t) => t.status === 'active' && t.room_id !== null);
}

function openPaymentForm(payment = null) {
  const edit = Boolean(payment);
  const tenants = payableTenants();

  if (!edit && !tenants.length) {
    toast('Tidak ada penghuni aktif yang sudah check-in.', 'error');
    return;
  }

  const statusOptions = ['pending', 'paid', 'overdue']
    .map((s) => `<option value="${s}" ${payment && payment.status === s ? 'selected' : ''}>${s}</option>`)
    .join('');

  const tenantSelect = edit
    ? `<div class="form-group full"><label>Penghuni</label>
         <input value="${esc(tenantLabel(payment.tenant_id))}" disabled />
         <small class="form-help">Penghuni tidak dapat diubah saat edit.</small></div>`
    : `<div class="form-group full"><label>Penghuni</label>
         <select name="tenant_id" required>
           ${tenants.map((t) => `<option value="${t.id}">${esc(t.name)} - ${esc(roomLabel(t.room_id))}</option>`).join('')}
         </select></div>`;

  openModal({
    title: edit ? 'Edit Pembayaran' : 'Catat Pembayaran',
    bodyHtml: `
      <div class="form-grid">
        ${tenantSelect}
        <div class="form-group"><label>Periode</label>
          <input name="period" type="month" value="${esc(payment ? payment.period : state.period)}" required /></div>
        <div class="form-group"><label>Jumlah</label>
          <input name="amount" type="number" min="0" value="${payment ? payment.amount : ''}"
                 placeholder="${edit ? '' : 'Kosongkan = harga kamar'}" />
          <small class="form-help">${edit ? '' : 'Jika kosong, backend memakai harga kamar.'}</small></div>
        <div class="form-group"><label>Status</label>
          <select name="status">${statusOptions}</select></div>
        <div class="form-group"><label>Tanggal bayar (opsional)</label>
          <input name="paid_date" type="date" value="${esc(payment ? (payment.paid_date || '') : '')}" /></div>
      </div>`,
    onConfirm: async (form) => {
      const data = new FormData(form);
      const payload = {
        period: String(data.get('period')),
        status: String(data.get('status')),
      };
      if (!edit) payload.tenant_id = Number(data.get('tenant_id'));

      const amount = String(data.get('amount') || '');
      if (amount !== '') payload.amount = Number(amount);

      const paidDate = String(data.get('paid_date') || '');
      if (paidDate) payload.paid_date = paidDate;

      if (edit) await api.updatePayment(payment.id, payload);
      else await api.createPayment(payload);
      await renderView();
      return { message: edit ? 'Pembayaran berhasil diperbarui.' : 'Pembayaran berhasil dicatat.' };
    },
  });
}

/* ============================================================
   LAPORAN
   ============================================================ */

async function renderOverdue() {
  const result = await api.getOverdue(state.period);
  const rows = (result.data || []).map((item) => [
    esc(item.tenant_id), esc(item.name), esc(item.room_number || '-'),
    esc(item.period), rupiah(item.amount), badge(item.status),
  ]);

  const filter = `
    <div class="filter-bar" style="margin-bottom:18px">
      <div class="form-group">
        <label>Periode</label>
        <input id="overduePeriod" type="month" value="${esc(state.period)}" />
      </div>
      <button type="button" class="btn btn-secondary" data-action="filter-overdue">Terapkan</button>
    </div>`;

  content.innerHTML = card(
    'Daftar Tunggakan',
    `${result.count} penghuni belum lunas pada ${state.period}`,
    filter + statCard('Jumlah Tunggakan', result.count, 'periode ' + state.period, 'danger') +
      '<div style="height:16px"></div>' +
      table(['#', 'Nama', 'Kamar', 'Periode', 'Nominal', 'Status'], rows, 'Tidak ada tunggakan.'),
    `<button type="button" class="btn btn-primary" data-action="add-payment">+ Catat Pembayaran</button>`
  );
}

async function renderIncome() {
  const result = await api.getIncome(state.period);
  const rows = (result.by_room || []).map((item) => [
    esc(item.room_number), esc(item.count), rupiah(item.total),
  ]);

  const filter = `
    <div class="filter-bar" style="margin-bottom:18px">
      <div class="form-group">
        <label>Periode</label>
        <input id="incomePeriod" type="month" value="${esc(state.period)}" />
      </div>
      <button type="button" class="btn btn-secondary" data-action="filter-income">Terapkan</button>
    </div>`;

  content.innerHTML =
    `<div class="stat-grid">
       ${statCard('Total Pendapatan', rupiah(result.total), 'periode ' + state.period, 'success')}
       ${statCard('Transaksi Lunas', result.count, 'pembayaran berstatus paid')}
     </div>` +
    card('Pendapatan per Kamar', 'Rekap dari data pembayaran backend',
      filter + table(['Kamar', 'Jumlah Transaksi', 'Total'], rows, 'Belum ada pendapatan pada periode ini.'));
}

/* ============================================================
   DASHBOARD PENGHUNI
   ============================================================ */

async function renderTenantDashboard() {
  // Backend sudah membatasi tenants/rooms/payments hanya untuk akun ini.
  const [tenants, rooms, payments] = await Promise.all([
    api.getTenants(), api.getRooms(), api.getPayments(),
  ]);
  state.tenants = tenants;
  state.rooms = rooms;
  state.payments = payments;

  const tenant = tenants.find((t) => t.id === state.tenantId) || tenants[0];

  if (!tenant) {
    content.innerHTML = card(
      'Tagihan Saya',
      'Data penghuni belum ditemukan',
      `<div class="empty">Belum ada data penghuni yang tertaut ke akun <strong>${esc(state.user.name)}</strong>.
       Silakan hubungi admin untuk menambahkan data Anda.</div>`
    );
    return;
  }

  const myPayments = payments.filter((p) => p.tenant_id === tenant.id);
  const paid = myPayments.filter((p) => p.status === 'paid');
  const totalPaid = paid.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const hasPaidThisPeriod = myPayments.some(
    (p) => p.period === state.period && p.status === 'paid'
  );
  const isOverdue = tenant.status === 'active' && tenant.room_id !== null && !hasPaidThisPeriod;

  const rows = myPayments.map((p) => [
    esc(p.period), esc(roomLabel(p.room_id)), rupiah(p.amount),
    badge(p.status), esc(p.paid_date || '-'),
    p.status === 'paid'
      ? '<span class="badge badge-muted">Selesai</span>'
      : `<div class="action-group">${actionButton('confirm-payment', p.id, 'Konfirmasi', 'btn-primary')}</div>`,
  ]);

  content.innerHTML = `
    <div class="stat-grid">
      ${statCard('Kamar', roomLabel(tenant.room_id), 'status ' + String(tenant.status).replace('_', ' '))}
      ${statCard('Total Dibayar', rupiah(totalPaid), paid.length + ' transaksi lunas', 'success')}
      ${statCard('Tagihan Berjalan', rupiah((state.rooms.find((r) => r.id === tenant.room_id) || {}).price || 0), 'periode ' + state.period, 'primary')}
      ${statCard('Status Tagihan', isOverdue ? 'Tunggakan' : 'Lunas', 'periode ' + state.period, isOverdue ? 'danger' : 'success')}
    </div>` +
    card('Riwayat Pembayaran', 'Seluruh tagihan dan pembayaran Anda',
      table(['Periode', 'Kamar', 'Jumlah', 'Status', 'Tanggal Bayar', 'Aksi'], rows, 'Belum ada riwayat pembayaran.'));
}

/* ============================================================
   EVENT DELEGATION
   ============================================================ */

function handleChange(event) {
  const id = event.target.id;
  if (id === 'paymentPeriod' || id === 'overduePeriod' || id === 'incomePeriod') {
    state.period = event.target.value || currentPeriod();
    navigate(state.view);
  }
}

function handleAction(event) {
  const element = event.target.closest('[data-action]');
  if (!element) return;

  const action = element.dataset.action;
  const id = Number(element.dataset.id);

  switch (action) {
    // ---------- Kamar ----------
    case 'add-room': openRoomForm(); break;
    case 'edit-room': {
      const room = state.rooms.find((r) => r.id === id);
      if (room) openRoomForm(room);
      break;
    }
    case 'delete-room':
      confirmModal({
        title: 'Hapus Kamar',
        message: 'Yakin ingin menghapus kamar ini? Data yang masih ditempati tidak dapat dihapus.',
        confirmText: 'Hapus',
        onConfirm: async () => {
          await api.deleteRoom(id);
          await renderView();
          return { message: 'Kamar berhasil dihapus.' };
        },
      });
      break;

    // ---------- Penghuni ----------
    case 'add-tenant': openTenantForm(); break;
    case 'edit-tenant': {
      const tenant = state.tenants.find((t) => t.id === id);
      if (tenant) openTenantForm(tenant);
      break;
    }
    case 'delete-tenant':
      confirmModal({
        title: 'Hapus Penghuni',
        message: 'Yakin ingin menghapus penghuni ini? Penghuni yang masih menempati kamar harus check-out dulu.',
        confirmText: 'Hapus',
        onConfirm: async () => {
          await api.deleteTenant(id);
          await renderView();
          return { message: 'Penghuni berhasil dihapus.' };
        },
      });
      break;
    case 'check-in': {
      const tenant = state.tenants.find((t) => t.id === id);
      if (tenant) openCheckInForm(tenant);
      break;
    }
    case 'check-out':
      confirmModal({
        title: 'Check-out Penghuni',
        message: 'Status penghuni akan menjadi checked_out dan kamar dikembalikan menjadi tersedia.',
        confirmText: 'Check-out',
        onConfirm: async () => {
          await api.checkOut(id);
          await renderView();
          return { message: 'Check-out berhasil.' };
        },
      });
      break;

    // ---------- Pembayaran ----------
    case 'add-payment': openPaymentForm(); break;
    case 'edit-payment': {
      const payment = state.payments.find((p) => p.id === id);
      if (payment) openPaymentForm(payment);
      break;
    }
    case 'delete-payment':
      confirmModal({
        title: 'Hapus Pembayaran',
        message: 'Yakin ingin menghapus transaksi pembayaran ini?',
        confirmText: 'Hapus',
        onConfirm: async () => {
          await api.deletePayment(id);
          await renderView();
          return { message: 'Pembayaran berhasil dihapus.' };
        },
      });
      break;
    case 'confirm-payment': {
      const payment = state.payments.find((p) => p.id === id);
      confirmModal({
        title: 'Konfirmasi Pembayaran',
        message: `Yakin ingin mengonfirmasi pembayaran periode ${payment ? payment.period : '-'} sebesar ${payment ? rupiah(payment.amount) : '-'}?`,
        confirmText: 'Konfirmasi',
        onConfirm: async () => {
          await api.confirmPayment(id);
          await renderView();
          return { message: 'Pembayaran berhasil dikonfirmasi.' };
        },
      });
      break;
    }

    // ---------- Filter ----------
    case 'filter-payments': state.period = $('#paymentPeriod').value; navigate('payments'); break;
    case 'filter-overdue': state.period = $('#overduePeriod').value; navigate('overdue'); break;
    case 'filter-income': state.period = $('#incomePeriod').value; navigate('income'); break;
  }
}

init();
