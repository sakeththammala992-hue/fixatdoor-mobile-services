// MEMBER 3 — SAKETH (252U1R7090): Ticket model (CRUD records + LIMIT RULE data).
// Upgraded with backward-compatible customer portal, technician workflow,
// notes (internal vs customer-visible), payment/invoice, and spare parts used.
const mongoose = require('mongoose');
const { STATUSES } = require('../../backend/utils/statusTransitions');

const PROBLEM_CATEGORIES = [
  'Screen',
  'Battery',
  'Charging Port',
  'Motherboard',
  'Water Damage',
  'Software',
  'Camera',
  'Speaker/Mic',
  'Network',
  'Other',
];

const PAYMENT_STATUSES = ['Pending', 'Partial', 'Paid', 'Waived'];
const PAYMENT_METHODS = ['Unpaid', 'Cash', 'UPI', 'Card', 'Bank Transfer', 'Online'];
const SERVICE_TYPES = ['In-Store', 'Pickup'];

const ticketSchema = new mongoose.Schema(
  {
    ticketNumber: {
      type: String,
      unique: true,
      default: () =>
        `TKT-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296)
          .toString(36)
          .toUpperCase()
          .padStart(2, '0')}`,
    },
    device: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Device',
      required: [true, 'Device reference is required'],
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    customerName: { type: String, trim: true },
    phoneNumber: { type: String, trim: true },
    assignedTechnician: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null, // Optional at customer booking time; required when admin/tech creates directly
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    repairDescription: {
      type: String,
      required: [true, 'Repair description is required'],
      trim: true,
    },
    problemCategory: {
      type: String,
      enum: PROBLEM_CATEGORIES,
      default: 'Other',
    },
    damageDetails: {
      type: String,
      trim: true,
      default: '',
    },
    serviceType: {
      type: String,
      enum: SERVICE_TYPES,
      default: 'In-Store',
    },
    preferredDate: {
      type: Date,
      default: null,
    },
    deviceImages: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => !arr || arr.length <= 4,
        message: 'Maximum 4 device images allowed per ticket',
      },
    },
    status: {
      type: String,
      enum: {
        values: STATUSES,
        message: 'Status must be one of: Received, Diagnosing, Repairing, Completed, Delivered',
      },
      default: 'Received',
    },
    priority: {
      type: String,
      enum: {
        values: ['Low', 'Medium', 'High', 'Urgent'],
        message: 'Priority must be one of: Low, Medium, High, Urgent',
      },
      default: 'Medium',
    },
    estimatedCost: {
      type: Number,
      default: 0,
      min: [0, 'Estimated cost cannot be negative'],
    },
    finalCost: {
      type: Number,
      default: 0,
      min: [0, 'Final cost cannot be negative'],
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'Pending',
    },
    paymentMethod: {
      type: String,
      enum: PAYMENT_METHODS,
      default: 'Unpaid',
    },
    paymentDate: {
      type: Date,
      default: null,
    },
    invoiceNumber: {
      type: String,
      trim: true,
      default: null,
    },
    expectedDate: {
      type: Date,
      default: null,
    },
    assignmentAccepted: {
      type: Boolean,
      default: false,
    },
    diagnosisNotes: {
      type: String,
      trim: true,
      default: '',
    },
    problemFound: {
      type: String,
      trim: true,
      default: '',
    },
    completionNotes: {
      type: String,
      trim: true,
      default: '',
    },
    internalNotes: [
      {
        text: { type: String, required: true, trim: true },
        addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        addedAt: { type: Date, default: Date.now },
      },
    ],
    customerNotes: [
      {
        text: { type: String, required: true, trim: true },
        addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        addedAt: { type: Date, default: Date.now },
      },
    ],
    partsUsed: [
      {
        part: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryPart' },
        name: { type: String, required: true, trim: true },
        partNumber: { type: String, trim: true, default: '' },
        quantity: { type: Number, required: true, min: 1 },
        unitPrice: { type: Number, default: 0, min: 0 },
      },
    ],
    completedAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    statusHistory: [
      {
        status: { type: String, enum: STATUSES, required: true },
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        changedAt: { type: Date, default: Date.now },
        note: { type: String, trim: true, default: '' },
      },
    ],
  },
  { timestamps: true }
);

ticketSchema.index({ assignedTechnician: 1, status: 1 });
ticketSchema.index({ customer: 1, createdAt: -1 });
ticketSchema.index({ device: 1 });
ticketSchema.index({ status: 1 });
ticketSchema.index({ priority: 1 });
ticketSchema.index({ paymentStatus: 1 });

const Ticket = mongoose.model('Ticket', ticketSchema);
Ticket.PROBLEM_CATEGORIES = PROBLEM_CATEGORIES;
Ticket.PAYMENT_STATUSES = PAYMENT_STATUSES;
Ticket.PAYMENT_METHODS = PAYMENT_METHODS;
Ticket.SERVICE_TYPES = SERVICE_TYPES;
module.exports = Ticket;
