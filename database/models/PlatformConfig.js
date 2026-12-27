// Configurable Platform Commission & Marketplace Settings (single-document config)
const mongoose = require('mongoose');

const platformConfigSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, default: 'default' },
    platformName: { type: String, default: 'FixAtDoor Mobile Services' },
    commissionPercent: { type: Number, default: 10, min: 0, max: 50 },
    defaultBookingFee: { type: Number, default: 99, min: 0 },
    supportEmail: { type: String, default: '' },
    supportPhone: { type: String, default: '' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PlatformConfig', platformConfigSchema);
