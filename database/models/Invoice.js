// FixAtDoor — Detailed Final Invoice Model (Server-Calculated Totals)
const mongoose = require('mongoose');

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: {
      type: String,
      unique: true,
      required: true,
      default: () =>
        `INV-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(
          Math.random() * 100
        )
          .toString()
          .padStart(2, '0')}`,
    },
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
      unique: true,
    },
    bookingNumber: { type: String, required: true, trim: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    technician: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    customerDetails: {
      name: { type: String, default: '' },
      email: { type: String, default: '' },
      phone: { type: String, default: '' },
      address: { type: String, default: '' },
    },
    technicianDetails: {
      name: { type: String, default: '' },
      phone: { type: String, default: '' },
      workspaceName: { type: String, default: '' },
    },
    deviceDetails: {
      brand: { type: String, default: '' },
      model: { type: String, default: '' },
      imeiMasked: { type: String, default: '' },
    },

    reportedProblem: { type: String, default: '' },
    diagnosis: { type: String, default: '' },
    workPerformed: { type: String, default: '' },
    componentsInspected: { type: [String], default: [] },
    componentsRepaired: { type: [String], default: [] },
    componentsReplaced: { type: [String], default: [] },

    partsUsed: [
      {
        name: { type: String, required: true, trim: true },
        description: { type: String, trim: true, default: '' },
        quantity: { type: Number, required: true, min: 1, default: 1 },
        unitPrice: { type: Number, required: true, min: 0, default: 0 },
        lineTotal: { type: Number, required: true, min: 0, default: 0 },
      },
    ],
    partsTotal: { type: Number, default: 0, min: 0 },
    labourCharges: { type: Number, default: 0, min: 0 },
    inspectionCharges: { type: Number, default: 0, min: 0 },
    additionalCharges: [
      {
        description: { type: String, required: true, trim: true },
        amount: { type: Number, required: true, min: 0 },
      },
    ],
    additionalTotal: { type: Number, default: 0, min: 0 },

    subtotal: { type: Number, default: 0, min: 0 },
    taxRate: { type: Number, default: 0, min: 0, max: 50 },
    taxAmount: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, default: 0, min: 0 },

    paymentStatus: {
      type: String,
      enum: ['Pending', 'Paid', 'Failed', 'Refunded'],
      default: 'Pending',
    },
    paidAt: { type: Date, default: null },
    locked: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Always compute invoice totals on the server before validation/save
invoiceSchema.pre('validate', function computeTotals(next) {
  let partsSum = 0;
  this.partsUsed = (this.partsUsed || []).map((p) => {
    const qty = Math.max(1, Number(p.quantity || 1));
    const unit = Math.max(0, Number(p.unitPrice || 0));
    const line = Math.round(qty * unit * 100) / 100;
    partsSum += line;
    return {
      name: p.name,
      description: p.description || '',
      quantity: qty,
      unitPrice: unit,
      lineTotal: line,
    };
  });

  let addSum = 0;
  this.additionalCharges = (this.additionalCharges || []).map((a) => {
    const amt = Math.max(0, Number(a.amount || 0));
    addSum += amt;
    return { description: a.description, amount: amt };
  });

  this.partsTotal = Math.round(partsSum * 100) / 100;
  this.labourCharges = Math.max(0, Number(this.labourCharges || 0));
  this.inspectionCharges = Math.max(0, Number(this.inspectionCharges || 0));
  this.additionalTotal = Math.round(addSum * 100) / 100;

  this.subtotal =
    Math.round((this.partsTotal + this.labourCharges + this.inspectionCharges + this.additionalTotal) * 100) / 100;

  this.taxRate = Math.max(0, Number(this.taxRate || 0));
  if (this.taxAmount === undefined || this.taxAmount === null || (this.taxRate > 0 && this.isModified('taxRate'))) {
    this.taxAmount = Math.round(((this.subtotal * this.taxRate) / 100) * 100) / 100;
  } else {
    this.taxAmount = Math.max(0, Number(this.taxAmount || 0));
  }

  this.discountAmount = Math.max(0, Number(this.discountAmount || 0));
  this.totalAmount = Math.max(0, Math.round((this.subtotal + this.taxAmount - this.discountAmount) * 100) / 100);
  next();
});

invoiceSchema.index({ customer: 1, createdAt: -1 });
invoiceSchema.index({ technician: 1, createdAt: -1 });
invoiceSchema.index({ paymentStatus: 1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
