// MEMBER 3 — SAKETH (252U1R7090): Ticket routes (all require a valid JWT).
// MEMBER 2 — BHANU PRAKASH (252U1R7057): ACCESS RULE — per-ticket ownership is
// enforced in the controller (admin = all tickets, technician = own only).
// DELETE is admin-only.
const express = require('express');
const {
  createTicket,
  getTickets,
  getTicketById,
  updateTicket,
  updateTicketStatus,
  getTicketStats,
  exportTicketsCSV,
  deleteTicket,
} = require('../controllers/ticketController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect);

router.route('/').post(createTicket).get(getTickets);
// Declared BEFORE '/:id' so 'stats'/'export' are not treated as ticket ids.
router.get('/stats', getTicketStats);
router.get('/export', exportTicketsCSV);
router.route('/:id').get(getTicketById).put(updateTicket).delete(authorizeRoles('admin'), deleteTicket);
router.patch('/:id/status', updateTicketStatus);

module.exports = router;
