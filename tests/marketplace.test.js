// End-to-End Automated Tests for FixAtDoor Mobile Services Multi-Technician Marketplace
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'marketplace-test-secret';
process.env.JWT_EXPIRE = '1h';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../database/models/User');
const TechnicianProfile = require('../database/models/TechnicianProfile');
const Booking = require('../database/models/Booking');
const { processExpiredBookingRequests } = require('../backend/utils/autoAssignScheduler');

let mongod;
let app;
let adminToken;
let cust1Token; let cust2Token;
let tech1Token; let tech1ProfileId; let tech1UserId;
let tech2Token; let tech2ProfileId;
let deviceId; let bookingId;
let collectionOtp; let deliveryOtp;

const auth = (t) => ({ Authorization: `Bearer ${t}` });

describe('FixAtDoor Mobile Services — Multi-Technician Marketplace', () => {
  before(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = require('../backend/server');

    await User.create({ name: 'Platform Admin', email: 'admin@mkt.local', password: 'password123', role: 'admin' });
    adminToken = (await request(app).post('/api/auth/login').send({ email: 'admin@mkt.local', password: 'password123' })).body.data.token;
  });

  after(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  it('1. blocks public admin registration (403) and allows customer + pending technician signup', async () => {
    assert.equal((await request(app).post('/api/auth/register').send({ name: 'Bad', email: 'bad@mkt.local', password: 'password123', role: 'admin' })).status, 403);

    const c1 = await request(app).post('/api/auth/register').send({ name: 'Alice', email: 'alice@mkt.local', password: 'password123', role: 'customer', phone: '9876543210' });
    assert.equal(c1.status, 201);
    cust1Token = c1.body.data.token;

    const c2 = await request(app).post('/api/auth/register').send({ name: 'Bob', email: 'bob@mkt.local', password: 'password123', role: 'customer' });
    assert.equal(c2.status, 201);
    cust2Token = c2.body.data.token;

    const t1 = await request(app).post('/api/auth/register').send({ name: 'Rahul Tech', email: 'tech1@mkt.local', password: 'password123', role: 'technician', city: 'Hyderabad', experienceYears: 5 });
    assert.equal(t1.status, 201);
    tech1Token = t1.body.data.token;
    tech1UserId = t1.body.data.user.id;
    tech1ProfileId = (await TechnicianProfile.findOne({ user: tech1UserId }))._id;

    const t2 = await request(app).post('/api/auth/register').send({ name: 'Kiran Tech', email: 'tech2@mkt.local', password: 'password123', role: 'technician', city: 'Hyderabad' });
    assert.equal(t2.status, 201);
    tech2Token = t2.body.data.token;
    tech2ProfileId = (await TechnicianProfile.findOne({ user: t2.body.data.user.id }))._id;
  });

  it('2. hides unverified technicians from discovery and admin verifies both', async () => {
    const beforeVerify = await request(app).get('/api/technicians');
    assert.equal(beforeVerify.body.count, 0);

    assert.equal((await request(app).patch(`/api/technicians/${tech1ProfileId}/verify`).set(auth(adminToken)).send({ status: 'Verified' })).status, 200);
    assert.equal((await request(app).patch(`/api/technicians/${tech2ProfileId}/verify`).set(auth(adminToken)).send({ status: 'Verified' })).status, 200);

    // Set tech1 & tech2 service locations in Hyderabad within 15km of Madhapur (17.4486, 78.3908)
    await TechnicianProfile.findByIdAndUpdate(tech1ProfileId, {
      serviceLocation: { lat: 17.4401, lng: 78.3489 },
      serviceRadiusKm: 15,
      specialties: ['Screen Replacement'],
      supportedBrands: ['Apple'],
    });
    await TechnicianProfile.findByIdAndUpdate(tech2ProfileId, {
      serviceLocation: { lat: 17.4520, lng: 78.3810 },
      serviceRadiusKm: 15,
    });

    const afterVerify = await request(app).get('/api/technicians?city=Hyderabad');
    assert.equal(afterVerify.body.count, 2);
  });

  it('3. customer booking requires map coords, sets REQUESTED + WAITING_FOR_TECHNICIAN + 2h deadline, hides private address', async () => {
    const dev = await request(app).post('/api/devices').set(auth(cust1Token)).send({
      brand: 'Apple', model: 'iPhone 15', imei: '359999123456789', color: 'Blue', problem: 'Cracked display',
    });
    assert.equal(dev.status, 201);
    deviceId = dev.body.data.device._id;

    // Missing lat/lng rejected (400)
    const missingCoords = await request(app).post('/api/bookings').set(auth(cust1Token)).send({
      device: deviceId,
      serviceCategory: 'Screen Replacement',
      problemDescription: 'OLED shattered',
      serviceAddress: { contactName: 'Alice', phoneNumber: '9876543210', addressLine: 'Madhapur Road', city: 'Hyderabad' },
      appointmentDate: '2026-12-28',
      timeSlot: '11:00-13:00',
    });
    assert.equal(missingCoords.status, 400);

    const payload = {
      device: deviceId,
      serviceCategory: 'Screen Replacement',
      problemDescription: 'OLED shattered after fall',
      serviceAddress: {
        contactName: 'Alice',
        phoneNumber: '9876543210',
        addressLine: 'Flat 402, Madhapur Road',
        city: 'Hyderabad',
        lat: 17.4486,
        lng: 78.3908,
      },
      appointmentDate: '2026-12-28',
      timeSlot: '11:00-13:00',
      technician: tech1UserId, // Should be IGNORED — no manual tech selection allowed
    };

    const bk = await request(app).post('/api/bookings').set(auth(cust1Token)).send(payload);
    assert.equal(bk.status, 201);
    assert.equal(bk.body.data.booking.status, 'REQUESTED');
    assert.equal(bk.body.data.booking.assignmentStatus, 'WAITING_FOR_TECHNICIAN');
    assert.equal(bk.body.data.booking.technician, null);
    const diffMs = new Date(bk.body.data.booking.autoAssignDeadline).getTime() - new Date(bk.body.data.booking.requestCreatedAt).getTime();
    assert.ok(Math.abs(diffMs - 2 * 60 * 60 * 1000) < 2000);

    bookingId = bk.body.data.booking._id;
    collectionOtp = bk.body.data.booking.collectionDetails.otp;
    deliveryOtp = bk.body.data.booking.deliveryDetails.otp;
    assert.ok(collectionOtp && deliveryOtp);

    // Open request visible to nearby tech1 with distanceKm, WITHOUT customer phone or street address
    const openForTech = await request(app).get('/api/bookings?scope=open').set(auth(tech1Token));
    assert.equal(openForTech.status, 200);
    const openItem = openForTech.body.data.bookings.find((b) => b._id === bookingId);
    assert.ok(openItem);
    assert.equal(typeof openItem.distanceKm, 'number');
    assert.equal(openItem.serviceAddress.phoneNumber, undefined);
    assert.equal(openItem.serviceAddress.addressLine, undefined);

    // Duplicate slot rejected
    const dup = await request(app).post('/api/bookings').set(auth(cust1Token)).send(payload);
    assert.equal(dup.status, 409);

    // Customer isolation
    assert.equal((await request(app).get(`/api/bookings/${bookingId}`).set(auth(cust2Token))).status, 403);
  });

  it('4. atomic acceptance: two technicians race for same booking, only ONE succeeds', async () => {
    const [r1, r2] = await Promise.all([
      request(app).post(`/api/bookings/${bookingId}/accept`).set(auth(tech1Token)),
      request(app).post(`/api/bookings/${bookingId}/accept`).set(auth(tech2Token)),
    ]);
    const codes = [r1.status, r2.status].sort();
    assert.deepEqual(codes, [200, 409]);

    if (r2.status === 200) {
      const tmp = tech1Token; tech1Token = tech2Token; tech2Token = tmp;
    }

    // Winning technician sees ACCEPTED status and full address
    const accepted = await request(app).get(`/api/bookings/${bookingId}`).set(auth(tech1Token));
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.data.booking.assignmentStatus, 'ACCEPTED');
    assert.equal(accepted.body.data.booking.serviceAddress.phoneNumber, '9876543210');

    // Losing tech cannot access assigned booking
    assert.equal((await request(app).get(`/api/bookings/${bookingId}`).set(auth(tech2Token))).status, 403);
  });

  it('5. collection OTP verification + workspace receipt + estimate approval gate', async () => {
    // Bad OTP rejected
    assert.equal((await request(app).post(`/api/bookings/${bookingId}/verify-collection`).set(auth(tech1Token)).send({ otp: '000000' })).status, 400);

    // Valid OTP accepted
    const col = await request(app).post(`/api/bookings/${bookingId}/verify-collection`).set(auth(tech1Token)).send({ otp: collectionOtp, conditionNotes: 'Screen cracked, powers on' });
    assert.equal(col.status, 200);
    assert.equal(col.body.data.booking.status, 'Device Collected');

    // Move to workspace & diagnosis
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Received At Technician Workspace' })).status, 200);
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Diagnosis In Progress' })).status, 200);

    // Cannot jump to Repair In Progress without estimate approval
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Repair In Progress' })).status, 400);

    // Submit estimate (₹2000 total -> 10% commission = ₹200, tech earning = ₹1800)
    const est = await request(app).post(`/api/bookings/${bookingId}/estimate`).set(auth(tech1Token)).send({ serviceFee: 200, partsCost: 1500, laborCost: 300 });
    assert.equal(est.status, 200);

    // Customer approves
    const appRes = await request(app).post(`/api/bookings/${bookingId}/estimate/respond`).set(auth(cust1Token)).send({ decision: 'approve' });
    assert.equal(appRes.status, 200);
    assert.equal(appRes.body.data.booking.payment.finalAmount, 2000);
    assert.equal(appRes.body.data.booking.payment.platformCommission, 200);
    assert.equal(appRes.body.data.booking.payment.technicianEarning, 1800);
  });

  it('6. repair -> QC -> delivery OTP -> complete -> review -> messaging -> landing copy', async () => {
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Repair In Progress' })).status, 200);

    // Backward move rejected
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Diagnosis In Progress' })).status, 400);

    // Customer cannot update status
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(cust1Token)).send({ status: 'Delivered' })).status, 403);

    // Exception state without reason rejected
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(adminToken)).send({ status: 'Dispute Opened', allowException: true })).status, 400);

    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Repair Completed' })).status, 200);
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Quality Check' })).status, 200);
    assert.equal((await request(app).post(`/api/bookings/${bookingId}/schedule-delivery`).set(auth(tech1Token)).send({ appointmentDate: '2026-12-29', timeSlot: '16:00-18:00' })).status, 200);
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Out For Delivery' })).status, 200);

    // Invalid delivery OTP rejected
    assert.equal((await request(app).post(`/api/bookings/${bookingId}/verify-delivery`).set(auth(tech1Token)).send({ otp: '111111' })).status, 400);

    // Valid delivery OTP succeeds
    assert.equal((await request(app).post(`/api/bookings/${bookingId}/verify-delivery`).set(auth(tech1Token)).send({ otp: deliveryOtp })).status, 200);

    // Complete & mark Paid
    assert.equal((await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(adminToken)).send({ status: 'Booking Completed' })).status, 200);
    assert.equal((await request(app).post(`/api/bookings/${bookingId}/payment`).set(auth(adminToken)).send({ status: 'Paid', method: 'UPI' })).status, 200);

    // Customer submits review
    const rev = await request(app).post('/api/marketplace/reviews').set(auth(cust1Token)).send({ bookingId, rating: 5, comment: 'Fast doorstep service!' });
    assert.equal(rev.status, 201);

    // Messaging works
    assert.equal((await request(app).post(`/api/bookings/${bookingId}/messages`).set(auth(cust1Token)).send({ text: 'Thank you!' })).status, 201);

    // Admin stats reflect paid revenue & commission
    const stats = await request(app).get('/api/bookings/stats/overview').set(auth(adminToken));
    assert.equal(stats.body.data.stats.totalPlatformRevenue, 2000);
    assert.equal(stats.body.data.stats.totalCommission, 200);

    // Landing page marketplace branding
    const home = await request(app).get('/');
    assert.equal(home.status, 200);
    assert.match(home.text, /Expert Mobile Repairs\. Right At Your Doorstep\./);
  });

  it('7. rejection preserves booking for others; 2-hour timeout auto-assigns & handles no-tech-available', async () => {
    const bk2 = await request(app).post('/api/bookings').set(auth(cust1Token)).send({
      device: deviceId,
      serviceCategory: 'Battery Replacement',
      problemDescription: 'Battery draining fast',
      serviceAddress: { contactName: 'Alice', phoneNumber: '9876543210', addressLine: 'Madhapur', city: 'Hyderabad', lat: 17.4486, lng: 78.3908 },
      appointmentDate: '2026-12-30',
      timeSlot: '14:00-16:00',
    });
    assert.equal(bk2.status, 201);
    const bk2Id = bk2.body.data.booking._id;

    // One tech rejects -> booking stays REQUESTED & WAITING_FOR_TECHNICIAN
    const rej = await request(app).post(`/api/bookings/${bk2Id}/reject`).set(auth(tech2Token)).send({ reason: 'Busy' });
    assert.equal(rej.status, 200);

    const openForTech2 = await request(app).get('/api/bookings?scope=open').set(auth(tech2Token));
    assert.ok(!openForTech2.body.data.bookings.some((b) => b._id === bk2Id));

    // Simulate 2-hour deadline expiration -> auto-assigns eligible tech1 (who did not reject)
    await Booking.findByIdAndUpdate(bk2Id, { autoAssignDeadline: new Date(Date.now() - 60000) });
    const results = await processExpiredBookingRequests();
    const resItem = results.find((r) => String(r.bookingId) === String(bk2Id));
    assert.equal(resItem.outcome, 'AUTO_ASSIGNED');

    const updatedBk2 = await Booking.findById(bk2Id);
    assert.equal(updatedBk2.assignmentStatus, 'AUTO_ASSIGNED');
    assert.equal(updatedBk2.status, 'Technician Assigned');
    assert.equal(updatedBk2.assignmentAcknowledged, false);

    // Technician acknowledges auto-assignment
    const ack = await request(app).post(`/api/bookings/${bk2Id}/acknowledge`).set(auth(tech1Token));
    assert.equal(ack.status, 200);
    assert.equal(ack.body.data.booking.assignmentAcknowledged, true);

    // Out-of-range booking (far away coordinates) -> NO_TECHNICIAN_AVAILABLE after 2h timeout
    const bkFar = await request(app).post('/api/bookings').set(auth(cust1Token)).send({
      device: deviceId,
      serviceCategory: 'Battery Replacement',
      problemDescription: 'Far location test',
      serviceAddress: { contactName: 'Alice', phoneNumber: '9876543210', addressLine: 'Remote', city: 'RemoteCity', lat: 28.6139, lng: 77.2090 },
      appointmentDate: '2026-12-31',
      timeSlot: '09:00-11:00',
    });
    assert.equal(bkFar.status, 201);
    const farId = bkFar.body.data.booking._id;
    await Booking.findByIdAndUpdate(farId, { autoAssignDeadline: new Date(Date.now() - 60000) });
    const farRes = await processExpiredBookingRequests();
    assert.equal(farRes.find((r) => String(r.bookingId) === String(farId)).outcome, 'NO_TECHNICIAN_AVAILABLE');
  });
});
