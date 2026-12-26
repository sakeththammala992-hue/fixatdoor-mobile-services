// MEMBER 1 — BILWANATH (252U1R7095): User model
// Roles are stored lowercase ('admin' | 'technician'); input is normalized,
// so "Admin" / "ADMIN" / "admin" are all accepted and stored as 'admin'.
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [50, 'Name cannot exceed 50 characters'],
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
        values: ['admin', 'technician'],
        message: 'Role must be either "admin" or "technician"',
      },
      default: 'technician',
      lowercase: true,
      trim: true,
    },
  },
  { timestamps: true } // createdAt / updatedAt
);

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
