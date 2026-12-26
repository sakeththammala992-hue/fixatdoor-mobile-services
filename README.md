# Mobile Repair Shop Management System

A complete backend REST API built with **Node.js + Express.js + MongoDB (Mongoose)** for managing mobile devices, repair tickets, technicians, and repair progress — developed as a four-member academic group project.

---

## 1. Project Overview & Objectives

The system lets a repair shop:

- Register/login users with secure, bcrypt-hashed passwords and JWT sessions
- Register mobile devices (customer, brand, model, IMEI, problem)
- Create repair tickets and assign them to technicians
- Track repair progress through a fixed status pipeline
- Enforce three business rules on the **server** (never only in a frontend):

| # | Rule | Enforcement |
|---|------|-------------|
| 1 | **ACCESS RULE** — a technician can view/access only tickets assigned to them | List queries are filtered server-side; every single-ticket action (GET/PUT/PATCH status) checks ownership before responding. Admins see all tickets. |
| 2 | **DATA RULE** — every IMEI is exactly 15 digits, numeric only, and unique | Regex validation in the Device model + controller, plus a MongoDB `unique` index. Duplicate → `409`, malformed → `400`. |
| 3 | **LIMIT RULE** — ticket status moves **forward only** | `Received → Diagnosing → Repairing → Completed → Delivered`. Any backward move (incl. Completed→Repairing, or anything after Delivered) → `400`. |

Status moves may stay the same (no-op, `200`) or skip forward (e.g. Diagnosing→Completed); only backward moves are rejected.

## 2. Technology Stack

| Layer | Technology |
|-------|-----------|
| Runtime / framework | Node.js, Express.js 4 |
| Database / ODM | MongoDB, Mongoose 8 |
| Authentication | JWT (`jsonwebtoken`), bcrypt password hashing |
| Config | `dotenv` (`.env`, see `.env.example`) |
| Misc | `cors` |
| Dev / test | `nodemon`, `supertest`, `mongodb-memory-server` (in-memory Mongo for `npm test` — no local MongoDB needed to run tests) |
| API testing | Postman collection in `postman/` |

## 3. Project Folder Structure

```
mobile-repair-shop/
├── config/
│   └── db.js                  # Member 1 — MongoDB connection
├── controllers/
│   ├── authController.js      # Member 1 — register / login / me
│   ├── deviceController.js    # Member 3 — Device CRUD (+ Member 4 IMEI checks)
│   └── ticketController.js    # Member 3 — Ticket CRUD + LIMIT RULE (+ Member 2 ACCESS RULE)
├── middleware/
│   ├── authMiddleware.js      # Member 2 — JWT protect, role guard, ticket-access check
│   └── errorMiddleware.js     # Member 4 — centralized errors + asyncHandler
├── models/
│   ├── User.js                # Member 1 — users, bcrypt hashing
│   ├── Device.js              # Member 3 — devices (+ Member 4 IMEI validation)
│   └── Ticket.js              # Member 3 — tickets, refs to Device & User
├── routes/
│   ├── authRoutes.js          # Member 1
│   ├── deviceRoutes.js        # Member 3 (+ Member 2 admin-only DELETE)
│   └── ticketRoutes.js        # Member 3 (+ Member 2 ACCESS/role rules)
├── utils/
│   └── statusTransitions.js   # Member 3 — LIMIT RULE status order/logic
├── public/                    # Frontend (served by Express at '/')
│   ├── index.html             # Page markup only: login/register screen + dashboard sections
│   ├── css/
│   │   └── style.css          # All styling: layout, cards, tables, status badges, toast
│   └── js/
│       ├── api.js             # Shared state + api() client (attaches JWT), helpers, toast messages
│       └── app.js             # UI behaviour: auth, demo logins, stats, device/ticket forms & tables, status updates
├── scripts/
│   └── seed.js                # optional demo data (npm run seed)
├── test/
│   └── api.test.js            # Member 4 — automated tests (npm test)
├── postman/
│   └── Mobile-Repair-Shop.postman_collection.json   # Member 4
├── .env.example               # Member 1
├── .gitignore                 # Member 1 (.env excluded)
├── server.js                  # Member 1 — Express bootstrap (exports app for tests)
├── package.json
└── README.md                  # Member 4
```

Each source file also carries a header comment naming its owner.

## 4. Database Design (MongoDB)

Three collections with Mongoose references:

```
User ──createdBy──▶ Device ──device──▶ Ticket ◀──assignedTechnician── User (technician)
                                   └────createdBy───────────────────── User
```

- **users**: `name`, `email` (unique), `password` (bcrypt hash, `select: false`), `role` (`admin` | `technician`, stored lowercase), timestamps.
- **devices**: `customerName`, `phoneNumber`, `brand`, `model`, `imei` (unique, exactly 15 digits), `problem`, `createdBy` → User, timestamps.
- **tickets**: `ticketNumber` (unique, e.g. `TKT-…`), `device` → Device, `assignedTechnician` → User, `customerName`/`phoneNumber` (snapshot from the device at creation), `repairDescription`, `status` (enum, default `Received`), `createdBy` → User, timestamps.
- Indexes: unique `email`, `imei`, `ticketNumber`; compound `{assignedTechnician, status}` on tickets; `device`, `status`, `brand`, `customerName` lookups.

Ticket responses populate `device` and `assignedTechnician (name, email, role)` so the customer/technician details travel with every ticket.

## 5. How Each Business Rule Is Enforced

### ACCESS RULE — `middleware/authMiddleware.js` + `controllers/ticketController.js`
- `protect` verifies the Bearer JWT and loads `req.user`.
- `GET /api/tickets`: technicians get a forced filter `assignedTechnician = req.user._id` — URL/query tricks cannot widen it. Admins may optionally filter with `?assignedTechnician=`.
- `GET/PUT/PATCH /api/tickets/:id`: `isTicketAccessible(user, ticket)` must pass (admin, or owner technician), else `403`.
- A technician creating a ticket may only assign it to themselves; reassigning to someone else → `403`.

### DATA RULE — `models/Device.js` + `controllers/deviceController.js`
- IMEI must match `^\d{15}$` (checked in the controller for a clear `400` message *and* in the schema validator).
- `unique: true` on `imei` prevents duplicates at the database level; duplicates (including the Mongo `11000` race) return `409` with an IMEI-specific message.
- Send IMEI as a **string** (a JSON number is also accepted and coerced, but a string preserves leading zeros).

### LIMIT RULE — `utils/statusTransitions.js` + `controllers/ticketController.js`
- Canonical order: `Received(0) → Diagnosing(1) → Repairing(2) → Completed(3) → Delivered(4)`.
- `PATCH /api/tickets/:id/status` validates with `validateTransition()`: same status = no-op `200`; later status = allowed; earlier status = `400` *"Ticket status cannot move backwards…"*. `Delivered` is terminal.
- Status cannot be changed through `PUT /api/tickets/:id` (returns `400` directing callers to the PATCH endpoint), so the rule cannot be bypassed.

## 6. Installation & Execution

**Prerequisites:** Node.js ≥ 18 and a MongoDB connection string (local MongoDB on `mongodb://127.0.0.1:27017`, or a free MongoDB Atlas cluster).

```bash
cd mobile-repair-shop
npm install
cp .env.example .env     # Windows PowerShell: Copy-Item .env.example .env
# edit .env: set MONGODB_URI, JWT_SECRET, PORT, JWT_EXPIRE
npm run seed             # optional: demo admin + 2 technicians + device + ticket
npm run dev              # development (nodemon)  — or: npm start
# Open http://localhost:5000/ for the web UI (public/index.html).
# JSON health check: GET /api/health
```

**Automated tests** (spin up an in-memory MongoDB; no local MongoDB needed):

```bash
npm test
```

Expected result: **21 passed, 0 failed** — covering registration, duplicate email, login, wrong password, unauthenticated access, all three business rules, device/ticket CRUD + delete permissions, the users-dropdown endpoint, and serving the web UI. These mirror the 15 Postman cases in §8.

**Demo accounts** (from `npm run seed`, or register your own):

| Email | Password | Role |
|-------|----------|------|
| `admin@shop.local` | `admin123` | admin |
| `tech1@shop.local` | `tech1234` | technician |
| `tech2@shop.local` | `tech1234` | technician |

> Academic note: registration accepts a `role` field so an admin can be bootstrapped for demonstration. In production, restrict admin creation (e.g. first-user-only or admin-invite).

## 6.1 Frontend (Web UI) — What Each Part Does

The frontend is a single web page (`public/`) served by Express at **http://localhost:5000/**. It is a thin presentation layer: every action calls the REST API below, and all three business rules remain enforced by the server (the UI merely reflects them and shows the server's error messages as toasts).

| Screen / section | What the user does | API it calls |
|---|---|---|
| **Login / Register tabs** (`index.html` + `app.js`) | Log in with email/password, register a new account (choose Admin/Technician), or one-click demo login (Admin / Technician 1 / Technician 2 buttons) | `POST /api/auth/login`, `POST /api/auth/register` |
| **Header bar** | Shows the logged-in user's name + role pill; Logout clears the saved token | `GET /api/auth/me` (session restore on refresh) |
| **Dashboard stats** | Cards: total devices, tickets (all for admin / own for technician), in-progress count, completed/delivered count | Computed from the device & ticket lists |
| **Register a Device form** | Customer, phone, brand, model, IMEI (live 0/15 digit counter), problem → adds a row to the Devices table. Invalid/duplicate IMEI shows the server's `400`/`409` message | `POST /api/devices` (**DATA RULE**) |
| **Devices table** | Lists all devices; admins also get a Delete button (server returns `409` while tickets reference the device) | `GET /api/devices`, `DELETE /api/devices/:id` |
| **Create Repair Ticket form** | Pick a device + technician (admin: any technician; technician: forced to self) + repair description → ticket appears at status *Received* | `POST /api/tickets`, `GET /api/auth/users` (dropdown) |
| **Repair Tickets table** | Shows ticket number, customer/device, technician, repair description and a coloured status badge. The status dropdown only offers the current status and **later** statuses; pressing Update calls the PATCH endpoint (a backward move attempted any other way is rejected by the server with a toast). Admins also get Delete | `GET /api/tickets` (**ACCESS RULE**: technicians receive only their own), `PATCH /api/tickets/:id/status` (**LIMIT RULE**), `DELETE /api/tickets/:id` |

**File responsibilities (for viva explanation):**

- `public/index.html` — markup only: auth card (login/register forms + demo buttons) and the dashboard sections above.
- `public/css/style.css` — all styling (layout, cards, tables, per-status badge colours, toast).
- `public/js/api.js` — loaded first: holds the JWT/current-user state, the `api()` fetch helper (adds the `Authorization: Bearer …` header), HTML-escaping/date helpers, and the toast used for server success/error messages.
- `public/js/app.js` — loaded second: login/register/logout handling, demo logins, stats, device & ticket rendering, both forms, forward-only status dropdown, admin delete buttons, and session restore on page refresh. The token is kept in `localStorage` so a refresh stays logged in.

## 7. API Documentation

All responses are JSON: `{ success: true, data: … }` on success, `{ success: false, message, errors? }` on error.
Protected routes require header `Authorization: Bearer <token>`.

| Method & path | Auth | Description |
|---|---|---|
| `POST /api/auth/register` | public | Register `{name, email, password, role?}` → `201` + token |
| `POST /api/auth/login` | public | Login `{email, password}` → `200` + token |
| `GET /api/auth/me` | any user | Current user profile |
| `GET /api/auth/users` | any user | Admin: all users · Technician: only self (fills the assign-technician dropdown) |
| `GET /api/health` | public | JSON health check |
| `POST /api/devices` | any user | Register device (IMEI rules apply) → `201` |
| `GET /api/devices?page&limit&search&brand` | any user | List devices (paginated) |
| `GET /api/devices/:id` | any user | One device |
| `PUT /api/devices/:id` | creator or admin | Update device fields |
| `DELETE /api/devices/:id` | **admin** | Delete device; `409` while tickets reference it |
| `POST /api/tickets` | admin (any technician) / technician (self only) | Create ticket `{device, assignedTechnician, repairDescription, priority?, estimatedCost?, expectedDate?}` → `201`, status `Received` |
| `GET /api/tickets?status&priority&overdue&assignedTechnician&page&limit` | any user | List tickets — technicians see **only their own** |
| `GET /api/tickets/:id` | admin or assigned technician | One ticket (else `403`) |
| `PUT /api/tickets/:id` | admin or assigned technician | Update description/device/assignee (status via PUT → `400`) |
| `PATCH /api/tickets/:id/status` | admin or assigned technician | `{status}` — forward only, else `400` |
| `GET /api/tickets/stats` | any user | Counts by status/priority + total estimated cost, overdue count, per-technician workload (technician: own tickets only) |
| `GET /api/tickets/export` | any user | CSV download of tickets (technician: own tickets only) |
| `DELETE /api/tickets/:id` | **admin** | Delete ticket → `200` |

Sample — register:

```http
POST /api/auth/register
{ "name": "Tech One", "email": "tech1@shop.local", "password": "tech1234", "role": "technician" }
→ 201 { "success": true, "data": { "user": { "id": "…", "name": "Tech One", "email": "tech1@shop.local", "role": "technician", "createdAt": "…" }, "token": "eyJ…" } }
```

Sample — create ticket (as admin):

```http
POST /api/tickets        Authorization: Bearer <admin-token>
{ "device": "<deviceId>", "assignedTechnician": "<tech1Id>", "repairDescription": "Replace cracked screen" }
→ 201 { "success": true, "data": { "ticket": { "_id": "…", "ticketNumber": "TKT-…", "status": "Received",
      "device": { "customerName": "Asha Verma", "imei": "356789123456789", … },
      "assignedTechnician": { "name": "Tech One", "role": "technician" }, … } } }
```

Sample — backward status attempt:

```http
PATCH /api/tickets/<id>/status   { "status": "Received" }   (ticket currently Diagnosing)
→ 400 { "success": false, "message": "Ticket status cannot move backwards from \"Diagnosing\" to \"Received\". Statuses move forward only: Received -> Diagnosing -> Repairing -> Completed -> Delivered" }
```

**HTTP status codes used:** `200` OK · `201` created · `400` invalid input / business-rule violation · `401` missing/invalid/expired token or bad credentials · `403` authenticated but not permitted · `404` not found · `409` duplicate IMEI/email or conflicting delete · `500` internal error.

## 8. Postman Testing — Test Cases & Results

Collection: **`postman/Mobile-Repair-Shop.postman_collection.json`** (import into Postman; run requests top-to-bottom — tokens/IDs are auto-saved into collection variables). The same cases are automated in `test/api.test.js` (`npm test` → 21/21 passing).

| # | Test case | Expected | Actual |
|---|-----------|----------|--------|
| TC-01 | Successful registration | `201`, user + token, no password in response | ✅ Pass (201) |
| TC-02 | Duplicate email registration | `409` | ✅ Pass (409) |
| TC-03 | Successful login | `200` + token | ✅ Pass (200) |
| TC-04 | Invalid password | `401` | ✅ Pass (401) |
| TC-05 | API access without/with bad token | `401` | ✅ Pass (401) |
| TC-06 | Technician lists tickets | Only own assigned tickets | ✅ Pass |
| TC-07 | Technician fetches another's ticket by id (and PATCH status) | `403` | ✅ Pass (403) |
| TC-08 | Valid 15-digit IMEI device | `201` | ✅ Pass (201) |
| TC-09 | Invalid IMEI (short / 16-digit / letters) | `400` | ✅ Pass (400) |
| TC-10 | Duplicate IMEI | `409` | ✅ Pass (409) |
| TC-11 | Ticket creation | `201`, status `Received`, readable ticketNumber | ✅ Pass (201) |
| TC-12 | Forward status update (Received→Diagnosing→Completed) | `200` each | ✅ Pass (200) |
| TC-13 | Backward status update (Diagnosing→Received) | `400` | ✅ Pass (400) |
| TC-14 | Completed→Repairing; any move after Delivered | `400` | ✅ Pass (400) |
| TC-15 | Device & ticket CRUD; technician delete → `403`, admin delete → `200`; device delete with tickets → `409` | As expected | ✅ Pass |

## 9. Security

- Passwords hashed with **bcrypt** (10 rounds) in a Mongoose pre-save hook; `password` is `select: false` and never serialized in responses.
- JWTs signed with `JWT_SECRET` from `.env`; verified by `protect` middleware on every protected route; expired/invalid tokens → `401`.
- Role-based authorization (`authorizeRoles`) + server-side ticket ownership checks (`403`).
- Secrets only in `.env` (git-ignored); `.env.example` documents the required keys.
- Input validation at controller *and* schema level; duplicate-key/validation/JWT errors normalized centrally by `errorMiddleware` (no stack traces or internals leaked to clients).

## 10. Team Contributions

| Member | Role | Deliverables |
|--------|------|--------------|
| **BILWANATH** (252U1R7095) | Backend Setup & Authentication | `server.js`, `config/db.js`, `models/User.js`, `controllers/authController.js`, `routes/authRoutes.js`, `.env.example` (+ `.gitignore`) |
| **BHANU PRAKASH** (252U1R7057) | Authentication Middleware & Access Control | `middleware/authMiddleware.js` (`protect`, `authorizeRoles`, ACCESS RULE `isTicketAccessible`); access-control wiring in ticket routes/controllers; admin-only deletes |
| **SAKETH** (252U1R7090) | Main Records CRUD & LIMIT RULE | `models/Device.js`, `models/Ticket.js`, `controllers/deviceController.js`, `controllers/ticketController.js`, `routes/deviceRoutes.js`, `routes/ticketRoutes.js`, `utils/statusTransitions.js` |
| **SUKUMAR** (252U1R7059) | Validation, Error Handling, Testing & Documentation | `middleware/errorMiddleware.js`; IMEI/required-field validation in models & controllers; `postman/Mobile-Repair-Shop.postman_collection.json`; automated tests `test/api.test.js`; `README.md` (§8 test record) |

> **Frontend note:** the web UI in `public/` (§6.1) is an additional presentation layer built over the same APIs (the original spec was backend-only). For the viva, any member can explain it as: `index.html` = screens, `css/style.css` = look, `js/api.js` = talking to the server, `js/app.js` = behaviour — with all business rules enforced by the backend, not the browser.

## 11. Quick Demo Script (2 minutes)

1. `npm install && npm run seed && npm run dev`
2. In Postman, import the collection and run groups *1 → 2 → 3* in order (or run the collection).
3. Show TC-07 (`403`), TC-13/TC-14 (`400` backward moves), and TC-09/TC-10 (`400`/`409` IMEI) to demonstrate all three business rules.
4. `npm test` — all 19 automated tests green.
