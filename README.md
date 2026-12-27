# FixAtDoor Mobile Services — Multi-Technician Mobile Repair Service Marketplace

A **multi-technician mobile repair marketplace** built with **Node.js, Express.js, MongoDB (Mongoose), JWT, and bcrypt**.

**Business Model:** *Your Phone. Expert Technicians. Doorstep Repair.*
There is **no central repair shop**. Verified independent technicians travel to the customer, collect the phone (OTP-verified), repair it at their **own registered workspace**, submit transparent estimates for approval, and deliver it back (OTP-verified).

---

## Three Role-Based Portals

1. **Customer Portal** — Browse & filter verified technicians, register devices (unique 15-digit IMEI), 7-step booking with auto-match or technician choice, live 19-stage tracking, approve/reject repair estimates, Collection & Delivery OTPs, in-app messaging, payments/history, ratings/reviews & complaints.
2. **Independent Technician Portal** — Public signup (starts `Pending` until admin verifies), workspace profile/coverage/schedule, incoming job requests (atomic accept / reject with reason), OTP collection & delivery verification, workspace diagnosis & estimates, earnings & commission breakdown.
3. **Admin Master Control** — Live marketplace operations, technician verification (approve/reject/suspend), all bookings & auto-match/manual assignment, customer management, complaints/disputes resolution, configurable platform commission rate & revenue analytics.

---

## 19-Stage Forward-Only Lifecycle

`Booking Requested → Technician Assigned → Technician Accepted → Collection Scheduled → Technician On The Way → Device Collected (OTP) → Received At Technician Workspace → Diagnosis In Progress → Estimate Sent To Customer → Customer Approval Pending → Repair Approved → Repair In Progress → Repair Completed → Quality Check → Ready For Delivery → Delivery Scheduled → Out For Delivery → Delivered (OTP) → Booking Completed`

Controlled exception states (require explicit reason): `Technician Rejected`, `No Technician Available`, `Booking Cancelled`, `Customer Approval Rejected`, `Repair Not Possible`, `Collection Failed`, `Delivery Failed`, `Dispute Opened`.

---

## Key Security & Business Rules

- **No public admin registration (`403`)**; public technician signups stay `Pending` until admin verifies.
- **Atomic booking acceptance** (`findOneAndUpdate`) prevents two technicians from accepting the same booking.
- **Double-booking prevention** for duplicate customer/technician date+slot pairs.
- **OTP verification** required for both device collection and final delivery.
- **Estimate approval gate:** technicians cannot start repair until approved; revising an approved estimate resets approval to `Pending`.
- **Role-scoped access** on every booking, device, message, review, and complaint endpoint.
- Legacy `/api/devices` and `/api/tickets` endpoints remain intact for backward compatibility.

---

## Local Setup & Tests

```bash
npm install
cp .env.example .env
npm run seed          # Non-production local demo ONLY (creates admin, 2 verified techs, customer)
npm start             # http://localhost:5000
```

Run automated tests:
```powershell
$env:MONGOMS_DOWNLOAD_DIR="D:\.mongodb-binaries"; $env:TEMP="D:\.tmp"; $env:TMP="D:\.tmp"
node --test test/marketplace.test.js
```

Demo accounts (after `npm run seed`):
- **Admin:** `admin@shop.local` / `admin123`
- **Verified Tech 1:** `tech1@shop.local` / `tech1234`
- **Verified Tech 2:** `tech2@shop.local` / `tech1234`
- **Customer:** `customer@shop.local` / `customer123`
