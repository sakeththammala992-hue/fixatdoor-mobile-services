// MEMBER 3 — SAKETH (252U1R7090): Device CRUD.
// MEMBER 4 — SUKUMAR (252U1R7059): IMEI + required-field validation.
// Upgraded with customer ownership scoping, device metadata (color, purchaseDate,
// warrantyStatus), and device repair history endpoint.
const Device = require('../../database/models/Device');
const Ticket = require('../../database/models/Ticket');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError, isDeviceAccessible } = require('../middleware/authMiddleware');

const IMEI_REGEX = Device.IMEI_REGEX;
const UPDATABLE_FIELDS = [
  'customerName',
  'phoneNumber',
  'brand',
  'model',
  'imei',
  'problem',
  'color',
  'purchaseDate',
  'warrantyStatus',
];

const assertValidImei = (imei) => {
  if (imei === undefined || imei === null || String(imei).trim() === '') {
    throw httpError(400, 'IMEI number is required');
  }
  if (!IMEI_REGEX.test(String(imei).trim())) {
    throw httpError(400, 'IMEI must be exactly 15 digits (numeric characters only)');
  }
};

const assertRequired = (body, fields) => {
  const missing = fields.filter(
    (f) => body[f] === undefined || body[f] === null || String(body[f]).trim() === ''
  );
  if (missing.length) throw httpError(400, `Missing required field(s): ${missing.join(', ')}`);
};

const findDeviceOr404 = async (id) => {
  const device = await Device.findById(id).populate('customer', 'name email phone');
  if (!device) throw httpError(404, `Device not found with id "${id}"`);
  return device;
};

// POST /api/devices
const createDevice = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const isCustomer = req.user.role === 'customer';

  const payload = {
    customerName: body.customerName || (isCustomer ? req.user.name : ''),
    phoneNumber: body.phoneNumber || (isCustomer ? req.user.phone || 'Not provided' : ''),
    brand: body.brand,
    model: body.model,
    imei: body.imei,
    problem: body.problem || (isCustomer ? 'General inspection / repair' : ''),
  };

  assertRequired(payload, ['customerName', 'phoneNumber', 'brand', 'model', 'imei', 'problem']);
  assertValidImei(payload.imei);

  const imei = String(payload.imei).trim();
  if (await Device.findOne({ imei })) {
    throw httpError(409, `A device with IMEI "${imei}" already exists. IMEI numbers must be unique`);
  }

  let purchaseDate = null;
  if (body.purchaseDate) {
    const parsed = new Date(body.purchaseDate);
    if (Number.isNaN(parsed.getTime())) throw httpError(400, 'Purchase date must be a valid date');
    purchaseDate = parsed;
  }

  const device = await Device.create({
    customer: isCustomer ? req.user._id : body.customer || null,
    customerName: String(payload.customerName).trim(),
    phoneNumber: String(payload.phoneNumber).trim(),
    brand: String(payload.brand).trim(),
    model: String(payload.model).trim(),
    imei,
    color: body.color ? String(body.color).trim() : '',
    purchaseDate,
    warrantyStatus: ['In Warranty', 'Out of Warranty', 'Unknown'].includes(body.warrantyStatus)
      ? body.warrantyStatus
      : 'Unknown',
    problem: String(payload.problem).trim(),
    createdBy: req.user._id,
  });

  return res.status(201).json({
    success: true,
    message: 'Device registered successfully',
    data: { device },
  });
});

// GET /api/devices (?page=&limit=&search=&brand=&customer=)
const getDevices = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role === 'customer') {
    filter.$or = [{ customer: req.user._id }, { createdBy: req.user._id }];
  } else if (req.query.customer) {
    filter.customer = req.query.customer;
  }

  if (req.query.brand) filter.brand = new RegExp(String(req.query.brand).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (req.query.search) {
    const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const searchCond = [{ customerName: rx }, { imei: rx }, { model: rx }, { brand: rx }];
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: searchCond }];
      delete filter.$or;
    } else {
      filter.$or = searchCond;
    }
  }

  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const total = await Device.countDocuments(filter);
  const devices = await Device.find(filter)
    .populate('createdBy', 'name email role')
    .populate('customer', 'name email phone')
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit);

  return res.status(200).json({
    success: true,
    count: devices.length,
    total,
    page,
    pages: Math.max(Math.ceil(total / limit), 1),
    data: { devices },
  });
});

// GET /api/devices/:id
const getDeviceById = asyncHandler(async (req, res) => {
  const device = await findDeviceOr404(req.params.id);
  if (!isDeviceAccessible(req.user, device)) {
    throw httpError(403, 'Forbidden. You can only view your own registered devices');
  }
  return res.status(200).json({ success: true, data: { device } });
});

// GET /api/devices/:id/history — repair ticket history for a device
const getDeviceHistory = asyncHandler(async (req, res) => {
  const device = await findDeviceOr404(req.params.id);
  if (!isDeviceAccessible(req.user, device)) {
    throw httpError(403, 'Forbidden. You can only view history for your own devices');
  }
  const ticketFilter = { device: device._id };
  if (req.user.role === 'technician') ticketFilter.assignedTechnician = req.user._id;
  if (req.user.role === 'customer') ticketFilter.customer = req.user._id;

  const query = Ticket.find(ticketFilter)
    .populate('assignedTechnician', 'name email role')
    .sort({ createdAt: -1 });
  if (req.user.role === 'customer') query.select('-internalNotes');

  const tickets = await query;
  return res.status(200).json({ success: true, count: tickets.length, data: { device, tickets } });
});

// PUT /api/devices/:id (creator, owning customer, or admin)
const updateDevice = asyncHandler(async (req, res) => {
  const device = await findDeviceOr404(req.params.id);
  const isAdmin = req.user.role === 'admin';
  const isCreator = device.createdBy && String(device.createdBy) === String(req.user._id);
  const isOwner = device.customer && String(device.customer._id || device.customer) === String(req.user._id);
  if (!isAdmin && !isCreator && !isOwner) {
    throw httpError(403, 'Forbidden. Only the device owner or an admin can update it');
  }

  const body = req.body || {};
  if (body.imei !== undefined) {
    assertValidImei(body.imei);
    const imei = String(body.imei).trim();
    const duplicate = await Device.findOne({ imei, _id: { $ne: device._id } });
    if (duplicate) throw httpError(409, `A device with IMEI "${imei}" already exists. IMEI numbers must be unique`);
  }

  if (body.purchaseDate !== undefined) {
    if (body.purchaseDate === null || body.purchaseDate === '') {
      device.purchaseDate = null;
    } else {
      const parsed = new Date(body.purchaseDate);
      if (Number.isNaN(parsed.getTime())) throw httpError(400, 'Purchase date must be a valid date');
      device.purchaseDate = parsed;
    }
  }

  for (const field of UPDATABLE_FIELDS) {
    if (field === 'purchaseDate') continue;
    if (body[field] !== undefined) {
      device[field] = typeof body[field] === 'string' ? body[field].trim() : body[field];
    }
  }
  await device.save();

  return res.status(200).json({ success: true, message: 'Device updated successfully', data: { device } });
});

// DELETE /api/devices/:id
// Admin: any device with no tickets.
// Customer: own device only, when no active/linked tickets prevent removal.
const deleteDevice = asyncHandler(async (req, res) => {
  const device = await findDeviceOr404(req.params.id);

  if (req.user.role === 'technician') {
    throw httpError(403, 'Forbidden. Only admins or the device owner can remove a device');
  }
  if (req.user.role === 'customer' && !isDeviceAccessible(req.user, device)) {
    throw httpError(403, 'Forbidden. You can only remove your own devices');
  }

  const activeTicketCount = await Ticket.countDocuments({
    device: device._id,
    status: { $ne: 'Delivered' },
  });
  if (activeTicketCount > 0) {
    throw httpError(
      409,
      `Cannot delete device: ${activeTicketCount} active repair ticket(s) still reference it. Wait until repairs are completed and delivered.`
    );
  }

  const totalTicketCount = await Ticket.countDocuments({ device: device._id });
  if (totalTicketCount > 0 && req.user.role === 'admin') {
    throw httpError(
      409,
      `Cannot delete device: ${totalTicketCount} repair ticket(s) still reference it. Delete those tickets first.`
    );
  }
  if (totalTicketCount > 0 && req.user.role === 'customer') {
    throw httpError(
      409,
      'Cannot remove a device that has historical repair tickets. Contact the shop administrator.'
    );
  }

  await device.deleteOne();
  return res.status(200).json({ success: true, message: 'Device deleted successfully', data: { id: device._id } });
});

module.exports = {
  createDevice,
  getDevices,
  getDeviceById,
  getDeviceHistory,
  updateDevice,
  deleteDevice,
};
