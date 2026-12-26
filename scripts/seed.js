// Optional demo seed:  npm run seed
// Creates one admin, two technicians, one device and one ticket so the API can
// be explored immediately in Postman. Safe to re-run (demo users are replaced).
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const Device = require('../models/Device');
const Ticket = require('../models/Ticket');

(async () => {
  await connectDB();
  const demoEmails = ['admin@shop.local', 'tech1@shop.local', 'tech2@shop.local'];
  await Ticket.deleteMany({});
  await Device.deleteMany({ imei: '356789123456789' });
  await User.deleteMany({ email: { $in: demoEmails } });

  const admin = await User.create({ name: 'Shop Admin', email: demoEmails[0], password: 'admin123', role: 'admin' });
  const tech1 = await User.create({ name: 'Technician One', email: demoEmails[1], password: 'tech1234', role: 'technician' });
  const tech2 = await User.create({ name: 'Technician Two', email: demoEmails[2], password: 'tech1234', role: 'technician' });

  const device = await Device.create({
    customerName: 'Demo Customer',
    phoneNumber: '9876543210',
    brand: 'Samsung',
    model: 'Galaxy M34',
    imei: '356789123456789',
    problem: 'Screen flickering and battery draining fast',
    createdBy: admin._id,
  });

  const ticket = await Ticket.create({
    device: device._id,
    customerName: device.customerName,
    phoneNumber: device.phoneNumber,
    assignedTechnician: tech1._id,
    createdBy: admin._id,
    repairDescription: 'Diagnose display issue and replace battery if needed',
    status: 'Received',
  });

  console.log('\nDemo data created:');
  console.log(`  Admin       admin@shop.local / admin123`);
  console.log(`  Technician1 tech1@shop.local / tech1234`);
  console.log(`  Technician2 tech2@shop.local / tech1234`);
  console.log(`  Device IMEI 356789123456789`);
  console.log(`  Ticket ${ticket.ticketNumber} (${ticket._id}) assigned to Technician One, status Received\n`);

  await mongoose.disconnect();
  process.exit(0);
})().catch(async (err) => {
  console.error('Seed failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
