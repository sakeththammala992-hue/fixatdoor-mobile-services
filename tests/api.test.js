// Comprehensive Automated API Tests (LG3 Upgrade)
// Covers Auth, Privilege Escalation Prevention, Customer Portal, Technician
// Assignment & Single-Stage Rules, Admin Management, Inventory, Invoices,
// Notifications, IMEI Validation, Forward-Only Transitions & Delivered Locks.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-api-tests';
process.env.JWT_EXPIRE = '1h';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../database/models/User');

let mongod;
let app;
let adminToken;
let tech1Token; let tech1Id;
let tech2Token; let tech2Id;
let cust1Token; let cust1Id;
let cust2Token;
let device1Id; let custDeviceId;
let ticket1Id; let ticket2Id; let custTicketId;
let partId;

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

describe('LG3 Mobile Repair Shop API', () => {
  before(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = require('../backend/server');

    // Bootstrap first admin directly in DB (mimics secure bootstrap process)
    const admin = await User.create({
      name: 'Shop Admin',
      email: 'admin@test.local',
      password: 'admin123',
      role: 'admin',
    });
    const loginRes = await request(app).post('/api/auth/login').send({
      email: admin.email,
      password: 'admin123',
    });
    adminToken = loginRes.body.data.token;
  });

  after(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  it('1. blocks public admin registration privilege escalation (admin -> 403)', async () => {
    const asAdmin = await request(app).post('/api/auth/register').send({
      name: 'Hacker', email: 'hack@test.local', password: 'password123', role: 'admin',
    });
    assert.equal(asAdmin.status, 403);

    const asTech = await request(app).post('/api/auth/register').send({
      name: 'Pending Tech', email: 'pending@test.local', password: 'password123', role: 'technician',
    });
    assert.equal(asTech.status, 201);
    assert.equal(asTech.body.data.user.role, 'technician');
  });

  it('2. registers public customers safely (201, role=customer, no password)', async () => {
    const c1 = await request(app).post('/api/auth/register').send({
      name: 'Alice Customer', email: 'alice@test.local', password: 'password123', phone: '9876543210',
    });
    assert.equal(c1.status, 201);
    assert.equal(c1.body.data.user.role, 'customer');
    assert.equal(c1.body.data.user.password, undefined);
    cust1Token = c1.body.data.token;
    cust1Id = c1.body.data.user.id;

    const c2 = await request(app).post('/api/auth/register').send({
      name: 'Bob Customer', email: 'bob@test.local', password: 'password123',
    });
    assert.equal(c2.status, 201);
    cust2Token = c2.body.data.token;

    const dup = await request(app).post('/api/auth/register').send({
      name: 'Alice Dup', email: 'alice@test.local', password: 'password123',
    });
    assert.equal(dup.status, 409);
  });

  it('3. admin creates technicians; customer cannot create users (403)', async () => {
    const forbid = await request(app).post('/api/auth/users').set(bearer(cust1Token)).send({
      name: 'Nope', email: 'nope@test.local', password: 'password123', role: 'technician',
    });
    assert.equal(forbid.status, 403);

    const t1 = await request(app).post('/api/auth/users').set(bearer(adminToken)).send({
      name: 'Tech One', email: 'tech1@test.local', password: 'tech1234', role: 'technician', specialization: 'Screens',
    });
    assert.equal(t1.status, 201);
    tech1Id = t1.body.data.user.id;

    const t2 = await request(app).post('/api/auth/users').set(bearer(adminToken)).send({
      name: 'Tech Two', email: 'tech2@test.local', password: 'tech1234', role: 'technician',
    });
    assert.equal(t2.status, 201);
    tech2Id = t2.body.data.user.id;

    tech1Token = (await request(app).post('/api/auth/login').send({ email: 'tech1@test.local', password: 'tech1234' })).body.data.token;
    tech2Token = (await request(app).post('/api/auth/login').send({ email: 'tech2@test.local', password: 'tech1234' })).body.data.token;
  });

  it('4. login rejects invalid credentials (401) and forgot/reset password works', async () => {
    const bad = await request(app).post('/api/auth/login').send({ email: 'alice@test.local', password: 'wrong' });
    assert.equal(bad.status, 401);

    const forgot = await request(app).post('/api/auth/forgot-password').send({ email: 'alice@test.local' });
    assert.equal(forgot.status, 200);
    assert.ok(forgot.body.data.resetToken);

    const reset = await request(app).post('/api/auth/reset-password').send({
      token: forgot.body.data.resetToken, newPassword: 'newpassword123',
    });
    assert.equal(reset.status, 200);

    const loginNew = await request(app).post('/api/auth/login').send({ email: 'alice@test.local', password: 'newpassword123' });
    assert.equal(loginNew.status, 200);
    cust1Token = loginNew.body.data.token;
  });

  it('5. user directory RBAC: customer 403, tech sees self, admin sees all', async () => {
    assert.equal((await request(app).get('/api/auth/users').set(bearer(cust1Token))).status, 403);
    const asTech = await request(app).get('/api/auth/users').set(bearer(tech1Token));
    assert.equal(asTech.status, 200);
    assert.equal(asTech.body.data.users.length, 1);
    const asAdmin = await request(app).get('/api/auth/users').set(bearer(adminToken));
    assert.ok(asAdmin.body.data.users.length >= 5);
  });

  it('6. IMEI validation: rejects invalid (400) and duplicate (409)', async () => {
    const bad = await request(app).post('/api/devices').set(bearer(cust1Token)).send({
      brand: 'Samsung', model: 'S24', imei: '12345', problem: 'Screen cracked',
    });
    assert.equal(bad.status, 400);

    const good = await request(app).post('/api/devices').set(bearer(cust1Token)).send({
      brand: 'Samsung', model: 'S24', imei: '356789123456789', color: 'Black', problem: 'Screen cracked',
    });
    assert.equal(good.status, 201);
    custDeviceId = good.body.data.device._id;

    const dup = await request(app).post('/api/devices').set(bearer(cust2Token)).send({
      brand: 'Samsung', model: 'S24', imei: '356789123456789', problem: 'Battery issue',
    });
    assert.equal(dup.status, 409);
  });

  it('7. customer isolation: cannot view another customer device (403)', async () => {
    const other = await request(app).get(`/api/devices/${custDeviceId}`).set(bearer(cust2Token));
    assert.equal(other.status, 403);
    const list = await request(app).get('/api/devices').set(bearer(cust2Token));
    assert.equal(list.body.data.devices.length, 0);
  });

  it('8. customer books repair -> generates ticket, notification & blocks device deletion', async () => {
    const booking = await request(app).post('/api/tickets').set(bearer(cust1Token)).send({
      device: custDeviceId,
      problemCategory: 'Screen',
      repairDescription: 'OLED panel cracked after drop',
      serviceType: 'In-Store',
    });
    assert.equal(booking.status, 201);
    assert.equal(booking.body.data.ticket.status, 'Received');
    assert.equal(booking.body.data.ticket.assignedTechnician, null);
    custTicketId = booking.body.data.ticket._id;

    // Customer got booking notification
    const notifs = await request(app).get('/api/notifications').set(bearer(cust1Token));
    assert.equal(notifs.status, 200);
    assert.ok(notifs.body.data.notifications.length >= 1);

    // Cannot delete device with active repair ticket
    const delBlocked = await request(app).delete(`/api/devices/${custDeviceId}`).set(bearer(cust1Token));
    assert.equal(delBlocked.status, 409);

    // Customer cannot access another customer's ticket
    assert.equal((await request(app).get(`/api/tickets/${custTicketId}`).set(bearer(cust2Token))).status, 403);

    // Customer cannot update repair status
    assert.equal((await request(app).patch(`/api/tickets/${custTicketId}/status`).set(bearer(cust1Token)).send({ status: 'Diagnosing' })).status, 403);
  });

  it('9. admin assigns ticket, posts internal note (hidden from customer)', async () => {
    const assign = await request(app).put(`/api/tickets/${custTicketId}`).set(bearer(adminToken)).send({
      assignedTechnician: tech1Id,
      priority: 'High',
      estimatedCost: 6500,
    });
    assert.equal(assign.status, 200);

    await request(app).post(`/api/tickets/${custTicketId}/notes`).set(bearer(adminToken)).send({
      text: 'Internal margin note', visibility: 'internal',
    });
    const custView = await request(app).get(`/api/tickets/${custTicketId}`).set(bearer(cust1Token));
    assert.equal(custView.status, 200);
    assert.equal(custView.body.data.ticket.internalNotes, undefined);
  });

  it('10. technician workflow: single-stage forward only, no Delivered, no cross-tech access', async () => {
    // Another tech cannot view or update tech1's ticket
    assert.equal((await request(app).get(`/api/tickets/${custTicketId}`).set(bearer(tech2Token))).status, 403);
    assert.equal((await request(app).patch(`/api/tickets/${custTicketId}/status`).set(bearer(tech2Token)).send({ status: 'Diagnosing' })).status, 403);

    // Tech1 cannot skip stages (Received -> Completed)
    const skip = await request(app).patch(`/api/tickets/${custTicketId}/status`).set(bearer(tech1Token)).send({ status: 'Completed' });
    assert.equal(skip.status, 400);

    // Tech1 steps Received -> Diagnosing -> Repairing -> Completed
    assert.equal((await request(app).patch(`/api/tickets/${custTicketId}/status`).set(bearer(tech1Token)).send({ status: 'Diagnosing' })).status, 200);
    assert.equal((await request(app).patch(`/api/tickets/${custTicketId}/status`).set(bearer(tech1Token)).send({ status: 'Repairing' })).status, 200);
    assert.equal((await request(app).patch(`/api/tickets/${custTicketId}/status`).set(bearer(tech1Token)).send({ status: 'Completed' })).status, 200);

    // Tech1 cannot move backward
    assert.equal((await request(app).patch(`/api/tickets/${custTicketId}/status`).set(bearer(tech1Token)).send({ status: 'Repairing' })).status, 400);

    // Tech1 cannot mark Delivered
    assert.equal((await request(app).patch(`/api/tickets/${custTicketId}/status`).set(bearer(tech1Token)).send({ status: 'Delivered' })).status, 403);
  });

  it('11. inventory & parts used deduct stock cleanly', async () => {
    const part = await request(app).post('/api/inventory').set(bearer(adminToken)).send({
      name: 'S24 OLED Display', partNumber: 'SCR-S24-001', category: 'Screen', quantity: 5, purchasePrice: 4000, sellingPrice: 6000,
    });
    assert.equal(part.status, 201);
    partId = part.body.data.part._id;

    const addPart = await request(app).post(`/api/tickets/${custTicketId}/parts`).set(bearer(tech1Token)).send({
      partId, quantity: 1,
    });
    assert.equal(addPart.status, 201);

    const invList = await request(app).get('/api/inventory').set(bearer(adminToken));
    const updatedPart = invList.body.data.parts.find((p) => p._id === partId);
    assert.equal(updatedPart.quantity, 4);

    // Customer cannot access inventory
    assert.equal((await request(app).get('/api/inventory').set(bearer(cust1Token))).status, 403);
  });

  it('12. admin delivers ticket -> locks edits, allows payment settlement & invoice', async () => {
    const deliv = await request(app).patch(`/api/tickets/${custTicketId}/status`).set(bearer(adminToken)).send({ status: 'Delivered' });
    assert.equal(deliv.status, 200);

    // Editing repair description after Delivered is rejected
    const locked = await request(app).put(`/api/tickets/${custTicketId}`).set(bearer(adminToken)).send({ repairDescription: 'Tampered' });
    assert.equal(locked.status, 400);

    // Admin can still settle payment
    const pay = await request(app).put(`/api/tickets/${custTicketId}`).set(bearer(adminToken)).send({
      finalCost: 6500, paymentStatus: 'Paid', paymentMethod: 'UPI',
    });
    assert.equal(pay.status, 200);

    // Customer downloads invoice
    const invoice = await request(app).get(`/api/tickets/${custTicketId}/invoice`).set(bearer(cust1Token));
    assert.equal(invoice.status, 200);
    assert.equal(invoice.body.data.invoice.finalCost, 6500);
    assert.equal(invoice.body.data.invoice.paymentStatus, 'Paid');
  });

  it('13. exports CSV (admin allowed, customer 403) and serves landing UI', async () => {
    assert.equal((await request(app).get('/api/tickets/export').set(bearer(cust1Token))).status, 403);
    const csv = await request(app).get('/api/tickets/export').set(bearer(adminToken));
    assert.equal(csv.status, 200);
    assert.match(csv.headers['content-type'], /text\/csv/);

    const home = await request(app).get('/');
    assert.equal(home.status, 200);
    assert.match(home.text, /FixAtDoor Mobile Services/);

    const health = await request(app).get('/api/health');
    assert.equal(health.status, 200);
    assert.ok(health.body.data.endpoints.includes('/api/inventory'));
  });
});
