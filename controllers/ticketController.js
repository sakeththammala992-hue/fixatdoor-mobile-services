// MEMBER 3 — SAKETH (252U1R7090): Ticket CRUD + LIMIT RULE enforcement.
// MEMBER 2 — BHANU PRAKASH (252U1R7057): ACCESS RULE is applied here on the
// server for every ticket action (list filtering + per-ticket check), so a
// technician can never read/modify another technician's ticket by editing the id.
const Ticket = require('../models/Ticket');
const Device = require('../models/Device');
const User = require('../models/User');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError, isTicketAccessible } = require('../middleware/authMiddleware');
const { STATUSES, isValidStatus, validateTransition } = require('../utils/statusTransitions');
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];

const populateTicket = (query) =>
  query
    .populate('device')
    .populate('assignedTechnician', 'name email role')
    .populate('createdBy', 'name email role')
    .populate('statusHistory.changedBy', 'name email role');

const assertTicketAccess = (req, ticket) => {
  if (!isTicketAccessible(req.user, ticket)) {
    throw httpError(403, 'Forbidden. Technicians can only access tickets assigned to them');
  }
};

const findTicketOr404 = async (id) => {
  const ticket = await Ticket.findById(id);
  if (!ticket) throw httpError(404, `Ticket not found with id "${id}"`);
  return ticket;
};

/** The assignee must exist and really be a technician (not an admin / unknown id). */
const assertAssigneeIsTechnician = async (technicianId) => {
  const technician = await User.findById(technicianId);
  if (!technician) throw httpError(400, `Assigned technician not found with id "${technicianId}"`);
  if (technician.role !== 'technician') {
    throw httpError(400, 'Tickets can only be assigned to a user with the "technician" role');
  }
  return technician;
};

const assertValidPriority = (priority) => {
  if (!PRIORITIES.includes(priority)) {
    throw httpError(400, `Invalid priority "${priority}". Valid priorities: ${PRIORITIES.join(', ')}`);
  }
};

const assertValidCost = (cost) => {
  if (Number.isNaN(Number(cost)) || Number(cost) < 0) {
    throw httpError(400, 'Estimated cost must be a non-negative number');
  }
};

// Returns a Date, null (clear), or throws 400 for an unparseable value.
const assertValidExpectedDate = (value) => {
  if (value === null) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw httpError(400, 'Expected date must be a valid date');
  }
  return d;
};

// POST /api/tickets
// Admin may assign to any technician. A technician creating a ticket may only
// assign it to themselves (ACCESS RULE).
const createTicket = asyncHandler(async (req, res) => {
  const { device, assignedTechnician, repairDescription, priority, estimatedCost, expectedDate } = req.body || {};
  if (!device || !assignedTechnician || !repairDescription || !String(repairDescription).trim()) {
    throw httpError(400, 'device, assignedTechnician and repairDescription are required');
  }
  if (priority !== undefined) assertValidPriority(priority);
  if (estimatedCost !== undefined) assertValidCost(estimatedCost);
  if (expectedDate !== undefined) assertValidExpectedDate(expectedDate);
  if (req.user.role === 'technician' && String(assignedTechnician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. Technicians can only create tickets assigned to themselves');
  }

  const deviceDoc = await Device.findById(device);
  if (!deviceDoc) throw httpError(404, `Device not found with id "${device}"`);
  await assertAssigneeIsTechnician(assignedTechnician);

  const ticket = await Ticket.create({
    device: deviceDoc._id,
    customerName: deviceDoc.customerName,
    phoneNumber: deviceDoc.phoneNumber,
    assignedTechnician,
    createdBy: req.user._id,
    repairDescription: String(repairDescription).trim(),
    priority: priority || 'Medium',
    estimatedCost: estimatedCost !== undefined ? Number(estimatedCost) : 0,
    expectedDate: expectedDate ? new Date(expectedDate) : null,
    statusHistory: [{ status: 'Received', changedBy: req.user._id }],
    status: 'Received', // new tickets always start at Received
  });

  const populated = await populateTicket(Ticket.findById(ticket._id));
  return res.status(201).json({ success: true, message: 'Repair ticket created successfully', data: { ticket: populated } });
});

// GET /api/tickets  — ACCESS RULE: technicians only ever see their own tickets.
const getTickets = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role === 'technician') {
    filter.assignedTechnician = req.user._id; // forced server-side; query params cannot widen this
  } else if (req.query.assignedTechnician) {
    filter.assignedTechnician = req.query.assignedTechnician; // admins may filter
  }
  if (req.query.status) {
    if (!isValidStatus(req.query.status)) {
      throw httpError(400, `Invalid status filter "${req.query.status}". Valid statuses: ${STATUSES.join(', ')}`);
    }
    filter.status = req.query.status;
  }
  if (req.query.priority) {
    if (!PRIORITIES.includes(req.query.priority)) {
      throw httpError(400, `Invalid priority filter "${req.query.priority}". Valid priorities: ${PRIORITIES.join(', ')}`);
    }
    filter.priority = req.query.priority;
  }
  if (req.query.overdue === 'true') {
    filter.expectedDate = { $lt: new Date() };
    filter.status = { $ne: 'Delivered' };
  }
  if (req.query.device) filter.device = req.query.device;

  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const total = await Ticket.countDocuments(filter);
  const tickets = await populateTicket(Ticket.find(filter))
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit);

  return res.status(200).json({
    success: true,
    count: tickets.length,
    total,
    page,
    pages: Math.max(Math.ceil(total / limit), 1),
    data: { tickets },
  });
});

// GET /api/tickets/:id
const getTicketById = asyncHandler(async (req, res) => {
  const ticket = await findTicketOr404(req.params.id);
  assertTicketAccess(req, ticket);
  const populated = await populateTicket(Ticket.findById(ticket._id));
  return res.status(200).json({ success: true, data: { ticket: populated } });
});

// PUT /api/tickets/:id — details only (description / device / assignee).
// Status changes must go through PATCH /:id/status so the LIMIT RULE applies.
const updateTicket = asyncHandler(async (req, res) => {
  const ticket = await findTicketOr404(req.params.id);
  assertTicketAccess(req, ticket);

  const body = req.body || {};
  if (body.status !== undefined && body.status !== ticket.status) {
    throw httpError(400, 'Use PATCH /api/tickets/:id/status to change ticket status (statuses move forward only)');
  }

  if (body.assignedTechnician !== undefined) {
    if (req.user.role === 'technician' && String(body.assignedTechnician) !== String(req.user._id)) {
      throw httpError(403, 'Forbidden. Technicians cannot reassign tickets to another technician');
    }
    await assertAssigneeIsTechnician(body.assignedTechnician);
    ticket.assignedTechnician = body.assignedTechnician;
  }
  if (body.device !== undefined) {
    const deviceDoc = await Device.findById(body.device);
    if (!deviceDoc) throw httpError(404, `Device not found with id "${body.device}"`);
    ticket.device = deviceDoc._id;
    ticket.customerName = deviceDoc.customerName;
    ticket.phoneNumber = deviceDoc.phoneNumber;
  }
  if (body.repairDescription !== undefined) {
    if (!String(body.repairDescription).trim()) throw httpError(400, 'Repair description cannot be empty');
    ticket.repairDescription = String(body.repairDescription).trim();
  }
  if (body.priority !== undefined) {
    assertValidPriority(body.priority);
    ticket.priority = body.priority;
  }
  if (body.estimatedCost !== undefined) {
    assertValidCost(body.estimatedCost);
    ticket.estimatedCost = Number(body.estimatedCost);
  }
  if (body.expectedDate !== undefined) {
    ticket.expectedDate = assertValidExpectedDate(body.expectedDate);
  }

  await ticket.save();
  const populated = await populateTicket(Ticket.findById(ticket._id));
  return res.status(200).json({ success: true, message: 'Ticket updated successfully', data: { ticket: populated } });
});

// PATCH /api/tickets/:id/status — LIMIT RULE: forward only, never backwards.
const updateTicketStatus = asyncHandler(async (req, res) => {
  const { status } = req.body || {};
  if (!status) throw httpError(400, 'status is required');
  if (!isValidStatus(status)) {
    throw httpError(400, `Invalid status "${status}". Valid statuses: ${STATUSES.join(', ')}`);
  }

  const ticket = await findTicketOr404(req.params.id);
  assertTicketAccess(req, ticket);

  const previousStatus = ticket.status;
  const check = validateTransition(previousStatus, status);
  if (!check.valid) throw httpError(400, check.message); // backward move -> 400

  ticket.status = status;
  if (status !== previousStatus) {
    ticket.statusHistory.push({ status, changedBy: req.user._id, changedAt: new Date() });
  }
  await ticket.save();

  const populated = await populateTicket(Ticket.findById(ticket._id));
  return res.status(200).json({
    success: true,
    message: status === previousStatus ? 'Ticket status unchanged' : 'Ticket status updated successfully',
    data: { ticket: populated, previousStatus, newStatus: status },
  });
});

// Same access scoping as the ticket list: technicians only ever see their own tickets.
const scopedTicketFilter = (req) => {
  const filter = {};
  if (req.user.role === 'technician') filter.assignedTechnician = req.user._id;
  else if (req.query.assignedTechnician) filter.assignedTechnician = req.query.assignedTechnician;
  return filter;
};

// GET /api/tickets/stats — counts by status/priority + total estimated cost (access-scoped)
const getTicketStats = asyncHandler(async (req, res) => {
  const tickets = await Ticket.find(scopedTicketFilter(req))
    .select('status priority estimatedCost expectedDate assignedTechnician')
    .populate('assignedTechnician', 'name email');
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const byPriority = Object.fromEntries(PRIORITIES.map((p) => [p, 0]));
  const byTechMap = new Map();
  const now = Date.now();
  let totalEstimatedCost = 0;
  let overdueCount = 0;
  for (const t of tickets) {
    byStatus[t.status] = (byStatus[t.status] || 0) + 1;
    const pr = t.priority || 'Medium';
    byPriority[pr] = (byPriority[pr] || 0) + 1;
    totalEstimatedCost += t.estimatedCost || 0;
    if (t.expectedDate && t.status !== 'Delivered' && new Date(t.expectedDate).getTime() < now) overdueCount += 1;
    const tech = t.assignedTechnician || {};
    const techId = String(tech._id || tech || 'unknown');
    const row = byTechMap.get(techId) || { technicianId: techId, name: tech.name || 'Unassigned', email: tech.email || '', assigned: 0, inProgress: 0, completed: 0 };
    row.assigned += 1;
    if (t.status === 'Diagnosing' || t.status === 'Repairing') row.inProgress += 1;
    if (t.status === 'Completed' || t.status === 'Delivered') row.completed += 1;
    byTechMap.set(techId, row);
  }
  const byTechnician = [...byTechMap.values()].sort((a, b) => b.assigned - a.assigned);
  return res.status(200).json({
    success: true,
    data: {
      stats: {
        totalTickets: tickets.length,
        byStatus,
        byPriority,
        byTechnician,
        overdueCount,
        inProgress: byStatus.Diagnosing + byStatus.Repairing,
        completedOrDelivered: byStatus.Completed + byStatus.Delivered,
        totalEstimatedCost,
      },
    },
  });
});

const csvEscape = (value) => {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

// GET /api/tickets/export — CSV download of tickets (access-scoped, same rule as the list)
const exportTicketsCSV = asyncHandler(async (req, res) => {
  const tickets = await populateTicket(Ticket.find(scopedTicketFilter(req))).sort({ createdAt: -1 });
  const headers = ['ticketNumber', 'customerName', 'phoneNumber', 'brand', 'model', 'imei', 'assignedTechnician', 'repairDescription', 'status', 'priority', 'estimatedCost', 'createdAt'];
  const lines = [headers.join(',')];
  for (const t of tickets) {
    const d = t.device || {};
    const tech = t.assignedTechnician || {};
    lines.push([
      t.ticketNumber,
      t.customerName || d.customerName || '',
      t.phoneNumber || d.phoneNumber || '',
      d.brand || '',
      d.model || '',
      d.imei || '',
      tech.name || '',
      t.repairDescription || '',
      t.status,
      t.priority || 'Medium',
      t.estimatedCost || 0,
      t.createdAt ? new Date(t.createdAt).toISOString() : '',
    ].map(csvEscape).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="repair-tickets.csv"');
  return res.status(200).send(lines.join('\n'));
});

// DELETE /api/tickets/:id  (admin only — enforced in routes)
const deleteTicket = asyncHandler(async (req, res) => {
  const ticket = await findTicketOr404(req.params.id);
  await ticket.deleteOne();
  return res.status(200).json({ success: true, message: 'Ticket deleted successfully', data: { id: ticket._id } });
});

module.exports = { createTicket, getTickets, getTicketById, updateTicket, updateTicketStatus, getTicketStats, exportTicketsCSV, deleteTicket };
