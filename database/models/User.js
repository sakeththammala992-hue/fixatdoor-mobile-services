// MEMBER 1 — BILWANATH (252U1R7095): User model
// Upgraded for Customer Portal + Admin + Technician RBAC (backward-compatible).
// Roles are stored lowercase ('admin' | 'technician' | 'customer').
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [80, 'Name cannot exceed 80 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: [6, 'Password must be at least 6 characters'],
      select: false, // never returned by queries/populate unless explicitly +password
    },
    role: {
      type: String,
      enum: {
        values: ['admin', 'technician', 'customer'],
        message: 'Role must be "admin", "technician", or "customer"',
      },
      default: 'customer',
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
      maxlength: [25, 'Phone number cannot exceed 25 characters'],
    },
    address: {
      type: String,
      trim: true,
      default: '',
      maxlength: [300, 'Address cannot exceed 300 characters'],
    },
    specialization: {
      type: String,
      trim: true,
      default: '',
      maxlength: [100, 'Specialization cannot exceed 100 characters'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    resetPasswordToken: {
      type: String,
      select: false,
      default: undefined,
    },
    resetPasswordExpires: {
      type: Date,
      select: false,
      default: undefined,
    },
  },
  { timestamps: true }
);

userSchema.index({ role: 1, isActive: 1 });

// Hash the password before saving (only when it was changed).
userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 10);
  return next();
});

// Compare a plain-text candidate with the stored hash. Used at login.
userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

module.exports = mongoose.model('User', userSchema);
