// In-app Notifications model (for Customer Portal & Technician assignments)
const mongoose = require('mongoose');

const NOTIFICATION_TYPES = [
  'booking',
  'diagnosis',
  'repair',
  'completed',
  'payment',
  'ready',
  'delivered',
  'assignment',
  'system',
];

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    ticket: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ticket',
      default: null,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      default: 'system',
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 600,
    },
    read: {
      type: Boolean,
      default: false,
      index: true,
    },
    whatsappStatus: {
      type: String,
      enum: ['not_configured', 'prepared', 'sent', 'failed'],
      default: 'not_configured',
    },
  },
  { timestamps: true }
);

notificationSchema.index({ recipient: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
