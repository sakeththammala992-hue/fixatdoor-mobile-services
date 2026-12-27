// MEMBER 3 — SAKETH (252U1R7090): Ticket routes (all require a valid JWT).
// MEMBER 2 — BHANU PRAKASH (252U1R7057): ACCESS RULE enforced server-side.
const express = require('express');
const {
  createTicket,
  getTickets,
  getTicketById,
  updateTicket,
  updateTicketStatus,
  addTicketNote,
  addPartToTicket,
  getTicketInvoice,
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
router.post('/:id/notes', addTicketNote);
router.post('/:id/parts', addPartToTicket);
router.get('/:id/invoice', getTicketInvoice);

module.exports = router;
