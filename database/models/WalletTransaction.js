// FixAtDoor — Immutable Technician Wallet Ledger (prevents duplicate credits via unique referenceKey)
const mongoose = require('mongoose');

const walletTransactionSchema = new mongoose.Schema(
  {
    wallet: { type: mongoose.Schema.Types.ObjectId, ref: 'Wallet', required: true, index: true },
    technician: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true },
    invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', default: null },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    bookingNumber: { type: String, required: true },

    // Unique key e.g. "credit:<bookingId>" or "refund:<paymentId>" prevents double-crediting
    referenceKey: { type: String, required: true, unique: true },

    type: {
      type: String,
      enum: ['credit', 'debit', 'refund_adjustment'],
      required: true,
    },
    bucket: {
      type: String,
      enum: ['pending', 'available'],
      default: 'available',
    },
    amount: { type: Number, required: true },

    // Transparent earnings breakdown
    customerInvoiceTotal: { type: Number, default: 0 },
    partsCost: { type: Number, default: 0 },
    labourEarnings: { type: Number, default: 0 },
    otherApprovedEarnings: { type: Number, default: 0 },
    platformCommission: { type: Number, default: 0 },
    commissionPercent: { type: Number, default: 10 },

    description: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

walletTransactionSchema.index({ technician: 1, createdAt: -1 });
walletTransactionSchema.index({ booking: 1 });

module.exports = mongoose.model('WalletTransaction', walletTransactionSchema);
