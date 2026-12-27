// MEMBER 3 — SAKETH (252U1R7090): Device model (CRUD records).
// MEMBER 4 — SUKUMAR (252U1R7059): DATA RULE — IMEI validation lives here too:
// exactly 15 digits, numeric only, unique index at the MongoDB level.
// Upgraded with backward-compatible customer ownership & device metadata.
const mongoose = require('mongoose');

const IMEI_REGEX = /^\d{15}$/;

const deviceSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    customerName: { type: String, required: [true, 'Customer name is required'], trim: true },
    phoneNumber: { type: String, required: [true, 'Phone number is required'], trim: true },
    brand: { type: String, required: [true, 'Device brand is required'], trim: true },
    model: { type: String, required: [true, 'Device model is required'], trim: true },
    imei: {
      type: String,
      required: [true, 'IMEI number is required'],
      unique: true, // DATA RULE: no two devices may share an IMEI
      trim: true,
      validate: {
        validator: (value) => IMEI_REGEX.test(String(value)),
        message: 'IMEI must be exactly 15 digits (numeric characters only)',
      },
    },
    color: { type: String, trim: true, default: '' },
    purchaseDate: { type: Date, default: null },
    warrantyStatus: {
      type: String,
      enum: ['In Warranty', 'Out of Warranty', 'Unknown'],
      default: 'Unknown',
    },
    problem: { type: String, required: [true, 'Device problem is required'], trim: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

// Accept a JSON number for IMEI by coercing it to a string before validation.
deviceSchema.pre('validate', function coerceImei(next) {
  if (this.imei !== undefined && this.imei !== null) this.imei = String(this.imei).trim();
  return next();
});

deviceSchema.index({ customer: 1 });
deviceSchema.index({ customerName: 1 });
deviceSchema.index({ brand: 1 });
deviceSchema.index({ model: 1 });

const Device = mongoose.model('Device', deviceSchema);
Device.IMEI_REGEX = IMEI_REGEX;
module.exports = Device;
