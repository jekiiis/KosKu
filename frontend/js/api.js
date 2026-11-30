/* ============================================================
   api.js - Satu-satunya tempat komunikasi HTTP dengan backend.
   Semua fungsi memakai fetch() dan mengembalikan JSON.
   Token disimpan di memori JavaScript, bukan localStorage.
   ============================================================ */

// Sumber URL API: js/config.js (dapat ditimpa sebelum script frontend dimuat).
// Fallback lokal juga dikelola di config.js, bukan di sini.
const BASE_URL = window.KOSKU_API_URL;

let authToken = null;
let unauthorizedHandler = null;

async function request(method, path, body, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const hadToken = Boolean(authToken);

  if (authToken) {
    headers.Authorization = 'Bearer ' + authToken;
  }

  const fetchOptions = { method, headers };

  // Body dikirim hanya jika ada. Penting untuk check-out yang tanpa body.
  if (body !== undefined) {
    fetchOptions.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(BASE_URL + path, fetchOptions);
  } catch (err) {
    throw new Error('Tidak dapat terhubung ke backend. Pastikan Flask berjalan di ' + BASE_URL);
  }

  let data = null;
  try {
    data = await response.json();
  } catch (err) {
    data = null;
  }

  if (!response.ok) {
    const message = (data && data.error) || `HTTP ${response.status}`;
    const error = new Error(message);
    error.status = response.status;

    // Token invalid/no login: beri kesempatan aplikasi mengakhiri sesi lokal.
    if (response.status === 401 && hadToken && !options.skipUnauthorizedHandler && unauthorizedHandler) {
      unauthorizedHandler(message);
    }

    throw error;
  }

  return data;
}

function query(params = {}) {
  const entries = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  return entries.length ? '?' + entries.join('&') : '';
}

export const api = {
  // ---------- Sesi & token ----------
  setToken(token) {
    authToken = token || null;
  },
  clearToken() {
    authToken = null;
  },
  getToken() {
    return authToken;
  },
  onUnauthorized(handler) {
    unauthorizedHandler = handler;
  },

  // ---------- Auth ----------
  register: (data) => request('POST', '/register', data),
  login: (data) => request('POST', '/login', data),
  logout: () => request('POST', '/logout', undefined, { skipUnauthorizedHandler: true }),

  // ---------- Room ----------
  getRooms: () => request('GET', '/rooms'),
  getRoom: (id) => request('GET', `/rooms/${id}`),
  createRoom: (data) => request('POST', '/rooms', data),
  updateRoom: (id, data) => request('PUT', `/rooms/${id}`, data),
  deleteRoom: (id) => request('DELETE', `/rooms/${id}`),

  // ---------- Tenant ----------
  getTenants: () => request('GET', '/tenants'),
  getTenant: (id) => request('GET', `/tenants/${id}`),
  createTenant: (data) => request('POST', '/tenants', data),
  updateTenant: (id, data) => request('PUT', `/tenants/${id}`, data),
  deleteTenant: (id) => request('DELETE', `/tenants/${id}`),
  checkIn: (id, data) => request('POST', `/tenants/${id}/check-in`, data),
  checkOut: (id) => request('POST', `/tenants/${id}/check-out`),

  // ---------- Payment ----------
  getPayments: (params) => request('GET', '/payments' + query(params)),
  getPayment: (id) => request('GET', `/payments/${id}`),
  createPayment: (data) => request('POST', '/payments', data),
  updatePayment: (id, data) => request('PUT', `/payments/${id}`, data),
  deletePayment: (id) => request('DELETE', `/payments/${id}`),
  confirmPayment: (id) => request('POST', `/payments/${id}/confirm`),

  // ---------- Laporan ----------
  getOverdue: (period) => request('GET', '/reports/overdue' + query({ period })),
  getIncome: (period) => request('GET', '/reports/income' + query({ period })),

  // ---------- Informasi backend ----------
  getInfo: () => request('GET', '/'),
};
