// FixAtDoor Mobile Services — Dark Glassmorphism Marketplace Frontend (public/js/app.js)
// Role-Based Portals: Customer | Independent Technician | Admin Master Control

const NAV_CONFIG = {
  customer: [
    { id: 'overview', icon: 'layout-dashboard', label: 'Overview' },
    { id: 'book', icon: 'plus-circle', label: 'Book a Repair' },
    { id: 'discover', icon: 'search', label: 'Find Technicians' },
    { id: 'devices', icon: 'smartphone', label: 'My Devices' },
    { id: 'bookings', icon: 'clipboard-list', label: 'My Bookings' },
    { id: 'track', icon: 'map-pin', label: 'Track Repair' },
    { id: 'payments', icon: 'credit-card', label: 'Payments' },
    { id: 'notifications', icon: 'bell', label: 'Notifications' },
    { id: 'profile', icon: 'user', label: 'Profile' },
  ],
  technician: [
    { id: 'overview', icon: 'layout-dashboard', label: 'Dashboard' },
    { id: 'requests', icon: 'inbox', label: 'Nearby Requests' },
    { id: 'assignments', icon: 'briefcase', label: 'My Jobs' },
    { id: 'collections', icon: 'package-check', label: 'Collections' },
    { id: 'workspace', icon: 'wrench', label: 'Workspace Repairs' },
    { id: 'deliveries', icon: 'truck', label: 'Deliveries' },
    { id: 'earnings', icon: 'wallet', label: 'Earnings' },
    { id: 'availability', icon: 'calendar-clock', label: 'Availability' },
    { id: 'reviews', icon: 'star', label: 'Reviews' },
    { id: 'profile', icon: 'user', label: 'Profile' },
  ],
  admin: [
    { id: 'overview', icon: 'layout-dashboard', label: 'Dashboard' },
    { id: 'customers', icon: 'users', label: 'Customer Management' },
    { id: 'technicians', icon: 'shield-check', label: 'Technician Verification' },
    { id: 'bookings', icon: 'clipboard-list', label: 'Booking Management' },
    { id: 'operations', icon: 'activity', label: 'Assignment Monitor' },
    { id: 'complaints', icon: 'alert-triangle', label: 'Complaints' },
    { id: 'settings', icon: 'sliders', label: 'Payments & Settings' },
    { id: 'notifications', icon: 'bell', label: 'Notifications' },
    { id: 'profile', icon: 'user', label: 'Profile' },
  ],
};

function renderIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

/* ---------- Shell, Auth Views & Clean URL Routing ---------- */
const AUTH_VIEW_IDS = ['landingView', 'loginView', 'customerRegisterView', 'technicianRegisterView', 'forgotPasswordView', 'appShell'];

function showOnlyView(id) {
  AUTH_VIEW_IDS.forEach((v) => {
    const el = $(v);
    if (el) el.classList.toggle('hidden', v !== id);
  });
}

function navigate(path, { replace = false } = {}) {
  if (window.location.pathname !== path) {
    if (replace) window.history.replaceState({}, '', path);
    else window.history.pushState({}, '', path);
  }
  handleRoute(path);
}

function handleRoute(pathname = window.location.pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/login') return showAuth('login', false);
  if (path === '/register/customer') return showAuth('register', false);
  if (path === '/register/technician') return showAuth('tech-register', false);
  if (path === '/forgot-password') return showAuth('forgot', false);
  if (state.user && (path === '/dashboard' || path.startsWith('/dashboard'))) {
    showAppShell();
    return;
  }
  return showLanding(false);
}

function showLanding(updateUrl = true) {
  if (updateUrl && window.location.pathname !== '/') window.history.pushState({}, '', '/');
  showOnlyView('landingView');
  loadPublicLandingData();
  renderIcons();
}

function showAuth(mode = 'login', updateUrl = true) {
  if (mode === 'register') {
    if (updateUrl) window.history.pushState({}, '', '/register/customer');
    showOnlyView('customerRegisterView');
    setAuthErr('crErr', '');
  } else if (mode === 'tech-register') {
    if (updateUrl) window.history.pushState({}, '', '/register/technician');
    showOnlyView('technicianRegisterView');
    $('techRegPanel').classList.remove('hidden');
    $('techRegSuccess').classList.add('hidden');
    setTechStep(1);
    setAuthErr('trErr', '');
  } else if (mode === 'forgot') {
    if (updateUrl) window.history.pushState({}, '', '/forgot-password');
    showOnlyView('forgotPasswordView');
  } else {
    if (updateUrl) window.history.pushState({}, '', '/login');
    showOnlyView('loginView');
    setAuthErr('loginErr', '');
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  renderIcons();
}

function setAuthErr(id, msg) {
  const el = $(id);
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function setBtnLoading(btn, loading, defaultText, loadingText) {
  if (!btn) return;
  btn.disabled = loading;
  btn.textContent = loading ? loadingText : defaultText;
}

function showAppShell() {
  showOnlyView('appShell');
  $('sidebarRole').textContent = state.user.role;
  $('sidebarUserName').textContent = state.user.name;
  $('sidebarUserEmail').textContent = state.user.email;
  renderSidebar();
}

function renderSidebar() {
  const items = NAV_CONFIG[state.user.role] || NAV_CONFIG.customer;
  $('sidebarNav').innerHTML = items
    .map(
      (it) =>
        `<button type="button" class="nav-item ${state.activeView === it.id ? 'active' : ''}" data-nav="${it.id}">
          <i data-lucide="${it.icon}"></i><span>${esc(it.label)}</span>
        </button>`
    )
    .join('');
  document.querySelectorAll('[data-nav]').forEach((b) =>
    b.addEventListener('click', () => goView(b.dataset.nav))
  );
  renderIcons();
}

function goView(id) {
  state.activeView = id;
  $('sidebar').classList.remove('open');
  $('sidebarOverlay').classList.remove('open');
  renderSidebar();
  renderActiveView();
}

function setSession(tok, user, remember = true) {
  state.token = tok;
  state.user = user;
  if (remember) {
    localStorage.setItem('mrs_token', tok);
    sessionStorage.removeItem('mrs_token');
  } else {
    sessionStorage.setItem('mrs_token', tok);
    localStorage.removeItem('mrs_token');
  }
}

function logout() {
  state.token = '';
  state.user = null;
  state.activeView = 'overview';
  localStorage.removeItem('mrs_token');
  sessionStorage.removeItem('mrs_token');
  showLanding(true);
  toast('Signed out');
}

async function loadPublicLandingData() {
  try {
    const [techRes, cfgRes] = await Promise.all([api('/api/technicians'), api('/api/marketplace/config')]);
    const list = (techRes.data.technicians || []).slice(0, 3);
    const box = $('publicTechPreview');
    if (box) {
      box.innerHTML = list.length
        ? list.map((p) => techCardHTML(p, false)).join('')
        : '<div class="empty-state" style="grid-column:1/-1">Verified independent technicians will appear here once approved.</div>';
    }
    const cfg = cfgRes.data.config;
    if (cfg && (cfg.supportEmail || cfg.supportPhone) && $('publicContactText')) {
      $('publicContactText').textContent = `${cfg.supportPhone || ''} ${cfg.supportEmail ? '· ' + cfg.supportEmail : ''}`.trim();
    }
    renderIcons();
  } catch {}
}

async function loadAllData() {
  adminAnalyticsCache = null;
  const role = state.user.role;
  const reqs = [
    api('/api/marketplace/config'),
    api('/api/bookings'),
    api('/api/bookings/stats/overview'),
    api('/api/notifications'),
  ];
  if (role === 'customer') reqs.push(api('/api/devices?limit=100'), api('/api/technicians'), api('/api/marketplace/complaints'));
  if (role === 'technician') reqs.push(api('/api/technicians/me'), api('/api/bookings?scope=open'));
  if (role === 'admin') reqs.push(api('/api/technicians/admin/all'), api('/api/auth/users'), api('/api/marketplace/complaints'));

  const res = await Promise.all(reqs);
  state.config = res[0].data.config || state.config;
  state.bookings = res[1].data.bookings || [];
  state.stats = res[2].data.stats || null;
  state.notifications = res[3].data.notifications || [];
  state.unreadCount = res[3].unreadCount || 0;

  if (role === 'customer') {
    state.devices = res[4].data.devices || [];
    state.technicians = res[5].data.technicians || [];
    state.complaints = res[6].data.complaints || [];
  } else if (role === 'technician') {
    state.techProfile = res[4].data.profile || null;
    state.openBookings = res[5].data.bookings || [];
  } else if (role === 'admin') {
    state.technicians = res[4].data.technicians || [];
    state.users = res[5].data.users || [];
    state.complaints = res[6].data.complaints || [];
  }
  const dot = $('notifDot');
  if (state.unreadCount > 0) {
    dot.textContent = state.unreadCount > 9 ? '9+' : state.unreadCount;
    dot.classList.remove('hidden');
  } else dot.classList.add('hidden');
}

function renderActiveView() {
  const nav = (NAV_CONFIG[state.user.role] || []).find((n) => n.id === state.activeView);
  $('pageTitle').textContent = nav ? nav.label : 'Overview';
  const r = state.user.role;

  if (state.activeView === 'notifications') { renderNotifications(); renderIcons(); return; }
  if (state.activeView === 'profile') { renderProfile(); renderIcons(); return; }

  if (r === 'customer') {
    if (state.activeView === 'discover') renderDiscoverTechnicians();
    else if (state.activeView === 'book') renderBookingWizard();
    else if (state.activeView === 'devices') renderCustomerDevices();
    else if (state.activeView === 'bookings') renderBookingsList('customer');
    else if (state.activeView === 'track') renderCustomerTrackingView();
    else if (state.activeView === 'payments') renderCustomerPayments();
    else renderCustomerOverview();
  } else if (r === 'technician') {
    if (state.activeView === 'requests') renderTechJobRequests();
    else if (state.activeView === 'assignments') renderBookingsList('technician');
    else if (state.activeView === 'collections') renderTechStageFilter('Collections & Pickup', ['Technician Accepted', 'Collection Scheduled', 'Technician On The Way', 'Device Collected']);
    else if (state.activeView === 'workspace') renderTechStageFilter('Workspace Repairs', ['Received At Technician Workspace', 'Diagnosis In Progress', 'Estimate Sent To Customer', 'Customer Approval Pending', 'Repair Approved', 'Repair In Progress', 'Repair Completed', 'Quality Check']);
    else if (state.activeView === 'deliveries') renderTechStageFilter('Deliveries', ['Ready For Delivery', 'Delivery Scheduled', 'Out For Delivery', 'Delivered', 'Booking Completed']);
    else if (state.activeView === 'availability') renderTechOnboarding();
    else if (state.activeView === 'earnings') renderTechEarnings();
    else if (state.activeView === 'reviews') renderTechReviews();
    else renderTechOverview();
  } else {
    if (state.activeView === 'operations') renderAdminOperations();
    else if (state.activeView === 'bookings') renderBookingsList('admin');
    else if (state.activeView === 'technicians') renderAdminTechnicians();
    else if (state.activeView === 'customers') renderAdminCustomers();
    else if (state.activeView === 'complaints') renderComplaintsView(true);
    else if (state.activeView === 'settings') renderAdminSettings();
    else renderAdminOverview();
  }
  renderIcons();
}

/* ---------- Shared Components ---------- */
function stageBadge(status) {
  let cls = 'Repairing';
  if (['Booking Completed', 'Delivered', 'Repair Completed', 'Quality Check', 'Repair Approved', 'Verified', 'Paid'].includes(status)) cls = 'active';
  else if (['Customer Approval Pending', 'Estimate Sent To Customer', 'Diagnosis In Progress', 'Pending'].includes(status)) cls = 'Pending';
  else if (EXCEPTION_STATES.includes(status) || ['Suspended', 'Rejected', 'Failed'].includes(status)) cls = 'danger';
  return `<span class="badge ${cls}">${esc(status)}</span>`;
}

function initials(name) {
  return String(name || 'T').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
}

function techCardHTML(p, allowBook = true) {
  const name = p.user?.name || 'Technician';
  const avatar = p.profilePhoto
    ? `<img src="${esc(p.profilePhoto)}" alt="${esc(name)}" />`
    : initials(name);
  return `<div class="tech-card">
    <div class="tech-card-head">
      <div class="tech-avatar">${avatar}</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(name)}</div>
        <div class="text-xs muted">${p.experienceYears || 0} yrs experience · ${esc(p.city || p.workspaceAddress?.city || 'Service Area')}</div>
      </div>
      <span class="badge active"><i data-lucide="shield-check"></i> Verified</span>
    </div>
    <div class="tech-specs">
      ${(p.specialties || []).slice(0, 3).map((s) => `<span class="spec-tag">${esc(s)}</span>`).join('')}
    </div>
    <div class="tech-meta-grid">
      <div><span class="muted">Rating</span><br><strong>${p.ratingAvg ? p.ratingAvg + ' / 5' : 'New'}</strong> (${p.ratingCount || 0})</div>
      <div><span class="muted">Starting Fee</span><br><strong>${fmtINR(p.serviceFee)}</strong></div>
      <div><span class="muted">Coverage</span><br><span>${esc((p.serviceAreas || []).slice(0, 2).join(', ') || p.city || '—')}</span></div>
      <div><span class="muted">Availability</span><br><span>${p.isAvailable !== false ? 'Available' : 'Busy'}</span></div>
    </div>
    <div style="display:flex;gap:8px;margin-top:auto">
      <button class="btn secondary small" style="flex:1" type="button" onclick="openTechPublicModal('${p._id}')">View Profile</button>
      ${allowBook ? `<button class="btn small" style="flex:1" type="button" onclick="goView('book')">Book Repair</button>` : `<button class="btn small" style="flex:1" type="button" onclick="showAuth('register')">Book Repair</button>`}
    </div>
  </div>`;
}

async function openTechPublicModal(profileId) {
  try {
    const res = await api(`/api/technicians/${profileId}`);
    const { technician: p, reviews } = res.data;
    openModal(
      `${p.user?.name || 'Technician'} — Verified Profile`,
      `<div class="tech-card-head" style="margin-bottom:14px">
        <div class="tech-avatar">${initials(p.user?.name)}</div>
        <div>
          <strong style="font-size:16px">${esc(p.user?.name)}</strong>
          <div class="text-xs muted">${p.experienceYears || 0} years experience · ${esc(p.city || '')} · Starting fee ${fmtINR(p.serviceFee)}</div>
        </div>
      </div>
      <p class="text-sm text-sec">${esc(p.bio || 'Independent certified mobile repair specialist.')}</p>
      <div class="grid-2 text-xs" style="margin:14px 0;padding:12px;background:var(--bg-secondary);border-radius:8px;border:1px solid var(--divider)">
        <div><span class="muted">Specialties:</span><br>${esc((p.specialties || []).join(', ') || 'General')}</div>
        <div><span class="muted">Supported Brands:</span><br>${esc((p.supportedBrands || []).join(', ') || 'All major brands')}</div>
        <div><span class="muted">Service Areas:</span><br>${esc((p.serviceAreas || []).join(', ') || p.city || '—')}</div>
        <div><span class="muted">Working Slots:</span><br>${esc((p.timeSlots || []).join(', '))}</div>
      </div>
      <h4 style="margin:14px 0 8px">Customer Reviews (${reviews.length})</h4>
      ${reviews.length ? reviews.map((r) => `<div class="card" style="padding:10px;margin-bottom:8px;background:var(--bg-secondary)">
        <div style="display:flex;justify-content:space-between"><strong>${esc(r.customer?.name || 'Customer')}</strong><span class="text-xs">${r.rating} / 5</span></div>
        <p class="text-xs text-sec" style="margin:4px 0 0">${esc(r.comment || '')}</p>
      </div>`).join('') : '<div class="muted text-xs">No reviews yet.</div>'}`
    );
  } catch (err) { toast(err.message, 'err'); }
}

function formatCountdown(deadline) {
  if (!deadline) return '';
  const diffMs = new Date(deadline).getTime() - Date.now();
  if (diffMs <= 0) return '2h window elapsed (auto-assigning)';
  const mins = Math.floor(diffMs / 60000);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return hrs > 0 ? `${hrs}h ${remMins}m left to accept` : `${remMins}m left to accept`;
}

function trackingTimelineCardHTML(b) {
  const curIdx = BOOKING_STAGES.indexOf(b.status);
  const pct = curIdx >= 0 ? Math.round(((curIdx + 1) / BOOKING_STAGES.length) * 100) : 0;
  const milestones = [
    { label: 'Requested', match: ['REQUESTED', 'Booking Requested', 'Technician Assigned', 'Technician Accepted'] },
    { label: 'Collected', match: ['Collection Scheduled', 'Technician On The Way', 'Device Collected'] },
    { label: 'At Workspace', match: ['Received At Technician Workspace', 'Diagnosis In Progress', 'Estimate Sent To Customer', 'Customer Approval Pending', 'Repair Approved'] },
    { label: 'Repairing', match: ['Repair In Progress', 'Repair Completed', 'Quality Check'] },
    { label: 'Out for Delivery', match: ['Ready For Delivery', 'Delivery Scheduled', 'Out For Delivery'] },
    { label: 'Delivered', match: ['Delivered', 'Booking Completed'] },
  ];
  let activeMilestone = 0;
  milestones.forEach((m, i) => { if (m.match.includes(b.status)) activeMilestone = i; });
  const isWaiting = b.assignmentStatus === 'WAITING_FOR_TECHNICIAN';

  return `<div class="track-hero">
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;align-items:start">
      <div>
        <span class="mono text-xs muted">${esc(b.bookingNumber)}</span>
        <h3 style="margin:4px 0 2px">${esc(b.device?.brand || '')} ${esc(b.device?.model || '')} — ${esc(b.serviceCategory)}</h3>
        <div class="text-xs text-sec">
          Technician: <b>${b.technician ? esc(b.technician.name) : 'Notifying nearby technicians'}</b>
          · Slot: ${esc(b.appointmentDate)} (${esc(b.timeSlot)})
        </div>
        ${isWaiting && b.autoAssignDeadline ? `<div style="margin-top:6px"><span class="countdown-pill"><i data-lucide="clock"></i> ${esc(formatCountdown(b.autoAssignDeadline))}</span></div>` : ''}
      </div>
      <div style="text-align:right">
        ${stageBadge(b.status)}
        <div class="text-xs muted" style="margin-top:4px">${esc(b.assignmentStatus || '')} · ${pct}%</div>
      </div>
    </div>

    <div class="track-milestone-bar">
      ${milestones.map((m, i) => {
        const cls = i < activeMilestone ? 'done' : i === activeMilestone ? 'current' : '';
        return `<div class="milestone ${cls}"><div class="milestone-title">${m.label}</div><div class="milestone-sub">${i < activeMilestone ? 'Completed' : i === activeMilestone ? 'In progress' : 'Pending'}</div></div>`;
      }).join('')}
    </div>

    <div class="chart-track" style="margin:12px 0"><div class="chart-fill" style="width:${pct}%"></div></div>

    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-top:14px">
      <div class="otp-strip">
        <i data-lucide="shield-check"></i>
        <span>Collection OTP: <span class="mono otp-code">${esc(b.collectionDetails?.otp || '—')}</span></span>
        <span style="opacity:0.35">|</span>
        <span>Delivery OTP: <span class="mono otp-code">${esc(b.deliveryDetails?.otp || '—')}</span></span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${b.estimate?.status === 'Pending' ? `<button class="btn small" type="button" onclick="openBookingModal('${b._id}')">Review Estimate (${fmtINR(b.estimate.totalAmount)})</button>` : ''}
        <button class="btn ${b.estimate?.status === 'Pending' ? 'secondary' : ''} small" type="button" onclick="openBookingModal('${b._id}')"><i data-lucide="message-square"></i> Live Timeline &amp; Chat</button>
      </div>
    </div>
  </div>`;
}

/* ==================== CUSTOMER PORTAL ==================== */
function renderCustomerOverview() {
  const s = state.stats || {};
  const active = state.bookings.find((b) => !['Booking Completed', 'Booking Cancelled'].includes(b.status));
  const upcoming = state.bookings.find((b) => ['Booking Requested', 'Technician Assigned', 'Technician Accepted', 'Collection Scheduled'].includes(b.status));
  const inWorkspace = state.bookings.find((b) => ['Received At Technician Workspace', 'Diagnosis In Progress', 'Repair In Progress', 'Quality Check'].includes(b.status));
  const totalPaid = state.bookings.reduce((sum, b) => sum + (b.payment?.status === 'Paid' ? Number(b.payment.finalAmount || 0) : 0), 0);

  $('appContent').innerHTML = `
    <div class="card glass" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px">
      <div>
        <h2 style="margin:0 0 4px;font-size:20px">Welcome back, ${esc(state.user.name)}</h2>
        <p class="text-sm text-sec" style="margin:0">Track your doorstep collections, approve repair estimates, and manage your devices.</p>
      </div>
      <div style="display:flex;gap:10px">
        <button class="btn" type="button" onclick="goView('book')"><i data-lucide="plus"></i> Book a Repair</button>
        <button class="btn secondary" type="button" onclick="goView('discover')">Find Technicians</button>
      </div>
    </div>

    ${active ? trackingTimelineCardHTML(active) : `<div class="card empty-state">No active repair right now. Book a verified technician whenever you need service.</div>`}

    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">Active Repairs <i data-lucide="activity"></i></div><div class="kpi-val">${s.activeBookings ?? 0}</div></div>
      <div class="kpi-card"><div class="kpi-label">Upcoming Collection <i data-lucide="calendar"></i></div><div class="kpi-val" style="font-size:17px">${upcoming ? esc(upcoming.appointmentDate) : 'None'}</div><div class="kpi-sub">${upcoming ? esc(upcoming.timeSlot) : 'No pickup scheduled'}</div></div>
      <div class="kpi-card"><div class="kpi-label">In Tech Workspace <i data-lucide="wrench"></i></div><div class="kpi-val" style="font-size:17px">${inWorkspace ? esc(inWorkspace.device?.model || '1 Device') : 'None'}</div><div class="kpi-sub">${inWorkspace ? esc(inWorkspace.status) : '0 devices at workspace'}</div></div>
      <div class="kpi-card"><div class="kpi-label">Total Paid <i data-lucide="credit-card"></i></div><div class="kpi-val">${fmtINR(totalPaid)}</div><div class="kpi-sub">${s.completedBookings ?? 0} completed repairs</div></div>
    </div>

    <div class="card"><h3>Recent Bookings</h3>${bookingsTableHTML(state.bookings.slice(0, 5), 'customer')}</div>`;
}

function renderCustomerTrackingView() {
  $('appContent').innerHTML = state.bookings.length
    ? state.bookings.map((b) => trackingTimelineCardHTML(b)).join('')
    : '<div class="card empty-state">You have no bookings to track yet.</div>';
}

function renderDiscoverTechnicians() {
  $('appContent').innerHTML = `
    <div class="card">
      <div class="toolbar">
        <h3 style="margin:0;margin-right:auto">Verified Technicians (${state.technicians.length})</h3>
        <input id="fCity" placeholder="Filter city or area..." />
        <select id="fBrand"><option value="">All Brands</option>${BRANDS.map((b) => `<option>${b}</option>`).join('')}</select>
        <select id="fSpec"><option value="">All Specialties</option>${SERVICE_CATEGORIES.map((c) => `<option>${c}</option>`).join('')}</select>
        <button class="btn small" type="button" id="applyTechFilterBtn">Filter</button>
      </div>
      <div id="techDiscoveryGrid" class="grid-3">
        ${state.technicians.length ? state.technicians.map((p) => techCardHTML(p, true)).join('') : '<div class="empty-state" style="grid-column:1/-1">No verified technicians available right now.</div>'}
      </div>
    </div>`;
  $('applyTechFilterBtn').addEventListener('click', async () => {
    const qs = new URLSearchParams();
    if ($('fCity').value.trim()) qs.set('city', $('fCity').value.trim());
    if ($('fBrand').value) qs.set('brand', $('fBrand').value);
    if ($('fSpec').value) qs.set('specialty', $('fSpec').value);
    const res = await api('/api/technicians?' + qs.toString());
    const list = res.data.technicians || [];
    $('techDiscoveryGrid').innerHTML = list.length ? list.map((p) => techCardHTML(p, true)).join('') : '<div class="empty-state" style="grid-column:1/-1">No matching technicians found.</div>';
    renderIcons();
  });
}

function renderCustomerDevices() {
  $('appContent').innerHTML = `<div class="grid-2">
    <div class="card"><h3>Register Mobile Device</h3>
      <form id="devForm">
        <div class="form-grid">
          <div><label>Brand *</label><input name="brand" required placeholder="Apple, Samsung..." /></div>
          <div><label>Model *</label><input name="model" required placeholder="iPhone 15" /></div>
          <div><label>IMEI (15 digits) *</label><input name="imei" required maxlength="15" inputmode="numeric" class="mono" /></div>
          <div><label>Color</label><input name="color" placeholder="Midnight Black" /></div>
          <div class="full"><label>Contact Phone *</label><input name="phoneNumber" required value="${esc(state.user.phone || '')}" /></div>
          <div class="full"><label>Device Condition / Issue *</label><textarea name="problem" rows="2" required></textarea></div>
        </div>
        <button class="btn block" type="submit" style="margin-top:14px">Register Device</button>
      </form>
    </div>
    <div class="card"><h3>My Devices (${state.devices.length})</h3>
      ${state.devices.length ? state.devices.map((d) => `<div class="card" style="padding:14px;margin-bottom:10px;background:var(--bg-secondary)">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div><strong>${esc(d.brand)} ${esc(d.model)}</strong> <span class="text-xs muted">(${esc(d.color || '—')})</span><div class="mono text-xs muted">IMEI: ${esc(d.imei)}</div></div>
          <span class="badge">${esc(d.warrantyStatus || 'Registered')}</span>
        </div>
      </div>`).join('') : '<div class="empty-state">No devices registered yet.</div>'}
    </div>
  </div>`;
  $('devForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/devices', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) });
      toast('Device registered');
      await loadAllData();
      renderCustomerDevices(); renderIcons();
    } catch (err) { toast(err.message, 'err'); }
  });
}

function renderBookingWizard() {
  if (!state.devices.length) {
    $('appContent').innerHTML = `<div class="card empty-state">Register a mobile device before booking a repair.<br><br><button class="btn" type="button" onclick="goView('devices')">Register Device</button></div>`;
    return;
  }
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const defaultLat = 17.385;
  const defaultLng = 78.4867;

  $('appContent').innerHTML = `<div class="card" style="max-width:860px">
    <h3>Book Doorstep Repair</h3>
    <p class="text-xs text-sec" style="margin:-6px 0 14px">Submit your repair request and pin your location. Nearby verified technicians are notified immediately; if none accept within 2 hours, the system automatically assigns the best eligible technician.</p>
    <form id="bookingForm">
      <div class="form-grid">
        <div class="full"><label>1. Select Mobile Device *</label><select name="device" required>${state.devices.map((d) => `<option value="${d._id}">${esc(d.brand)} ${esc(d.model)} (IMEI: ${esc(d.imei)})</option>`).join('')}</select></div>
        <div><label>2. Repair Category *</label><select name="serviceCategory">${SERVICE_CATEGORIES.map((c) => `<option>${c}</option>`).join('')}</select></div>
        <div><label>Device Condition</label><input name="deviceCondition" placeholder="Minor scratches, powers on" /></div>
        <div class="full"><label>3. Problem Description *</label><textarea name="problemDescription" rows="2" required placeholder="Describe the issue clearly..."></textarea></div>

        <div><label>4. Contact Name *</label><input name="contactName" required value="${esc(state.user.name)}" /></div>
        <div><label>Phone Number *</label><input name="phoneNumber" required value="${esc(state.user.phone || '')}" /></div>
        <div class="full"><label>Service Address *</label><input name="addressLine" required value="${esc(state.user.address || '')}" placeholder="House/Flat, Street, Area" /></div>
        <div><label>City *</label><input name="city" required placeholder="Hyderabad" /></div>
        <div><label>Landmark / PIN Code</label><input name="landmark" placeholder="Near Metro / 500081" /></div>

        <div class="full">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:10px">
            <label style="margin:0">5. Select Exact Location on Map *</label>
            <button type="button" class="btn secondary small" id="useMyLocBtn"><i data-lucide="crosshair"></i> Use My Current Location</button>
          </div>
          <div id="bookingMap" class="map-picker-box"></div>
          <div class="form-grid" style="margin-top:8px">
            <div><label>Latitude *</label><input id="bkLat" name="lat" type="number" step="any" required value="${defaultLat}" class="mono" /></div>
            <div><label>Longitude *</label><input id="bkLng" name="lng" type="number" step="any" required value="${defaultLng}" class="mono" /></div>
          </div>
          <p class="field-hint">Click anywhere on the map or drag the pin to set your exact pickup &amp; delivery coordinates.</p>
        </div>

        <div><label>6. Collection Date *</label><input name="appointmentDate" type="date" required value="${tomorrow}" /></div>
        <div><label>Time Slot *</label><select name="timeSlot">${TIME_SLOTS.map((s) => `<option>${s}</option>`).join('')}</select></div>
      </div>
      <button class="btn lg block" id="bkSubmitBtn" type="submit" style="margin-top:18px">7. Confirm &amp; Notify Nearby Technicians</button>
    </form>
  </div>`;

  // Initialize Leaflet interactive map picker
  if (window.L && $('bookingMap')) {
    const map = window.L.map('bookingMap').setView([defaultLat, defaultLng], 12);
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);
    const marker = window.L.marker([defaultLat, defaultLng], { draggable: true }).addTo(map);

    const setCoords = (lat, lng, recenter = false) => {
      $('bkLat').value = Number(lat).toFixed(6);
      $('bkLng').value = Number(lng).toFixed(6);
      marker.setLatLng([lat, lng]);
      if (recenter) map.setView([lat, lng], 15);
    };

    map.on('click', (e) => setCoords(e.latlng.lat, e.latlng.lng));
    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      setCoords(pos.lat, pos.lng);
    });
    setTimeout(() => map.invalidateSize(), 150);

    $('useMyLocBtn').addEventListener('click', () => {
      if (!navigator.geolocation) return toast('Geolocation not supported in this browser', 'err');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setCoords(pos.coords.latitude, pos.coords.longitude, true);
          toast('Current location selected on map');
        },
        () => toast('Could not access GPS location — click on the map instead', 'err')
      );
    });
  }

  $('bookingForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const payload = {
      device: f.get('device'),
      serviceCategory: f.get('serviceCategory'),
      problemDescription: f.get('problemDescription'),
      deviceCondition: f.get('deviceCondition'),
      serviceAddress: {
        contactName: f.get('contactName'),
        phoneNumber: f.get('phoneNumber'),
        addressLine: f.get('addressLine'),
        city: f.get('city'),
        landmark: f.get('landmark'),
        lat: Number(f.get('lat')),
        lng: Number(f.get('lng')),
      },
      appointmentDate: f.get('appointmentDate'),
      timeSlot: f.get('timeSlot'),
    };
    const btn = $('bkSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Submitting request...';
    try {
      const res = await api('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });
      toast(res.message || 'Your repair request has been submitted.');
      await loadAllData();
      goView('track');
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = '7. Confirm & Notify Nearby Technicians';
    }
  });
}

function renderCustomerPayments() {
  $('appContent').innerHTML = `<div class="card"><h3>Payments &amp; Invoices</h3>
    ${state.bookings.length ? `<div class="table-wrap"><table><thead><tr><th>Booking</th><th>Device</th><th>Estimate</th><th>Final Amount</th><th>Status</th><th>Method</th></tr></thead><tbody>
      ${state.bookings.map((b) => `<tr>
        <td class="mono"><b>${esc(b.bookingNumber)}</b><br><span class="text-xs muted">${fmtDate(b.createdAt)}</span></td>
        <td>${esc(b.device?.brand || '')} ${esc(b.device?.model || '')}</td>
        <td>${fmtINR(b.estimate?.totalAmount || 0)} (${esc(b.estimate?.status || 'None')})</td>
        <td><b>${fmtINR(b.payment?.finalAmount || 0)}</b></td>
        <td>${stageBadge(b.payment?.status || 'Pending')}</td>
        <td>${esc(b.payment?.method || 'Unpaid')}</td>
      </tr>`).join('')}
    </tbody></table></div>` : '<div class="empty-state">No payment history yet.</div>'}
  </div>`;
}

/* ==================== BOOKINGS TABLE & MODAL ==================== */
function bookingsTableHTML(list, role) {
  if (!list.length) return '<div class="empty-state">No bookings found.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Booking</th><th>Customer / Device</th><th>Technician</th><th>Slot</th><th>Status</th><th>Amount</th><th></th></tr></thead><tbody>
    ${list.map((b) => `<tr>
      <td class="mono"><b>${esc(b.bookingNumber)}</b><br><span class="text-xs muted">${fmtDate(b.createdAt)}</span></td>
      <td><b>${esc(b.serviceAddress?.contactName || b.customer?.name || '')}</b><br><span class="text-xs text-sec">${esc(b.device?.brand || '')} ${esc(b.device?.model || '')}</span></td>
      <td>${b.technician ? esc(b.technician.name) : '<span class="badge danger">Unassigned</span>'}</td>
      <td class="text-xs">${esc(b.appointmentDate)}<br><span class="muted">${esc(b.timeSlot)}</span></td>
      <td>${stageBadge(b.status)}</td>
      <td class="text-xs"><b>${fmtINR(b.payment?.finalAmount || b.estimate?.totalAmount || 0)}</b><br>${stageBadge(b.payment?.status || 'Pending')}</td>
      <td><button class="btn secondary small" type="button" onclick="openBookingModal('${b._id}')">${role === 'customer' ? 'Track' : 'Manage'}</button></td>
    </tr>`).join('')}
  </tbody></table></div>`;
}

function renderBookingsList(role) {
  $('appContent').innerHTML = `<div class="card">
    <div class="toolbar"><h3 style="margin:0;margin-right:auto">${role === 'admin' ? 'All Marketplace Bookings' : role === 'technician' ? 'My Assignments' : 'My Bookings'} (${state.bookings.length})</h3></div>
    ${bookingsTableHTML(state.bookings, role)}
  </div>`;
}

async function openBookingModal(id) {
  try {
    const res = await api(`/api/bookings/${id}`);
    const b = res.data.booking;
    const role = state.user.role;
    const curIdx = BOOKING_STAGES.indexOf(b.status);
    const pct = curIdx >= 0 ? Math.round(((curIdx + 1) / BOOKING_STAGES.length) * 100) : 0;
    const msgRes = await api(`/api/bookings/${id}/messages`);
    const messages = msgRes.data.messages || [];

    openModal(
      `${b.bookingNumber} — ${b.status}`,
      `<div style="margin-bottom:14px">
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px"><span>Stage ${curIdx >= 0 ? curIdx + 1 : '!'}/${BOOKING_STAGES.length}: <b>${esc(b.status)}</b></span><span>${pct}%</span></div>
        <div class="chart-track"><div class="chart-fill" style="width:${pct}%"></div></div>
      </div>

      <div class="grid-2 text-sm" style="margin-bottom:12px">
        <div class="card" style="padding:12px;margin:0;background:var(--bg-secondary)">
          <b>Device:</b> ${esc(b.device?.brand || '')} ${esc(b.device?.model || '')}<br>
          <span class="mono text-xs muted">IMEI: ${esc(b.device?.imei || '')}</span><br>
          <b>Issue:</b> ${esc(b.problemDescription)}
        </div>
        <div class="card" style="padding:12px;margin:0;background:var(--bg-secondary)">
          <b>Technician:</b> ${b.technician ? esc(b.technician.name) : 'Pending assignment'}<br>
          <b>Address:</b> ${esc(b.serviceAddress?.addressLine || '')}, ${esc(b.serviceAddress?.city || '')}<br>
          <b>Slot:</b> ${esc(b.appointmentDate)} · ${esc(b.timeSlot)}
        </div>
      </div>

      ${(role === 'customer' || role === 'admin') ? `<div class="card" style="padding:12px;background:var(--glass-bg)">
        <span class="text-xs muted">Security Handover OTPs:</span><br>
        Collection OTP: <span class="mono" style="font-size:15px;font-weight:700">${esc(b.collectionDetails?.otp || '—')}</span> &nbsp;|&nbsp;
        Delivery OTP: <span class="mono" style="font-size:15px;font-weight:700">${esc(b.deliveryDetails?.otp || '—')}</span>
      </div>` : ''}

      ${b.estimate && b.estimate.status !== 'None' ? `<div class="card" style="padding:12px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <b>Estimate: ${fmtINR(b.estimate.totalAmount)}</b>
          ${stageBadge(b.estimate.status)}
        </div>
        <div class="text-xs muted" style="margin-top:4px">Service Fee: ${fmtINR(b.estimate.serviceFee)} · Parts: ${fmtINR(b.estimate.partsCost)} · Labor: ${fmtINR(b.estimate.laborCost)}</div>
        ${role === 'customer' && b.estimate.status === 'Pending' ? `<div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn success small" type="button" onclick="respondEstimate('${b._id}','approve')">Approve Estimate</button>
          <button class="btn danger small" type="button" onclick="respondEstimate('${b._id}','reject')">Reject</button>
        </div>` : ''}
      </div>` : ''}

      ${(b.invoice || b.payment?.invoiceNumber) ? `<div class="card" style="padding:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <div>
            <b>Final Invoice ${esc(b.payment?.invoiceNumber || '')}</b>
            <div class="text-xs muted">Total Payable: ${fmtINR(b.payment?.finalAmount || 0)} · Payment: ${esc(b.payment?.status || 'Pending')}</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn secondary small" type="button" onclick="viewBookingInvoice('${b._id}')">View / Print Invoice</button>
            ${role === 'customer' && b.payment?.status !== 'Paid' ? `<button class="btn small" type="button" onclick="payBookingInvoice('${b._id}')">Pay Now (${fmtINR(b.payment?.finalAmount || 0)})</button>` : ''}
          </div>
        </div>
      </div>` : ''}

      ${role === 'customer' && ['Delivered', 'Booking Completed'].includes(b.status) ? `<div class="card" style="padding:12px">
        <b>Rate Technician</b>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
          <select id="revRating" style="max-width:90px"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select>
          <input id="revComment" placeholder="Share feedback..." style="flex:1" />
          <button class="btn small" type="button" onclick="submitReview('${b._id}')">Submit</button>
        </div>
      </div>` : ''}

      ${(role === 'technician' || role === 'admin') ? renderStaffActionsHTML(b, role) : ''}

      <div class="card" style="padding:12px">
        <b>Messages</b>
        <div style="max-height:150px;overflow-y:auto;margin:8px 0;padding:8px;background:var(--bg-secondary);border-radius:8px;border:1px solid var(--divider)">
          ${messages.length ? messages.map((m) => `<div class="text-xs" style="margin-bottom:6px"><b>${esc(m.sender?.name || m.senderRole)}:</b> ${esc(m.text)} <span class="muted">(${fmtDateTime(m.createdAt)})</span></div>`).join('') : '<div class="muted text-xs">No messages yet.</div>'}
        </div>
        <div style="display:flex;gap:8px">
          <input id="bkMsgText" placeholder="Write a message..." style="flex:1" />
          <button class="btn secondary small" type="button" onclick="sendBookingMsg('${b._id}')">Send</button>
        </div>
      </div>

      <div class="card" style="padding:12px;margin-bottom:0">
        <b>Status Audit Trail</b>
        <div class="vertical-timeline">
          ${(b.statusHistory || []).slice().reverse().map((h, i) => `<div class="vt-item ${i === 0 ? 'latest' : ''}"><span class="vt-dot"></span><div class="text-xs"><b>${esc(h.newStatus)}</b> <span class="muted">· ${fmtDateTime(h.updatedAt)}</span><div class="muted">${esc(h.notes || '')}</div></div></div>`).join('')}
        </div>
      </div>`
    );
    renderIcons();
  } catch (err) { toast(err.message, 'err'); }
}

function renderStaffActionsHTML(b, role) {
  const curIdx = BOOKING_STAGES.indexOf(b.status);
  const nextStages = BOOKING_STAGES.filter((_, i) => i > curIdx);
  return `<div class="card" style="padding:12px">
    <b>Update Progress &amp; Verification</b>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      <select id="bkNextStatus" style="max-width:250px">${nextStages.map((s) => `<option>${s}</option>`).join('')}</select>
      <input id="bkStatusNotes" placeholder="Notes..." style="flex:1;min-width:140px" />
      <button class="btn small" type="button" onclick="updateBookingStage('${b._id}')">Advance</button>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      <input id="colOtpInput" placeholder="Collection OTP" style="max-width:130px" class="mono" />
      <button class="btn secondary small" type="button" onclick="verifyOtp('${b._id}','collection')">Verify Pickup</button>
      <input id="delOtpInput" placeholder="Delivery OTP" style="max-width:130px" class="mono" />
      <button class="btn secondary small" type="button" onclick="verifyOtp('${b._id}','delivery')">Verify Delivery</button>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      <input id="estFee" type="number" placeholder="Service" style="width:95px" value="${b.estimate?.serviceFee || 199}" />
      <input id="estParts" type="number" placeholder="Parts" style="width:95px" value="${b.estimate?.partsCost || 0}" />
      <input id="estLabor" type="number" placeholder="Labor" style="width:95px" value="${b.estimate?.laborCost || 0}" />
      <button class="btn secondary small" type="button" onclick="sendEstimate('${b._id}')">Send Estimate</button>
      ${b.estimate?.status === 'Approved' ? `<button class="btn secondary small" type="button" onclick="openRepairLogModal('${b._id}')">Log Repair Work &amp; QC</button>` : ''}
      ${b.estimate?.status === 'Approved' && b.payment?.status !== 'Paid' ? `<button class="btn small" type="button" onclick="openInvoiceGeneratorModal('${b._id}')">Generate Final Invoice</button>` : ''}
      ${b.payment?.status === 'Paid' ? `<button class="btn secondary small" type="button" onclick="refreshDeliveryOTP('${b._id}')">Generate Delivery OTP</button>` : ''}
    </div>
    ${role === 'admin' ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;padding-top:10px;border-top:1px solid var(--divider)">
      <button class="btn secondary small" type="button" onclick="autoAssignBooking('${b._id}')">Auto-Assign Tech</button>
      <select id="admPayStatus" style="width:120px">${['Pending', 'Partial', 'Paid', 'Refunded'].map((s) => `<option ${s === b.payment?.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select id="admPayMethod" style="width:120px">${['Unpaid', 'Cash', 'UPI', 'Card', 'Bank Transfer'].map((m) => `<option ${m === b.payment?.method ? 'selected' : ''}>${m}</option>`).join('')}</select>
      <button class="btn success small" type="button" onclick="savePaymentAdmin('${b._id}')">Save Payment</button>
    </div>` : ''}
  </div>`;
}

async function updateBookingStage(id) {
  try { await api(`/api/bookings/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: $('bkNextStatus').value, notes: $('bkStatusNotes').value }) }); toast('Status updated'); await loadAllData(); openBookingModal(id); }
  catch (err) { toast(err.message, 'err'); }
}
async function verifyOtp(id, kind) {
  try { await api(`/api/bookings/${id}/verify-${kind}`, { method: 'POST', body: JSON.stringify({ otp: (kind === 'collection' ? $('colOtpInput').value : $('delOtpInput').value).trim() }) }); toast(`${kind} verified`); await loadAllData(); openBookingModal(id); }
  catch (err) { toast(err.message, 'err'); }
}
async function sendEstimate(id) {
  try { await api(`/api/bookings/${id}/estimate`, { method: 'POST', body: JSON.stringify({ serviceFee: Number($('estFee').value), partsCost: Number($('estParts').value), laborCost: Number($('estLabor').value) }) }); toast('Estimate sent'); await loadAllData(); openBookingModal(id); }
  catch (err) { toast(err.message, 'err'); }
}
async function respondEstimate(id, decision) {
  try { await api(`/api/bookings/${id}/estimate/respond`, { method: 'POST', body: JSON.stringify({ decision }) }); toast(`Estimate ${decision}d`); await loadAllData(); openBookingModal(id); }
  catch (err) { toast(err.message, 'err'); }
}
async function submitReview(id) {
  try { await api('/api/marketplace/reviews', { method: 'POST', body: JSON.stringify({ bookingId: id, rating: Number($('revRating').value), comment: $('revComment').value }) }); toast('Review submitted'); closeModal(); }
  catch (err) { toast(err.message, 'err'); }
}
async function sendBookingMsg(id) {
  const text = $('bkMsgText').value.trim();
  if (!text) return;
  try { await api(`/api/bookings/${id}/messages`, { method: 'POST', body: JSON.stringify({ text }) }); openBookingModal(id); }
  catch (err) { toast(err.message, 'err'); }
}
async function autoAssignBooking(id) {
  try { await api(`/api/bookings/${id}/assign`, { method: 'POST', body: JSON.stringify({ autoMatch: true }) }); toast('Technician assigned'); await loadAllData(); openBookingModal(id); }
  catch (err) { toast(err.message, 'err'); }
}
async function savePaymentAdmin(id) {
  try { await api(`/api/bookings/${id}/payment`, { method: 'POST', body: JSON.stringify({ status: $('admPayStatus').value, method: $('admPayMethod').value }) }); toast('Payment updated'); await loadAllData(); openBookingModal(id); }
  catch (err) { toast(err.message, 'err'); }
}

/* ==================== TECHNICIAN PORTAL ==================== */
function openRequestsCardsHTML(openList) {
  if (!openList.length) {
    return '<div class="empty-state">No available repair requests in your service area right now.</div>';
  }
  return openList
    .map(
      (b) => `<div class="card" style="background:var(--bg-secondary);padding:14px">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px;align-items:center">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <b class="mono">${esc(b.bookingNumber)}</b>
              <span>${esc(b.device?.brand || '')} ${esc(b.device?.model || '')}</span>
              <span class="spec-tag">${esc(b.serviceCategory)}</span>
              ${stageBadge(b.status)}
              ${b.distanceKm !== null && b.distanceKm !== undefined ? `<span class="badge active">~${b.distanceKm} km away</span>` : ''}
            </div>
            <div class="text-xs muted" style="margin-top:4px">
              Location: ${esc(b.serviceAddress?.area || b.serviceAddress?.city || 'Nearby')}
              · Date: ${esc(b.appointmentDate)} (${esc(b.timeSlot)})
              · Est. Fee: <b>${fmtINR(b.estimatedServiceFee || 199)}</b>
            </div>
            <div class="text-sm text-sec" style="margin-top:6px">${esc(b.problemDescription)}</div>
            ${b.autoAssignDeadline ? `<div style="margin-top:6px"><span class="countdown-pill"><i data-lucide="clock"></i> ${esc(formatCountdown(b.autoAssignDeadline))}</span></div>` : ''}
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn success small" type="button" data-accept-id="${b._id}" onclick="acceptJob('${b._id}', this)">Accept Booking</button>
            <button class="btn danger small" type="button" onclick="rejectJob('${b._id}')">Reject</button>
          </div>
        </div>
      </div>`
    )
    .join('');
}

function renderTechOverview() {
  const s = state.stats || {};
  const p = state.techProfile || {};
  const openList = state.openBookings || [];
  const unack = state.bookings.filter((b) => b.assignmentStatus === 'AUTO_ASSIGNED' && !b.assignmentAcknowledged);
  $('appContent').innerHTML = `
    ${p.verificationStatus !== 'Verified' ? `<div class="card" style="border-color:var(--status-warning-border);background:var(--status-warning-bg)"><b>Verification Status: ${esc(p.verificationStatus || 'Pending')}</b> — Complete your workspace &amp; availability profile for admin approval before receiving requests.</div>` : ''}
    ${unack.length ? `<div class="card" style="border-color:var(--status-warning-border);background:var(--status-warning-bg)">
      <b>${unack.length} Auto-Assigned Job(s) Awaiting Acknowledgment</b>
      ${unack.map((b) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:8px;flex-wrap:wrap">
        <span class="text-sm"><b class="mono">${esc(b.bookingNumber)}</b> — ${esc(b.device?.brand || '')} ${esc(b.device?.model || '')} (${esc(b.appointmentDate)} ${esc(b.timeSlot)})</span>
        <button class="btn small" type="button" onclick="acknowledgeJob('${b._id}')">Acknowledge Assignment</button>
      </div>`).join('')}
    </div>` : ''}
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">Available Requests <i data-lucide="inbox"></i></div><div class="kpi-val">${openList.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">My Assigned Bookings <i data-lucide="briefcase"></i></div><div class="kpi-val">${s.activeBookings ?? 0}</div></div>
      <div class="kpi-card"><div class="kpi-label">Workspace Repairs <i data-lucide="wrench"></i></div><div class="kpi-val">${s.atWorkspace ?? 0}</div></div>
      <div class="kpi-card"><div class="kpi-label">Total Earnings <i data-lucide="wallet"></i></div><div class="kpi-val">${fmtINR(s.totalEarnings)}</div><div class="kpi-sub">Pending: ${fmtINR(s.pendingSettlements)}</div></div>
    </div>

    <div class="card">
      <div class="toolbar">
        <h3 style="margin:0;margin-right:auto">Available Requests (${openList.length})</h3>
        <button class="btn secondary small" type="button" onclick="refreshTechData()"><i data-lucide="refresh-cw"></i> Check New Requests</button>
      </div>
      <p class="text-xs muted" style="margin:-6px 0 12px">New customer repair requests eligible for your service area. Accept a request to unlock full pickup details.</p>
      ${openRequestsCardsHTML(openList)}
    </div>

    <div class="card">
      <h3>My Assigned Bookings (${state.bookings.length})</h3>
      ${bookingsTableHTML(state.bookings, 'technician')}
    </div>`;
}

function renderTechStageFilter(title, stages) {
  const list = state.bookings.filter((b) => stages.includes(b.status));
  $('appContent').innerHTML = `<div class="card"><h3>${esc(title)} (${list.length})</h3>${bookingsTableHTML(list, 'technician')}</div>`;
}

function renderTechJobRequests() {
  const openList = state.openBookings || [];
  const autoAssigned = state.bookings.filter((b) => b.assignmentStatus === 'AUTO_ASSIGNED' && !b.assignmentAcknowledged);
  $('appContent').innerHTML = `
    ${autoAssigned.length ? `<div class="card" style="border-color:var(--status-warning-border)">
      <h3>Auto-Assigned Jobs Requiring Acknowledgment (${autoAssigned.length})</h3>
      ${autoAssigned.map((b) => `<div class="card" style="background:var(--bg-secondary);padding:14px">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;align-items:center">
          <div>
            <b class="mono">${esc(b.bookingNumber)}</b> — ${esc(b.device?.brand || '')} ${esc(b.device?.model || '')} ${stageBadge('AUTO_ASSIGNED')}
            <div class="text-xs muted">${esc(b.serviceCategory)} · ${esc(b.serviceAddress?.city || '')} · ${esc(b.appointmentDate)} (${esc(b.timeSlot)})</div>
            <div class="text-sm text-sec">${esc(b.problemDescription)}</div>
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn small" type="button" onclick="acknowledgeJob('${b._id}')">Acknowledge</button>
            <button class="btn danger small" type="button" onclick="rejectJob('${b._id}')">Decline</button>
          </div>
        </div>
      </div>`).join('')}
    </div>` : ''}
    <div class="card">
      <div class="toolbar">
        <h3 style="margin:0;margin-right:auto">Available Requests (${openList.length})</h3>
        <button class="btn secondary small" type="button" onclick="refreshTechData()"><i data-lucide="refresh-cw"></i> Refresh</button>
      </div>
      <p class="text-xs muted" style="margin:-6px 0 12px">Full customer address and phone number are revealed only after you accept a request.</p>
      ${openRequestsCardsHTML(openList)}
    </div>`;
}
async function refreshTechData() {
  try {
    await loadAllData();
    renderActiveView();
    toast('Requests refreshed');
  } catch (err) { toast(err.message, 'err'); }
}
async function acceptJob(id, btnEl) {
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = 'Accepting...'; }
  try {
    await api(`/api/bookings/${id}/accept`, { method: 'POST' });
    toast('Request accepted! Full pickup details unlocked.');
    await loadAllData();
    renderActiveView();
  } catch (err) {
    toast(err.message, 'err');
    await loadAllData();
    renderActiveView();
  }
}
async function rejectJob(id) {
  const reason = prompt('Optional reason for declining:');
  if (reason === null) return;
  try { await api(`/api/bookings/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }); toast('Request declined'); await loadAllData(); renderActiveView(); }
  catch (err) { toast(err.message, 'err'); }
}
async function acknowledgeJob(id) {
  try { await api(`/api/bookings/${id}/acknowledge`, { method: 'POST' }); toast('Assignment acknowledged'); await loadAllData(); renderActiveView(); }
  catch (err) { toast(err.message, 'err'); }
}

async function renderTechEarnings() {
  const s = state.stats || {};
  $('appContent').innerHTML = '<div class="card empty-state">Loading technician wallet...</div>';
  let wallet = { availableBalance: s.totalEarnings || 0, pendingBalance: s.pendingSettlements || 0, totalEarnings: s.totalEarnings || 0, completedJobs: 0 };
  let transactions = [];
  try {
    const res = await api('/api/wallet/me');
    if (res.data?.wallet) wallet = res.data.wallet;
    if (Array.isArray(res.data?.transactions)) transactions = res.data.transactions;
  } catch { /* fallback to stats */ }

  $('appContent').innerHTML = `<div class="kpi-grid">
    <div class="kpi-card"><div class="kpi-label">Available Wallet Balance</div><div class="kpi-val">${fmtINR(wallet.availableBalance)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Pending Balance</div><div class="kpi-val">${fmtINR(wallet.pendingBalance)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Total Net Earnings</div><div class="kpi-val">${fmtINR(wallet.totalEarnings)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Completed Wallet Jobs</div><div class="kpi-val">${wallet.completedJobs || 0}</div></div>
  </div>
  <div class="card"><h3>Wallet Ledger</h3>
    ${transactions.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Booking</th><th>Type</th><th>Invoice</th><th>Parts</th><th>Commission</th><th>Net Credit/Debit</th></tr></thead><tbody>
      ${transactions.map((t) => `<tr>
        <td class="text-xs muted">${fmtDateTime(t.createdAt)}</td>
        <td class="mono">${esc(t.bookingNumber || t.booking?.bookingNumber || '—')}</td>
        <td>${stageBadge(t.type)}</td>
        <td>${fmtINR(t.customerInvoiceTotal)}</td>
        <td>${fmtINR(t.partsCost)}</td>
        <td>${fmtINR(t.platformCommission)} (${t.commissionPercent || 0}%)</td>
        <td><b>${['debit', 'refund_adjustment'].includes(t.type) ? '-' : '+'}${fmtINR(t.amount)}</b></td>
      </tr>`).join('')}
    </tbody></table></div>` : '<div class="empty-state">No wallet transactions recorded yet.</div>'}
  </div>
  <div class="card"><h3>Job Payout History</h3>${bookingsTableHTML(state.bookings.filter((b) => b.payment?.finalAmount > 0), 'technician')}</div>`;
}

async function renderTechReviews() {
  const p = state.techProfile;
  $('appContent').innerHTML = '<div class="card empty-state">Loading reviews...</div>';
  if (!p) return;
  try {
    const res = await api(`/api/technicians/${p._id}`);
    const reviews = res.data.reviews || [];
    $('appContent').innerHTML = `<div class="card"><h3>Customer Reviews (${reviews.length}) — Average ${p.ratingAvg || 'N/A'} / 5</h3>
      ${reviews.length ? reviews.map((r) => `<div class="card" style="background:var(--bg-secondary);padding:14px">
        <div style="display:flex;justify-content:space-between"><strong>${esc(r.customer?.name || 'Customer')}</strong><span class="badge active">${r.rating} / 5</span></div>
        <p class="text-sm text-sec" style="margin:6px 0 0">${esc(r.comment || 'No comment')}</p>
      </div>`).join('') : '<div class="empty-state">No customer reviews yet.</div>'}
    </div>`;
  } catch { $('appContent').innerHTML = '<div class="card empty-state">Reviews available after technician verification.</div>'; }
}

function renderTechOnboarding() {
  const p = state.techProfile || {};
  $('appContent').innerHTML = `<div class="card" style="max-width:780px">
    <h3>Availability &amp; Workspace Settings</h3>
    <p class="muted text-xs">Verification: ${stageBadge(p.verificationStatus || 'Pending')}</p>
    <form id="techProfileForm">
      <div class="form-grid">
        <div><label>City *</label><input name="city" value="${esc(p.city || '')}" required /></div>
        <div><label>Service Coverage Radius (km)</label><input name="serviceRadiusKm" type="number" min="1" max="100" value="${p.serviceRadiusKm || 10}" /></div>
        <div><label>Service Latitude</label><input id="techLat" name="serviceLat" type="number" step="any" value="${p.serviceLocation?.lat ?? ''}" placeholder="17.3850" class="mono" /></div>
        <div><label>Service Longitude</label><input id="techLng" name="serviceLng" type="number" step="any" value="${p.serviceLocation?.lng ?? ''}" placeholder="78.4867" class="mono" /></div>
        <div class="full"><button type="button" class="btn secondary small" id="techGpsBtn"><i data-lucide="crosshair"></i> Set My Current Service Coordinates</button></div>
        <div><label>Experience (years)</label><input name="experienceYears" type="number" value="${p.experienceYears || 1}" /></div>
        <div><label>Base Service Fee (₹)</label><input name="serviceFee" type="number" value="${p.serviceFee || 199}" /></div>
        <div><label>Availability Status</label><select name="isAvailable"><option value="true" ${p.isAvailable !== false ? 'selected' : ''}>Available for Bookings</option><option value="false" ${p.isAvailable === false ? 'selected' : ''}>Offline / Busy</option></select></div>
        <div class="full"><label>Bio</label><textarea name="bio" rows="2">${esc(p.bio || '')}</textarea></div>
        <div class="full"><label>Specialties (comma-separated)</label><input name="specialties" value="${esc((p.specialties || []).join(', '))}" /></div>
        <div class="full"><label>Supported Brands (comma-separated)</label><input name="supportedBrands" value="${esc((p.supportedBrands || []).join(', '))}" /></div>
        <div class="full"><label>Service Coverage Areas (comma-separated)</label><input name="serviceAreas" value="${esc((p.serviceAreas || []).join(', '))}" /></div>
        <div class="full"><label>Personal Workspace Address</label><input name="workspaceLine" value="${esc(p.workspaceAddress?.addressLine || '')}" /></div>
        <div><label>Workspace City</label><input name="workspaceCity" value="${esc(p.workspaceAddress?.city || '')}" /></div>
        <div><label>Workspace Pincode</label><input name="workspacePin" value="${esc(p.workspaceAddress?.pincode || '')}" /></div>
      </div>
      <button class="btn" type="submit" style="margin-top:14px">Save Availability &amp; Workspace</button>
    </form>
  </div>`;
  if ($('techGpsBtn')) {
    $('techGpsBtn').addEventListener('click', () => {
      if (!navigator.geolocation) return toast('Geolocation not supported', 'err');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          $('techLat').value = pos.coords.latitude.toFixed(6);
          $('techLng').value = pos.coords.longitude.toFixed(6);
          toast('Service coordinates filled — click Save to persist');
        },
        () => toast('Could not fetch GPS coordinates', 'err')
      );
    });
  }
  $('techProfileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const split = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
    const body = {
      city: f.get('city'),
      serviceRadiusKm: Number(f.get('serviceRadiusKm') || 10),
      experienceYears: Number(f.get('experienceYears')),
      serviceFee: Number(f.get('serviceFee')),
      isAvailable: f.get('isAvailable') === 'true',
      bio: f.get('bio'),
      specialties: split(f.get('specialties')),
      supportedBrands: split(f.get('supportedBrands')),
      serviceAreas: split(f.get('serviceAreas')),
      workspaceAddress: { addressLine: f.get('workspaceLine'), city: f.get('workspaceCity'), pincode: f.get('workspacePin') },
    };
    if (f.get('serviceLat') && f.get('serviceLng')) {
      body.serviceLocation = { lat: Number(f.get('serviceLat')), lng: Number(f.get('serviceLng')) };
    }
    try { await api('/api/technicians/me', { method: 'PUT', body: JSON.stringify(body) }); toast('Workspace updated'); await loadAllData(); renderTechOnboarding(); }
    catch (err) { toast(err.message, 'err'); }
  });
}

/* ==================== ADMIN PORTAL ==================== */
let adminAnalyticsRange = 'daily';
let adminAnalyticsCache = null;
let adminAnalyticsInFlight = null;
let kpiAnimFrames = [];

function getChartTooltipEl() {
  let el = document.getElementById('fadChartTooltip');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fadChartTooltip';
    el.className = 'chart-tooltip';
    document.body.appendChild(el);
  }
  return el;
}

window.showChartTip = function (evt, html) {
  const el = getChartTooltipEl();
  el.innerHTML = html;
  el.style.display = 'block';
  const x = Math.min(window.innerWidth - 250, evt.clientX + 12);
  const y = Math.max(10, evt.clientY - 12);
  el.style.left = x + 'px';
  el.style.top = y + 'px';
};

window.hideChartTip = function () {
  const el = document.getElementById('fadChartTooltip');
  if (el) el.style.display = 'none';
};

function animateKpiCounters() {
  kpiAnimFrames.forEach((id) => cancelAnimationFrame(id));
  kpiAnimFrames = [];
  const nodes = document.querySelectorAll('.kpi-val[data-target]');
  nodes.forEach((el) => {
    const target = Number(el.dataset.target || 0);
    const isCurrency = el.dataset.currency === '1';
    if (target === 0) {
      el.textContent = isCurrency ? fmtINR(0) : '0';
      return;
    }
    const duration = 620;
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const val = Math.round(target * eased);
      el.textContent = isCurrency ? fmtINR(val) : String(val);
      if (p < 1) {
        kpiAnimFrames.push(requestAnimationFrame(tick));
      } else {
        el.textContent = isCurrency ? fmtINR(target) : String(target);
      }
    };
    kpiAnimFrames.push(requestAnimationFrame(tick));
  });
}

function buildSparklineSVG(series, accent = 'crimson', isCurrency = false, uid = 'sp') {
  const pts = Array.isArray(series) && series.length ? series : [{ label: 'Now', value: 0 }];
  const w = 180;
  const h = 44;
  const pad = 4;
  const vals = pts.map((p) => Number(p.value || 0));
  const max = Math.max(...vals, 1);
  const min = Math.min(...vals, 0);
  const span = Math.max(max - min, 1);

  const coords = pts.map((p, i) => {
    const x = pts.length === 1 ? w / 2 : pad + (i / (pts.length - 1)) * (w - pad * 2);
    const y = h - pad - ((Number(p.value || 0) - min) / span) * (h - pad * 2);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), label: p.label, value: Number(p.value || 0) };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x},${h} L${coords[0].x},${h} Z`;
  const stroke = accent === 'crimson' ? '#C82032' : '#E2E4E8';
  const gradTop = accent === 'crimson' ? 'rgba(200,32,50,0.34)' : 'rgba(226,228,232,0.26)';
  const gradBot = accent === 'crimson' ? 'rgba(200,32,50,0.0)' : 'rgba(192,192,192,0.0)';

  return `<div class="kpi-spark-wrap">
    <svg class="kpi-spark-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="${uid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${gradTop}" />
          <stop offset="100%" stop-color="${gradBot}" />
        </linearGradient>
      </defs>
      <path class="kpi-spark-area" d="${areaPath}" fill="url(#${uid})" />
      <path class="kpi-spark-line" d="${linePath}" stroke="${stroke}" />
      ${coords.map((c) => {
        const valText = isCurrency ? fmtINR(c.value) : String(c.value);
        return `<circle class="kpi-spark-dot" cx="${c.x}" cy="${c.y}" r="3.2" fill="${stroke}"
          onmousemove="showChartTip(event, '<b>${esc(c.label)}</b><br/>${esc(valText)}')"
          onmouseleave="hideChartTip()" />`;
      }).join('')}
    </svg>
  </div>`;
}

function renderTrendBadge(growth, accent = 'crimson') {
  if (!growth) return `<span class="kpi-trend kpi-trend--flat">Not enough historical data</span>`;
  if (growth.direction === 'up') {
    const cls = accent === 'silver' ? 'kpi-trend--silver' : 'kpi-trend--up';
    const text = growth.pct !== null ? `+${growth.pct}%` : growth.label;
    return `<span class="kpi-trend ${cls}"><i data-lucide="arrow-up-right"></i> ${esc(text)}</span>`;
  }
  if (growth.direction === 'down') {
    const text = growth.pct !== null ? `${growth.pct}%` : growth.label;
    return `<span class="kpi-trend kpi-trend--down"><i data-lucide="arrow-down-right"></i> ${esc(text)}</span>`;
  }
  return `<span class="kpi-trend kpi-trend--flat"><i data-lucide="minus"></i> ${esc(growth.label || 'No change')}</span>`;
}

function buildRevenueChartSVG(series) {
  if (!series || !series.length || series.every((d) => d.revenue === 0 && d.commission === 0)) {
    return `<div class="empty-state" style="padding:54px 16px">No paid revenue recorded in this period yet. Pending payments are excluded.</div>`;
  }
  const w = 620;
  const h = 210;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const maxVal = Math.max(...series.map((d) => d.revenue), 100);
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const pts = series.map((d, i) => {
    const x = series.length === 1 ? padL + innerW / 2 : padL + (i / (series.length - 1)) * innerW;
    const y = padT + innerH - (d.revenue / maxVal) * innerH;
    const yComm = padT + innerH - (d.commission / maxVal) * innerH;
    return { ...d, x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), yComm: Number(yComm.toFixed(1)) };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const areaPath = `${linePath} L${pts[pts.length - 1].x},${padT + innerH} L${pts[0].x},${padT + innerH} Z`;
  const commPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.yComm}`).join(' ');
  const gridTicks = [0, 0.5, 1];

  return `<svg class="chart-svg" viewBox="0 0 ${w} ${h}">
    <defs>
      <linearGradient id="revAreaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="rgba(200,32,50,0.36)" />
        <stop offset="100%" stop-color="rgba(200,32,50,0.0)" />
      </linearGradient>
    </defs>
    ${gridTicks.map((t) => {
      const gy = (padT + innerH - t * innerH).toFixed(1);
      const val = Math.round(maxVal * t);
      return `<line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" stroke="rgba(192,192,192,0.12)" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${Number(gy) + 4}" text-anchor="end" fill="#858B94" font-size="10">${fmtINR(val)}</text>`;
    }).join('')}
    <path class="kpi-spark-area" d="${areaPath}" fill="url(#revAreaGrad)" />
    <path class="kpi-spark-line" d="${linePath}" stroke="#C82032" style="stroke-width:2.5;stroke-dasharray:1200;stroke-dashoffset:1200" />
    <path class="kpi-spark-line" d="${commPath}" stroke="#C0C0C0" style="stroke-width:1.6;stroke-dasharray:1200;stroke-dashoffset:1200;opacity:0.85" />
    ${pts.map((p) => `
      <text x="${p.x}" y="${h - 6}" text-anchor="middle" fill="#858B94" font-size="10">${esc(p.label)}</text>
      <circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#C82032" stroke="#171717" stroke-width="1.5" style="cursor:pointer"
        onmousemove="showChartTip(event, '<b>${esc(p.label)}</b><br/>Revenue: ${fmtINR(p.revenue)}<br/>Commission: ${fmtINR(p.commission)}<br/>Tech Share: ${fmtINR(p.technicianEarnings)}')"
        onmouseleave="hideChartTip()" />
    `).join('')}
  </svg>`;
}

function buildBookingChartSVG(series) {
  if (!series || !series.length || series.every((d) => d.total === 0)) {
    return `<div class="empty-state" style="padding:54px 16px">No booking activity recorded for this period.</div>`;
  }
  const w = 460;
  const h = 210;
  const padL = 30;
  const padR = 12;
  const padT = 16;
  const padB = 28;
  const maxVal = Math.max(...series.map((d) => d.total), 2);
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const slotW = innerW / series.length;
  const barW = Math.min(18, Math.max(8, slotW * 0.28));

  return `<svg class="chart-svg" viewBox="0 0 ${w} ${h}">
    ${[0, 0.5, 1].map((t) => {
      const gy = (padT + innerH - t * innerH).toFixed(1);
      return `<line x1="${padL}" y1="${gy}" x2="${w - padR}" y2="${gy}" stroke="rgba(192,192,192,0.12)" stroke-dasharray="3 3" />
        <text x="${padL - 6}" y="${Number(gy) + 4}" text-anchor="end" fill="#858B94" font-size="10">${Math.round(maxVal * t)}</text>`;
    }).join('')}
    ${series.map((d, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const hAssigned = (d.assigned / maxVal) * innerH;
      const hCompleted = (d.completed / maxVal) * innerH;
      const hPending = (d.pending / maxVal) * innerH;
      const hCancel = (d.cancelled / maxVal) * innerH;
      const tip = `<b>${esc(d.label)}</b><br/>Total: ${d.total}<br/>Completed: ${d.completed}<br/>Active/Assigned: ${d.assigned}<br/>Unassigned: ${d.pending}<br/>Cancelled: ${d.cancelled}`;
      return `<g style="cursor:pointer" onmousemove="showChartTip(event, '${tip.replace(/'/g, "\\'")}')" onmouseleave="hideChartTip()">
        <rect x="${(cx - barW - 1.5).toFixed(1)}" y="${(padT + innerH - hCompleted).toFixed(1)}" width="${barW}" height="${Math.max(hCompleted, d.completed ? 2 : 0).toFixed(1)}" rx="3" fill="#E2E4E8" />
        <rect x="${(cx + 1.5).toFixed(1)}" y="${(padT + innerH - hAssigned).toFixed(1)}" width="${barW}" height="${Math.max(hAssigned, d.assigned ? 2 : 0).toFixed(1)}" rx="3" fill="#C82032" />
        ${d.pending ? `<circle cx="${(cx + barW / 2 + 1.5).toFixed(1)}" cy="${(padT + innerH - hAssigned - 5).toFixed(1)}" r="2.5" fill="#F59E0B" />` : ''}
        ${d.cancelled ? `<rect x="${(cx - barW / 2).toFixed(1)}" y="${(padT + innerH - hCancel).toFixed(1)}" width="${barW}" height="2" fill="#801B29" />` : ''}
        <text x="${cx.toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="#858B94" font-size="10">${esc(d.label)}</text>
      </g>`;
    }).join('')}
  </svg>`;
}

window.setAdminAnalyticsRange = async function (range) {
  if (adminAnalyticsRange === range && adminAnalyticsCache) return;
  adminAnalyticsRange = range;
  adminAnalyticsCache = null;
  await renderAdminOverview();
};

async function fetchAdminAnalytics(force = false) {
  if (!force && adminAnalyticsCache && adminAnalyticsCache.range === adminAnalyticsRange) {
    return adminAnalyticsCache;
  }
  if (adminAnalyticsInFlight) return adminAnalyticsInFlight;
  adminAnalyticsInFlight = api(`/api/bookings/stats/analytics?range=${adminAnalyticsRange}`)
    .then((res) => {
      adminAnalyticsCache = res.data;
      return res.data;
    })
    .finally(() => {
      adminAnalyticsInFlight = null;
    });
  return adminAnalyticsInFlight;
}

async function renderAdminOverview() {
  const s = state.stats || {};
  let analytics = adminAnalyticsCache;
  if (!analytics || analytics.range !== adminAnalyticsRange) {
    try {
      analytics = await fetchAdminAnalytics(true);
    } catch {
      analytics = null;
    }
  }

  const k = analytics?.kpi || {};
  const customersTotal = k.customers?.total ?? s.totalCustomers ?? 0;
  const verifiedTechs = k.technicians?.verified ?? s.verifiedTechnicians ?? 0;
  const pendingTechs = k.technicians?.pending ?? s.pendingVerification ?? 0;
  const unassignedCount = k.unassigned?.current ?? s.unassignedBookings ?? 0;
  const activeWs = k.workspaces?.active ?? s.atWorkspace ?? 0;
  const completedWs = k.workspaces?.completed ?? s.completedBookings ?? 0;
  const revTotal = k.revenue?.total ?? s.totalPlatformRevenue ?? 0;
  const revComm = k.revenue?.commission ?? s.totalCommission ?? 0;
  const payoutsTotal = k.payouts?.total ?? s.totalTechnicianEarnings ?? 0;
  const walletAvail = k.payouts?.availableWallet ?? 0;

  const techPerf = analytics?.technicianPerformance || [];
  const maxTechEarn = Math.max(...techPerf.map((t) => t.totalEarnings), 1);

  $('appContent').innerHTML = `
    <div class="kpi-grid kpi-grid--admin-5">
      <div class="kpi-card kpi-card--crimson">
        <div class="kpi-head">
          <span class="kpi-label">Total Customers</span>
          <span class="kpi-icon"><i data-lucide="users"></i></span>
        </div>
        <div>
          <div class="kpi-val" data-target="${customersTotal}">${customersTotal}</div>
          <div class="kpi-trend-row">${renderTrendBadge(k.customers?.growth, 'crimson')}</div>
          <div class="kpi-sub">Registered customer accounts</div>
        </div>
        ${buildSparklineSVG(k.customers?.series, 'crimson', false, 'spCust')}
      </div>

      <div class="kpi-card kpi-card--silver">
        <div class="kpi-head">
          <span class="kpi-label">Verified Technicians</span>
          <span class="kpi-icon"><i data-lucide="shield-check"></i></span>
        </div>
        <div>
          <div class="kpi-val" data-target="${verifiedTechs}">${verifiedTechs}</div>
          <div class="kpi-trend-row">${renderTrendBadge(k.technicians?.growth, 'silver')}</div>
          <div class="kpi-sub">${pendingTechs} pending verification</div>
        </div>
        ${buildSparklineSVG(k.technicians?.series, 'silver', false, 'spTech')}
      </div>

      <div class="kpi-card kpi-card--crimson">
        <div class="kpi-head">
          <span class="kpi-label">Unassigned Bookings</span>
          <span class="kpi-icon"><i data-lucide="clock"></i></span>
        </div>
        <div>
          <div class="kpi-val" data-target="${unassignedCount}">${unassignedCount}</div>
          <div class="kpi-trend-row">${renderTrendBadge(k.unassigned?.growth, 'crimson')}</div>
          <div class="kpi-sub">Awaiting technician acceptance</div>
        </div>
        ${buildSparklineSVG(k.unassigned?.series, 'crimson', false, 'spUnas')}
      </div>

      <div class="kpi-card kpi-card--silver">
        <div class="kpi-head">
          <span class="kpi-label">Technicians at Workspaces</span>
          <span class="kpi-icon"><i data-lucide="wrench"></i></span>
        </div>
        <div>
          <div class="kpi-val" data-target="${activeWs}">${activeWs}</div>
          <div class="kpi-trend-row">${renderTrendBadge(k.workspaces?.growth, 'silver')}</div>
          <div class="kpi-sub">${completedWs} completed repairs</div>
        </div>
        ${buildSparklineSVG(k.workspaces?.series, 'silver', false, 'spWork')}
      </div>

      <div class="kpi-card kpi-card--crimson">
        <div class="kpi-head">
          <span class="kpi-label">Platform Revenue</span>
          <span class="kpi-icon"><i data-lucide="trending-up"></i></span>
        </div>
        <div>
          <div class="kpi-val" data-target="${revTotal}" data-currency="1">${fmtINR(revTotal)}</div>
          <div class="kpi-trend-row">${renderTrendBadge(k.revenue?.growth, 'crimson')}</div>
          <div class="kpi-sub">Commission earned: ${fmtINR(revComm)}</div>
        </div>
        ${buildSparklineSVG(k.revenue?.series, 'crimson', true, 'spRev')}
      </div>

      <div class="kpi-card kpi-card--silver">
        <div class="kpi-head">
          <span class="kpi-label">Technician Payouts</span>
          <span class="kpi-icon"><i data-lucide="wallet"></i></span>
        </div>
        <div>
          <div class="kpi-val" data-target="${payoutsTotal}" data-currency="1">${fmtINR(payoutsTotal)}</div>
          <div class="kpi-trend-row">${renderTrendBadge(k.payouts?.growth, 'silver')}</div>
          <div class="kpi-sub">Wallet available: ${fmtINR(walletAvail)}</div>
        </div>
        ${buildSparklineSVG(k.payouts?.series, 'silver', true, 'spPay')}
      </div>
    </div>

    <div class="analytics-header">
      <h3>Marketplace Analytics</h3>
      <div class="analytics-range-tabs">
        ${['daily', 'weekly', 'monthly'].map((r) => `<button type="button" class="analytics-range-btn ${adminAnalyticsRange === r ? 'active' : ''}" onclick="setAdminAnalyticsRange('${r}')">${r[0].toUpperCase() + r.slice(1)}</button>`).join('')}
      </div>
    </div>

    <div class="analytics-grid">
      <div class="analytics-card">
        <div class="analytics-card-head">
          <div>
            <div class="analytics-card-title">Platform Revenue Analytics</div>
            <div class="analytics-card-sub">Verified paid invoices (${adminAnalyticsRange})</div>
          </div>
          <div class="analytics-legend">
            <span><i class="legend-dot" style="background:#C82032"></i>Revenue</span>
            <span><i class="legend-dot" style="background:#C0C0C0"></i>Commission</span>
          </div>
        </div>
        <div class="chart-box">${buildRevenueChartSVG(analytics?.revenueSeries)}</div>
      </div>

      <div class="analytics-card">
        <div class="analytics-card-head">
          <div>
            <div class="analytics-card-title">Booking Analytics</div>
            <div class="analytics-card-sub">Completed vs Active vs Unassigned</div>
          </div>
          <div class="analytics-legend">
            <span><i class="legend-dot" style="background:#E2E4E8"></i>Completed</span>
            <span><i class="legend-dot" style="background:#C82032"></i>Assigned</span>
          </div>
        </div>
        <div class="chart-box">${buildBookingChartSVG(analytics?.bookingSeries)}</div>
      </div>

      <div class="analytics-card analytics-grid-full">
        <div class="analytics-card-head">
          <div>
            <div class="analytics-card-title">Technician Performance</div>
            <div class="analytics-card-sub">Completed repairs, active workload &amp; verified earnings</div>
          </div>
        </div>
        ${techPerf.length ? `<div class="tech-perf-list">
          ${techPerf.map((t) => {
            const pct = Math.max(6, Math.round((t.totalEarnings / maxTechEarn) * 100));
            return `<div class="tech-perf-item">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <b style="color:#FFFFFF;font-size:13px">${esc(t.name)}</b>
                <span class="text-xs" style="color:#E2E4E8;font-weight:600">${fmtINR(t.totalEarnings)}</span>
              </div>
              <div class="text-xs muted" style="margin-top:4px">${t.completedRepairs} completed · ${t.activeRepairs} active · Rating: ${t.rating ? t.rating.toFixed(1) : 'N/A'}</div>
              <div class="tech-perf-bar-bg"><div class="tech-perf-bar-fill" style="width:${pct}%"></div></div>
            </div>`;
          }).join('')}
        </div>` : '<div class="empty-state">No verified technician performance data yet.</div>'}
      </div>
    </div>

    <div class="card"><h3>Recent Marketplace Bookings</h3>${bookingsTableHTML(state.bookings.slice(0, 8), 'admin')}</div>`;

  renderIcons();
  animateKpiCounters();
}

function renderAdminOperations() {
  const s = state.stats || {};
  $('appContent').innerHTML = `<div class="kpi-grid">
    <div class="kpi-card"><div class="kpi-label">On Collection Trip</div><div class="kpi-val">${s.onCollectionTrip ?? 0}</div></div>
    <div class="kpi-card"><div class="kpi-label">Devices Collected</div><div class="kpi-val">${s.devicesCollected ?? 0}</div></div>
    <div class="kpi-card"><div class="kpi-label">At Workspaces</div><div class="kpi-val">${s.atWorkspace ?? 0}</div></div>
    <div class="kpi-card"><div class="kpi-label">Pending Approvals</div><div class="kpi-val">${s.pendingApprovals ?? 0}</div></div>
    <div class="kpi-card"><div class="kpi-label">Deliveries Pending</div><div class="kpi-val">${s.deliveriesPending ?? 0}</div></div>
    <div class="kpi-card"><div class="kpi-label">Waiting Assignment</div><div class="kpi-val">${s.unassignedBookings ?? 0}</div></div>
  </div>
  <div class="card"><h3>Bookings Requiring Action</h3>${bookingsTableHTML(state.bookings.filter((b) => ['Booking Requested', 'Technician Rejected', 'Customer Approval Pending', 'Out For Delivery'].includes(b.status)), 'admin')}</div>`;
}

function renderAdminTechnicians() {
  $('appContent').innerHTML = `<div class="card"><h3>Technician Verification &amp; Management (${state.technicians.length})</h3>
    <div class="table-wrap"><table><thead><tr><th>Technician</th><th>City / Workspace</th><th>Fee / Rating</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      ${state.technicians.map((p) => `<tr>
        <td><b>${esc(p.user?.name || '')}</b><br><span class="text-xs muted">${esc(p.user?.email || '')}</span></td>
        <td class="text-xs">${esc(p.city || '—')}<br><span class="muted">${esc(p.workspaceAddress?.addressLine || 'No workspace')}</span></td>
        <td class="text-xs">${fmtINR(p.serviceFee)} · ${p.ratingAvg || 'New'}</td>
        <td>${stageBadge(p.verificationStatus)}</td>
        <td style="white-space:nowrap">
          <button class="btn success small" type="button" onclick="verifyTechAdmin('${p._id}','Verified')">Approve</button>
          <button class="btn secondary small" type="button" onclick="verifyTechAdmin('${p._id}','Rejected')">Reject</button>
          <button class="btn danger small" type="button" onclick="verifyTechAdmin('${p._id}','Suspended')">Suspend</button>
        </td>
      </tr>`).join('')}
    </tbody></table></div>
  </div>`;
}
async function verifyTechAdmin(id, status) {
  try { await api(`/api/technicians/${id}/verify`, { method: 'PATCH', body: JSON.stringify({ status }) }); toast(`Technician ${status}`); await loadAllData(); renderAdminTechnicians(); renderIcons(); }
  catch (err) { toast(err.message, 'err'); }
}

function renderAdminCustomers() {
  const list = state.users.filter((u) => u.role === 'customer');
  $('appContent').innerHTML = `<div class="card"><h3>Registered Customers (${list.length})</h3>
    <div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Joined</th></tr></thead><tbody>
      ${list.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td>${esc(c.email)}</td><td class="mono">${esc(c.phone || '—')}</td><td>${fmtDate(c.createdAt)}</td></tr>`).join('')}
    </tbody></table></div>
  </div>`;
}

function renderAdminSettings() {
  const c = state.config || {};
  $('appContent').innerHTML = `<div class="card" style="max-width:520px">
    <h3>Platform Commission Settings</h3>
    <form id="cfgForm">
      <label>Platform Name</label><input name="platformName" value="${esc(c.platformName || 'FixAtDoor Mobile Services')}" />
      <label>Platform Commission (%)</label><input name="commissionPercent" type="number" min="0" max="50" step="0.5" value="${c.commissionPercent ?? 10}" />
      <label>Default Booking Fee (₹)</label><input name="defaultBookingFee" type="number" min="0" value="${c.defaultBookingFee ?? 99}" />
      <label>Support Phone</label><input name="supportPhone" value="${esc(c.supportPhone || '')}" />
      <label>Support Email</label><input name="supportEmail" value="${esc(c.supportEmail || '')}" />
      <button class="btn" type="submit" style="margin-top:14px">Save Settings</button>
    </form>
  </div>`;
  $('cfgForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/api/marketplace/config', { method: 'PUT', body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) }); toast('Settings saved'); await loadAllData(); }
    catch (err) { toast(err.message, 'err'); }
  });
}

function renderComplaintsView(isAdmin) {
  $('appContent').innerHTML = `<div class="card"><h3>Complaints &amp; Disputes (${state.complaints.length})</h3>
    ${state.complaints.length ? state.complaints.map((c) => `<div class="card" style="background:var(--bg-secondary);padding:14px">
      <div style="display:flex;justify-content:space-between"><b>${esc(c.subject)}</b>${stageBadge(c.status)}</div>
      <div class="text-xs muted">Booking: ${esc(c.booking?.bookingNumber || '')} · Customer: ${esc(c.customer?.name || '')}</div>
      <p class="text-sm text-sec" style="margin:6px 0">${esc(c.description)}</p>
      ${isAdmin ? `<button class="btn success small" type="button" onclick="resolveComplaintAdmin('${c._id}')">Mark Resolved</button>` : ''}
    </div>`).join('') : '<div class="empty-state">No complaints filed.</div>'}
  </div>`;
}
async function resolveComplaintAdmin(id) {
  const notes = prompt('Resolution notes:') || 'Resolved by admin';
  try { await api(`/api/marketplace/complaints/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Resolved', resolutionNotes: notes }) }); toast('Complaint resolved'); await loadAllData(); renderComplaintsView(true); }
  catch (err) { toast(err.message, 'err'); }
}

function renderNotifications() {
  $('appContent').innerHTML = `<div class="card">
    <div class="toolbar"><h3 style="margin:0;margin-right:auto">Notifications (${state.unreadCount} unread)</h3><button class="btn secondary small" type="button" onclick="markAllRead()">Mark All Read</button></div>
    ${state.notifications.length ? state.notifications.map((n) => `<div class="notif-item ${n.read ? '' : 'unread'}"><strong>${esc(n.title)}</strong><p>${esc(n.message)}</p><span>${fmtDateTime(n.createdAt)}</span></div>`).join('') : '<div class="empty-state">No notifications yet.</div>'}
  </div>`;
}
async function markAllRead() {
  try { await api('/api/notifications/read-all', { method: 'PATCH' }); await loadAllData(); renderNotifications(); } catch {}
}

function renderProfile() {
  $('appContent').innerHTML = `<div class="card" style="max-width:520px"><h3>Account Profile</h3>
    <form id="pfForm">
      <label>Name</label><input name="name" value="${esc(state.user.name)}" required />
      <label>Phone</label><input name="phone" value="${esc(state.user.phone || '')}" />
      <label>Address</label><textarea name="address" rows="2">${esc(state.user.address || '')}</textarea>
      <button class="btn" type="submit" style="margin-top:14px">Save Profile</button>
    </form>
  </div>`;
  $('pfForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { const r = await api('/api/auth/me', { method: 'PUT', body: JSON.stringify(Object.fromEntries(new FormData(e.target).entries())) }); state.user = r.data.user; toast('Profile updated'); }
    catch (err) { toast(err.message, 'err'); }
  });
}

/* ---------- Event Wiring, Multi-Step Tech Wizard & Uploads ---------- */
const techUploads = { profilePhoto: '', workspacePhotos: [], idFile: '', certFile: '' };
let techStep = 1;

function initTechChips() {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  if ($('trSpecsGroup')) {
    $('trSpecsGroup').innerHTML = SERVICE_CATEGORIES.map(
      (s) => `<label class="chip-check"><input type="checkbox" name="trSpecs" value="${esc(s)}" /><span>${esc(s)}</span></label>`
    ).join('');
  }
  if ($('trBrandsGroup')) {
    $('trBrandsGroup').innerHTML = BRANDS.map(
      (b) => `<label class="chip-check"><input type="checkbox" name="trBrands" value="${esc(b)}" /><span>${esc(b)}</span></label>`
    ).join('');
  }
  if ($('trDaysGroup')) {
    $('trDaysGroup').innerHTML = days.map(
      (d) => `<label class="chip-check"><input type="checkbox" name="trDays" value="${d}" ${d !== 'Sun' ? 'checked' : ''} /><span>${d}</span></label>`
    ).join('');
  }
}

function readImageFiles(inputEl, previewId, { maxFiles = 1, onDone }) {
  if (!inputEl) return;
  inputEl.addEventListener('change', async () => {
    const files = Array.from(inputEl.files || []).slice(0, maxFiles);
    const preview = $(previewId);
    if (preview) preview.innerHTML = '';
    const results = [];
    for (const file of files) {
      if (file.size > 1024 * 1024) {
        toast(`"${file.name}" exceeds 1 MB limit`, 'err');
        continue;
      }
      const dataUrl = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
      results.push(dataUrl);
      if (preview) {
        if (file.type.startsWith('image/')) {
          preview.insertAdjacentHTML('beforeend', `<img class="preview-thumb" src="${dataUrl}" alt="${esc(file.name)}" />`);
        } else {
          preview.insertAdjacentHTML('beforeend', `<span class="badge">${esc(file.name)}</span>`);
        }
      }
    }
    onDone(results);
  });
}

function setTechStep(step) {
  techStep = Math.max(1, Math.min(5, step));
  document.querySelectorAll('.tech-step-pane').forEach((el) => {
    el.classList.toggle('hidden', Number(el.dataset.stepPane) !== techStep);
  });
  document.querySelectorAll('[data-step-ind]').forEach((el) => {
    const n = Number(el.dataset.stepInd);
    el.classList.toggle('active', n === techStep);
    el.classList.toggle('done', n < techStep);
  });
  $('trPrevBtn').disabled = techStep === 1;
  $('trNextBtn').classList.toggle('hidden', techStep === 5);
  $('trSubmitBtn').classList.toggle('hidden', techStep !== 5);
  $('trStepCounter').textContent = `Step ${techStep} of 5`;
  setAuthErr('trErr', '');
}

function validateTechStep(step) {
  if (step === 1) {
    if (!$('trName').value.trim()) return 'Please enter your full name.';
    if (!$('trEmail').value.trim() || !/^\S+@\S+\.\S+$/.test($('trEmail').value.trim())) return 'Please enter a valid email address.';
    if (!$('trPhone').value.trim()) return 'Please enter your mobile number.';
    if ($('trPassword').value.length < 6) return 'Password must be at least 6 characters.';
    if ($('trPassword').value !== $('trConfirmPassword').value) return 'Passwords do not match.';
  } else if (step === 2) {
    if (!document.querySelectorAll('input[name="trSpecs"]:checked').length) return 'Select at least one repair specialization.';
    if (!document.querySelectorAll('input[name="trBrands"]:checked').length) return 'Select at least one supported mobile brand.';
  } else if (step === 3) {
    if (!$('trCity').value.trim()) return 'Please enter your service city.';
  } else if (step === 4) {
    if (!$('trWorkspaceName').value.trim()) return 'Please enter your workspace name.';
    if (!$('trWorkspaceAddress').value.trim()) return 'Please enter your workspace address.';
  } else if (step === 5) {
    if (!$('trIdNumber').value.trim()) return 'Please provide your identity document reference.';
    if (!$('trTerms').checked) return 'Please accept the Technician Partner Terms.';
  }
  return '';
}

initTechChips();
readImageFiles($('trProfilePhoto'), 'trProfilePhotoPreview', { maxFiles: 1, onDone: (r) => { techUploads.profilePhoto = r[0] || ''; } });
readImageFiles($('trWorkspacePhotos'), 'trWorkspacePhotosPreview', { maxFiles: 3, onDone: (r) => { techUploads.workspacePhotos = r; } });
readImageFiles($('trIdFile'), 'trIdFilePreview', { maxFiles: 1, onDone: (r) => { techUploads.idFile = r[0] || ''; } });
readImageFiles($('trCertFile'), 'trCertFilePreview', { maxFiles: 1, onDone: (r) => { techUploads.certFile = r[0] || ''; } });

$('trPrevBtn').addEventListener('click', () => setTechStep(techStep - 1));
$('trNextBtn').addEventListener('click', () => {
  const err = validateTechStep(techStep);
  if (err) { setAuthErr('trErr', err); return; }
  setTechStep(techStep + 1);
});

// Password visibility toggles
document.querySelectorAll('[data-toggle-pass]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const input = $(btn.dataset.togglePass);
    if (!input) return;
    const isPass = input.type === 'password';
    input.type = isPass ? 'text' : 'password';
    btn.innerHTML = `<i data-lucide="${isPass ? 'eye-off' : 'eye'}"></i>`;
    renderIcons();
  });
});

// SPA link navigation
document.querySelectorAll('[data-route]').forEach((el) => {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    navigate(el.dataset.route);
  });
});
document.querySelectorAll('[data-open-auth]').forEach((b) =>
  b.addEventListener('click', (e) => {
    e.preventDefault();
    showAuth(b.dataset.openAuth);
  })
);
window.addEventListener('popstate', () => handleRoute(window.location.pathname));

$('modalCloseBtn').addEventListener('click', closeModal);
$('modalBackdrop').addEventListener('click', (e) => { if (e.target === $('modalBackdrop')) closeModal(); });
$('notifBellBtn').addEventListener('click', () => goView('notifications'));
$('logoutBtn').addEventListener('click', logout);
$('mobileMenuBtn').addEventListener('click', () => { $('sidebar').classList.add('open'); $('sidebarOverlay').classList.add('open'); });
$('sidebarOverlay').addEventListener('click', () => { $('sidebar').classList.remove('open'); $('sidebarOverlay').classList.remove('open'); });
$('refreshBtn').addEventListener('click', async () => { await loadAllData(); renderActiveView(); toast('Refreshed'); });

// Shared Login (Customer / Technician / Admin — backend determines role & redirects)
async function doLogin(email, password, remember = true) {
  const res = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  setSession(res.data.token, res.data.user, remember);
  state.activeView = 'overview';
  window.history.replaceState({}, '', '/dashboard');
  showAppShell();
  await loadAllData();
  renderActiveView();
  toast(`Welcome back, ${res.data.user.name}`);
}

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('liEmail').value.trim();
  const password = $('liPassword').value;
  if (!email || !password) return setAuthErr('loginErr', 'Please enter your email and password.');
  setAuthErr('loginErr', '');
  const btn = $('loginSubmitBtn');
  setBtnLoading(btn, true, 'Sign In', 'Signing in...');
  try {
    await doLogin(email, password, $('liRemember').checked);
  } catch (err) {
    setAuthErr('loginErr', err.message);
    toast(err.message, 'err');
  } finally {
    setBtnLoading(btn, false, 'Sign In', 'Signing in...');
  }
});

// Separate Customer Registration -> POST /api/auth/register/customer (no role field sent)
$('customerRegisterForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('crName').value.trim();
  const email = $('crEmail').value.trim();
  const phone = $('crPhone').value.trim();
  const password = $('crPassword').value;
  const confirm = $('crConfirmPassword').value;

  if (!name || !email || !phone) return setAuthErr('crErr', 'Please fill in all required fields.');
  if (!/^\S+@\S+\.\S+$/.test(email)) return setAuthErr('crErr', 'Please enter a valid email address.');
  if (password.length < 6) return setAuthErr('crErr', 'Password must be at least 6 characters.');
  if (password !== confirm) return setAuthErr('crErr', 'Passwords do not match.');
  if (!$('crTerms').checked) return setAuthErr('crErr', 'Please accept the Terms & Conditions.');

  setAuthErr('crErr', '');
  const btn = $('crSubmitBtn');
  setBtnLoading(btn, true, 'Create Account', 'Creating account...');
  try {
    const res = await api('/api/auth/register/customer', {
      method: 'POST',
      body: JSON.stringify({ name, email, phone, password }),
    });
    setSession(res.data.token, res.data.user, true);
    state.activeView = 'overview';
    window.history.replaceState({}, '', '/dashboard');
    showAppShell();
    await loadAllData();
    renderActiveView();
    toast('Customer account created');
  } catch (err) {
    setAuthErr('crErr', err.message);
    toast(err.message, 'err');
  } finally {
    setBtnLoading(btn, false, 'Create Account', 'Creating account...');
  }
});

// Separate Multi-Step Technician Registration -> POST /api/auth/register/technician (Pending verification)
$('techRegisterForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = validateTechStep(5);
  if (err) { setAuthErr('trErr', err); return; }

  const btn = $('trSubmitBtn');
  setBtnLoading(btn, true, 'Submit Application', 'Submitting...');
  try {
    const docs = [{ docType: $('trIdType').value, referenceId: $('trIdNumber').value.trim(), documentUrl: techUploads.idFile }];
    if (techUploads.certFile) docs.push({ docType: 'Certification', referenceId: 'Certificate', documentUrl: techUploads.certFile });

    const payload = {
      name: $('trName').value.trim(),
      email: $('trEmail').value.trim(),
      phone: $('trPhone').value.trim(),
      password: $('trPassword').value,
      profilePhoto: techUploads.profilePhoto,
      experienceYears: Number($('trExperience').value || 0),
      specialties: Array.from(document.querySelectorAll('input[name="trSpecs"]:checked')).map((i) => i.value),
      supportedBrands: Array.from(document.querySelectorAll('input[name="trBrands"]:checked')).map((i) => i.value),
      certifications: $('trCertifications').value.trim(),
      city: $('trCity').value.trim(),
      serviceRadiusKm: Number($('trServiceRadius').value || 10),
      pincodesCovered: $('trPincodes').value.split(',').map((s) => s.trim()).filter(Boolean),
      workingDays: Array.from(document.querySelectorAll('input[name="trDays"]:checked')).map((i) => i.value),
      workingHours: $('trHours').value.trim(),
      serviceFee: Number($('trFee').value || 199),
      workspaceName: $('trWorkspaceName').value.trim(),
      workspaceAddress: {
        addressLine: $('trWorkspaceAddress').value.trim(),
        landmark: $('trWorkspaceLandmark').value.trim(),
        city: $('trCity').value.trim(),
        pincode: $('trWorkspacePincode').value.trim(),
      },
      workspacePhotos: techUploads.workspacePhotos,
      verificationDocuments: docs,
    };

    const res = await api('/api/auth/register/technician', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    $('techRegPanel').classList.add('hidden');
    $('techRegSuccess').classList.remove('hidden');
    renderIcons();
    toast(res.message || 'Application submitted');
  } catch (submitErr) {
    setAuthErr('trErr', submitErr.message);
    toast(submitErr.message, 'err');
  } finally {
    setBtnLoading(btn, false, 'Submit Application', 'Submitting...');
  }
});

// Forgot / Reset Password
$('forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: $('fgEmail').value.trim() }) });
    toast(res.message);
    $('resetTokenArea').classList.remove('hidden');
    if (res.data?.resetToken) $('rsToken').value = res.data.resetToken;
  } catch (err) { toast(err.message, 'err'); }
});
$('doResetBtn').addEventListener('click', async () => {
  try {
    await api('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: $('rsToken').value.trim(), newPassword: $('rsNewPass').value }) });
    toast('Password reset successfully');
    showAuth('login');
  } catch (err) { toast(err.message, 'err'); }
});

async function viewBookingInvoice(bookingId) {
  try {
    const res = await api(`/api/bookings/${bookingId}/invoice`);
    const inv = res.data.invoice;
    openModal(`Invoice ${inv.invoiceNumber}`, `
      <div class="card" style="padding:14px;background:var(--bg-secondary)">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <div><b>Booking:</b> <span class="mono">${esc(inv.bookingNumber)}</span></div>
          <div><b>Status:</b> ${stageBadge(inv.paymentStatus)}</div>
        </div>
        <div class="text-xs muted" style="margin-top:6px">
          Device: ${esc(inv.deviceDetails?.brand)} ${esc(inv.deviceDetails?.model)} (${esc(inv.deviceDetails?.imeiMasked || 'N/A')})<br/>
          Customer: ${esc(inv.customerDetails?.name)} · Technician: ${esc(inv.technicianDetails?.name)}<br/>
          Diagnosis: ${esc(inv.diagnosis || '—')}<br/>
          Work Performed: ${esc(inv.workPerformed || '—')}
        </div>
      </div>
      <div class="table-wrap" style="margin-top:10px">
        <table>
          <thead><tr><th>Item / Part</th><th>Qty</th><th>Unit Price</th><th>Line Total</th></tr></thead>
          <tbody>
            ${(inv.partsUsed || []).map((p) => `<tr><td>${esc(p.name)}</td><td>${p.quantity}</td><td>${fmtINR(p.unitPrice)}</td><td>${fmtINR(p.lineTotal)}</td></tr>`).join('')}
            <tr><td>Labour Charges</td><td>1</td><td>${fmtINR(inv.labourCharges)}</td><td>${fmtINR(inv.labourCharges)}</td></tr>
            <tr><td>Inspection / Service Charges</td><td>1</td><td>${fmtINR(inv.inspectionCharges)}</td><td>${fmtINR(inv.inspectionCharges)}</td></tr>
            ${(inv.additionalCharges || []).map((a) => `<tr><td>${esc(a.description)}</td><td>1</td><td>${fmtINR(a.amount)}</td><td>${fmtINR(a.amount)}</td></tr>`).join('')}
            <tr><td colspan="3"><b>Subtotal</b></td><td><b>${fmtINR(inv.subtotal)}</b></td></tr>
            <tr><td colspan="3">Tax (${inv.taxRate || 0}%)</td><td>${fmtINR(inv.taxAmount)}</td></tr>
            <tr><td colspan="3">Discount</td><td>-${fmtINR(inv.discountAmount)}</td></tr>
            <tr><td colspan="3"><b>Total Payable</b></td><td><b>${fmtINR(inv.totalAmount)}</b></td></tr>
          </tbody>
        </table>
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
        <button class="btn secondary small" type="button" onclick="window.print()">Print / Save PDF</button>
      </div>
    `);
  } catch (err) { toast(err.message, 'err'); }
}

async function payBookingInvoice(bookingId) {
  try {
    const orderRes = await api('/api/payments/orders', { method: 'POST', body: JSON.stringify({ bookingId }) });
    const order = orderRes.data;
    if (order.provider === 'mock') {
      await api('/api/payments/mock-confirm', { method: 'POST', body: JSON.stringify({ gatewayOrderId: order.orderId, method: 'Online' }) });
      toast('Payment verified & invoice marked Paid');
      closeModal();
      await loadAllData();
      renderActiveView();
      return;
    }
    toast(`Payment order ${order.orderId} created (${order.provider}). Complete checkout to verify.`);
  } catch (err) { toast(err.message, 'err'); }
}

async function refreshDeliveryOTP(bookingId) {
  try {
    await api(`/api/bookings/${bookingId}/generate-delivery-otp`, { method: 'POST' });
    toast('Delivery OTP generated and sent to customer');
  } catch (err) { toast(err.message, 'err'); }
}

function openRepairLogModal(bookingId) {
  openModal('Log Repair Work & Quality Check', `<form id="repairLogForm">
    <div style="margin-bottom:10px"><label>Work Performed *</label><textarea id="rlWork" rows="2" required placeholder="Replaced screen assembly and tested touch/display"></textarea></div>
    <div style="margin-bottom:10px"><label>Components Inspected (comma-separated)</label><input id="rlInspected" placeholder="Display, Battery, Charging Port" /></div>
    <div style="margin-bottom:10px"><label>Components Replaced (comma-separated)</label><input id="rlReplaced" placeholder="OLED Display Panel" /></div>
    <div style="margin-bottom:10px"><label><input type="checkbox" id="rlQc" checked style="width:auto;margin-right:6px" /> Quality Check Passed</label></div>
    <div style="margin-bottom:10px"><label>Quality Check Notes</label><input id="rlQcNotes" placeholder="All sensors, touch, and speakers tested OK" /></div>
    <button class="btn" type="submit">Save Repair Log &amp; Mark Quality Check</button>
  </form>`);
  $('repairLogForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const splitCSV = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
      await api(`/api/bookings/${bookingId}/repair-log`, {
        method: 'POST',
        body: JSON.stringify({
          workPerformed: $('rlWork').value.trim(),
          componentsInspected: splitCSV($('rlInspected').value),
          componentsReplaced: splitCSV($('rlReplaced').value),
          qualityCheckPassed: $('rlQc').checked,
          qualityCheckNotes: $('rlQcNotes').value.trim(),
          markCompleted: true,
        }),
      });
      toast('Repair work log saved');
      closeModal();
      await loadAllData();
      renderActiveView();
    } catch (err) { toast(err.message, 'err'); }
  };
}

function openInvoiceGeneratorModal(bookingId) {
  const b = state.bookings.find((x) => x._id === bookingId);
  openModal('Generate Detailed Final Invoice', `<form id="invGenForm">
    <div class="form-grid">
      <div><label>Labour Charges (₹)</label><input id="igLabour" type="number" min="0" value="${b?.estimate?.laborCost || 0}" /></div>
      <div><label>Inspection / Service Fee (₹)</label><input id="igInsp" type="number" min="0" value="${b?.estimate?.serviceFee || 0}" /></div>
      <div><label>Tax Rate (%)</label><input id="igTax" type="number" min="0" max="100" value="${b?.diagnosisDetails?.taxRate || 18}" /></div>
      <div><label>Discount (₹)</label><input id="igDisc" type="number" min="0" value="0" /></div>
    </div>
    <p class="text-xs muted" style="margin-top:8px">Parts from your approved quotation / repair log are automatically included and totals are calculated securely on the server.</p>
    <button class="btn" type="submit" style="margin-top:10px">Generate Final Invoice</button>
  </form>`);
  $('invGenForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(`/api/bookings/${bookingId}/invoice`, {
        method: 'POST',
        body: JSON.stringify({
          labourCharges: Number($('igLabour').value || 0),
          inspectionCharges: Number($('igInsp').value || 0),
          taxRate: Number($('igTax').value || 0),
          discountAmount: Number($('igDisc').value || 0),
        }),
      });
      toast('Final invoice generated');
      closeModal();
      await loadAllData();
      renderActiveView();
    } catch (err) { toast(err.message, 'err'); }
  };
}

(async function boot() {
  state.token = localStorage.getItem('mrs_token') || sessionStorage.getItem('mrs_token') || '';
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (['/login', '/register/customer', '/register/technician', '/forgot-password'].includes(path) && !state.token) {
    handleRoute(path);
    return;
  }
  if (!state.token) {
    showLanding(false);
    return;
  }
  try {
    const me = await api('/api/auth/me');
    state.user = me.data.user;
    showAppShell();
    await loadAllData();
    renderActiveView();
  } catch {
    localStorage.removeItem('mrs_token');
    sessionStorage.removeItem('mrs_token');
    state.token = '';
    handleRoute(path);
  }
})();
