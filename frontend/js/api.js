// FixAtDoor Mobile Services Marketplace — Shared Frontend API & Constants (public/js/api.js)
const BOOKING_STAGES = [
  'REQUESTED',
  'Booking Requested',
  'Technician Assigned',
  'Technician Accepted',
  'Collection Scheduled',
  'Technician On The Way',
  'Device Collected',
  'Received At Technician Workspace',
  'Diagnosis In Progress',
  'Estimate Sent To Customer',
  'Customer Approval Pending',
  'Repair Approved',
  'Repair In Progress',
  'Repair Completed',
  'Quality Check',
  'Ready For Delivery',
  'Delivery Scheduled',
  'Out For Delivery',
  'Delivered',
  'Booking Completed',
];

const EXCEPTION_STATES = [
  'Technician Rejected',
  'No Technician Available',
  'Booking Cancelled',
  'Customer Approval Rejected',
  'Repair Not Possible',
  'Collection Failed',
  'Delivery Failed',
  'Dispute Opened',
];

const SERVICE_CATEGORIES = [
  'Screen Replacement',
  'Battery Replacement',
  'Charging Port Repair',
  'Motherboard Repair',
  'Camera Repair',
  'Software Problems',
  'Water Damage',
  'Other',
];

const TIME_SLOTS = ['09:00-11:00', '11:00-13:00', '14:00-16:00', '16:00-18:00'];
const BRANDS = ['Apple', 'Samsung', 'OnePlus', 'Xiaomi', 'Google Pixel', 'Oppo', 'Vivo', 'Realme', 'Motorola', 'Nothing'];

const $ = (id) => document.getElementById(id);

const state = {
  token: localStorage.getItem('mrs_token') || '',
  user: null,
  activeView: 'overview',
  config: { commissionPercent: 10, defaultBookingFee: 99 },
  devices: [],
  bookings: [],
  openBookings: [],
  technicians: [],
  techProfile: null,
  users: [],
  complaints: [],
  notifications: [],
  unreadCount: 0,
  stats: null,
  theme: localStorage.getItem('mrs_theme') || 'light',
  selectedTechForBooking: '',
};

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

const fmtDate = (d) => {
  if (!d) return '—';
  try { return new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch { return '—'; }
};
const fmtDateTime = (d) => {
  if (!d) return '—';
  try { return new Date(d).toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  catch { return '—'; }
};
const fmtINR = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

let toastTimer;
function toast(msg, type = 'ok') {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.className = `${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
}

function applyTheme(theme) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  localStorage.setItem('mrs_theme', state.theme);
  const btn = $('themeToggleBtn');
  if (btn) btn.textContent = state.theme === 'dark' ? '☀️' : '🌙';
}

function openModal(title, html) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = html;
  $('modalBackdrop').classList.remove('hidden');
}

function closeModal() {
  $('modalBackdrop').classList.add('hidden');
  $('modalBody').innerHTML = '';
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}),
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `Request failed (${res.status})`);
  return body;
}
