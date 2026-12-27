// In-app Notifications Controller
const Notification = require('../../database/models/Notification');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError } = require('../middleware/authMiddleware');
const { isWhatsAppConfigured } = require('../utils/notifications');

// GET /api/notifications — current user's notifications
const getMyNotifications = asyncHandler(async (req, res) => {
  const notifications = await Notification.find({ recipient: req.user._id })
    .populate('ticket', 'ticketNumber status')
    .sort({ createdAt: -1 })
    .limit(50);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return res.status(200).json({
    success: true,
    count: notifications.length,
    unreadCount,
    whatsappConfigured: isWhatsAppConfigured(),
    data: { notifications },
  });
});

// PATCH /api/notifications/:id/read
const markAsRead = asyncHandler(async (req, res) => {
  const notif = await Notification.findById(req.params.id);
  if (!notif) throw httpError(404, 'Notification not found');
  if (String(notif.recipient) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. You can only manage your own notifications');
  }
  notif.read = true;
  await notif.save();
  return res.status(200).json({ success: true, data: { notification: notif } });
});

// PATCH /api/notifications/read-all
const markAllAsRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ recipient: req.user._id, read: false }, { $set: { read: true } });
  return res.status(200).json({ success: true, message: 'All notifications marked as read' });
});

module.exports = { getMyNotifications, markAsRead, markAllAsRead };
