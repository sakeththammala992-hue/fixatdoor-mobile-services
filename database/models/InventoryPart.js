// Optional Spare Parts Inventory model (kept separate from Device & Ticket records)
const mongoose = require('mongoose');

const PART_CATEGORIES = [
  'Screen',
  'Battery',
  'Charging Port',
  'Motherboard',
  'Camera',
  'Speaker/Mic',
  'IC/Chip',
  'Housing',
  'Accessory',
  'Other',
];

const inventoryPartSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Part name is required'],
      trim: true,
    },
    category: {
      type: String,
      enum: PART_CATEGORIES,
      default: 'Other',
    },
    partNumber: {
      type: String,
      required: [true, 'Part number is required'],
      unique: true,
      trim: true,
      uppercase: true,
    },
    quantity: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'Quantity cannot be negative'],
    },
    minStockLevel: {
      type: Number,
      default: 5,
      min: [0, 'Minimum stock level cannot be negative'],
    },
    purchasePrice: {
      type: Number,
      default: 0,
      min: [0, 'Purchase price cannot be negative'],
    },
    sellingPrice: {
      type: Number,
      default: 0,
      min: [0, 'Selling price cannot be negative'],
    },
    supplier: {
      type: String,
      trim: true,
      default: '',
    },
    stockHistory: [
      {
        change: { type: Number, required: true },
        type: { type: String, enum: ['add', 'remove', 'ticket', 'adjust'], default: 'adjust' },
        reason: { type: String, trim: true, default: '' },
        ticket: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', default: null },
        adjustedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        adjustedAt: { type: Date, default: Date.now },
      },
    ],
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

inventoryPartSchema.virtual('isLowStock').get(function isLowStock() {
  return this.quantity <= this.minStockLevel;
});

inventoryPartSchema.index({ category: 1 });
inventoryPartSchema.index({ name: 1 });

const InventoryPart = mongoose.model('InventoryPart', inventoryPartSchema);
InventoryPart.PART_CATEGORIES = PART_CATEGORIES;
module.exports = InventoryPart;
