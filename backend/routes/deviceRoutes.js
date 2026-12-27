// MEMBER 3 — SAKETH (252U1R7090): Device routes (all require a valid JWT).
// Upgraded: customer can view/delete own devices (if no active tickets),
// plus GET /:id/history.
const express = require('express');
const {
  createDevice,
  getDevices,
  getDeviceById,
  getDeviceHistory,
  updateDevice,
  deleteDevice,
} = require('../controllers/deviceController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect);

router.route('/').post(createDevice).get(getDevices);
router.get('/:id/history', getDeviceHistory);
router.route('/:id').get(getDeviceById).put(updateDevice).delete(deleteDevice);

module.exports = router;
