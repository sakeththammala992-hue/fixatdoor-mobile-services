// MEMBER 3 — SAKETH (252U1R7090): LIMIT RULE — forward-only status transitions.
// Canonical status order. A ticket may stay in the same status (no-op) or move
// to any LATER status. Moving to an earlier status is always rejected.
//   Received -> Diagnosing -> Repairing -> Completed -> Delivered (terminal)
const STATUSES = ['Received', 'Diagnosing', 'Repairing', 'Completed', 'Delivered'];

const STATUS_ORDER = STATUSES.reduce((acc, status, index) => {
  acc[status] = index;
  return acc;
}, {});

const isValidStatus = (status) => STATUSES.includes(status);

const getStatusIndex = (status) => STATUS_ORDER[status];

/** True when moving `from -> to` does not go backwards (same status allowed). */
const canTransition = (from, to) => {
  if (!isValidStatus(from) || !isValidStatus(to)) return false;
  return getStatusIndex(to) >= getStatusIndex(from);
};

/** Returns { valid: true } or { valid: false, message } with a clear reason. */
const validateTransition = (from, to) => {
  if (!isValidStatus(to)) {
    return { valid: false, message: `Invalid status "${to}". Valid statuses are: ${STATUSES.join(', ')}` };
  }
  if (!isValidStatus(from)) {
    return { valid: false, message: `Current ticket status "${from}" is not a valid status` };
  }
  if (to === from) return { valid: true };
  if (getStatusIndex(to) < getStatusIndex(from)) {
    return {
      valid: false,
      message:
        `Ticket status cannot move backwards from "${from}" to "${to}". ` +
        `Statuses move forward only: ${STATUSES.join(' -> ')}`,
    };
  }
  return { valid: true };
};

/** The next status after `status`, or null when already Delivered. */
const nextStatus = (status) => {
  const index = getStatusIndex(status);
  return index >= 0 && index < STATUSES.length - 1 ? STATUSES[index + 1] : null;
};

module.exports = { STATUSES, STATUS_ORDER, isValidStatus, getStatusIndex, canTransition, validateTransition, nextStatus };
