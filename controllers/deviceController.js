// MEMBER 3 — SAKETH (252U1R7090): Device CRUD.
// MEMBER 4 — SUKUMAR (252U1R7059): IMEI + required-field validation with clear
// messages (400 for malformed IMEI, 409 for a duplicate IMEI).
// Permissions: any authenticated user may create/list/view; the creator or an
// admin may update; only an admin may delete, and a device that still has
// repair tickets cannot be deleted (409).
const Device = require('../models/Device');
const Ticket = require('../models/Ticket');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError } = require('../middleware/authMiddleware');

const IMEI_REGEX = Device.IMEI_REGEX;
const REQUIRED_FIELDS = ['customerName', 'phoneNumber', 'brand', 'model', 'imei', 'problem'];
const UPDATABLE_FIELDS = ['customerName', 'phoneNumber', 'brand', 'model', 'imei', 'problem'];

const assertValidImei = (imei) => {
  if (imei === undefined || imei === null || String(imei).trim() === '') {
    throw httpError(400, 'IMEI number is required');
  }
  if (!IMEI_REGEX.test(String(imei).trim())) {
    throw httpError(400, 'IMEI must be exactly 15 digits (numeric characters only)');
  }
};

const assertRequired = (body, fields) => {
  const missing = fields.filter((f) => body[f] === undefined || body[f] === null || String(body[f]).trim() === '');
  if (missing.length) throw httpError(400, `Missing required field(s): ${missing.join(', ')}`);
};

const findDeviceOr404 = async (id) => {
  const device = await Device.findById(id);
  if (!device) throw httpError(404, `Device not found with id "${id}"`);
  return device;
};

// POST /api/devices
const createDevice = asyncHandler(async (req, res) => {
  const body = req.body || {};
  assertRequired(body, REQUIRED_FIELDS);
  assertValidImei(body.imei);

  const imei = String(body.imei).trim();
  if (await Device.findOne({ imei })) {
    throw httpError(409, `A device with IMEI "${imei}" already exists. IMEI numbers must be unique`);
  }

  const device = await Device.create({
    customerName: String(body.customerName).trim(),
    phoneNumber: String(body.phoneNumber).trim(),
    brand: String(body.brand).trim(),
    model: String(body.model).trim(),
    imei,
    problem: String(body.problem).trim(),
    createdBy: req.user._id,
  });

  return res.status(201).json({ success: true, message: 'Device registered successfully', data: { device } });
});

// GET /api/devices  (?page=&limit=&search=&brand=)
const getDevices = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.brand) filter.brand = new RegExp(String(req.query.brand), 'i');
  if (req.query.search) {
    const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ customerName: rx }, { imei: rx }, { model: rx }];
  }

  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
  const total = await Device.countDocuments(filter);
  const devices = await Device.find(filter)
    .populate('createdBy', 'name email role')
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
  return res.status(200).json({ success: true, data: { device } });
});

// PUT /api/devices/:id  (creator or admin)
const updateDevice = asyncHandler(async (req, res) => {
  const device = await findDeviceOr404(req.params.id);
  const isAdmin = req.user.role === 'admin';
  const isCreator = device.createdBy && String(device.createdBy) === String(req.user._id);
  if (!isAdmin && !isCreator) {
    throw httpError(403, 'Forbidden. Only the user who registered this device or an admin can update it');
  }

  const body = req.body || {};
  if (body.imei !== undefined) {
    assertValidImei(body.imei);
    const imei = String(body.imei).trim();
    const duplicate = await Device.findOne({ imei, _id: { $ne: device._id } });
    if (duplicate) throw httpError(409, `A device with IMEI "${imei}" already exists. IMEI numbers must be unique`);
  }

  for (const field of UPDATABLE_FIELDS) {
    if (body[field] !== undefined) device[field] = typeof body[field] === 'string' ? body[field].trim() : body[field];
  }
  await device.save();

  return res.status(200).json({ success: true, message: 'Device updated successfully', data: { device } });
});

// DELETE /api/devices/:id  (admin only — enforced in routes; blocked while tickets exist)
const deleteDevice = asyncHandler(async (req, res) => {
  const device = await findDeviceOr404(req.params.id);
  const ticketCount = await Ticket.countDocuments({ device: device._id });
  if (ticketCount > 0) {
    throw httpError(409, `Cannot delete device: ${ticketCount} repair ticket(s) still reference it. Delete or finish those tickets first`);
  }
  await device.deleteOne();
  return res.status(200).json({ success: true, message: 'Device deleted successfully', data: { id: device._id } });
});

module.exports = { createDevice, getDevices, getDeviceById, updateDevice, deleteDevice };
