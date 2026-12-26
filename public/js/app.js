// Mobile Repair Shop — Frontend UI logic (public/js/app.js)
// Loaded SECOND (after api.js). Contains: login/register/logout + demo-login
// buttons, dashboard stats, device form/table (DATA RULE: 15-digit IMEI check),
// ticket creation, ticket list with forward-only status dropdown (LIMIT RULE;
// the server still enforces both rules), admin delete buttons, and boot/session
// restore. Calls the REST API via api() from api.js; a technician only ever
// receives their own tickets from the server (ACCESS RULE).
/* ---------- Auth UI ---------- */
  function showAuth() {
    document.body.classList.remove('app-live');
    $('authSection').classList.remove('hidden');
    $('appSection').classList.add('hidden');
    $('userBox').classList.add('hidden');
  }
  function showApp() {
    document.body.classList.add('app-live');
    $('authSection').classList.add('hidden');
    $('appSection').classList.remove('hidden');
    $('userBox').classList.remove('hidden');
    $('userName').textContent = currentUser.name;
    $('userRole').textContent = currentUser.role;
    $('statTicketsLbl').textContent = currentUser.role === 'admin' ? 'All tickets' : 'My tickets';
    $('ticketScopeHint').textContent = currentUser.role === 'admin'
      ? 'As admin you can see every ticket. Use the status filter to narrow the list.'
      : 'As a technician you only see tickets assigned to you (ACCESS RULE, enforced by the server).';
    $('ticketHint').innerHTML = currentUser.role === 'admin'
      ? 'New tickets start at <b>Received</b>. Assign any technician.'
      : 'New tickets start at <b>Received</b>. Your tickets are assigned to <b>you</b>.';
  }
  function setSession(tok, user) {
    token = tok; currentUser = user;
    localStorage.setItem('mrs_token', tok);
    localStorage.setItem('mrs_user', JSON.stringify(user));
  }
  function logout() {
    token = ''; currentUser = null;
    localStorage.removeItem('mrs_token'); localStorage.removeItem('mrs_user');
    showAuth();
  }
  $('logoutBtn').addEventListener('click', logout);

  function setTab(login) {
    $('tabLogin').classList.toggle('active', login);
    $('tabRegister').classList.toggle('active', !login);
    $('loginForm').classList.toggle('hidden', !login);
    $('registerForm').classList.toggle('hidden', login);
  }
  $('tabLogin').addEventListener('click', () => setTab(true));
  $('tabRegister').addEventListener('click', () => setTab(false));

  async function doLogin(email, password) {
    const body = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    setSession(body.data.token, body.data.user);
    showApp();
    toast('Welcome back, ' + body.data.user.name + '!');
    await loadAll();
  }
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await doLogin($('liEmail').value.trim(), $('liPassword').value); }
    catch (err) { toast(err.message, 'err'); }
  });
  $('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const body = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name: $('rgName').value.trim(), email: $('rgEmail').value.trim(), password: $('rgPassword').value, role: $('rgRole').value }),
      });
      setSession(body.data.token, body.data.user);
      showApp();
      toast('Account created — welcome, ' + body.data.user.name + '!');
      await loadAll();
    } catch (err) { toast(err.message, 'err'); }
  });
  document.querySelectorAll('[data-demo]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const [email, password] = btn.dataset.demo.split('|');
      try { await doLogin(email, password); } catch (err) { toast(err.message, 'err'); }
    });
  });

  /* ---------- Data loading / rendering ---------- */
  async function loadAll() {
    const [d, t, u, s] = await Promise.all([
      api('/api/devices?limit=100'),
      api('/api/tickets?limit=100'),
      api('/api/auth/users'),
      api('/api/tickets/stats'),
    ]);
    allDevices = d.data.devices; allTickets = t.data.tickets; allUsers = u.data.users;
    serverStats = s.data.stats;
    renderStats(); renderWorkload(); renderDevices(); renderTickets(); renderTicketFormOptions();
  }

  function renderStats() {
    $('statDevices').textContent = allDevices.length;
    if (serverStats) {
      $('statTickets').textContent = serverStats.totalTickets;
      $('statProgress').textContent = serverStats.inProgress;
      $('statDone').textContent = serverStats.completedOrDelivered;
      $('statValue').textContent = '₹' + Number(serverStats.totalEstimatedCost || 0).toLocaleString('en-IN');
      renderStatusChart(serverStats.byStatus || {});
    } else {
      $('statTickets').textContent = allTickets.length;
      $('statProgress').textContent = allTickets.filter((t) => t.status === 'Diagnosing' || t.status === 'Repairing').length;
      $('statDone').textContent = allTickets.filter((t) => t.status === 'Completed' || t.status === 'Delivered').length;
      $('statValue').textContent = '₹' + allTickets.reduce((sum, t) => sum + Number(t.estimatedCost || 0), 0).toLocaleString('en-IN');
      renderStatusChart(null);
    }
  }

  const STATUS_COLORS = { Received: '#64748b', Diagnosing: '#d97706', Repairing: '#2563eb', Completed: '#16a34a', Delivered: '#7c3aed' };
  const isOverdue = (t) => !!(t.expectedDate && t.status !== 'Delivered' && new Date(t.expectedDate).getTime() < Date.now());
  function renderStatusChart(byStatus) {
    const counts = {};
    STATUSES.forEach((s) => { counts[s] = byStatus ? (byStatus[s] || 0) : allTickets.filter((t) => t.status === s).length; });
    const max = Math.max(1, ...Object.values(counts));
    $('statusChart').innerHTML = STATUSES.map((s) => `
      <div class="chart-row">
        <span class="cl">${s}</span>
        <span class="chart-track"><span class="chart-fill" style="display:block;width:${Math.round((counts[s] / max) * 100)}%;background:${STATUS_COLORS[s]}"></span></span>
        <span class="cn">${counts[s]}</span>
      </div>`).join('');
  }

  function renderWorkload() {
    const list = (serverStats && serverStats.byTechnician) || [];
    if (!list.length) { $('workloadList').innerHTML = '<div class="empty">No technician workload yet.</div>'; return; }
    const max = Math.max(1, ...list.map((w) => w.assigned));
    $('workloadList').innerHTML = list.map((w) => `
      <div class="chart-row">
        <span class="cl" style="width:180px">${esc(w.name)}<br><span style="font-weight:400;font-size:11px">${esc(w.email || '')}</span></span>
        <span class="chart-track"><span class="chart-fill" style="display:block;width:${Math.round((w.assigned / max) * 100)}%;background:#7c3aed"></span></span>
        <span class="cn" style="width:auto;text-align:left">${w.assigned} assigned · ${w.inProgress} in progress · ${w.completed} completed</span>
      </div>`).join('');
  }

  function renderDevices() {
    const list = globalQuery ? allDevices.filter((d) => [d.customerName, d.phoneNumber, d.brand, d.model, d.imei, d.problem].join(' ').toLowerCase().includes(globalQuery)) : allDevices;
    $('deviceEmpty').classList.toggle('hidden', list.length > 0);
    $('deviceRows').innerHTML = list.map((d) => `
      <tr>
        <td><b>${esc(d.customerName)}</b><br><span class="mono">${esc(d.phoneNumber)}</span></td>
        <td>${esc(d.brand)} ${esc(d.model)}</td>
        <td class="mono">${esc(d.imei)}</td>
        <td>${esc(d.problem)}</td>
        <td>${currentUser.role === 'admin' ? `<button type="button" class="btn danger" data-del-device="${d._id}">Delete</button>` : ''}</td>
      </tr>`).join('');
    document.querySelectorAll('[data-del-device]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this device? Devices with tickets cannot be deleted.')) return;
      try { await api('/api/devices/' + b.dataset.delDevice, { method: 'DELETE' }); toast('Device deleted'); await loadAll(); }
      catch (err) { toast(err.message, 'err'); }
    }));
  }

  function renderTicketFormOptions() {
    const devSel = $('tkDevice');
    const prevDev = devSel.value;
    devSel.innerHTML = allDevices.length
      ? allDevices.map((d) => `<option value="${d._id}">${esc(d.customerName)} — ${esc(d.brand)} ${esc(d.model)} (${esc(d.imei)})</option>`).join('')
      : '<option value="">No devices yet — register one first</option>';
    if (prevDev) devSel.value = prevDev;

    const techs = allUsers.filter((u) => u.role === 'technician');
    const techSel = $('tkTech');
    const prevTech = techSel.value;
    techSel.innerHTML = techs.length
      ? techs.map((u) => `<option value="${u.id}">${esc(u.name)} (${esc(u.email)})</option>`).join('')
      : '<option value="">No technician accounts yet</option>';
    if (prevTech) techSel.value = prevTech;
    if (currentUser.role === 'technician') techSel.value = currentUser.id;
  }

  function renderTickets() {
    const filter = $('statusFilter').value;
    const pFilter = $('priorityFilter').value;
    const list = allTickets.filter((t) => {
      if (filter && t.status !== filter) return false;
      if (pFilter && (t.priority || 'Medium') !== pFilter) return false;
      if (globalQuery) {
        const hay = [t.ticketNumber, t.customerName, t.phoneNumber, t.repairDescription, (t.device || {}).customerName, (t.device || {}).brand, (t.device || {}).model, (t.device || {}).imei, ((t.assignedTechnician || {}).name || '')].join(' ').toLowerCase();
        if (!hay.includes(globalQuery)) return false;
      }
      return true;
    });
    $('ticketEmpty').classList.toggle('hidden', list.length > 0);
    $('ticketRows').innerHTML = list.map((t) => {
      const dev = t.device || {};
      const tech = t.assignedTechnician || {};
      const rawPhone = String(dev.phoneNumber || t.phoneNumber || '').replace(/\D/g, '');
      const waNumber = rawPhone.length === 10 ? '91' + rawPhone : rawPhone;
      const waText = encodeURIComponent('Hello ' + (dev.customerName || t.customerName || 'customer') + ', your repair ticket ' + t.ticketNumber + ' status is now: ' + t.status + '.');
      const curIdx = STATUSES.indexOf(t.status);
      const options = STATUSES.filter((s, i) => i >= curIdx)
        .map((s) => `<option value="${s}" ${s === t.status ? 'selected' : ''}>${s}</option>`).join('');
      return `
      <tr>
        <td><b class="mono">${esc(t.ticketNumber)}</b><br><span style="color:var(--muted)">${fmtDate(t.createdAt)}</span>${t.expectedDate ? `<br><span style="color:var(--muted)">Expected: ${fmtDate(t.expectedDate)}</span>` : ''} ${isOverdue(t) ? '<span class="badge overdue">Overdue</span>' : ''}${(t.statusHistory && t.statusHistory.length) ? `<details style="margin-top:4px"><summary style="cursor:pointer;color:var(--brand);font-size:12px">History (${t.statusHistory.length})</summary><div class="timeline">${t.statusHistory.map((h) => `<div>• ${esc(h.status)} <span style="color:var(--muted)">(${fmtDate(h.changedAt)}${h.changedBy ? ' by ' + esc(h.changedBy.name || '') : ''})</span></div>`).join('')}</div></details>` : ''}</td>
        <td><b>${esc(dev.customerName || t.customerName || '—')}</b><br>${esc(dev.brand || '')} ${esc(dev.model || '')}<br><span class="mono">${esc(dev.imei || '')}</span></td>
        <td>${esc(tech.name || '—')}</td>
        <td>${esc(t.repairDescription)}<br><span class="badge pri-${esc(t.priority || 'Medium')}">${esc(t.priority || 'Medium')}</span> <span class="mono">₹${Number(t.estimatedCost || 0).toLocaleString('en-IN')}</span></td>
        <td>
          <span class="badge ${t.status}">${esc(t.status)}</span>
          <div class="status-ctrl" style="margin-top:6px">
            <select data-status-for="${t._id}" aria-label="New status">${options}</select>
            <button type="button" class="btn small" data-update-status="${t._id}">Update</button>
          </div>
          <select data-priority-for="${t._id}" class="pri-select" aria-label="Priority">${PRIORITIES.map((pr) => `<option value="${pr}" ${pr === (t.priority || 'Medium') ? 'selected' : ''}>${pr}</option>`).join('')}</select>
        </td>
        <td>${waNumber ? `<a class="btn small wa-btn" href="https://wa.me/${waNumber}?text=${waText}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}${currentUser.role === 'admin' ? `<button type="button" class="btn danger" data-del-ticket="${t._id}">Delete</button>` : ''}</td>
      </tr>`;
    }).join('');

    document.querySelectorAll('[data-update-status]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.updateStatus;
      const status = document.querySelector(`[data-status-for="${id}"]`).value;
      try {
        const body = await api(`/api/tickets/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
        toast('Status: ' + body.data.previousStatus + ' → ' + body.data.newStatus);
        await loadAll();
      } catch (err) { toast(err.message, 'err'); await loadAll(); }
    }));
    document.querySelectorAll('[data-priority-for]').forEach((sel) => sel.addEventListener('change', async () => {
      try {
        await api('/api/tickets/' + sel.dataset.priorityFor, { method: 'PUT', body: JSON.stringify({ priority: sel.value }) });
        toast('Priority updated to ' + sel.value);
        await loadAll();
      } catch (err) { toast(err.message, 'err'); await loadAll(); }
    }));
    document.querySelectorAll('[data-del-ticket]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this ticket? (admin only)')) return;
      try { await api('/api/tickets/' + b.dataset.delTicket, { method: 'DELETE' }); toast('Ticket deleted'); await loadAll(); }
      catch (err) { toast(err.message, 'err'); }
    }));
  }
  $('statusFilter').addEventListener('change', renderTickets);
  $('globalSearch').addEventListener('input', (e) => {
    globalQuery = e.target.value.trim().toLowerCase();
    renderDevices(); renderTickets();
  });
  $('priorityFilter').addEventListener('change', renderTickets);
  $('refreshBtn').addEventListener('click', async () => { try { await loadAll(); toast('Refreshed'); } catch (err) { toast(err.message, 'err'); } });
  $('exportBtn').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/tickets/export', { headers: { Authorization: 'Bearer ' + token } });
      if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(b.message || 'Export failed'); }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'repair-tickets.csv'; a.click();
      URL.revokeObjectURL(url);
      toast('CSV exported');
    } catch (err) { toast(err.message, 'err'); }
  });

  /* ---------- Forms ---------- */
  $('dvImei').addEventListener('input', (e) => {
    e.target.value = e.target.value.replace(/\D/g, '');
    $('imeiCount').textContent = e.target.value.length;
  });
  $('deviceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const imei = $('dvImei').value.trim();
    if (!/^\d{15}$/.test(imei)) { toast('IMEI must be exactly 15 digits (DATA RULE)', 'err'); return; }
    try {
      await api('/api/devices', {
        method: 'POST',
        body: JSON.stringify({
          customerName: $('dvCustomer').value.trim(), phoneNumber: $('dvPhone').value.trim(),
          brand: $('dvBrand').value.trim(), model: $('dvModel').value.trim(),
          imei, problem: $('dvProblem').value.trim(),
        }),
      });
      toast('Device registered');
      e.target.reset(); $('imeiCount').textContent = '0';
      await loadAll();
    } catch (err) { toast(err.message, 'err'); }
  });

  $('ticketForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({ device: $('tkDevice').value, assignedTechnician: $('tkTech').value, repairDescription: $('tkDesc').value.trim(), priority: $('tkPriority').value, estimatedCost: Number($('tkCost').value || 0), expectedDate: $('tkExpected').value || null }),
      });
      toast('Ticket created (status: Received)');
      $('tkDesc').value = '';
      $('tkCost').value = '';
      $('tkExpected').value = '';
      await loadAll();
    } catch (err) { toast(err.message, 'err'); }
  });

  /* ---------- Boot: restore session if a token exists ---------- */
  (async function boot() {
    if (!token) { showAuth(); return; }
    try {
      const me = await api('/api/auth/me');
      currentUser = me.data.user;
      showApp();
      await loadAll();
    } catch { logout(); }
  })();
