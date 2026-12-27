// End-to-End Workflow Integration Tests (23 cases) for FixAtDoor Mobile Services
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'workflow-test-secret';
process.env.JWT_EXPIRE = '1h';
process.env.PAYMENT_PROVIDER = 'mock';
process.env.PLATFORM_COMMISSION_PERCENT = '15';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../database/models/User');
const TechnicianProfile = require('../database/models/TechnicianProfile');
const Booking = require('../database/models/Booking');
const Invoice = require('../database/models/Invoice');
const Wallet = require('../database/models/Wallet');
const WalletTransaction = require('../database/models/WalletTransaction');
const { signPaymentPayload, verifyWebhookSignature } = require('../backend/utils/paymentProvider');
const { creditTechnicianWalletForBooking } = require('../backend/utils/walletService');
const crypto = require('crypto');

let mongod;
let app;
let adminToken;
let custToken;
let tech1Token; let tech1Id;
let tech2Token;
let deviceId;
let bookingId;
let booking2Id;
let collectionOtp;
let deliveryOtp;
let paymentOrderId;
let paymentDbId;

const auth = (t) => ({ Authorization: `Bearer ${t}` });

describe('FixAtDoor Complete End-to-End Repair, Payment & Wallet Workflow', () => {
  before(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = require('../backend/server');

    await User.create({ name: 'Workflow Admin', email: 'admin@wf.local', password: 'password123', role: 'admin' });
    adminToken = (await request(app).post('/api/auth/login').send({ email: 'admin@wf.local', password: 'password123' })).body.data.token;

    const cRes = await request(app).post('/api/auth/register').send({
      name: 'Workflow Customer',
      email: 'cust@wf.local',
      password: 'password123',
      role: 'customer',
      phone: '9876500001',
    });
    custToken = cRes.body.data.token;

    const t1Res = await request(app).post('/api/auth/register').send({
      name: 'Tech One',
      email: 'tech1@wf.local',
      password: 'password123',
      role: 'technician',
      phone: '9876500002',
      city: 'Hyderabad',
      serviceAreas: ['Madhapur'],
      specialties: ['Screen Replacement'],
      supportedBrands: ['Apple'],
    });
    tech1Token = t1Res.body.data.token;
    tech1Id = t1Res.body.data.user.id || t1Res.body.data.user._id;
    const tp1 = await TechnicianProfile.findOne({ user: tech1Id });
    await request(app).patch(`/api/technicians/${tp1._id}/verify`).set(auth(adminToken)).send({ status: 'Verified' });
    await TechnicianProfile.findByIdAndUpdate(tp1._id, {
      serviceLocation: { lat: 17.4483, lng: 78.3915 },
      serviceRadiusKm: 25,
      isAvailable: true,
    });

    const t2Res = await request(app).post('/api/auth/register').send({
      name: 'Tech Two',
      email: 'tech2@wf.local',
      password: 'password123',
      role: 'technician',
      phone: '9876500003',
      city: 'Hyderabad',
      serviceAreas: ['Madhapur'],
      specialties: ['Screen Replacement'],
      supportedBrands: ['Apple'],
    });
    tech2Token = t2Res.body.data.token;
    const tech2Id = t2Res.body.data.user.id || t2Res.body.data.user._id;
    const tp2 = await TechnicianProfile.findOne({ user: tech2Id });
    await request(app).patch(`/api/technicians/${tp2._id}/verify`).set(auth(adminToken)).send({ status: 'Verified' });
    await TechnicianProfile.findByIdAndUpdate(tp2._id, {
      serviceLocation: { lat: 17.4483, lng: 78.3915 },
      serviceRadiusKm: 25,
      isAvailable: true,
    });

    const dRes = await request(app).post('/api/devices').set(auth(custToken)).send({
      brand: 'Apple',
      model: 'iPhone 15 Pro',
      imei: '356938035643899',
      color: 'Titanium',
    });
    deviceId = dRes.body.data.device._id;
  });

  after(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  it('TEST 1: customer creates booking -> REQUESTED & WAITING_FOR_TECHNICIAN with no assigned tech', async () => {
    const res = await request(app).post('/api/bookings').set(auth(custToken)).send({
      device: deviceId,
      serviceCategory: 'Screen Replacement',
      problemDescription: 'Cracked OLED display',
      serviceAddress: {
        contactName: 'Workflow Customer',
        phoneNumber: '9876500001',
        addressLine: 'Plot 12, Madhapur',
        area: 'Madhapur',
        city: 'Hyderabad',
        pincode: '500081',
        lat: 17.4485,
        lng: 78.3912,
      },
      appointmentDate: '2026-12-30',
      timeSlot: '11:00-13:00',
    });
    assert.equal(res.status, 201);
    bookingId = res.body.data.booking._id;
    assert.equal(res.body.data.booking.status, 'REQUESTED');
    assert.equal(res.body.data.booking.assignmentStatus, 'WAITING_FOR_TECHNICIAN');
    assert.equal(res.body.data.booking.technician, null);
  });

  it('TEST 2: booking appears in eligible technician available requests with masked customer details', async () => {
    const res = await request(app).get('/api/bookings?scope=available').set(auth(tech1Token));
    assert.equal(res.status, 200);
    const found = res.body.data.bookings.find((b) => b._id === bookingId);
    assert.ok(found, 'Booking must appear in available requests');
    assert.equal(found.serviceAddress.phoneNumber, undefined);
    assert.equal(found.serviceAddress.addressLine, undefined);
  });

  it('TEST 3: concurrent technician acceptance allows only ONE winner and rejects the other with 409', async () => {
    const [r1, r2] = await Promise.all([
      request(app).post(`/api/bookings/${bookingId}/accept`).set(auth(tech1Token)),
      request(app).post(`/api/bookings/${bookingId}/accept`).set(auth(tech2Token)),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    // Ensure tech1 owns it for remaining tests (if tech2 won race, reassign to tech1 as admin)
    const winner = r1.status === 200 ? tech1Id : r2.body.data?.booking?.technician?._id;
    if (String(winner) !== String(tech1Id)) {
      await request(app).post(`/api/bookings/${bookingId}/assign`).set(auth(adminToken)).send({ technicianId: tech1Id });
    }
  });

  it('TEST 4: collection OTP is hashed and never exposed to technician', async () => {
    const custOtpRes = await request(app).post(`/api/bookings/${bookingId}/generate-collection-otp`).set(auth(custToken));
    assert.equal(custOtpRes.status, 200);
    collectionOtp = custOtpRes.body.data.otp;
    assert.match(collectionOtp, /^\d{6}$/);

    const dbBooking = await Booking.findById(bookingId).select('+collectionDetails.otpHash');
    assert.ok(dbBooking.collectionDetails.otpHash, 'otpHash must be stored');
    assert.notEqual(dbBooking.collectionDetails.otpHash, collectionOtp);

    const techView = await request(app).get(`/api/bookings/${bookingId}`).set(auth(tech1Token));
    assert.equal(techView.status, 200);
    assert.equal(techView.body.data.booking.collectionDetails.otp, undefined);
    assert.equal(techView.body.data.booking.collectionDetails.otpHash, undefined);
  });

  it('TEST 5: invalid collection OTP is rejected and increments otpAttempts', async () => {
    const res = await request(app).post(`/api/bookings/${bookingId}/verify-collection`).set(auth(tech1Token)).send({ otp: '000000' });
    assert.equal(res.status, 400);
    const dbBooking = await Booking.findById(bookingId);
    assert.equal(dbBooking.collectionDetails.otpAttempts, 1);
  });

  it('TEST 6: expired collection OTP is rejected', async () => {
    await Booking.findByIdAndUpdate(bookingId, { 'collectionDetails.otpExpiresAt': new Date(Date.now() - 60_000) });
    const res = await request(app).post(`/api/bookings/${bookingId}/verify-collection`).set(auth(tech1Token)).send({ otp: collectionOtp });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /expired/i);
  });

  it('TEST 7: exceeded collection OTP attempts are blocked (429)', async () => {
    await Booking.findByIdAndUpdate(bookingId, {
      'collectionDetails.otpExpiresAt': new Date(Date.now() + 600_000),
      'collectionDetails.otpAttempts': 5,
    });
    const res = await request(app).post(`/api/bookings/${bookingId}/verify-collection`).set(auth(tech1Token)).send({ otp: collectionOtp });
    assert.equal(res.status, 429);
  });

  it('TEST 8: valid collection OTP verifies pickup -> Device Collected', async () => {
    const regen = await request(app).post(`/api/bookings/${bookingId}/generate-collection-otp`).set(auth(custToken));
    collectionOtp = regen.body.data.otp;

    const res = await request(app).post(`/api/bookings/${bookingId}/verify-collection`).set(auth(tech1Token)).send({
      otp: collectionOtp,
      conditionNotes: 'Minor scratches on frame',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.booking.status, 'Device Collected');
    assert.equal(res.body.data.booking.collectionDetails.otpVerified, true);
  });

  it('TEST 9: technician submits diagnosis & itemized quotation -> Customer Approval Pending', async () => {
    await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Received At Technician Workspace' });
    await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Diagnosis In Progress' });

    const estRes = await request(app).post(`/api/bookings/${bookingId}/estimate`).set(auth(tech1Token)).send({
      identifiedProblem: 'Damaged OLED digitizer',
      recommendedRepair: 'Replace OLED assembly',
      estimatedCompletionDate: '2026-12-31',
      inspectionCharges: 200,
      partsList: [{ name: 'iPhone 15 Pro OLED', quantity: 1, unitPrice: 8000 }],
      laborCost: 1800,
      taxRate: 18,
    });
    assert.equal(estRes.status, 200);
    assert.equal(estRes.body.data.booking.status, 'Customer Approval Pending');
    assert.equal(estRes.body.data.booking.estimate.totalAmount, 11800); // (200+8000+1800)*1.18
    assert.equal(estRes.body.data.booking.quotationHistory.length, 1);
  });

  it('TEST 10: repair cannot start before customer approves quotation', async () => {
    const res = await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Repair In Progress' });
    assert.equal(res.status, 400);
  });

  it('TEST 11: customer approves quotation, and revised quotation resets approval until re-approved', async () => {
    const appRes = await request(app).post(`/api/bookings/${bookingId}/estimate/respond`).set(auth(custToken)).send({ decision: 'approve' });
    assert.equal(appRes.status, 200);
    assert.equal(appRes.body.data.booking.status, 'Repair Approved');

    // Technician revises quotation -> approval resets to Pending
    const revRes = await request(app).post(`/api/bookings/${bookingId}/estimate`).set(auth(tech1Token)).send({
      identifiedProblem: 'Damaged OLED + FaceID flex',
      recommendedRepair: 'Replace OLED + reseat flex',
      inspectionCharges: 200,
      partsList: [{ name: 'iPhone 15 Pro OLED', quantity: 1, unitPrice: 8000 }],
      laborCost: 2000,
      taxRate: 0,
    });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.body.data.booking.estimate.status, 'Pending');
    assert.equal(revRes.body.data.booking.estimate.revision, 2);

    const blockedStart = await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Repair In Progress' });
    assert.equal(blockedStart.status, 400);

    const reApp = await request(app).post(`/api/bookings/${bookingId}/estimate/respond`).set(auth(custToken)).send({ decision: 'approve' });
    assert.equal(reApp.status, 200);
    assert.equal(reApp.body.data.booking.estimate.status, 'Approved');
  });

  it('TEST 12: customer rejection moves booking to Customer Approval Rejected', async () => {
    const b2 = await request(app).post('/api/bookings').set(auth(custToken)).send({
      device: deviceId,
      serviceCategory: 'Battery Replacement',
      problemDescription: 'Battery drains fast',
      serviceAddress: { contactName: 'Workflow Customer', phoneNumber: '9876500001', addressLine: 'Plot 12', area: 'Madhapur', city: 'Hyderabad', pincode: '500081', lat: 17.4485, lng: 78.3912 },
      appointmentDate: '2026-12-31',
      timeSlot: '14:00-16:00',
    });
    booking2Id = b2.body.data.booking._id;
    await request(app).post(`/api/bookings/${booking2Id}/accept`).set(auth(tech2Token));
    await request(app).post(`/api/bookings/${booking2Id}/estimate`).set(auth(tech2Token)).send({ laborCost: 1000, partsCost: 2000 });
    const rej = await request(app).post(`/api/bookings/${booking2Id}/estimate/respond`).set(auth(custToken)).send({ decision: 'reject', comment: 'Too expensive' });
    assert.equal(rej.status, 200);
    assert.equal(rej.body.data.booking.status, 'Customer Approval Rejected');
  });

  it('TEST 13: backward status transition is blocked (400)', async () => {
    const startRes = await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Repair In Progress' });
    assert.equal(startRes.status, 200);

    const backRes = await request(app).patch(`/api/bookings/${bookingId}/status`).set(auth(tech1Token)).send({ status: 'Device Collected' });
    assert.equal(backRes.status, 400);
  });

  it('TEST 14: technician logs structured repair work and quality check', async () => {
    const logRes = await request(app).post(`/api/bookings/${bookingId}/repair-log`).set(auth(tech1Token)).send({
      workPerformed: 'Replaced OLED panel and tested TrueTone/touch',
      componentsInspected: ['Display', 'Battery', 'FaceID'],
      componentsReplaced: ['OLED Assembly'],
      partsUsed: [{ name: 'iPhone 15 Pro OLED', description: 'Original grade', quantity: 1, unitPrice: 8000 }],
      qualityCheckPassed: true,
      qualityCheckNotes: 'All diagnostics passed',
      markCompleted: true,
    });
    assert.equal(logRes.status, 200);
    assert.equal(logRes.body.data.booking.status, 'Quality Check');
    assert.equal(logRes.body.data.booking.repairWorkLog.qualityCheckPassed, true);
  });

  it('TEST 15: detailed final invoice calculates subtotal, tax, and total on server', async () => {
    const invRes = await request(app).post(`/api/bookings/${bookingId}/invoice`).set(auth(tech1Token)).send({
      labourCharges: 2000,
      inspectionCharges: 200,
      additionalCharges: [{ description: 'Waterproof seal adhesive', amount: 300 }],
      taxRate: 18,
      discountAmount: 500,
      totalAmount: 1, // Attempted client tampering must be ignored
    });
    assert.equal(invRes.status, 200);
    const inv = invRes.body.data.invoice;
    // partsTotal = 8000, labour = 2000, inspection = 200, additional = 300 => subtotal = 10500
    // taxAmount = round(10500 * 0.18) = 1890; totalAmount = 10500 + 1890 - 500 = 11890
    assert.equal(inv.partsTotal, 8000);
    assert.equal(inv.subtotal, 10500);
    assert.equal(inv.taxAmount, 1890);
    assert.equal(inv.totalAmount, 11890);
  });

  it('TEST 16: payment order created on backend using invoice total', async () => {
    const ordRes = await request(app).post('/api/payments/orders').set(auth(custToken)).send({ bookingId });
    assert.equal(ordRes.status, 201);
    paymentOrderId = ordRes.body.data.orderId;
    paymentDbId = ordRes.body.data.paymentId;
    assert.equal(ordRes.body.data.amount, 11890);
  });

  it('TEST 17: invalid payment signature is rejected and does NOT mark invoice paid', async () => {
    const badRes = await request(app).post('/api/payments/verify').set(auth(custToken)).send({
      gatewayOrderId: paymentOrderId,
      gatewayPaymentId: 'pay_tampered_1',
      gatewaySignature: 'invalid_sig',
    });
    assert.equal(badRes.status, 400);
    const inv = await Invoice.findOne({ booking: bookingId });
    assert.equal(inv.paymentStatus, 'Pending');
  });

  it('TEST 18: valid payment signature marks payment, invoice (locked), and booking as Paid', async () => {
    const gatewayPaymentId = 'pay_valid_12345';
    const gatewaySignature = signPaymentPayload(paymentOrderId, gatewayPaymentId);
    const okRes = await request(app).post('/api/payments/verify').set(auth(custToken)).send({
      gatewayOrderId: paymentOrderId,
      gatewayPaymentId,
      gatewaySignature,
      method: 'UPI',
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.data.invoice.paymentStatus, 'Paid');
    assert.equal(okRes.body.data.invoice.locked, true);
    assert.equal(okRes.body.data.booking.payment.status, 'Paid');
  });

  it('TEST 19: post-payment invoice modification is blocked (400)', async () => {
    const modRes = await request(app).post(`/api/bookings/${bookingId}/invoice`).set(auth(tech1Token)).send({ labourCharges: 9999 });
    assert.equal(modRes.status, 400);
  });

  it('TEST 20: idempotent webhook handling rejects bad signature and ignores duplicate eventId', async () => {
    const badHook = await request(app)
      .post('/api/payments/webhook')
      .set('x-razorpay-signature', 'bad_sig')
      .send({ eventId: 'evt_1', event: 'payment.captured' });
    assert.equal(badHook.status, 401);

    const payload = {
      eventId: 'evt_unique_101',
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_valid_12345', order_id: paymentOrderId } } },
    };
    const raw = JSON.stringify(payload);
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.PAYMENT_MOCK_SECRET || process.env.JWT_SECRET || 'dev-mock-payment-secret';
    const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');

    const hook1 = await request(app).post('/api/payments/webhook').set('x-razorpay-signature', sig).send(payload);
    assert.equal(hook1.status, 200);

    const hook2 = await request(app).post('/api/payments/webhook').set('x-razorpay-signature', sig).send(payload);
    assert.equal(hook2.status, 200);
    assert.equal(hook2.body.duplicate, true);
  });

  it('TEST 21: delivery OTP generation and verification are blocked before payment', async () => {
    // Booking 2 has no paid payment
    const genBlocked = await request(app).post(`/api/bookings/${booking2Id}/generate-delivery-otp`).set(auth(tech2Token));
    assert.equal(genBlocked.status, 400);
  });

  it('TEST 22: valid delivery OTP after payment marks Delivered and credits technician wallet', async () => {
    const genOk = await request(app).post(`/api/bookings/${bookingId}/generate-delivery-otp`).set(auth(tech1Token));
    assert.equal(genOk.status, 200);

    // Fetch OTP from DB (in real life sent via customer notification)
    const dbB = await Booking.findById(bookingId).select('+deliveryDetails.otp');
    deliveryOtp = dbB.deliveryDetails.otp;

    const delOk = await request(app).post(`/api/bookings/${bookingId}/verify-delivery`).set(auth(tech1Token)).send({ otp: deliveryOtp });
    assert.equal(delOk.status, 200);
    assert.equal(delOk.body.data.booking.status, 'Delivered');

    const wRes = await request(app).get('/api/wallet/me').set(auth(tech1Token));
    assert.equal(wRes.status, 200);
    // partsCost=8000, serviceBase=2500 (2000+200+300), 15% commission = 375 => net = 8000 + 2125 = 10125
    assert.equal(wRes.body.data.wallet.availableBalance, 10125);
    assert.equal(wRes.body.data.transactions.length, 1);
  });

  it('TEST 23: wallet ledger prevents duplicate credits and admin refund reverses balance', async () => {
    const dup = await creditTechnicianWalletForBooking({ bookingId, bucket: 'available' });
    assert.equal(dup.duplicate, true);
    const wAfterDup = await Wallet.findOne({ technician: tech1Id });
    assert.equal(wAfterDup.availableBalance, 10125);

    const refRes = await request(app).post(`/api/payments/${paymentDbId}/refund`).set(auth(adminToken)).send({ reason: 'Test refund' });
    assert.equal(refRes.status, 200);
    const wAfterRefund = await Wallet.findOne({ technician: tech1Id });
    assert.equal(wAfterRefund.availableBalance, 0);
    const txs = await WalletTransaction.find({ technician: tech1Id });
    assert.equal(txs.length, 2);
  });

  it('TEST 24: admin analytics endpoint is role-protected and returns real KPI & chart series', async () => {
    const custDenied = await request(app).get('/api/bookings/stats/analytics?range=daily').set(auth(custToken));
    assert.equal(custDenied.status, 403);
    const techDenied = await request(app).get('/api/bookings/stats/analytics?range=daily').set(auth(tech1Token));
    assert.equal(techDenied.status, 403);

    const dailyRes = await request(app).get('/api/bookings/stats/analytics?range=daily').set(auth(adminToken));
    assert.equal(dailyRes.status, 200);
    assert.equal(dailyRes.body.data.range, 'daily');
    assert.equal(dailyRes.body.data.kpi.customers.series.length, 7);
    assert.equal(dailyRes.body.data.revenueSeries.length, 7);
    assert.equal(dailyRes.body.data.bookingSeries.length, 7);
    assert.ok(Array.isArray(dailyRes.body.data.technicianPerformance));

    const weeklyRes = await request(app).get('/api/bookings/stats/analytics?range=weekly').set(auth(adminToken));
    assert.equal(weeklyRes.status, 200);
    assert.equal(weeklyRes.body.data.revenueSeries.length, 8);

    const monthlyRes = await request(app).get('/api/bookings/stats/analytics?range=monthly').set(auth(adminToken));
    assert.equal(monthlyRes.status, 200);
    assert.equal(monthlyRes.body.data.revenueSeries.length, 6);
  });
});
