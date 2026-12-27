// Spare Parts Inventory routes
const express = require('express');
const { getParts, createPart, updatePart, adjustStock, deletePart } = require('../controllers/inventoryController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect);

router.get('/', authorizeRoles('admin', 'technician'), getParts);
router.post('/', authorizeRoles('admin'), createPart);
router.put('/:id', authorizeRoles('admin'), updatePart);
router.post('/:id/adjust', authorizeRoles('admin'), adjustStock);
router.delete('/:id', authorizeRoles('admin'), deletePart);

module.exports = router;
