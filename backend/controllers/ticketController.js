// MEMBER 3 — SAKETH (252U1R7090): Ticket CRUD + LIMIT RULE enforcement.
// MEMBER 2 — BHANU PRAKASH (252U1R7057): ACCESS RULE applied server-side for
// admin (all), technician (assigned only), and customer (own only).
// Upgraded with:
// - Customer repair booking, tracking, history & invoice generation
// - Strict technician single-stage forward workflow (no skipping, no Delivered)
// - Admin payment management, technician reassignment & business analytics
// - Internal vs customer-visible notes (internalNotes stripped for customers)
// - Spare parts deduction tied to InventoryPart
// - Delivered ticket edit protection
const Ticket = require('../../database/models/Ticket');
const Device = require('../../database/models/Device');
const User = require('../../database/models/User');
const InventoryPart = require('../../database/models/InventoryPart');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError, isTicketAccessible } = require('../middleware/authMiddleware');
const { STATUSES, getStatusIndex, isValidStatus, validateTransition } = require('../utils/statusTransitions');
const { createNotification, statusToNotificationMeta } = require('../utils/notifications');

const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];

const populateTicket = (query, isCustomer = false) => {
  if (isCustomer) {
    query = query.select('-internalNotes');
  }
  return query
    .populate('device')
    .populate('customer', 'name email phone address')
    .populate('assignedTechnician', 'name email role phone specialization')
    .populate('createdBy', 'name email role')
    .populate('statusHistory.changedBy', 'name email role')
    .populate('customerNotes.addedBy', 'name role')
    .populate(isCustomer ? 'device' : 'internalNotes.addedBy', isCustomer ? undefined : 'name role');
};

const safePopulateTicket = (query, isCustomer = false) => {
  if (isCustomer) {
    return query
      .select('-internalNotes')
      .populate('device')
      .populate('customer', 'name email phone address')
      .populate('assignedTechnician', 'name email role phone specialization')
      .populate('createdBy', 'name email role')
      .populate('statusHistory.changedBy', 'name email role')
      .populate('customerNotes.addedBy', 'name role');
  }
  return query
    .populate('device')
    .populate('customer', 'name email phone address')
    .populate('assignedTechnician', 'name email role phone specialization')
    .populate('createdBy', 'name email role')
    .populate('statusHistory.changedBy', 'name email role')
    .populate('customerNotes.addedBy', 'name role')
    .populate('internalNotes.addedBy', 'name role');
};

const assertTicketAccess = (req, ticket) => {
  if (!isTicketAccessible(req.user, ticket)) {
    if (req.user.role === 'customer') {
      throw httpError(403, 'Forbidden. Customers can only access their own repair tickets');
    }
    throw httpError(403, 'Forbidden. Technicians can only access tickets assigned to them');
  }
};

const findTicketOr404 = async (id) => {
  const ticket = await Ticket.findById(id);
  if (!ticket) throw httpError(404, `Ticket not found with id "${id}"`);
  return ticket;
};

const assertAssigneeIsTechnician = async (technicianId) => {
  const technician = await User.findById(technicianId);
  if (!technician) throw httpError(400, `Assigned technician not found with id "${technicianId}"`);
  if (technician.role !== 'technician') {
    throw httpError(400, 'Tickets can only be assigned to a user with the "technician" role');
  }
  if (technician.isActive === false) {
    throw httpError(400, 'Cannot assign a ticket to a deactivated technician account');
  }
  return technician;
};

const assertValidPriority = (priority) => {
  if (!PRIORITIES.includes(priority)) {
    throw httpError(400, `Invalid priority "${priority}". Valid priorities: ${PRIORITIES.join(', ')}`);
  }
};

const assertValidCost = (cost, label = 'Cost') => {
  if (Number.isNaN(Number(cost)) || Number(cost) < 0) {
    throw httpError(400, `${label} must be a non-negative number`);
  }
};

const assertValidDate = (value, label = 'Date') => {
  if (value === null || value === '') return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw httpError(400, `${label} must be a valid date`);
  return d;
};

const generateInvoiceNumber = () =>
  `INV-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(
    Math.random() * 100
  )
    .toString()
    .padStart(2, '0')}`;

// POST /api/tickets
const createTicket = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const {
    device,
    assignedTechnician,
    repairDescription,
    problemCategory,
    damageDetails,
    serviceType,
    preferredDate,
    deviceImages,
    priority,
    estimatedCost,
    expectedDate,
    phoneNumber,
    customerName,
  } = body;

  const isCustomer = req.user.role === 'customer';
  if (!device || !repairDescription || !String(repairDescription).trim()) {
    throw httpError(400, 'device and repairDescription are required');
  }

  const deviceDoc = await Device.findById(device);
  if (!deviceDoc) throw httpError(404, `Device not found with id "${device}"`);

  if (isCustomer) {
    const ownsDevice =
      (deviceDoc.customer && String(deviceDoc.customer) === String(req.user._id)) ||
      (deviceDoc.createdBy && String(deviceDoc.createdBy) === String(req.user._id));
    if (!ownsDevice) {
      throw httpError(403, 'Forbidden. You can only book repairs for your own registered devices');
    }
    if (deviceImages && (!Array.isArray(deviceImages) || deviceImages.length > 4)) {
      throw httpError(400, 'deviceImages must be an array with at most 4 items');
    }

    const ticket = await Ticket.create({
      device: deviceDoc._id,
      customer: req.user._id,
      customerName: customerName ? String(customerName).trim() : deviceDoc.customerName || req.user.name,
      phoneNumber: phoneNumber ? String(phoneNumber).trim() : deviceDoc.phoneNumber || req.user.phone || '',
      assignedTechnician: null,
      createdBy: req.user._id,
      repairDescription: String(repairDescription).trim(),
      problemCategory: Ticket.PROBLEM_CATEGORIES.includes(problemCategory) ? problemCategory : 'Other',
      damageDetails: damageDetails ? String(damageDetails).trim() : '',
      serviceType: Ticket.SERVICE_TYPES.includes(serviceType) ? serviceType : 'In-Store',
      preferredDate: preferredDate ? assertValidDate(preferredDate, 'Preferred date') : null,
      deviceImages: Array.isArray(deviceImages) ? deviceImages.slice(0, 4) : [],
      priority: 'Medium',
      estimatedCost: 0,
      status: 'Received',
      statusHistory: [{ status: 'Received', changedBy: req.user._id, note: 'Repair booking submitted by customer' }],
    });

    await createNotification({
      recipient: req.user._id,
      ticket: ticket._id,
      type: 'booking',
      title: `Booking confirmed (${ticket.ticketNumber})`,
      message: `We received your repair booking for ${deviceDoc.brand} ${deviceDoc.model}. Our team will assign a technician shortly.`,
    });

    const populated = await safePopulateTicket(Ticket.findById(ticket._id), true);
    return res.status(201).json({
      success: true,
      message: 'Repair booking created successfully',
      data: { ticket: populated },
    });
  }

  // Admin / Technician direct ticket creation
  if (!assignedTechnician) {
    throw httpError(400, 'device, assignedTechnician and repairDescription are required');
  }
  if (priority !== undefined) assertValidPriority(priority);
  if (estimatedCost !== undefined) assertValidCost(estimatedCost, 'Estimated cost');
  if (expectedDate !== undefined) assertValidDate(expectedDate, 'Expected date');
  if (req.user.role === 'technician' && String(assignedTechnician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. Technicians can only create tickets assigned to themselves');
  }

  await assertAssigneeIsTechnician(assignedTechnician);

  const ticket = await Ticket.create({
    device: deviceDoc._id,
    customer: deviceDoc.customer || null,
    customerName: deviceDoc.customerName,
    phoneNumber: deviceDoc.phoneNumber,
    assignedTechnician,
    createdBy: req.user._id,
    repairDescription: String(repairDescription).trim(),
    problemCategory: Ticket.PROBLEM_CATEGORIES.includes(problemCategory) ? problemCategory : 'Other',
    damageDetails: damageDetails ? String(damageDetails).trim() : '',
    serviceType: Ticket.SERVICE_TYPES.includes(serviceType) ? serviceType : 'In-Store',
    priority: priority || 'Medium',
    estimatedCost: estimatedCost !== undefined ? Number(estimatedCost) : 0,
    expectedDate: expectedDate ? new Date(expectedDate) : null,
    invoiceNumber: generateInvoiceNumber(),
    statusHistory: [{ status: 'Received', changedBy: req.user._id, note: 'Ticket created' }],
    status: 'Received',
  });

  if (deviceDoc.customer) {
    await createNotification({
      recipient: deviceDoc.customer,
      ticket: ticket._id,
      type: 'booking',
      title: `Repair ticket created (${ticket.ticketNumber})`,
      message: `A repair ticket has been opened for your ${deviceDoc.brand} ${deviceDoc.model}.`,
    });
  }
  if (String(assignedTechnician) !== String(req.user._id)) {
    await createNotification({
      recipient: assignedTechnician,
      ticket: ticket._id,
      type: 'assignment',
      title: `New assignment (${ticket.ticketNumber})`,
      message: `You have been assigned repair ticket ${ticket.ticketNumber} (${deviceDoc.brand} ${deviceDoc.model}).`,
    });
  }

  const populated = await safePopulateTicket(Ticket.findById(ticket._id), false);
  return res.status(201).json({
    success: true,
    message: 'Repair ticket created successfully',
    data: { ticket: populated },
  });
});

const scopedTicketFilter = (req) => {
  const filter = {};
  if (req.user.role === 'technician') {
    filter.assignedTechnician = req.user._id;
  } else if (req.user.role === 'customer') {
    filter.customer = req.user._id;
  } else if (req.query.assignedTechnician) {
    filter.assignedTechnician = req.query.assignedTechnician;
  }
  if (req.user.role === 'admin' && req.query.customer) {
    filter.customer = req.query.customer;
  }
  return filter;
};

// GET /api/tickets
const getTickets = asyncHandler(async (req, res) => {
  const filter = scopedTicketFilter(req);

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
  if (req.query.paymentStatus && Ticket.PAYMENT_STATUSES.includes(req.query.paymentStatus)) {
    filter.paymentStatus = req.query.paymentStatus;
  }
  if (req.query.overdue === 'true') {
    filter.expectedDate = { $lt: new Date() };
    filter.status = { $ne: 'Delivered' };
  }
  if (req.query.device) filter.device = req.query.device;
  if (req.query.search) {
    const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ ticketNumber: rx }, { customerName: rx }, { phoneNumber: rx }, { repairDescription: rx }];
  }

  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const total = await Ticket.countDocuments(filter);
  const isCustomer = req.user.role === 'customer';

  const tickets = await safePopulateTicket(Ticket.find(filter), isCustomer)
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
  const populated = await safePopulateTicket(Ticket.findById(ticket._id), req.user.role === 'customer');
  return res.status(200).json({ success: true, data: { ticket: populated } });
});

// PUT /api/tickets/:id
const updateTicket = asyncHandler(async (req, res) => {
  if (req.user.role === 'customer') {
    throw httpError(403, 'Forbidden. Customers cannot modify repair tickets');
  }

  const ticket = await findTicketOr404(req.params.id);
  assertTicketAccess(req, ticket);

  const body = req.body || {};
  if (body.status !== undefined && body.status !== ticket.status) {
    throw httpError(400, 'Use PATCH /api/tickets/:id/status to change ticket status (statuses move forward only)');
  }

  // Delivered ticket limit rule: cannot edit repair details once delivered.
  // Admin may still settle pending payment fields only.
  const isPaymentOnlyUpdate =
    Object.keys(body).length > 0 &&
    Object.keys(body).every((k) => ['paymentStatus', 'paymentMethod', 'paymentDate', 'finalCost'].includes(k));
  if (ticket.status === 'Delivered' && !(req.user.role === 'admin' && isPaymentOnlyUpdate)) {
    throw httpError(400, 'Delivered tickets are locked and cannot be edited (only payment settlement is allowed by admin)');
  }

  const isAdmin = req.user.role === 'admin';
  const prevTechId = ticket.assignedTechnician ? String(ticket.assignedTechnician) : '';
  const prevPaymentStatus = ticket.paymentStatus;

  if (body.assignedTechnician !== undefined) {
    if (!isAdmin && String(body.assignedTechnician) !== String(req.user._id)) {
      throw httpError(403, 'Forbidden. Technicians cannot reassign tickets to another technician');
    }
    await assertAssigneeIsTechnician(body.assignedTechnician);
    ticket.assignedTechnician = body.assignedTechnician;
    if (String(body.assignedTechnician) !== prevTechId) {
      ticket.assignmentAccepted = false;
      await createNotification({
        recipient: body.assignedTechnician,
        ticket: ticket._id,
        type: 'assignment',
        title: `Ticket assigned (${ticket.ticketNumber})`,
        message: `You have been assigned ticket ${ticket.ticketNumber}. Please review and accept the assignment.`,
      });
    }
  }

  if (body.device !== undefined && isAdmin) {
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
    if (!isAdmin) throw httpError(403, 'Forbidden. Only admins can set estimated costs');
    assertValidCost(body.estimatedCost, 'Estimated cost');
    ticket.estimatedCost = Number(body.estimatedCost);
  }
  if (body.finalCost !== undefined) {
    if (!isAdmin) throw httpError(403, 'Forbidden. Only admins can set final costs');
    assertValidCost(body.finalCost, 'Final cost');
    ticket.finalCost = Number(body.finalCost);
  }
  if (body.expectedDate !== undefined) {
    ticket.expectedDate = assertValidDate(body.expectedDate, 'Expected date');
  }
  if (body.assignmentAccepted !== undefined) {
    ticket.assignmentAccepted = Boolean(body.assignmentAccepted);
  }
  if (body.diagnosisNotes !== undefined) ticket.diagnosisNotes = String(body.diagnosisNotes).trim();
  if (body.problemFound !== undefined) ticket.problemFound = String(body.problemFound).trim();
  if (body.completionNotes !== undefined) ticket.completionNotes = String(body.completionNotes).trim();

  if (isAdmin) {
    if (body.paymentStatus !== undefined) {
      if (!Ticket.PAYMENT_STATUSES.includes(body.paymentStatus)) {
        throw httpError(400, `Invalid paymentStatus. Valid values: ${Ticket.PAYMENT_STATUSES.join(', ')}`);
      }
      ticket.paymentStatus = body.paymentStatus;
      if (body.paymentStatus === 'Paid' && !ticket.paymentDate) ticket.paymentDate = new Date();
      if (!ticket.invoiceNumber) ticket.invoiceNumber = generateInvoiceNumber();
    }
    if (body.paymentMethod !== undefined) {
      if (!Ticket.PAYMENT_METHODS.includes(body.paymentMethod)) {
        throw httpError(400, `Invalid paymentMethod. Valid values: ${Ticket.PAYMENT_METHODS.join(', ')}`);
      }
      ticket.paymentMethod = body.paymentMethod;
    }
    if (body.paymentDate !== undefined) {
      ticket.paymentDate = assertValidDate(body.paymentDate, 'Payment date');
    }
  }

  await ticket.save();

  if (isAdmin && body.paymentStatus && body.paymentStatus !== prevPaymentStatus && ticket.customer) {
    await createNotification({
      recipient: ticket.customer,
      ticket: ticket._id,
      type: 'payment',
      title: `Payment update (${ticket.ticketNumber})`,
      message: `Payment status for ticket ${ticket.ticketNumber} is now ${ticket.paymentStatus}${
        ticket.finalCost ? ` (₹${ticket.finalCost})` : ''
      }.`,
    });
  }

  const populated = await safePopulateTicket(Ticket.findById(ticket._id), false);
  return res.status(200).json({
    success: true,
    message: 'Ticket updated successfully',
    data: { ticket: populated },
  });
});

// PATCH /api/tickets/:id/status — LIMIT RULE + role checks
const updateTicketStatus = asyncHandler(async (req, res) => {
  if (req.user.role === 'customer') {
    throw httpError(403, 'Forbidden. Customers cannot change repair status');
  }

  const { status, note } = req.body || {};
  if (!status) throw httpError(400, 'status is required');
  if (!isValidStatus(status)) {
    throw httpError(400, `Invalid status "${status}". Valid statuses: ${STATUSES.join(', ')}`);
  }

  const ticket = await findTicketOr404(req.params.id);
  assertTicketAccess(req, ticket);

  const previousStatus = ticket.status;
  const check = validateTransition(previousStatus, status);
  if (!check.valid) throw httpError(400, check.message);

  // Additional technician workflow enforcement:
  // Technicians cannot mark Delivered and cannot skip stages forward.
  if (req.user.role === 'technician' && status !== previousStatus) {
    if (status === 'Delivered') {
      throw httpError(403, 'Forbidden. Only administrators can mark a repair ticket as Delivered');
    }
    const diff = getStatusIndex(status) - getStatusIndex(previousStatus);
    if (diff > 1) {
      throw httpError(
        400,
        `Technicians cannot skip stages. Advance one step at a time from "${previousStatus}" (${STATUSES.join(' -> ')})`
      );
    }
  }

  ticket.status = status;
  if (status !== previousStatus) {
    ticket.statusHistory.push({
      status,
      changedBy: req.user._id,
      changedAt: new Date(),
      note: note ? String(note).trim() : '',
    });
    if (status === 'Completed' && !ticket.completedAt) ticket.completedAt = new Date();
    if (status === 'Delivered' && !ticket.deliveredAt) ticket.deliveredAt = new Date();
  }
  await ticket.save();

  if (status !== previousStatus && ticket.customer) {
    const meta = statusToNotificationMeta(status, ticket.ticketNumber);
    if (meta) {
      await createNotification({
        recipient: ticket.customer,
        ticket: ticket._id,
        type: meta.type,
        title: meta.title,
        message: note ? `${meta.message} Note: ${String(note).trim()}` : meta.message,
      });
    }
  }

  const populated = await safePopulateTicket(Ticket.findById(ticket._id), false);
  return res.status(200).json({
    success: true,
    message: status === previousStatus ? 'Ticket status unchanged' : 'Ticket status updated successfully',
    data: { ticket: populated, previousStatus, newStatus: status },
  });
});

// POST /api/tickets/:id/notes — Admin or assigned tech adds internal or customer-visible note
const addTicketNote = asyncHandler(async (req, res) => {
  if (req.user.role === 'customer') {
    throw httpError(403, 'Forbidden. Customers cannot add repair notes');
  }
  const ticket = await findTicketOr404(req.params.id);
  assertTicketAccess(req, ticket);

  const { text, visibility = 'customer' } = req.body || {};
  if (!text || !String(text).trim()) throw httpError(400, 'Note text is required');

  const noteObj = { text: String(text).trim(), addedBy: req.user._id, addedAt: new Date() };
  if (visibility === 'internal') {
    ticket.internalNotes.push(noteObj);
  } else {
    ticket.customerNotes.push(noteObj);
    if (ticket.customer) {
      await createNotification({
        recipient: ticket.customer,
        ticket: ticket._id,
        type: 'repair',
        title: `Update on ${ticket.ticketNumber}`,
        message: String(text).trim(),
      });
    }
  }
  await ticket.save();

  const populated = await safePopulateTicket(Ticket.findById(ticket._id), false);
  return res.status(201).json({ success: true, message: 'Note added', data: { ticket: populated } });
});

// POST /api/tickets/:id/parts — record spare part used on a ticket & deduct stock
const addPartToTicket = asyncHandler(async (req, res) => {
  if (req.user.role === 'customer') {
    throw httpError(403, 'Forbidden. Customers cannot record spare parts');
  }
  const ticket = await findTicketOr404(req.params.id);
  assertTicketAccess(req, ticket);
  if (ticket.status === 'Delivered') {
    throw httpError(400, 'Cannot add parts to a delivered ticket');
  }

  const { partId, name, quantity = 1, unitPrice } = req.body || {};
  const qty = Math.max(1, parseInt(quantity, 10) || 1);

  if (partId) {
    const part = await InventoryPart.findById(partId);
    if (!part) throw httpError(404, 'Inventory part not found');
    if (part.quantity < qty) {
      throw httpError(400, `Insufficient stock for ${part.name}. Available: ${part.quantity}`);
    }
    part.quantity -= qty;
    part.stockHistory.push({
      change: -qty,
      type: 'ticket',
      reason: `Used on ticket ${ticket.ticketNumber}`,
      ticket: ticket._id,
      adjustedBy: req.user._id,
      adjustedAt: new Date(),
    });
    await part.save();

    ticket.partsUsed.push({
      part: part._id,
      name: part.name,
      partNumber: part.partNumber,
      quantity: qty,
      unitPrice: unitPrice !== undefined ? Number(unitPrice) : part.sellingPrice || 0,
    });
  } else {
    if (!name || !String(name).trim()) throw httpError(400, 'Part name or inventory partId is required');
    ticket.partsUsed.push({
      name: String(name).trim(),
      partNumber: '',
      quantity: qty,
      unitPrice: Number(unitPrice || 0),
    });
  }

  await ticket.save();
  const populated = await safePopulateTicket(Ticket.findById(ticket._id), false);
  return res.status(201).json({ success: true, message: 'Part recorded on ticket', data: { ticket: populated } });
});

// GET /api/tickets/:id/invoice — downloadable/printable invoice JSON (access-scoped)
const getTicketInvoice = asyncHandler(async (req, res) => {
  const ticket = await findTicketOr404(req.params.id);
  assertTicketAccess(req, ticket);
  const populated = await safePopulateTicket(Ticket.findById(ticket._id), req.user.role === 'customer');

  const partsTotal = (populated.partsUsed || []).reduce(
    (sum, p) => sum + Number(p.unitPrice || 0) * Number(p.quantity || 1),
    0
  );
  const finalAmount = Number(populated.finalCost || 0) || Number(populated.estimatedCost || 0) || partsTotal;

  return res.status(200).json({
    success: true,
    data: {
      invoice: {
        invoiceNumber: populated.invoiceNumber || `INV-${populated.ticketNumber}`,
        issuedAt: new Date(),
        shop: {
          name: process.env.SHOP_NAME || 'FixAtDoor Mobile Services',
          address: process.env.SHOP_ADDRESS || 'Main Service Road, Tech Plaza',
          phone: process.env.SHOP_PHONE || '+91 90000 00000',
          email: process.env.SHOP_EMAIL || 'support@apexmobilecare.local',
        },
        ticketNumber: populated.ticketNumber,
        status: populated.status,
        customerName: populated.customerName || populated.device?.customerName || '',
        phoneNumber: populated.phoneNumber || populated.device?.phoneNumber || '',
        device: populated.device
          ? {
              brand: populated.device.brand,
              model: populated.device.model,
              imei: populated.device.imei,
              color: populated.device.color || '',
            }
          : null,
        repairDescription: populated.repairDescription,
        partsUsed: populated.partsUsed || [],
        partsTotal,
        estimatedCost: Number(populated.estimatedCost || 0),
        finalCost: finalAmount,
        paymentStatus: populated.paymentStatus || 'Pending',
        paymentMethod: populated.paymentMethod || 'Unpaid',
        paymentDate: populated.paymentDate || null,
        completedAt: populated.completedAt || null,
        deliveredAt: populated.deliveredAt || null,
      },
    },
  });
});

// GET /api/tickets/stats — role-scoped dashboard overview
const getTicketStats = asyncHandler(async (req, res) => {
  const filter = scopedTicketFilter(req);
  const tickets = await Ticket.find(filter)
    .select('status priority estimatedCost finalCost expectedDate assignedTechnician paymentStatus createdAt completedAt assignmentAccepted')
    .populate('assignedTechnician', 'name email specialization');

  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const byPriority = Object.fromEntries(PRIORITIES.map((p) => [p, 0]));
  const byTechMap = new Map();
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  let totalEstimatedCost = 0;
  let totalRevenue = 0;
  let monthlyRevenue = 0;
  let pendingPayments = 0;
  let overdueCount = 0;
  let newAssignments = 0;
  let highPriorityCount = 0;
  let completionHoursTotal = 0;
  let completionHoursCount = 0;

  for (const t of tickets) {
    byStatus[t.status] = (byStatus[t.status] || 0) + 1;
    const pr = t.priority || 'Medium';
    byPriority[pr] = (byPriority[pr] || 0) + 1;
    if (pr === 'High' || pr === 'Urgent') highPriorityCount += 1;

    const est = Number(t.estimatedCost || 0);
    const fin = Number(t.finalCost || 0) || est;
    totalEstimatedCost += est;

    if (t.paymentStatus === 'Paid') {
      totalRevenue += fin;
      if (t.createdAt && new Date(t.createdAt) >= monthStart) monthlyRevenue += fin;
    } else if (t.status !== 'Received' || fin > 0) {
      if (t.paymentStatus !== 'Waived') pendingPayments += 1;
    }

    if (t.expectedDate && t.status !== 'Delivered' && new Date(t.expectedDate).getTime() < now.getTime()) {
      overdueCount += 1;
    }
    if (t.status === 'Received' && !t.assignmentAccepted) newAssignments += 1;

    if (t.completedAt && t.createdAt) {
      const hrs = (new Date(t.completedAt).getTime() - new Date(t.createdAt).getTime()) / (1000 * 60 * 60);
      if (hrs >= 0) {
        completionHoursTotal += hrs;
        completionHoursCount += 1;
      }
    }

    if (req.user.role !== 'customer') {
      const tech = t.assignedTechnician;
      const techId = tech ? String(tech._id || tech) : 'unassigned';
      const row = byTechMap.get(techId) || {
        technicianId: techId,
        name: tech?.name || 'Unassigned',
        email: tech?.email || '',
        assigned: 0,
        inProgress: 0,
        completed: 0,
      };
      row.assigned += 1;
      if (t.status === 'Diagnosing' || t.status === 'Repairing') row.inProgress += 1;
      if (t.status === 'Completed' || t.status === 'Delivered') row.completed += 1;
      byTechMap.set(techId, row);
    }
  }

  const stats = {
    totalTickets: tickets.length,
    activeRepairs: tickets.filter((t) => t.status !== 'Completed' && t.status !== 'Delivered').length,
    byStatus,
    byPriority,
    overdueCount,
    inProgress: byStatus.Diagnosing + byStatus.Repairing,
    completedOrDelivered: byStatus.Completed + byStatus.Delivered,
    pendingPayments,
    totalEstimatedCost,
  };

  if (req.user.role === 'customer') {
    const totalDevices = await Device.countDocuments({
      $or: [{ customer: req.user._id }, { createdBy: req.user._id }],
    });
    stats.totalDevices = totalDevices;
  } else if (req.user.role === 'technician') {
    stats.byTechnician = [...byTechMap.values()];
    stats.newAssignments = newAssignments;
    stats.highPriorityCount = highPriorityCount;
    stats.avgCompletionHours = completionHoursCount ? Math.round((completionHoursTotal / completionHoursCount) * 10) / 10 : 0;
  } else {
    const [totalCustomers, totalDevices, parts] = await Promise.all([
      User.countDocuments({ role: 'customer' }),
      Device.countDocuments({}),
      InventoryPart.find({}).select('quantity minStockLevel'),
    ]);
    stats.totalCustomers = totalCustomers;
    stats.totalDevices = totalDevices;
    stats.totalRevenue = totalRevenue;
    stats.monthlyRevenue = monthlyRevenue;
    stats.byTechnician = [...byTechMap.values()].sort((a, b) => b.assigned - a.assigned);
    stats.lowStockCount = parts.filter((p) => p.quantity <= p.minStockLevel).length;
    stats.unassignedCount = tickets.filter((t) => !t.assignedTechnician && t.status !== 'Delivered').length;
  }

  return res.status(200).json({ success: true, data: { stats } });
});

const csvEscape = (value) => {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

// GET /api/tickets/export — CSV export (Admin: all, Tech: own only, Customer: 403)
const exportTicketsCSV = asyncHandler(async (req, res) => {
  if (req.user.role === 'customer') {
    throw httpError(403, 'Forbidden. Customers cannot export shop CSV reports');
  }

  const tickets = await safePopulateTicket(Ticket.find(scopedTicketFilter(req)), false).sort({ createdAt: -1 });
  const headers = [
    'ticketNumber',
    'customerName',
    'phoneNumber',
    'brand',
    'model',
    'imei',
    'assignedTechnician',
    'repairDescription',
    'status',
    'priority',
    'estimatedCost',
    'finalCost',
    'paymentStatus',
    'paymentMethod',
    'createdAt',
  ];
  const lines = [headers.join(',')];
  for (const t of tickets) {
    const d = t.device || {};
    const tech = t.assignedTechnician || {};
    lines.push(
      [
        t.ticketNumber,
        t.customerName || d.customerName || '',
        t.phoneNumber || d.phoneNumber || '',
        d.brand || '',
        d.model || '',
        d.imei || '',
        tech.name || 'Unassigned',
        t.repairDescription || '',
        t.status,
        t.priority || 'Medium',
        t.estimatedCost || 0,
        t.finalCost || 0,
        t.paymentStatus || 'Pending',
        t.paymentMethod || 'Unpaid',
        t.createdAt ? new Date(t.createdAt).toISOString() : '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="repair-tickets.csv"');
  return res.status(200).send(lines.join('\n'));
});

// DELETE /api/tickets/:id (admin only)
const deleteTicket = asyncHandler(async (req, res) => {
  const ticket = await findTicketOr404(req.params.id);
  await ticket.deleteOne();
  return res.status(200).json({ success: true, message: 'Ticket deleted successfully', data: { id: ticket._id } });
});

module.exports = {
  createTicket,
  getTickets,
  getTicketById,
  updateTicket,
  updateTicketStatus,
  addTicketNote,
  addPartToTicket,
  getTicketInvoice,
  getTicketStats,
  exportTicketsCSV,
  deleteTicket,
};
