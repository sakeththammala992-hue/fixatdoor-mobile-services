// Notification utility: persists in-app notifications and prepares optional
// WhatsApp integration using backend-only environment credentials.
// Never exposes API keys or tokens to the frontend.
const Notification = require('../../database/models/Notification');

const isWhatsAppConfigured = () =>
  Boolean(process.env.WHATSAPP_API_URL && process.env.WHATSAPP_API_TOKEN);

const createNotification = async ({ recipient, ticket = null, type = 'system', title, message }) => {
  if (!recipient || !title || !message) return null;
  try {
    const whatsappStatus = isWhatsAppConfigured() ? 'prepared' : 'not_configured';
    return await Notification.create({
      recipient,
      ticket,
      type,
      title,
      message,
      whatsappStatus,
    });
  } catch (err) {
    // Non-fatal: notification failure must never break a repair workflow.
    console.error('Notification creation failed:', err.message);
    return null;
  }
};

const statusToNotificationMeta = (status, ticketNumber) => {
  switch (status) {
    case 'Received':
      return {
        type: 'booking',
        title: `Repair ticket received (${ticketNumber})`,
        message: `Your repair ticket ${ticketNumber} has been received by our service center.`,
      };
    case 'Diagnosing':
      return {
        type: 'diagnosis',
        title: `Diagnosis started (${ticketNumber})`,
        message: `A technician is now diagnosing your device for ticket ${ticketNumber}.`,
      };
    case 'Repairing':
      return {
        type: 'repair',
        title: `Repair in progress (${ticketNumber})`,
        message: `Repair work has started on your device for ticket ${ticketNumber}.`,
      };
    case 'Completed':
      return {
        type: 'ready',
        title: `Device ready for collection (${ticketNumber})`,
        message: `Good news! Repair for ticket ${ticketNumber} is completed and ready for pickup.`,
      };
    case 'Delivered':
      return {
        type: 'delivered',
        title: `Device delivered (${ticketNumber})`,
        message: `Your device for ticket ${ticketNumber} has been delivered. Thank you for choosing us!`,
      };
    default:
      return null;
  }
};

module.exports = { createNotification, statusToNotificationMeta, isWhatsAppConfigured };
