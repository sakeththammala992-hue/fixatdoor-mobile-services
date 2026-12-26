// MEMBER 3 — SAKETH (252U1R7090): Device routes (all require a valid JWT).
// MEMBER 2 — BHANU PRAKASH (252U1R7057): DELETE is restricted to admins here;
// the creator-or-admin update rule is enforced in the controller.
const express = require('express');
const { createDevice, getDevices, getDeviceById, updateDevice, deleteDevice } = require('../controllers/deviceController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect);

router.route('/').post(createDevice).get(getDevices);
router.route('/:id').get(getDeviceById).put(updateDevice).delete(authorizeRoles('admin'), deleteDevice);

module.exports = router;
