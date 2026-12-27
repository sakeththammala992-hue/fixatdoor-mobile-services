# FixAtDoor Mobile Services — End-to-End Booking, Repair, Payment & Technician Wallet Implementation Report

## 1. Executive Summary
The complete customer-to-technician repair, quotation, invoicing, payment verification, delivery OTP, and immutable technician wallet workflow has been implemented on top of the existing FixAtDoor Mobile Services codebase while preserving the existing Black + Crimson Red + Metallic Silver UI theme, layout, and backward-compatible APIs.

## 2. Database Models Created & Extended
- **`database/models/Booking.js` (Extended):**
  - `collectionDetails`: added `otpHash`, `otpExpiresAt`, `otpAttempts`, `collectedBy`.
  - `deliveryDetails`: added `otpHash`, `otpExpiresAt`, `otpAttempts`, `deliveredBy`.
  - `diagnosisDetails`: `identifiedProblem`, `recommendedRepair`, `estimatedCompletionDate`, `inspectionCharges`, `additionalCharges`, `taxRate`, `taxAmount`, `submittedAt`.
  - `quotationHistory`: versioned quotation snapshots (`version`, `partsList`, `partsCost`, `laborCost`, `serviceFee`, `inspectionCharges`, `additionalCharges`, `taxRate`, `taxAmount`, `totalAmount`, `status`, `sentAt`, `respondedAt`, `respondedBy`, `customerComment`).
  - `repairWorkLog`: `workPerformed`, `componentsInspected`, `componentsRepaired`, `componentsReplaced`, `partsUsed`, `beforePhotos`, `afterPhotos`, `repairStartedAt`, `repairCompletedAt`, `qualityCheckPassed`, `qualityCheckNotes`, `qualityCheckedAt`.
  - `invoice`: ObjectId reference to `Invoice`.
- **`database/models/Invoice.js` (Created):**
  - Server-side `pre('validate')` hook computes `partsTotal`, `additionalTotal`, `subtotal`, `taxAmount`, and `totalAmount` so client-submitted totals cannot be tampered with.
  - Supports `locked` flag set automatically once paid.
- **`database/models/Payment.js` (Created):**
  - Tracks `provider` (`mock` or `razorpay`), `gatewayOrderId`, `gatewayPaymentId`, `gatewaySignature`, unique sparse `webhookEventId` for webhook idempotency, `status`, `method`, `refundAmount`, `refundReason`, `refundedAt`, `paidAt`.
- **`database/models/Wallet.js` & `database/models/WalletTransaction.js` (Created):**
  - Immutable ledger using unique `referenceKey` (`credit:<bookingId>`, `refund:<paymentId>`) to prevent duplicate credits or duplicate refund debits.
  - Records full earnings breakdown: `customerInvoiceTotal`, `partsCost`, `labourEarnings`, `otherApprovedEarnings`, `platformCommission`, `commissionPercent`.

## 3. Lifecycle & Security Enforcement
- **`backend/utils/marketplaceLifecycle.js`:**
  - Supports both the 19-stage human-readable `BOOKING_STAGES` and `CANONICAL_WORKFLOW_STATUSES` (`BOOKED`, `WAITING_FOR_TECHNICIAN`, `TECHNICIAN_ASSIGNED`, `COLLECTION_OTP_PENDING`, `DEVICE_COLLECTED`, `DIAGNOSING`, `QUOTATION_SENT`, `WAITING_FOR_CUSTOMER_APPROVAL`, `QUOTATION_REJECTED`, `REPAIR_APPROVED`, `REPAIRING`, `QUALITY_CHECK`, `REPAIR_COMPLETED`, `FINAL_INVOICE_READY`, `PAYMENT_PENDING`, `PAYMENT_PAID`, `OUT_FOR_DELIVERY`, `DELIVERY_OTP_PENDING`, `DELIVERED`, `CANCELLED`).
  - Enforces forward-only transitions and blocks skipping quotation approval or payment gates.
- **`backend/utils/otpHelper.js`:**
  - Generates 6-digit OTPs, hashes with HMAC-SHA256 (`hashOTP`), enforces `OTP_TTL_MINUTES` (default 30 min) and `MAX_OTP_ATTEMPTS` (default 5 attempts), and never exposes `otp` or `otpHash` to technicians.
- **`backend/routes/bookingRoutes.js`:**
  - Rate-limits OTP generation and verification endpoints (`otpRateLimiter`).

## 4. New & Updated API Endpoints
- **Bookings & Repair Workflow (`/api/bookings`):**
  - `POST /:id/generate-collection-otp` — Generate/refresh hashed collection OTP.
  - `POST /:id/verify-collection` — Verify collection OTP (rate-limited, expiry & max-attempts enforced).
  - `POST /:id/estimate` — Submit/revise diagnosis & versioned quotation (resets approval to `Pending`).
  - `POST /:id/estimate/respond` — Customer approves or rejects quotation.
  - `POST /:id/repair-log` — Technician records repair work performed, components, parts used, and quality check.
  - `POST /:id/invoice` — Generate/update detailed final invoice with server-calculated totals (blocked once `Paid`).
  - `GET /:id/invoice` — View detailed final invoice.
  - `POST /:id/generate-delivery-otp` — Generate hashed delivery OTP (blocked unless `payment.status === 'Paid'`).
  - `POST /:id/verify-delivery` — Verify delivery OTP (blocked unless `Paid`), mark `Delivered`, and idempotently credit technician wallet.
- **Payments (`/api/payments`):**
  - `GET /` — Role-scoped payment history.
  - `POST /orders` — Create backend payment order from server invoice total.
  - `POST /verify` — Verify HMAC payment signature, mark payment/invoice/booking `Paid`, lock invoice.
  - `POST /mock-confirm` — Development/test-only mock checkout completion when `PAYMENT_PROVIDER=mock` and `NODE_ENV !== 'production'`.
  - `POST /webhook` — HMAC-verified, idempotent webhook handler using `webhookEventId`.
  - `POST /:id/refund` — Admin refund that also reverses technician wallet balance via `refund_adjustment` ledger entry.
- **Technician Wallet (`/api/wallet`):**
  - `GET /me` — Technician wallet summary and immutable transaction ledger.
  - `GET /admin/overview` — Admin overview of all technician wallets and ledger transactions.
  - `GET /technician/:technicianId` — Admin inspection of a specific technician's wallet.

## 5. Minimal Frontend Additions (`frontend/js/app.js`)
- Customer booking detail modal: added **Final Invoice** card with **View / Print Invoice** and **Pay Now** actions.
- Technician booking detail modal: added **Log Repair Work & QC**, **Generate Final Invoice**, and **Generate Delivery OTP** actions.
- Technician Earnings tab (`renderTechEarnings`): connected to `/api/wallet/me` to display Available Balance, Pending Balance, Total Net Earnings, Completed Wallet Jobs, and the Wallet Ledger table.

## 6. Automated Test Results
Executed `npm test` (`tests/api.test.js`, `tests/marketplace.test.js`, `tests/workflow.test.js`) against `mongodb-memory-server`:
- `tests/api.test.js`: **13 / 13 passed**
- `tests/marketplace.test.js`: **7 / 7 passed**
- `tests/workflow.test.js`: **23 / 23 passed**
- **Total: 43 / 43 passed, 0 failed, 0 skipped.**
