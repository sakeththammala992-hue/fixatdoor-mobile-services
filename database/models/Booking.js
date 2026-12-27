// Marketplace Booking Model — Doorstep Collection -> Technician Workspace Repair -> Delivery
// Preserves legacy Ticket collection untouched while enabling full 19-stage marketplace workflow.
const mongoose = require('mongoose');
const { ALL_MARKETPLACE_STATUSES } = require('../../backend/utils/marketplaceLifecycle');

const bookingSchema = new mongoose.Schema(
  {
    bookingNumber: {
      type: String,
      unique: true,
      default: () =>
        `AMC-${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(Math.random() * 1296)
          .toString(36)
          .toUpperCase()
          .padStart(2, '0')}`,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    device: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Device',
      required: true,
    },
    technician: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    assignmentMode: {
      type: String,
      enum: ['nearby_broadcast', 'auto_fallback', 'manual_customer', 'auto_match', 'admin'],
      default: 'nearby_broadcast',
    },
    assignmentStatus: {
      type: String,
      enum: [
        'WAITING_FOR_TECHNICIAN',
        'PROCESSING_AUTO_ASSIGN',
        'ACCEPTED',
        'AUTO_ASSIGNED',
        'NO_TECHNICIAN_AVAILABLE',
        'CANCELLED',
      ],
      default: 'WAITING_FOR_TECHNICIAN',
    },
    requestCreatedAt: { type: Date, default: Date.now },
    autoAssignDeadline: {
      type: Date,
      default: () => new Date(Date.now() + 2 * 60 * 60 * 1000),
    },
    assignedAt: { type: Date, default: null },
    acceptedAt: { type: Date, default: null },
    assignmentAcknowledged: { type: Boolean, default: false },
    assignmentAcknowledgedAt: { type: Date, default: null },
    notifiedTechnicians: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    serviceCategory: { type: String, required: true, trim: true },
    problemDescription: { type: String, required: true, trim: true },
    deviceCondition: { type: String, trim: true, default: '' },
    additionalInstructions: { type: String, trim: true, default: '' },
    deviceImages: { type: [String], default: [] },

    // Customer pickup/delivery address
    serviceAddress: {
      contactName: { type: String, required: true, trim: true },
      phoneNumber: { type: String, required: true, trim: true },
      addressLine: { type: String, required: true, trim: true },
      landmark: { type: String, trim: true, default: '' },
      area: { type: String, trim: true, default: '' },
      city: { type: String, trim: true, default: '' },
      pincode: { type: String, trim: true, default: '' },
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },

    // Appointment slot (used to prevent double-booking)
    appointmentDate: { type: String, required: true }, // YYYY-MM-DD
    timeSlot: { type: String, required: true }, // e.g. '11:00-13:00'
    serviceType: {
      type: String,
      enum: ['Doorstep Pickup & Delivery', 'Technician Visit'],
      default: 'Doorstep Pickup & Delivery',
    },

    status: {
      type: String,
      enum: ALL_MARKETPLACE_STATUSES,
      default: 'REQUESTED',
    },
    exceptionReason: { type: String, trim: true, default: '' },

    // Collection & OTP verification (otpHash/code hidden from unauthorized callers)
    collectionDetails: {
      otp: { type: String, select: false },
      otpHash: { type: String, select: false },
      otpExpiresAt: { type: Date, default: null },
      otpAttempts: { type: Number, default: 0 },
      otpVerified: { type: Boolean, default: false },
      scheduledAt: { type: Date, default: null },
      collectedAt: { type: Date, default: null },
      collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      conditionNotes: { type: String, trim: true, default: '' },
      photos: { type: [String], default: [] },
      receiptNumber: { type: String, default: null },
    },

    // Technician workspace repair & diagnosis
    workspaceReceiptAt: { type: Date, default: null },
    diagnosisNotes: { type: String, trim: true, default: '' },
    diagnosisDetails: {
      identifiedProblem: { type: String, trim: true, default: '' },
      recommendedRepair: { type: String, trim: true, default: '' },
      estimatedCompletionDate: { type: String, trim: true, default: '' },
      inspectionCharges: { type: Number, default: 0, min: 0 },
      additionalCharges: [
        {
          description: { type: String, trim: true, default: '' },
          amount: { type: Number, default: 0, min: 0 },
        },
      ],
      taxRate: { type: Number, default: 18, min: 0, max: 100 },
      taxAmount: { type: Number, default: 0, min: 0 },
      submittedAt: { type: Date, default: null },
    },
    repairNotes: { type: String, trim: true, default: '' },
    progressPhotos: { type: [String], default: [] },
    qualityCheckPassed: { type: Boolean, default: false },
    qualityCheckNotes: { type: String, trim: true, default: '' },
    repairWorkLog: {
      workPerformed: { type: String, trim: true, default: '' },
      componentsInspected: { type: [String], default: [] },
      componentsRepaired: { type: [String], default: [] },
      componentsReplaced: { type: [String], default: [] },
      partsUsed: [
        {
          name: { type: String, trim: true, default: '' },
          description: { type: String, trim: true, default: '' },
          quantity: { type: Number, default: 1, min: 1 },
          unitPrice: { type: Number, default: 0, min: 0 },
        },
      ],
      beforePhotos: { type: [String], default: [] },
      afterPhotos: { type: [String], default: [] },
      repairStartedAt: { type: Date, default: null },
      repairCompletedAt: { type: Date, default: null },
      qualityCheckPassed: { type: Boolean, default: false },
      qualityCheckNotes: { type: String, trim: true, default: '' },
      qualityCheckedAt: { type: Date, default: null },
    },

    // Repair estimate & customer approval (technician cannot raise approved estimate silently)
    estimate: {
      serviceFee: { type: Number, default: 0, min: 0 },
      partsCost: { type: Number, default: 0, min: 0 },
      laborCost: { type: Number, default: 0, min: 0 },
      totalAmount: { type: Number, default: 0, min: 0 },
      partsList: [
        {
          name: { type: String, required: true },
          quantity: { type: Number, default: 1, min: 1 },
          unitPrice: { type: Number, default: 0, min: 0 },
        },
      ],
      notes: { type: String, trim: true, default: '' },
      status: {
        type: String,
        enum: ['None', 'Pending', 'Approved', 'Rejected'],
        default: 'None',
      },
      sentAt: { type: Date, default: null },
      respondedAt: { type: Date, default: null },
      customerComment: { type: String, trim: true, default: '' },
      revision: { type: Number, default: 0 },
    },

    quotationHistory: [
      {
        version: { type: Number, required: true },
        identifiedProblem: { type: String, trim: true, default: '' },
        recommendedRepair: { type: String, trim: true, default: '' },
        partsList: [
          {
            name: { type: String, required: true },
            quantity: { type: Number, default: 1, min: 1 },
            unitPrice: { type: Number, default: 0, min: 0 },
          },
        ],
        partsCost: { type: Number, default: 0, min: 0 },
        laborCost: { type: Number, default: 0, min: 0 },
        serviceFee: { type: Number, default: 0, min: 0 },
        inspectionCharges: { type: Number, default: 0, min: 0 },
        additionalCharges: [
          {
            description: { type: String, trim: true, default: '' },
            amount: { type: Number, default: 0, min: 0 },
          },
        ],
        taxRate: { type: Number, default: 18, min: 0 },
        taxAmount: { type: Number, default: 0, min: 0 },
        totalAmount: { type: Number, default: 0, min: 0 },
        estimatedCompletionDate: { type: String, trim: true, default: '' },
        notes: { type: String, trim: true, default: '' },
        status: {
          type: String,
          enum: ['Pending', 'Approved', 'Rejected', 'Superseded'],
          default: 'Pending',
        },
        sentAt: { type: Date, default: Date.now },
        respondedAt: { type: Date, default: null },
        respondedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        customerComment: { type: String, trim: true, default: '' },
      },
    ],

    // Delivery & OTP verification
    deliveryDetails: {
      otp: { type: String, select: false },
      otpHash: { type: String, select: false },
      otpExpiresAt: { type: Date, default: null },
      otpAttempts: { type: Number, default: 0 },
      otpVerified: { type: Boolean, default: false },
      appointmentDate: { type: String, default: '' },
      timeSlot: { type: String, default: '' },
      outForDeliveryAt: { type: Date, default: null },
      deliveredAt: { type: Date, default: null },
      deliveredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      notes: { type: String, trim: true, default: '' },
    },

    invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', default: null },

    // Marketplace payment & commission calculation
    payment: {
      bookingFee: { type: Number, default: 0, min: 0 },
      finalAmount: { type: Number, default: 0, min: 0 },
      commissionPercent: { type: Number, default: 10, min: 0, max: 50 },
      platformCommission: { type: Number, default: 0, min: 0 },
      technicianEarning: { type: Number, default: 0, min: 0 },
      status: {
        type: String,
        enum: ['Pending', 'Partial', 'Paid', 'Refunded', 'Failed'],
        default: 'Pending',
      },
      method: {
        type: String,
        enum: ['Unpaid', 'Cash', 'UPI', 'Card', 'Bank Transfer', 'Online'],
        default: 'Unpaid',
      },
      paidAt: { type: Date, default: null },
      settlementStatus: {
        type: String,
        enum: ['Pending', 'Settled'],
        default: 'Pending',
      },
      settledAt: { type: Date, default: null },
      invoiceNumber: { type: String, default: null },
    },

    // Complete audit trail of every status transition
    statusHistory: [
      {
        previousStatus: { type: String, default: '' },
        newStatus: { type: String, required: true },
        updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        updatedAt: { type: Date, default: Date.now },
        notes: { type: String, trim: true, default: '' },
        location: {
          lat: { type: Number, default: null },
          lng: { type: Number, default: null },
        },
        images: { type: [String], default: [] },
        notificationSent: { type: Boolean, default: false },
      },
    ],
    rejectedBy: [
      {
        technician: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        reason: { type: String, default: '' },
        rejectedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

bookingSchema.index({ customer: 1, createdAt: -1 });
bookingSchema.index({ technician: 1, appointmentDate: 1, timeSlot: 1 });
bookingSchema.index({ status: 1 });
bookingSchema.index({ assignmentStatus: 1, autoAssignDeadline: 1 });
bookingSchema.index({ 'serviceAddress.city': 1 });

module.exports = mongoose.model('Booking', bookingSchema);
