// FixAtDoor — Payment Transaction Model (Razorpay + Mock Abstraction, Idempotent Webhooks)
const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
    invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', default: null },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    technician: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    provider: { type: String, enum: ['razorpay', 'mock'], default: 'mock' },
    gatewayOrderId: { type: String, required: true, unique: true },
    gatewayPaymentId: { type: String, default: null },
    gatewaySignature: { type: String, default: null },
    webhookEventId: { type: String, unique: true, sparse: true, default: undefined },

    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['Created', 'Pending', 'Paid', 'Failed', 'Cancelled', 'Refunded'],
      default: 'Created',
    },
    method: { type: String, default: 'Online' },
    failureReason: { type: String, default: '' },
    refundAmount: { type: Number, default: 0, min: 0 },
    refundReason: { type: String, default: '' },
    refundedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);

paymentSchema.index({ gatewayPaymentId: 1 });
paymentSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('Payment', paymentSchema);
