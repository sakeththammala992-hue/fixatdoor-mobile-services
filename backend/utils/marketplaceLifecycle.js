// FixAtDoor Mobile Services — Multi-Technician Marketplace Lifecycle & Exception States
// Forward-only 19-stage booking lifecycle for doorstep collection -> workspace repair -> delivery.

const BOOKING_STAGES = [
  'REQUESTED',
  'Booking Requested',
  'Technician Assigned',
  'Technician Accepted',
  'Collection Scheduled',
  'Technician On The Way',
  'Device Collected',
  'Received At Technician Workspace',
  'Diagnosis In Progress',
  'Estimate Sent To Customer',
  'Customer Approval Pending',
  'Repair Approved',
  'Repair In Progress',
  'Repair Completed',
  'Quality Check',
  'Ready For Delivery',
  'Delivery Scheduled',
  'Out For Delivery',
  'Delivered',
  'Booking Completed',
];

const EXCEPTION_STATES = [
  'Technician Rejected',
  'No Technician Available',
  'Booking Cancelled',
  'Customer Approval Rejected',
  'Repair Not Possible',
  'Collection Failed',
  'Delivery Failed',
  'Dispute Opened',
];

// Legacy Ticket statuses remain supported for backward compatibility
const LEGACY_STATUSES = ['Received', 'Diagnosing', 'Repairing', 'Completed', 'Delivered'];

// Canonical uppercase workflow statuses (Phase 6)
const CANONICAL_WORKFLOW_STATUSES = [
  'BOOKED',
  'WAITING_FOR_TECHNICIAN',
  'TECHNICIAN_ASSIGNED',
  'COLLECTION_OTP_PENDING',
  'DEVICE_COLLECTED',
  'DIAGNOSING',
  'QUOTATION_SENT',
  'WAITING_FOR_CUSTOMER_APPROVAL',
  'QUOTATION_REJECTED',
  'REPAIR_APPROVED',
  'REPAIRING',
  'QUALITY_CHECK',
  'REPAIR_COMPLETED',
  'FINAL_INVOICE_READY',
  'PAYMENT_PENDING',
  'PAYMENT_PAID',
  'OUT_FOR_DELIVERY',
  'DELIVERY_OTP_PENDING',
  'DELIVERED',
  'CANCELLED',
];

const ALL_MARKETPLACE_STATUSES = Array.from(
  new Set([...BOOKING_STAGES, ...EXCEPTION_STATES, ...CANONICAL_WORKFLOW_STATUSES])
);

const STAGE_INDEX = BOOKING_STAGES.reduce((acc, s, i) => {
  acc[s] = i;
  return acc;
}, {});

// Unified forward-only rank across both human-readable BOOKING_STAGES and CANONICAL_WORKFLOW_STATUSES
const STAGE_ORDER = {
  ...STAGE_INDEX,
  BOOKED: 0,
  WAITING_FOR_TECHNICIAN: 1,
  TECHNICIAN_ASSIGNED: 2,
  COLLECTION_OTP_PENDING: 4,
  DEVICE_COLLECTED: 6,
  DIAGNOSING: 8,
  QUOTATION_SENT: 9,
  WAITING_FOR_CUSTOMER_APPROVAL: 10,
  REPAIR_APPROVED: 11,
  REPAIRING: 12,
  REPAIR_COMPLETED: 13,
  QUALITY_CHECK: 14,
  FINAL_INVOICE_READY: 15,
  PAYMENT_PENDING: 15,
  PAYMENT_PAID: 15,
  OUT_FOR_DELIVERY: 17,
  DELIVERY_OTP_PENDING: 17,
  DELIVERED: 18,
};

const WORKFLOW_EXCEPTION_ALIASES = new Set(['QUOTATION_REJECTED', 'CANCELLED']);

const isBookingStage = (status) =>
  BOOKING_STAGES.includes(status) || Object.prototype.hasOwnProperty.call(STAGE_ORDER, status);
const isExceptionState = (status) =>
  EXCEPTION_STATES.includes(status) || WORKFLOW_EXCEPTION_ALIASES.has(status);
const isValidMarketplaceStatus = (status) => ALL_MARKETPLACE_STATUSES.includes(status);

const normalizeStage = (status) => status;

/**
 * Validate forward-only transition for marketplace bookings.
 * Exception states must be explicitly triggered with a reason via dedicated endpoints
 * or explicit exception flag so they cannot bypass the forward-only workflow.
 */
const validateMarketplaceTransition = (from, to, { allowException = false, isAdmin = false } = {}) => {
  if (!isValidMarketplaceStatus(to)) {
    return { valid: false, message: `Invalid booking status "${to}".` };
  }
  if (from === to) return { valid: true };

  if (isExceptionState(to)) {
    if (!allowException) {
      return {
        valid: false,
        message: `Exception state "${to}" requires explicit authorization and a documented reason.`,
      };
    }
    return { valid: true };
  }

  if (isExceptionState(from)) {
    // Customer Approval Rejected / QUOTATION_REJECTED can recover to DIAGNOSING or Estimate Sent To Customer when revised
    const isQuotationRevision =
      (from === 'Customer Approval Rejected' || from === 'QUOTATION_REJECTED') &&
      (to === 'Estimate Sent To Customer' || to === 'QUOTATION_SENT' || to === 'Customer Approval Pending' || to === 'DIAGNOSING' || to === 'Diagnosis In Progress');
    if (!isAdmin && !isQuotationRevision) {
      return {
        valid: false,
        message: `Booking is in exception state "${from}". Only an administrator can re-open or recover it.`,
      };
    }
    return { valid: true };
  }

  const fromIdx = STAGE_ORDER[from];
  const toIdx = STAGE_ORDER[to];
  if (fromIdx === undefined || toIdx === undefined) {
    return { valid: false, message: `Cannot transition from "${from}" to "${to}".` };
  }
  if (toIdx < fromIdx) {
    return {
      valid: false,
      message: `Booking status cannot move backwards from "${from}" to "${to}". Follow the forward-only marketplace workflow.`,
    };
  }
  return { valid: true };
};

const generateOTP = () => String(Math.floor(100000 + Math.random() * 900000));

module.exports = {
  BOOKING_STAGES,
  EXCEPTION_STATES,
  LEGACY_STATUSES,
  CANONICAL_WORKFLOW_STATUSES,
  ALL_MARKETPLACE_STATUSES,
  STAGE_INDEX,
  STAGE_ORDER,
  isBookingStage,
  isExceptionState,
  isValidMarketplaceStatus,
  normalizeStage,
  validateMarketplaceTransition,
  generateOTP,
};
