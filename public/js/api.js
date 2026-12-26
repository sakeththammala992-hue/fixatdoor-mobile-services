// Mobile Repair Shop — Frontend API layer (public/js/api.js)
// Loaded FIRST (before app.js). Contains: shared state (token, current user,
// cached lists), the fetch-based api() client that attaches the JWT, HTML/date
// helpers, and the toast notification used to show server messages (incl. rule
// violations such as backward-status 400s and duplicate-IMEI 409s).

  const STATUSES = ['Received', 'Diagnosing', 'Repairing', 'Completed', 'Delivered'];
  const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
  const $ = (id) => document.getElementById(id);
  let token = localStorage.getItem('mrs_token') || '';
  let currentUser = null;
  let allDevices = [], allTickets = [], allUsers = [];
  let serverStats = null;
  let globalQuery = '';

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (d) => { try { return new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return ''; } };

  let toastTimer;
  function toast(msg, type = 'ok') {
    const t = $('toast');
    t.textContent = msg; t.className = type + ' show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 4200);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(options.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || ('Request failed (' + res.status + ')'));
    return body;
  }
