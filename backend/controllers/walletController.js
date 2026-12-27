const Wallet = require('../../database/models/Wallet');
const WalletTransaction = require('../../database/models/WalletTransaction');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError } = require('../middleware/authMiddleware');
const { getOrCreateWallet } = require('../utils/walletService');

// GET /api/wallet/me — Technician views their own wallet & immutable transaction ledger
const getMyWallet = asyncHandler(async (req, res) => {
  const wallet = await getOrCreateWallet(req.user._id);
  const transactions = await WalletTransaction.find({ technician: req.user._id })
    .populate('booking', 'bookingNumber status')
    .populate('invoice', 'invoiceNumber totalAmount')
    .sort({ createdAt: -1 });

  return res.status(200).json({
    success: true,
    data: { wallet, transactions },
  });
});

// GET /api/wallet/admin/overview — Admin views all technician wallets & recent ledger entries
const getAdminWalletOverview = asyncHandler(async (req, res) => {
  const wallets = await Wallet.find({})
    .populate('technician', 'name email phone')
    .sort({ totalEarnings: -1 });

  const filter = {};
  if (req.query.technicianId) filter.technician = req.query.technicianId;

  const transactions = await WalletTransaction.find(filter)
    .populate('technician', 'name email')
    .populate('booking', 'bookingNumber status')
    .populate('invoice', 'invoiceNumber totalAmount')
    .sort({ createdAt: -1 })
    .limit(100);

  return res.status(200).json({
    success: true,
    data: { wallets, transactions },
  });
});

// GET /api/wallet/technician/:technicianId — Admin inspects specific technician wallet
const getTechnicianWalletByAdmin = asyncHandler(async (req, res) => {
  const wallet = await Wallet.findOne({ technician: req.params.technicianId }).populate('technician', 'name email phone');
  if (!wallet) throw httpError(404, 'Technician wallet not found');

  const transactions = await WalletTransaction.find({ technician: req.params.technicianId })
    .populate('booking', 'bookingNumber status')
    .populate('invoice', 'invoiceNumber totalAmount')
    .sort({ createdAt: -1 });

  return res.status(200).json({
    success: true,
    data: { wallet, transactions },
  });
});

module.exports = {
  getMyWallet,
  getAdminWalletOverview,
  getTechnicianWalletByAdmin,
};
