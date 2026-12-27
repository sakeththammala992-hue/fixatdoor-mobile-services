// Reviews & Ratings model — customers review verified assigned technicians after completion
const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, unique: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    technician: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    serviceQuality: { type: Number, default: 5, min: 1, max: 5 },
    comment: { type: String, trim: true, default: '', maxlength: 600 },
  },
  { timestamps: true }
);

reviewSchema.index({ technician: 1, createdAt: -1 });

module.exports = mongoose.model('Review', reviewSchema);
