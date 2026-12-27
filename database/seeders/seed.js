// FixAtDoor Mobile Services — Safe, Idempotent, Non-Destructive Demo Seed Script
// NEVER uses deleteMany(), dropDatabase(), or dropCollection().
// Uses stable identifiers so re-running never duplicates records or overwrites real data.
// Run with: npm run seed
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
const mongoose = require('mongoose');
const connectDB = require('../../backend/config/db');
const User = require('../models/User');
const TechnicianProfile = require('../models/TechnicianProfile');
const PlatformConfig = require('../models/PlatformConfig');
const Device = require('../models/Device');
const Booking = require('../models/Booking');
const Notification = require('../models/Notification');
const Review = require('../models/Review');

const summary = {
  platformConfig: { inserted: 0, existing: 0 },
  users: { inserted: 0, existing: 0 },
  technicianProfiles: { inserted: 0, existing: 0 },
  devices: { inserted: 0, existing: 0 },
  bookings: { inserted: 0, existing: 0 },
  notifications: { inserted: 0, existing: 0 },
  reviews: { inserted: 0, existing: 0 },
};

const bump = (bucket, isNew) => {
  summary[bucket][isNew ? 'inserted' : 'existing'] += 1;
};

async function ensureUser(data) {
  const email = data.email.toLowerCase().trim();
  const existing = await User.findOne({ email });
  if (existing) {
    bump('users', false);
    return existing;
  }
  const created = await User.create({ ...data, email });
  bump('users', true);
  return created;
}

async function ensureTechProfile(userId, data) {
  const existing = await TechnicianProfile.findOne({ user: userId });
  if (existing) {
    bump('technicianProfiles', false);
    return existing;
  }
  const created = await TechnicianProfile.create({ user: userId, ...data });
  bump('technicianProfiles', true);
  return created;
}

async function ensureDevice(data) {
  const existing = await Device.findOne({ imei: data.imei });
  if (existing) {
    bump('devices', false);
    return existing;
  }
  const created = await Device.create(data);
  bump('devices', true);
  return created;
}

async function ensureBooking(data) {
  const existing = await Booking.findOne({ bookingNumber: data.bookingNumber });
  if (existing) {
    bump('bookings', false);
    return existing;
  }
  const created = await Booking.create(data);
  bump('bookings', true);
  return created;
}

async function ensureNotification(data) {
  const existing = await Notification.findOne({ recipient: data.recipient, title: data.title });
  if (existing) {
    bump('notifications', false);
    return existing;
  }
  const created = await Notification.create(data);
  bump('notifications', true);
  return created;
}

async function ensureReview(bookingId, data) {
  const existing = await Review.findOne({ booking: bookingId });
  if (existing) {
    bump('reviews', false);
    return existing;
  }
  const created = await Review.create({ booking: bookingId, ...data });
  bump('reviews', true);
  return created;
}

(async () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run demo seed script in production environment!');
  }

  const conn = await connectDB();
  console.log(`\nTarget database: "${conn.connection.name}" (non-destructive, idempotent mode)\n`);

  // 1. Platform Config
  const existingCfg = await PlatformConfig.findOne({ key: 'default' });
  if (existingCfg) {
    bump('platformConfig', false);
  } else {
    await PlatformConfig.create({
      key: 'default',
      platformName: 'FixAtDoor Mobile Services',
      commissionPercent: 10,
      defaultBookingFee: 99,
      supportEmail: 'support@apexmobilecare.local',
      supportPhone: '+91 90000 12345',
    });
    bump('platformConfig', true);
  }

  // Configurable local demo passwords (never hardcoded for production)
  const adminPass = process.env.DEMO_ADMIN_PASSWORD || 'Admin@1234';
  const techPass = process.env.DEMO_TECH_PASSWORD || 'Tech@1234';
  const custPass = process.env.DEMO_CUSTOMER_PASSWORD || 'Cust@1234';

  // 2. Users (1 Admin, 3 Customers, 3 Independent Technicians)
  const admin = await ensureUser({
    name: 'Platform Admin',
    email: 'admin@apexmobile.local',
    password: adminPass,
    role: 'admin',
    phone: '9000000001',
    isActive: true,
  });

  const cust1 = await ensureUser({
    name: 'Aarav Sharma',
    email: 'aarav@demo.local',
    password: custPass,
    role: 'customer',
    phone: '9876501001',
    address: 'Plot 14, Madhapur, Hyderabad, Telangana 500081',
    isActive: true,
  });
  const cust2 = await ensureUser({
    name: 'Priya Nair',
    email: 'priya@demo.local',
    password: custPass,
    role: 'customer',
    phone: '9876501002',
    address: 'Flat 302, Indiranagar, Bengaluru, Karnataka 560038',
    isActive: true,
  });
  const cust3 = await ensureUser({
    name: 'Rohan Deshmukh',
    email: 'rohan@demo.local',
    password: custPass,
    role: 'customer',
    phone: '9876501003',
    address: 'B-21, Baner Road, Pune, Maharashtra 411045',
    isActive: true,
  });

  const tech1 = await ensureUser({
    name: 'Vikram Reddy',
    email: 'vikram.tech@demo.local',
    password: techPass,
    role: 'technician',
    phone: '9848002001',
    address: 'Kondapur, Hyderabad',
    isActive: true,
  });
  const tech2 = await ensureUser({
    name: 'Karthik Verma',
    email: 'karthik.tech@demo.local',
    password: techPass,
    role: 'technician',
    phone: '9848002002',
    address: 'Koramangala, Bengaluru',
    isActive: true,
  });
  const tech3 = await ensureUser({
    name: 'Sneha Kulkarni',
    email: 'sneha.tech@demo.local',
    password: techPass,
    role: 'technician',
    phone: '9848002003',
    address: 'Aundh, Pune',
    isActive: true,
  });

  // 3. Technician Profiles (independent workspaces + availability slots)
  await ensureTechProfile(tech1._id, {
    bio: 'Certified independent display & battery specialist serving West Hyderabad.',
    experienceYears: 6,
    specialties: ['Screen Replacement', 'Battery Replacement', 'Charging Port Repair'],
    supportedBrands: ['Apple', 'Samsung', 'OnePlus', 'Xiaomi'],
    serviceFee: 249,
    city: 'Hyderabad',
    serviceAreas: ['Madhapur', 'Gachibowli', 'Kondapur', 'Hitech City'],
    workspaceAddress: { addressLine: 'Unit 204, Silicon Plaza', landmark: 'Near Metro Pillar 1732', city: 'Hyderabad', pincode: '500081' },
    workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    timeSlots: ['09:00-11:00', '11:00-13:00', '14:00-16:00', '16:00-18:00'],
    verificationStatus: 'Verified',
    verifiedAt: new Date(),
    verifiedBy: admin._id,
    ratingAvg: 5,
    ratingCount: 1,
    completedJobs: 1,
    acceptedJobs: 2,
    isAvailable: true,
  });

  await ensureTechProfile(tech2._id, {
    bio: 'Micro-soldering & motherboard diagnostic engineer with own ESD-safe lab.',
    experienceYears: 8,
    specialties: ['Motherboard Repair', 'Water Damage', 'Charging Port Repair', 'Camera Repair'],
    supportedBrands: ['Apple', 'Samsung', 'Google Pixel', 'Oppo', 'Vivo'],
    serviceFee: 299,
    city: 'Bengaluru',
    serviceAreas: ['Indiranagar', 'Koramangala', 'HSR Layout', 'Whitefield'],
    workspaceAddress: { addressLine: 'Suite 12, Tech Workshop Hub', landmark: '80 Feet Road', city: 'Bengaluru', pincode: '560034' },
    workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    timeSlots: ['10:00-12:00', '12:00-14:00', '15:00-17:00'],
    verificationStatus: 'Verified',
    verifiedAt: new Date(),
    verifiedBy: admin._id,
    ratingAvg: 4,
    ratingCount: 1,
    completedJobs: 1,
    acceptedJobs: 2,
    isAvailable: true,
  });

  await ensureTechProfile(tech3._id, {
    bio: 'Independent smartphone battery, display, and software repair expert in Pune.',
    experienceYears: 4,
    specialties: ['Battery Replacement', 'Software Problems', 'Screen Replacement'],
    supportedBrands: ['OnePlus', 'Xiaomi', 'Realme', 'Motorola', 'Samsung'],
    serviceFee: 199,
    city: 'Pune',
    serviceAreas: ['Baner', 'Aundh', 'Wakad', 'Hinjewadi'],
    workspaceAddress: { addressLine: 'Office 5, Sapphire Arcade', landmark: 'Near Westend Mall', city: 'Pune', pincode: '411007' },
    workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    timeSlots: ['09:00-11:00', '14:00-16:00', '16:00-18:00'],
    verificationStatus: 'Verified',
    verifiedAt: new Date(),
    verifiedBy: admin._id,
    ratingAvg: 0,
    ratingCount: 0,
    completedJobs: 0,
    acceptedJobs: 0,
    isAvailable: true,
  });

  // 4. Devices (5 unique, valid 15-digit IMEIs linked to the 3 customers)
  const d1 = await ensureDevice({ customer: cust1._id, customerName: cust1.name, phoneNumber: cust1.phone, brand: 'Apple', model: 'iPhone 15', imei: '356789100000001', color: 'Midnight Blue', warrantyStatus: 'Out of Warranty', problem: 'Cracked OLED screen glass', createdBy: cust1._id });
  const d2 = await ensureDevice({ customer: cust1._id, customerName: cust1.name, phoneNumber: cust1.phone, brand: 'Samsung', model: 'Galaxy S24', imei: '356789100000002', color: 'Onyx Black', warrantyStatus: 'In Warranty', problem: 'USB-C charging port loose', createdBy: cust1._id });
  const d3 = await ensureDevice({ customer: cust2._id, customerName: cust2.name, phoneNumber: cust2.phone, brand: 'OnePlus', model: 'OnePlus 12', imei: '356789100000003', color: 'Silky Black', warrantyStatus: 'Out of Warranty', problem: 'Rapid battery drain', createdBy: cust2._id });
  const d4 = await ensureDevice({ customer: cust2._id, customerName: cust2.name, phoneNumber: cust2.phone, brand: 'Google Pixel', model: 'Pixel 8', imei: '356789100000004', color: 'Hazel', warrantyStatus: 'Out of Warranty', problem: 'Motherboard dead after splash', createdBy: cust2._id });
  const d5 = await ensureDevice({ customer: cust3._id, customerName: cust3.name, phoneNumber: cust3.phone, brand: 'Xiaomi', model: 'Redmi Note 13 Pro', imei: '356789100000005', color: 'Coral Purple', warrantyStatus: 'Unknown', problem: 'Bootloop after OS update', createdBy: cust3._id });

  // 5. Bookings (5 realistic marketplace bookings across valid lifecycle stages)
  const b1 = await ensureBooking({
    bookingNumber: 'AMC-DEMO-001',
    customer: cust1._id,
    device: d1._id,
    technician: tech1._id,
    assignmentMode: 'manual_customer',
    serviceCategory: 'Screen Replacement',
    problemDescription: 'Front OLED display shattered; touch unresponsive on lower half.',
    deviceCondition: 'Powers on, frame intact',
    serviceAddress: { contactName: cust1.name, phoneNumber: cust1.phone, addressLine: 'Plot 14, Madhapur', city: 'Hyderabad', pincode: '500081' },
    appointmentDate: '2026-12-20',
    timeSlot: '09:00-11:00',
    status: 'Booking Completed',
    collectionDetails: { otp: '482910', otpVerified: true, collectedAt: new Date('2026-12-20T09:40:00Z'), receiptNumber: 'COL-DEMO01' },
    workspaceReceiptAt: new Date('2026-12-20T10:30:00Z'),
    diagnosisNotes: 'Digitizer and OLED cracked. Motherboard healthy.',
    qualityCheckPassed: true,
    estimate: { serviceFee: 249, partsCost: 5251, laborCost: 500, totalAmount: 6000, status: 'Approved', sentAt: new Date('2026-12-20T11:00:00Z'), respondedAt: new Date('2026-12-20T11:20:00Z'), revision: 1 },
    deliveryDetails: { otp: '719204', otpVerified: true, appointmentDate: '2026-12-20', timeSlot: '16:00-18:00', deliveredAt: new Date('2026-12-20T17:15:00Z') },
    payment: { bookingFee: 99, finalAmount: 6000, commissionPercent: 10, platformCommission: 600, technicianEarning: 5400, status: 'Paid', method: 'UPI', paidAt: new Date('2026-12-20T17:20:00Z'), settlementStatus: 'Settled', settledAt: new Date('2026-12-21T10:00:00Z'), invoiceNumber: 'INV-DEMO-001' },
    statusHistory: [
      { previousStatus: '', newStatus: 'Booking Requested', updatedBy: cust1._id, notes: 'Customer booked screen replacement' },
      { previousStatus: 'Booking Requested', newStatus: 'Technician Accepted', updatedBy: tech1._id, notes: 'Accepted by Vikram Reddy' },
      { previousStatus: 'Technician Accepted', newStatus: 'Device Collected', updatedBy: tech1._id, notes: 'OTP verified at doorstep' },
      { previousStatus: 'Device Collected', newStatus: 'Repair Approved', updatedBy: cust1._id, notes: 'Approved estimate of ₹6000' },
      { previousStatus: 'Repair Approved', newStatus: 'Delivered', updatedBy: tech1._id, notes: 'Returned & delivery OTP verified' },
      { previousStatus: 'Delivered', newStatus: 'Booking Completed', updatedBy: admin._id, notes: 'Payment settled & closed' },
    ],
  });

  const b2 = await ensureBooking({
    bookingNumber: 'AMC-DEMO-002',
    customer: cust2._id,
    device: d3._id,
    technician: tech2._id,
    assignmentMode: 'auto_match',
    serviceCategory: 'Battery Replacement',
    problemDescription: 'Battery drops from 100% to 20% within 2 hours.',
    serviceAddress: { contactName: cust2.name, phoneNumber: cust2.phone, addressLine: 'Flat 302, Indiranagar', city: 'Bengaluru', pincode: '560038' },
    appointmentDate: '2026-12-22',
    timeSlot: '10:00-12:00',
    status: 'Booking Completed',
    collectionDetails: { otp: '519034', otpVerified: true, collectedAt: new Date('2026-12-22T10:30:00Z'), receiptNumber: 'COL-DEMO02' },
    workspaceReceiptAt: new Date('2026-12-22T11:15:00Z'),
    qualityCheckPassed: true,
    estimate: { serviceFee: 299, partsCost: 1401, laborCost: 300, totalAmount: 2000, status: 'Approved', sentAt: new Date('2026-12-22T12:00:00Z'), respondedAt: new Date('2026-12-22T12:15:00Z'), revision: 1 },
    deliveryDetails: { otp: '603821', otpVerified: true, appointmentDate: '2026-12-22', timeSlot: '15:00-17:00', deliveredAt: new Date('2026-12-22T16:10:00Z') },
    payment: { bookingFee: 99, finalAmount: 2000, commissionPercent: 10, platformCommission: 200, technicianEarning: 1800, status: 'Paid', method: 'Card', paidAt: new Date('2026-12-22T16:15:00Z'), settlementStatus: 'Pending', invoiceNumber: 'INV-DEMO-002' },
    statusHistory: [
      { previousStatus: '', newStatus: 'Booking Requested', updatedBy: cust2._id, notes: 'Battery replacement requested' },
      { previousStatus: 'Booking Requested', newStatus: 'Device Collected', updatedBy: tech2._id, notes: 'Collected from Indiranagar' },
      { previousStatus: 'Device Collected', newStatus: 'Repair Completed', updatedBy: tech2._id, notes: 'New cell installed & calibrated' },
      { previousStatus: 'Repair Completed', newStatus: 'Booking Completed', updatedBy: admin._id, notes: 'Delivered & paid via card' },
    ],
  });

  const b3 = await ensureBooking({
    bookingNumber: 'AMC-DEMO-003',
    customer: cust2._id,
    device: d4._id,
    technician: tech2._id,
    assignmentMode: 'admin',
    serviceCategory: 'Motherboard Repair',
    problemDescription: 'Phone stopped powering on after minor water splash.',
    serviceAddress: { contactName: cust2.name, phoneNumber: cust2.phone, addressLine: 'Flat 302, Indiranagar', city: 'Bengaluru', pincode: '560038' },
    appointmentDate: '2026-12-26',
    timeSlot: '12:00-14:00',
    status: 'Repair In Progress',
    collectionDetails: { otp: '882145', otpVerified: true, collectedAt: new Date('2026-12-26T12:25:00Z'), receiptNumber: 'COL-DEMO03' },
    workspaceReceiptAt: new Date('2026-12-26T13:05:00Z'),
    diagnosisNotes: 'Short detected on power rail capacitor; ultrasonic cleaning done.',
    estimate: { serviceFee: 299, partsCost: 2201, laborCost: 1000, totalAmount: 3500, status: 'Approved', sentAt: new Date('2026-12-26T14:00:00Z'), respondedAt: new Date('2026-12-26T14:20:00Z'), revision: 1 },
    payment: { bookingFee: 99, finalAmount: 3500, commissionPercent: 10, platformCommission: 350, technicianEarning: 3150, status: 'Pending', method: 'Unpaid', invoiceNumber: 'INV-DEMO-003' },
    statusHistory: [
      { previousStatus: '', newStatus: 'Booking Requested', updatedBy: cust2._id, notes: 'Water damage pickup requested' },
      { previousStatus: 'Booking Requested', newStatus: 'Device Collected', updatedBy: tech2._id, notes: 'Collected for ESD workspace diagnosis' },
      { previousStatus: 'Device Collected', newStatus: 'Repair Approved', updatedBy: cust2._id, notes: 'Customer approved ₹3500 estimate' },
      { previousStatus: 'Repair Approved', newStatus: 'Repair In Progress', updatedBy: tech2._id, notes: 'Micro-soldering in progress' },
    ],
  });

  const b4 = await ensureBooking({
    bookingNumber: 'AMC-DEMO-004',
    customer: cust1._id,
    device: d2._id,
    technician: tech1._id,
    assignmentMode: 'auto_match',
    serviceCategory: 'Charging Port Repair',
    problemDescription: 'Charging cable disconnects intermittently.',
    serviceAddress: { contactName: cust1.name, phoneNumber: cust1.phone, addressLine: 'Plot 14, Madhapur', city: 'Hyderabad', pincode: '500081' },
    appointmentDate: '2026-12-26',
    timeSlot: '14:00-16:00',
    status: 'Customer Approval Pending',
    collectionDetails: { otp: '314159', otpVerified: true, collectedAt: new Date('2026-12-26T14:20:00Z'), receiptNumber: 'COL-DEMO04' },
    workspaceReceiptAt: new Date('2026-12-26T14:55:00Z'),
    diagnosisNotes: 'Sub-board USB-C pins bent; replacement required.',
    estimate: { serviceFee: 249, partsCost: 851, laborCost: 400, totalAmount: 1500, status: 'Pending', sentAt: new Date('2026-12-26T15:30:00Z'), revision: 1 },
    payment: { bookingFee: 99, finalAmount: 0, commissionPercent: 10, platformCommission: 0, technicianEarning: 0, status: 'Pending', method: 'Unpaid', invoiceNumber: 'INV-DEMO-004' },
    statusHistory: [
      { previousStatus: '', newStatus: 'Booking Requested', updatedBy: cust1._id, notes: 'Charging port booking' },
      { previousStatus: 'Booking Requested', newStatus: 'Device Collected', updatedBy: tech1._id, notes: 'Collected from Madhapur' },
      { previousStatus: 'Device Collected', newStatus: 'Customer Approval Pending', updatedBy: tech1._id, notes: 'Estimate ₹1500 sent for approval' },
    ],
  });

  const b5 = await ensureBooking({
    bookingNumber: 'AMC-DEMO-005',
    customer: cust3._id,
    device: d5._id,
    technician: null,
    assignmentMode: 'auto_match',
    serviceCategory: 'Software Problems',
    problemDescription: 'Device stuck on boot logo after recent system update.',
    serviceAddress: { contactName: cust3.name, phoneNumber: cust3.phone, addressLine: 'B-21, Baner Road', city: 'Pune', pincode: '411045' },
    appointmentDate: '2026-12-28',
    timeSlot: '11:00-13:00',
    status: 'Booking Requested',
    collectionDetails: { otp: '927461', receiptNumber: 'COL-DEMO05' },
    deliveryDetails: { otp: '284019' },
    payment: { bookingFee: 99, finalAmount: 0, commissionPercent: 10, platformCommission: 0, technicianEarning: 0, status: 'Pending', method: 'Unpaid', invoiceNumber: 'INV-DEMO-005' },
    statusHistory: [
      { previousStatus: '', newStatus: 'Booking Requested', updatedBy: cust3._id, notes: 'Waiting for Pune technician acceptance' },
    ],
  });

  // 6. Notifications (5)
  await ensureNotification({ recipient: cust1._id, type: 'delivered', title: 'Booking Completed (AMC-DEMO-001)', message: 'Your iPhone 15 screen replacement is complete and delivered. Thank you!' });
  await ensureNotification({ recipient: cust1._id, type: 'payment', title: 'Estimate Approval Needed (AMC-DEMO-004)', message: 'Vikram Reddy sent a repair estimate of ₹1,500 for your Galaxy S24.' });
  await ensureNotification({ recipient: cust2._id, type: 'repair', title: 'Repair In Progress (AMC-DEMO-003)', message: 'Karthik Verma is actively repairing your Google Pixel 8 motherboard.' });
  await ensureNotification({ recipient: tech3._id, type: 'assignment', title: 'Open Request in Pune (AMC-DEMO-005)', message: 'A new software repair booking is open in Baner, Pune.' });
  await ensureNotification({ recipient: admin._id, type: 'system', title: 'Daily Marketplace Summary Ready', message: '2 completed bookings, 2 active repairs, and 1 open booking awaiting assignment.' });

  // 7. Reviews (2 on completed bookings)
  await ensureReview(b1._id, { customer: cust1._id, technician: tech1._id, rating: 5, serviceQuality: 5, comment: 'Quick doorstep pickup and flawless iPhone 15 display replacement!' });
  await ensureReview(b2._id, { customer: cust2._id, technician: tech2._id, rating: 4, serviceQuality: 5, comment: 'Great battery replacement service and transparent estimate.' });

  console.log('Seed summary (inserted / already existed — ZERO records deleted):');
  console.table(summary);
  console.log('Local demo credentials:');
  console.log(`  Admin      : admin@apexmobile.local / ${adminPass}`);
  console.log(`  Customer 1 : aarav@demo.local / ${custPass}`);
  console.log(`  Customer 2 : priya@demo.local / ${custPass}`);
  console.log(`  Customer 3 : rohan@demo.local / ${custPass}`);
  console.log(`  Tech 1     : vikram.tech@demo.local / ${techPass} (Verified, Hyderabad)`);
  console.log(`  Tech 2     : karthik.tech@demo.local / ${techPass} (Verified, Bengaluru)`);
  console.log(`  Tech 3     : sneha.tech@demo.local / ${techPass} (Verified, Pune)\n`);

  await mongoose.disconnect();
  process.exit(0);
})().catch(async (err) => {
  console.error('Seed failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
