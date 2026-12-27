// Spare Parts Inventory Controller (optional module kept separate from Device/Ticket records)
const InventoryPart = require('../../database/models/InventoryPart');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError } = require('../middleware/authMiddleware');

// GET /api/inventory — Admin & Technician read access
const getParts = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.category && InventoryPart.PART_CATEGORIES.includes(req.query.category)) {
    filter.category = req.query.category;
  }
  if (req.query.search) {
    const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { partNumber: rx }, { supplier: rx }];
  }

  let parts = await InventoryPart.find(filter)
    .populate('stockHistory.adjustedBy', 'name role')
    .sort({ name: 1 });

  if (req.query.lowStock === 'true') {
    parts = parts.filter((p) => p.quantity <= p.minStockLevel);
  }

  const lowStockCount = parts.filter((p) => p.quantity <= p.minStockLevel).length;
  return res.status(200).json({
    success: true,
    count: parts.length,
    lowStockCount,
    data: { parts },
  });
});

// POST /api/inventory — Admin only
const createPart = asyncHandler(async (req, res) => {
  const { name, category, partNumber, quantity, minStockLevel, purchasePrice, sellingPrice, supplier } = req.body || {};
  if (!name || !partNumber) {
    throw httpError(400, 'Part name and part number are required');
  }
  const normalizedNo = String(partNumber).trim().toUpperCase();
  if (await InventoryPart.findOne({ partNumber: normalizedNo })) {
    throw httpError(409, `A spare part with part number "${normalizedNo}" already exists`);
  }

  const qty = Number(quantity ?? 0);
  if (Number.isNaN(qty) || qty < 0) throw httpError(400, 'Quantity must be a non-negative number');

  const part = await InventoryPart.create({
    name: String(name).trim(),
    category: InventoryPart.PART_CATEGORIES.includes(category) ? category : 'Other',
    partNumber: normalizedNo,
    quantity: qty,
    minStockLevel: Math.max(0, Number(minStockLevel ?? 5)),
    purchasePrice: Math.max(0, Number(purchasePrice ?? 0)),
    sellingPrice: Math.max(0, Number(sellingPrice ?? 0)),
    supplier: supplier ? String(supplier).trim() : '',
    stockHistory: qty > 0
      ? [{ change: qty, type: 'add', reason: 'Initial stock', adjustedBy: req.user._id }]
      : [],
  });

  return res.status(201).json({
    success: true,
    message: 'Spare part added to inventory',
    data: { part },
  });
});

// PUT /api/inventory/:id — Admin only
const updatePart = asyncHandler(async (req, res) => {
  const part = await InventoryPart.findById(req.params.id);
  if (!part) throw httpError(404, 'Spare part not found');

  const { name, category, minStockLevel, purchasePrice, sellingPrice, supplier } = req.body || {};
  if (name !== undefined && String(name).trim()) part.name = String(name).trim();
  if (category !== undefined && InventoryPart.PART_CATEGORIES.includes(category)) part.category = category;
  if (minStockLevel !== undefined) part.minStockLevel = Math.max(0, Number(minStockLevel));
  if (purchasePrice !== undefined) part.purchasePrice = Math.max(0, Number(purchasePrice));
  if (sellingPrice !== undefined) part.sellingPrice = Math.max(0, Number(sellingPrice));
  if (supplier !== undefined) part.supplier = String(supplier).trim();

  await part.save();
  return res.status(200).json({
    success: true,
    message: 'Spare part updated',
    data: { part },
  });
});

// POST /api/inventory/:id/adjust — Admin only
const adjustStock = asyncHandler(async (req, res) => {
  const part = await InventoryPart.findById(req.params.id);
  if (!part) throw httpError(404, 'Spare part not found');

  const { change, reason, type } = req.body || {};
  const delta = Number(change);
  if (Number.isNaN(delta) || delta === 0) {
    throw httpError(400, 'Adjustment change must be a non-zero number');
  }
  const nextQty = part.quantity + delta;
  if (nextQty < 0) {
    throw httpError(400, `Insufficient stock. Available: ${part.quantity}, requested change: ${delta}`);
  }

  part.quantity = nextQty;
  part.stockHistory.push({
    change: delta,
    type: ['add', 'remove', 'ticket', 'adjust'].includes(type) ? type : delta > 0 ? 'add' : 'remove',
    reason: reason ? String(reason).trim() : 'Manual adjustment',
    adjustedBy: req.user._id,
    adjustedAt: new Date(),
  });
  await part.save();

  return res.status(200).json({
    success: true,
    message: `Stock updated to ${part.quantity}`,
    data: { part },
  });
});

// DELETE /api/inventory/:id — Admin only
const deletePart = asyncHandler(async (req, res) => {
  const part = await InventoryPart.findById(req.params.id);
  if (!part) throw httpError(404, 'Spare part not found');
  await part.deleteOne();
  return res.status(200).json({
    success: true,
    message: 'Spare part removed',
    data: { id: part._id },
  });
});

module.exports = { getParts, createPart, updatePart, adjustStock, deletePart };
