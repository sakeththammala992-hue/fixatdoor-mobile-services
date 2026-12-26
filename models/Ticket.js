// MEMBER 3 — SAKETH (252U1R7090): Ticket model (CRUD records + LIMIT RULE data).
// ticketNumber is a human-readable ID (e.g. TKT-M3KX9...); _id is the MongoDB id.
// Status values/order are defined once in utils/statusTransitions.js.
const mongoose = require('mongoose');
const { STATUSES } = require('../utils/statusTransitions');

const ticketSchema = new mongoose.Schema(
  {
    ticketNumber: {
      type: String,
      unique: true,
      default: () => `TKT-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, '0')}`,
    },
    device: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Device',
      required: [true, 'Device reference is required'],
    },
    // Customer info is denormalized here at creation (snapshot) AND available
    // live via the populated `device` document.
    customerName: { type: String, trim: true },
    phoneNumber: { type: String, trim: true },
    assignedTechnician: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Assigned technician is required'],
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    repairDescription: {
      type: String,
      required: [true, 'Repair description is required'],
      trim: true,
    },
    status: {
      type: String,
      enum: { values: STATUSES, message: 'Status must be one of: Received, Diagnosing, Repairing, Completed, Delivered' },
      default: 'Received',
    },
    priority: {
      type: String,
      enum: { values: ['Low', 'Medium', 'High', 'Urgent'], message: 'Priority must be one of: Low, Medium, High, Urgent' },
      default: 'Medium',
    },
    estimatedCost: {
      type: Number,
      default: 0,
      min: [0, 'Estimated cost cannot be negative'],
    },
    expectedDate: {
      type: Date,
      default: null,
    },
    statusHistory: [{
      status: { type: String, enum: STATUSES, required: true },
      changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      changedAt: { type: Date, default: Date.now },
    }],
  },
  { timestamps: true }
);

ticketSchema.index({ assignedTechnician: 1, status: 1 });
ticketSchema.index({ device: 1 });
ticketSchema.index({ status: 1 });
ticketSchema.index({ priority: 1 });

module.exports = mongoose.model('Ticket', ticketSchema);
