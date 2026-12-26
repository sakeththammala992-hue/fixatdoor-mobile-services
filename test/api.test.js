// Automated API tests (Member 4 — SUKUMAR: Postman cases, automated).
// Run with: npm test
// Uses an in-memory MongoDB (mongodb-memory-server) — no local MongoDB needed.
// Covers all 15 required test cases plus device/ticket CRUD and delete rules.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-api-tests';
process.env.JWT_EXPIRE = '1h';

const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod;
let app;
let adminToken; let tech1Token; let tech2Token;
let tech1Id; let tech2Id;
let deviceId; let ticketId; let ticket2Id; let priorityTicketNumber; let histTicketId; let histTicketNumber; let overdueTicketNumber;

const VALID_IMEI = '356789123456789';
const SECOND_IMEI = '490154203237518';

const register = (body) => request(app).post('/api/auth/register').send(body);
const bearer = (token) => ({ Authorization: `Bearer ${token}` });

describe('Mobile Repair Shop API', () => {
  before(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    app = require('../server');
  });

  after(async () => {
    await mongoose.disconnect();
    await mongod.stop();
  });

  it('1. registers a user successfully (201, no password exposed)', async () => {
    const res = await register({ name: 'Shop Admin', email: 'admin@test.local', password: 'admin123', role: 'admin' });
    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.user.role, 'admin');
    assert.ok(res.body.data.token);
    assert.equal(res.body.data.user.password, undefined);
    adminToken = res.body.data.token;
  });

  it('2. rejects duplicate email registration (409)', async () => {
    const res = await register({ name: 'Admin Again', email: 'admin@test.local', password: 'admin123', role: 'admin' });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /already exists/i);
  });

  it('registers two technicians (role defaults, case-insensitive role)', async () => {
    const t1 = await register({ name: 'Tech One', email: 'tech1@test.local', password: 'tech1234', role: 'Technician' });
    const t2 = await register({ name: 'Tech Two', email: 'tech2@test.local', password: 'tech1234' });
    assert.equal(t1.status, 201);
    assert.equal(t1.body.data.user.role, 'technician');
    assert.equal(t2.status, 201);
    tech1Id = t1.body.data.user.id;
    tech2Id = t2.body.data.user.id;
    tech1Token = t1.body.data.token;
    tech2Token = t2.body.data.token;
  });

  it('3. logs in successfully (200 + token)', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'tech1@test.local', password: 'tech1234' });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.token);
    assert.equal(res.body.data.user.password, undefined);
  });

  it('4. rejects invalid password (401)', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'tech1@test.local', password: 'wrong-pass' });
    assert.equal(res.status, 401);
    assert.match(res.body.message, /Invalid email or password/);
  });

  it('GET /api/auth/users: admin sees all users, technician only self, no passwords', async () => {
    const asAdmin = await request(app).get('/api/auth/users').set(bearer(adminToken));
    assert.equal(asAdmin.status, 200);
    assert.ok(asAdmin.body.data.users.length >= 3);
    assert.ok(asAdmin.body.data.users.every((u) => u.password === undefined));

    const asTech = await request(app).get('/api/auth/users').set(bearer(tech1Token));
    assert.equal(asTech.status, 200);
    assert.equal(asTech.body.data.users.length, 1);
    assert.equal(String(asTech.body.data.users[0].id), String(tech1Id));

    const noToken = await request(app).get('/api/auth/users');
    assert.equal(noToken.status, 401);
  });

  it('frontend: GET / serves the web UI and /api/health returns JSON', async () => {
    const home = await request(app).get('/');
    assert.equal(home.status, 200);
    assert.match(home.text, /Mobile Repair Shop/);

    const health = await request(app).get('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.success, true);
  });

  it('5. rejects unauthorized API access without a token (401)', async () => {
    const res = await request(app).get('/api/tickets');
    assert.equal(res.status, 401);
    const bad = await request(app).get('/api/tickets').set('Authorization', 'Bearer not-a-real-token');
    assert.equal(bad.status, 401);
  });

  it('8. accepts a valid 15-digit IMEI (201 device creation)', async () => {
    const res = await request(app).post('/api/devices').set(bearer(adminToken)).send({
      customerName: 'Asha Verma', phoneNumber: '9876543210', brand: 'Samsung',
      model: 'Galaxy M34', imei: VALID_IMEI, problem: 'Cracked screen',
    });
    assert.equal(res.status, 201);
    deviceId = res.body.data.device._id;
    assert.equal(res.body.data.device.imei, VALID_IMEI);
  });

  it('9. rejects invalid IMEI length / non-numeric IMEI (400)', async () => {
    for (const imei of ['12345', '3567891234567890', '35678912345678A']) {
      const res = await request(app).post('/api/devices').set(bearer(adminToken)).send({
        customerName: 'Bad Imei', phoneNumber: '9000000000', brand: 'Nokia',
        model: 'X', imei, problem: 'No power',
      });
      assert.equal(res.status, 400, `IMEI ${imei} should be 400, got ${res.status}`);
    }
  });

  it('10. rejects duplicate IMEI (409)', async () => {
    const res = await request(app).post('/api/devices').set(bearer(adminToken)).send({
      customerName: 'Duplicate', phoneNumber: '9000000001', brand: 'Samsung',
      model: 'Galaxy M34', imei: VALID_IMEI, problem: 'Battery issue',
    });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /IMEI/);
  });

  it('15a. device CRUD: list, get, update', async () => {
    const list = await request(app).get('/api/devices').set(bearer(tech1Token));
    assert.equal(list.status, 200);
    assert.ok(list.body.data.devices.length >= 1);

    const one = await request(app).get(`/api/devices/${deviceId}`).set(bearer(tech1Token));
    assert.equal(one.status, 200);

    const upd = await request(app).put(`/api/devices/${deviceId}`).set(bearer(adminToken))
      .send({ problem: 'Cracked screen and battery swelling' });
    assert.equal(upd.status, 200);
    assert.match(upd.body.data.device.problem, /battery/);
  });

  it('11. creates tickets assigned to each technician (201, starts at Received)', async () => {
    const t1 = await request(app).post('/api/tickets').set(bearer(adminToken)).send({
      device: deviceId, assignedTechnician: tech1Id, repairDescription: 'Replace cracked screen',
    });
    assert.equal(t1.status, 201);
    assert.equal(t1.body.data.ticket.status, 'Received');
    assert.ok(t1.body.data.ticket.ticketNumber);
    ticketId = t1.body.data.ticket._id;

    // Second device + ticket for tech2 (needs a different IMEI)
    const d2 = await request(app).post('/api/devices').set(bearer(adminToken)).send({
      customerName: 'Ravi Kumar', phoneNumber: '9123456780', brand: 'Xiaomi',
      model: 'Redmi Note 13', imei: SECOND_IMEI, problem: 'Phone not charging',
    });
    assert.equal(d2.status, 201);
    const t2 = await request(app).post('/api/tickets').set(bearer(adminToken)).send({
      device: d2.body.data.device._id, assignedTechnician: tech2Id, repairDescription: 'Check charging port',
    });
    assert.equal(t2.status, 201);
    ticket2Id = t2.body.data.ticket._id;
  });

  it('6. technician sees only own assigned tickets (ACCESS RULE, list)', async () => {
    const list = await request(app).get('/api/tickets').set(bearer(tech1Token));
    assert.equal(list.status, 200);
    assert.ok(list.body.data.tickets.length >= 1);
    assert.ok(list.body.data.tickets.every((t) => String(t.assignedTechnician._id) === String(tech1Id)));
    assert.ok(!list.body.data.tickets.some((t) => t._id === ticket2Id));

    const adminList = await request(app).get('/api/tickets').set(bearer(adminToken));
    assert.ok(adminList.body.data.tickets.length >= 2);
  });

  it("7. technician cannot access another technician's ticket by id (403)", async () => {
    const res = await request(app).get(`/api/tickets/${ticket2Id}`).set(bearer(tech1Token));
    assert.equal(res.status, 403);
    const patch = await request(app).patch(`/api/tickets/${ticket2Id}/status`).set(bearer(tech1Token))
      .send({ status: 'Diagnosing' });
    assert.equal(patch.status, 403);
  });

  it('12. forward status update succeeds (Received -> Diagnosing -> Completed)', async () => {
    const s1 = await request(app).patch(`/api/tickets/${ticketId}/status`).set(bearer(tech1Token))
      .send({ status: 'Diagnosing' });
    assert.equal(s1.status, 200);
    assert.equal(s1.body.data.ticket.status, 'Diagnosing');

    const s2 = await request(app).patch(`/api/tickets/${ticketId}/status`).set(bearer(tech1Token))
      .send({ status: 'Completed' }); // skipping forward is allowed
    assert.equal(s2.status, 200);
    assert.equal(s2.body.data.newStatus, 'Completed');
  });

  it('13. backward status update is rejected (400)', async () => {
    const res = await request(app).patch(`/api/tickets/${ticketId}/status`).set(bearer(tech1Token))
      .send({ status: 'Received' });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /cannot move backwards/i);
  });

  it('14. completed ticket cannot return to Repairing (400); Delivered is terminal', async () => {
    const back = await request(app).patch(`/api/tickets/${ticketId}/status`).set(bearer(tech1Token))
      .send({ status: 'Repairing' });
    assert.equal(back.status, 400);

    const delivered = await request(app).patch(`/api/tickets/${ticketId}/status`).set(bearer(tech1Token))
      .send({ status: 'Delivered' });
    assert.equal(delivered.status, 200);

    const afterDelivered = await request(app).patch(`/api/tickets/${ticketId}/status`).set(bearer(tech1Token))
      .send({ status: 'Diagnosing' });
    assert.equal(afterDelivered.status, 400);
  });

  it('15b. ticket PUT update works; status via PUT is rejected (400)', async () => {
    const viaPut = await request(app).put(`/api/tickets/${ticket2Id}`).set(bearer(tech2Token))
      .send({ status: 'Repairing' });
    assert.equal(viaPut.status, 400);

    const upd = await request(app).put(`/api/tickets/${ticket2Id}`).set(bearer(tech2Token))
      .send({ repairDescription: 'Charging port damaged, replacement quoted' });
    assert.equal(upd.status, 200);
    assert.match(upd.body.data.ticket.repairDescription, /replacement quoted/);
  });

  it('15c. only admin can delete tickets; device with tickets cannot be deleted (409)', async () => {
    const techDelete = await request(app).delete(`/api/tickets/${ticketId}`).set(bearer(tech1Token));
    assert.equal(techDelete.status, 403);

    const blockedDevice = await request(app).delete(`/api/devices/${deviceId}`).set(bearer(adminToken));
    assert.equal(blockedDevice.status, 409);

    const del = await request(app).delete(`/api/tickets/${ticketId}`).set(bearer(adminToken));
    assert.equal(del.status, 200);
    const gone = await request(app).get(`/api/tickets/${ticketId}`).set(bearer(adminToken));
    assert.equal(gone.status, 404);
  });

  it('priority + estimated cost: invalid values fail 400, valid ticket saves fields', async () => {
    const dev = await request(app).post('/api/devices').set(bearer(adminToken)).send({
      customerName: 'Cost Customer', phoneNumber: '9812345670', brand: 'Oppo',
      model: 'F27', imei: '352099001761481', problem: 'Speaker crackling',
    });
    assert.equal(dev.status, 201);

    const badPriority = await request(app).post('/api/tickets').set(bearer(adminToken)).send({
      device: dev.body.data.device._id, assignedTechnician: tech1Id, repairDescription: 'Check speaker', priority: 'Super',
    });
    assert.equal(badPriority.status, 400);

    const badCost = await request(app).post('/api/tickets').set(bearer(adminToken)).send({
      device: dev.body.data.device._id, assignedTechnician: tech1Id, repairDescription: 'Check speaker', estimatedCost: -100,
    });
    assert.equal(badCost.status, 400);

    const good = await request(app).post('/api/tickets').set(bearer(adminToken)).send({
      device: dev.body.data.device._id, assignedTechnician: tech1Id, repairDescription: 'Replace speaker', priority: 'High', estimatedCost: 4500,
    });
    assert.equal(good.status, 201);
    assert.equal(good.body.data.ticket.priority, 'High');
    assert.equal(good.body.data.ticket.estimatedCost, 4500);
    priorityTicketNumber = good.body.data.ticket.ticketNumber;
  });

  it('stats endpoint: admin sees all, technician only own (access-scoped)', async () => {
    const unauth = await request(app).get('/api/tickets/stats');
    assert.equal(unauth.status, 401);

    const admin = await request(app).get('/api/tickets/stats').set(bearer(adminToken));
    assert.equal(admin.status, 200);
    assert.equal(admin.body.data.stats.totalTickets, 2);
    assert.equal(admin.body.data.stats.byStatus.Received, 2);

    const tech1 = await request(app).get('/api/tickets/stats').set(bearer(tech1Token));
    assert.equal(tech1.status, 200);
    assert.equal(tech1.body.data.stats.totalTickets, 1);
    assert.equal(tech1.body.data.stats.totalEstimatedCost, 4500);
    assert.equal(tech1.body.data.stats.byPriority.High, 1);

    const tech2 = await request(app).get('/api/tickets/stats').set(bearer(tech2Token));
    assert.equal(tech2.body.data.stats.totalTickets, 1);
  });

  it('CSV export: header present, technician export contains only own tickets', async () => {
    const t2 = await request(app).get('/api/tickets/' + ticket2Id).set(bearer(adminToken));
    assert.equal(t2.status, 200);
    const t2Number = t2.body.data.ticket.ticketNumber;

    const adminCsv = await request(app).get('/api/tickets/export').set(bearer(adminToken));
    assert.equal(adminCsv.status, 200);
    assert.match(adminCsv.headers['content-type'], /text\/csv/);
    assert.ok(adminCsv.text.includes('ticketNumber'));
    assert.ok(adminCsv.text.includes(priorityTicketNumber));
    assert.ok(adminCsv.text.includes(t2Number));

    const tech1Csv = await request(app).get('/api/tickets/export').set(bearer(tech1Token));
    assert.equal(tech1Csv.status, 200);
    assert.ok(tech1Csv.text.includes(priorityTicketNumber));
    assert.ok(!tech1Csv.text.includes(t2Number));
  });

  it('expected date + status history: recorded on create and on forward status change', async () => {
    const badDate = await request(app).post('/api/tickets').set(bearer(adminToken)).send({
      device: deviceId, assignedTechnician: tech2Id, repairDescription: 'History check', expectedDate: 'not-a-date',
    });
    assert.equal(badDate.status, 400);

    const created = await request(app).post('/api/tickets').set(bearer(adminToken)).send({
      device: deviceId, assignedTechnician: tech2Id, repairDescription: 'History check', expectedDate: '2026-12-30',
    });
    assert.equal(created.status, 201);
    assert.ok(created.body.data.ticket.expectedDate.startsWith('2026-12-30'));
    assert.equal(created.body.data.ticket.statusHistory.length, 1);
    assert.equal(created.body.data.ticket.statusHistory[0].status, 'Received');
    histTicketId = created.body.data.ticket._id;
    histTicketNumber = created.body.data.ticket.ticketNumber;

    const fwd = await request(app).patch('/api/tickets/' + histTicketId + '/status').set(bearer(tech2Token)).send({ status: 'Diagnosing' });
    assert.equal(fwd.status, 200);
    const hist = fwd.body.data.ticket.statusHistory;
    assert.equal(hist.length, 2);
    assert.equal(hist[1].status, 'Diagnosing');
    assert.equal(String(hist[1].changedBy._id), String(tech2Id));

    const back = await request(app).patch('/api/tickets/' + histTicketId + '/status').set(bearer(tech2Token)).send({ status: 'Received' });
    assert.equal(back.status, 400);
    const after = await request(app).get('/api/tickets/' + histTicketId).set(bearer(adminToken));
    assert.equal(after.body.data.ticket.statusHistory.length, 2);
  });

  it('overdue filter + stats: past-date undelivered flagged, byTechnician access-scoped', async () => {
    const od = await request(app).post('/api/tickets').set(bearer(adminToken)).send({
      device: deviceId, assignedTechnician: tech1Id, repairDescription: 'Overdue check', expectedDate: '2026-12-01',
    });
    assert.equal(od.status, 201);
    overdueTicketNumber = od.body.data.ticket.ticketNumber;

    const odList = await request(app).get('/api/tickets?overdue=true').set(bearer(adminToken));
    assert.equal(odList.status, 200);
    assert.ok(odList.body.data.tickets.some((t) => t.ticketNumber === overdueTicketNumber));
    assert.ok(!odList.body.data.tickets.some((t) => t.ticketNumber === histTicketNumber));

    const stats = await request(app).get('/api/tickets/stats').set(bearer(adminToken));
    assert.equal(stats.status, 200);
    assert.ok(stats.body.data.stats.overdueCount >= 1);
    const tech1Row = stats.body.data.stats.byTechnician.find((w) => String(w.technicianId) === String(tech1Id));
    assert.ok(tech1Row && tech1Row.assigned >= 2);

    const tech2Stats = await request(app).get('/api/tickets/stats').set(bearer(tech2Token));
    assert.equal(tech2Stats.body.data.stats.byTechnician.length, 1);
    assert.equal(String(tech2Stats.body.data.stats.byTechnician[0].technicianId), String(tech2Id));
  });

  it('returns 404 for unknown routes and 400 for missing fields', async () => {
    const nf = await request(app).get('/api/nope').set(bearer(adminToken));
    assert.equal(nf.status, 404);

    const bad = await request(app).post('/api/devices').set(bearer(adminToken)).send({ customerName: 'Only Name' });
    assert.equal(bad.status, 400);
  });
});
