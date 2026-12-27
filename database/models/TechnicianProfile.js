// Independent Technician Profile model for the Multi-Technician Marketplace
const mongoose = require('mongoose');

const SPECIALTIES = [
  'Screen Replacement',
  'Battery Replacement',
  'Charging Port Repair',
  'Motherboard Repair',
  'Camera Repair',
  'Software Problems',
  'Water Damage',
  'Speaker/Mic',
  'Network/IC',
  'Other',
];

const WORKING_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const technicianProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    bio: { type: String, trim: true, default: '', maxlength: 500 },
    profilePhoto: { type: String, trim: true, default: '' },
    experienceYears: { type: Number, default: 1, min: 0, max: 50 },
    specialties: {
      type: [String],
      default: [],
    },
    supportedBrands: {
      type: [String],
      default: [],
    },
    serviceFee: {
      type: Number,
      default: 199,
      min: 0,
    },
    serviceAreas: {
      type: [String],
      default: [],
    },
    pincodesCovered: {
      type: [String],
      default: [],
    },
    serviceRadiusKm: {
      type: Number,
      default: 10,
      min: 1,
      max: 100,
    },
    // Registered service/workspace base coordinates for nearby matching & Haversine distance
    serviceLocation: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    workingHours: {
      type: String,
      trim: true,
      default: '09:00 - 18:00',
    },
    certifications: {
      type: String,
      trim: true,
      default: '',
      maxlength: 500,
    },
    city: { type: String, trim: true, default: '' },
    workspaceName: { type: String, trim: true, default: '' },
    workspaceAddress: {
      addressLine: { type: String, trim: true, default: '' },
      landmark: { type: String, trim: true, default: '' },
      city: { type: String, trim: true, default: '' },
      pincode: { type: String, trim: true, default: '' },
    },
    workspacePhotos: {
      type: [String],
      default: [],
    },
    // Coordinates only stored when technician explicitly shares location
    locationSharingEnabled: { type: Boolean, default: false },
    currentLocation: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      updatedAt: { type: Date, default: null },
    },
    workingDays: {
      type: [String],
      enum: WORKING_DAYS,
      default: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    },
    timeSlots: {
      type: [String],
      default: ['09:00-11:00', '11:00-13:00', '14:00-16:00', '16:00-18:00'],
    },
    // Verification documents are select:false so private IDs are NEVER exposed publicly
    verificationDocuments: {
      type: [
        {
          docType: { type: String, trim: true, required: true },
          referenceId: { type: String, trim: true, default: '' },
          documentUrl: { type: String, trim: true, default: '' },
          uploadedAt: { type: Date, default: Date.now },
        },
      ],
      select: false,
      default: [],
    },
    verificationStatus: {
      type: String,
      enum: ['Pending', 'Verified', 'Rejected', 'Suspended'],
      default: 'Pending',
    },
    verificationNotes: { type: String, trim: true, default: '' },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    ratingAvg: { type: Number, default: 0, min: 0, max: 5 },
    ratingCount: { type: Number, default: 0, min: 0 },
    completedJobs: { type: Number, default: 0, min: 0 },
    acceptedJobs: { type: Number, default: 0, min: 0 },
    rejectedJobs: { type: Number, default: 0, min: 0 },
    isAvailable: { type: Boolean, default: true },
  },
  { timestamps: true }
);

technicianProfileSchema.index({ verificationStatus: 1, isAvailable: 1 });
technicianProfileSchema.index({ city: 1 });
technicianProfileSchema.index({ specialties: 1 });
technicianProfileSchema.index({ supportedBrands: 1 });
technicianProfileSchema.index({ ratingAvg: -1 });

const TechnicianProfile = mongoose.model('TechnicianProfile', technicianProfileSchema);
TechnicianProfile.SPECIALTIES = SPECIALTIES;
TechnicianProfile.WORKING_DAYS = WORKING_DAYS;
module.exports = TechnicianProfile;
