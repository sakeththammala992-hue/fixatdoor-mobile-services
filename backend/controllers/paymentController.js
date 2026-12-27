const Booking = require('../../database/models/Booking');
const Invoice = require('../../database/models/Invoice');
const Payment = require('../../database/models/Payment');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError } = require('../middleware/authMiddleware');
const {
  getProviderName,
  getPublicKey,
  createGatewayOrder,
  signPaymentPayload,
  verifyPaymentSignature,
  verifyWebhookSignature,
} = require('../utils/paymentProvider');
const { createNotification } = require('../utils/notifications');
const { debitWalletForRefund } = require('../utils/walletService');

// POST /api/payments/orders — Create a payment order on backend (never trust client amount)
const createPaymentOrder = asyncHandler(async (req, res) => {
  const { bookingId } = req.body || {};
  if (!bookingId) throw httpError(400, 'bookingId is required');

  const booking = await Booking.findById(bookingId);
  if (!booking) throw httpError(404, 'Booking not found');
  if (req.user.role === 'customer' && String(booking.customer) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. You can only pay for your own booking');
  }

  const invoice = booking.invoice
    ? await Invoice.findById(booking.invoice)
    : await Invoice.findOne({ booking: booking._id });
  if (!invoice) {
    throw httpError(400, 'Final invoice must be generated before creating a payment order');
  }
  if (invoice.paymentStatus === 'Paid' || booking.payment?.status === 'Paid') {
    throw httpError(400, 'This invoice has already been paid');
  }
  if (invoice.totalAmount <= 0) {
    throw httpError(400, 'Invoice total amount must be greater than zero');
  }

  const order = await createGatewayOrder({
    amountInRupees: invoice.totalAmount,
    currency: 'INR',
    receipt: invoice.invoiceNumber,
    notes: {
      bookingId: booking._id.toString(),
      bookingNumber: booking.bookingNumber,
      invoiceId: invoice._id.toString(),
    },
  });

  const payment = await Payment.create({
    booking: booking._id,
    invoice: invoice._id,
    customer: booking.customer,
    technician: booking.technician || undefined,
    provider: order.provider,
    gatewayOrderId: order.orderId,
    amount: invoice.totalAmount,
    currency: order.currency,
    status: 'Created',
  });

  return res.status(201).json({
    success: true,
    message: 'Payment order created',
    data: {
      paymentId: payment._id,
      provider: order.provider,
      keyId: order.keyId || getPublicKey(),
      orderId: order.orderId,
      amount: invoice.totalAmount,
      amountPaise: order.amountPaise,
      currency: order.currency,
      invoiceNumber: invoice.invoiceNumber,
      bookingNumber: booking.bookingNumber,
    },
  });
});

// Helper to mark invoice & booking paid idempotently after server-side verification
const markPaymentAsPaid = async ({ payment, gatewayPaymentId, gatewaySignature, method = 'Online' }) => {
  if (payment.status === 'Paid') {
    const invoice = await Invoice.findById(payment.invoice);
    const booking = await Booking.findById(payment.booking);
    return { payment, invoice, booking, alreadyPaid: true };
  }

  payment.gatewayPaymentId = gatewayPaymentId;
  payment.gatewaySignature = gatewaySignature || '';
  payment.status = 'Paid';
  payment.method = method;
  payment.paidAt = new Date();
  await payment.save();

  const invoice = await Invoice.findById(payment.invoice);
  if (invoice) {
    invoice.paymentStatus = 'Paid';
    invoice.paidAt = payment.paidAt;
    invoice.locked = true;
    await invoice.save();
  }

  const booking = await Booking.findById(payment.booking);
  if (booking) {
    booking.payment.status = 'Paid';
    booking.payment.method = method;
    booking.payment.paidAt = payment.paidAt;
    booking.payment.finalAmount = invoice ? invoice.totalAmount : payment.amount;
    booking.statusHistory.push({
      previousStatus: booking.status,
      newStatus: booking.status,
      updatedBy: booking.customer,
      updatedAt: new Date(),
      notes: `Payment verified (${payment.provider}: ${gatewayPaymentId})`,
      notificationSent: true,
    });
    await booking.save();

    await createNotification({
      recipient: booking.customer,
      type: 'payment',
      title: `Payment Confirmed (${booking.bookingNumber})`,
      message: `Payment of ₹${payment.amount} verified for invoice ${invoice?.invoiceNumber || ''}.`,
    });
    if (booking.technician) {
      await createNotification({
        recipient: booking.technician,
        type: 'payment',
        title: `Customer Paid (${booking.bookingNumber})`,
        message: `Customer completed payment of ₹${payment.amount}. You may now proceed with delivery.`,
      });
    }
  }

  return { payment, invoice, booking, alreadyPaid: false };
};

// POST /api/payments/verify — Verify payment signature on backend (never trust frontend-only status)
const verifyPayment = asyncHandler(async (req, res) => {
  const { gatewayOrderId, gatewayPaymentId, gatewaySignature, method = 'Online' } = req.body || {};
  if (!gatewayOrderId || !gatewayPaymentId || !gatewaySignature) {
    throw httpError(400, 'gatewayOrderId, gatewayPaymentId, and gatewaySignature are required');
  }

  const payment = await Payment.findOne({ gatewayOrderId });
  if (!payment) throw httpError(404, 'Payment order not found');

  if (req.user.role === 'customer' && String(payment.customer) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden');
  }

  const isValid = verifyPaymentSignature({
    orderId: gatewayOrderId,
    paymentId: gatewayPaymentId,
    signature: gatewaySignature,
  });

  if (!isValid) {
    payment.status = 'Failed';
    payment.failureReason = 'Invalid payment signature';
    await payment.save();
    throw httpError(400, 'Payment signature verification failed');
  }

  const result = await markPaymentAsPaid({
    payment,
    gatewayPaymentId,
    gatewaySignature,
    method: ['Online', 'UPI', 'Card', 'Bank Transfer', 'Cash'].includes(method) ? method : 'Online',
  });

  return res.status(200).json({
    success: true,
    message: result.alreadyPaid ? 'Payment already verified' : 'Payment verified successfully',
    data: {
      payment: result.payment,
      invoice: result.invoice,
      booking: result.booking,
    },
  });
});

// POST /api/payments/mock-confirm — Development/test-only mock checkout completion (signs server-side)
const confirmMockPayment = asyncHandler(async (req, res) => {
  if (getProviderName() !== 'mock' || process.env.NODE_ENV === 'production') {
    throw httpError(403, 'Mock payment confirmation is disabled in live gateway mode');
  }
  const { gatewayOrderId, method = 'Online' } = req.body || {};
  if (!gatewayOrderId) throw httpError(400, 'gatewayOrderId is required');

  const payment = await Payment.findOne({ gatewayOrderId });
  if (!payment) throw httpError(404, 'Payment order not found');
  if (req.user.role === 'customer' && String(payment.customer) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden');
  }

  const gatewayPaymentId = `pay_mock_${Date.now()}`;
  const gatewaySignature = signPaymentPayload(gatewayOrderId, gatewayPaymentId);
  const result = await markPaymentAsPaid({
    payment,
    gatewayPaymentId,
    gatewaySignature,
    method: ['Online', 'UPI', 'Card', 'Bank Transfer', 'Cash'].includes(method) ? method : 'Online',
  });

  return res.status(200).json({
    success: true,
    message: 'Test payment verified successfully',
    data: {
      payment: result.payment,
      invoice: result.invoice,
      booking: result.booking,
    },
  });
});

// POST /api/payments/webhook — Idempotent authenticated gateway webhook
const handlePaymentWebhook = asyncHandler(async (req, res) => {
  const signature = req.headers['x-razorpay-signature'] || req.headers['x-webhook-signature'] || '';
  const rawBody = req.rawBody || JSON.stringify(req.body || {});

  if (!verifyWebhookSignature(rawBody, signature)) {
    throw httpError(401, 'Invalid webhook signature');
  }

  const eventId = req.body?.eventId || req.headers['x-razorpay-event-id'] || '';
  const eventType = req.body?.event || '';
  const entity = req.body?.payload?.payment?.entity || req.body?.data || {};
  const orderId = entity.order_id || req.body?.gatewayOrderId;
  const paymentId = entity.id || req.body?.gatewayPaymentId;

  if (eventId) {
    const existingEvent = await Payment.findOne({ webhookEventId: eventId });
    if (existingEvent) {
      return res.status(200).json({ success: true, message: 'Duplicate webhook event ignored', duplicate: true });
    }
  }

  const payment = orderId ? await Payment.findOne({ gatewayOrderId: orderId }) : null;
  if (!payment) {
    return res.status(200).json({ success: true, message: 'No matching payment order for webhook' });
  }

  if (eventId) {
    payment.webhookEventId = eventId;
    await payment.save();
  }

  if (eventType === 'payment.failed') {
    if (payment.status !== 'Paid') {
      payment.status = 'Failed';
      payment.failureReason = entity.error_description || 'Gateway reported payment failure';
      await payment.save();
    }
    return res.status(200).json({ success: true, message: 'Payment failure recorded' });
  }

  if (['payment.captured', 'order.paid'].includes(eventType) && paymentId) {
    await markPaymentAsPaid({
      payment,
      gatewayPaymentId: paymentId,
      gatewaySignature: signature,
      method: 'Online',
    });
    return res.status(200).json({ success: true, message: 'Webhook payment captured' });
  }

  await payment.save();
  return res.status(200).json({ success: true, message: 'Webhook processed' });
});

// GET /api/payments — List payments (role-scoped)
const getPayments = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.user.role === 'customer') filter.customer = req.user._id;
  else if (req.user.role === 'technician') filter.technician = req.user._id;

  if (req.query.bookingId) filter.booking = req.query.bookingId;

  const payments = await Payment.find(filter)
    .populate('booking', 'bookingNumber status')
    .populate('invoice', 'invoiceNumber totalAmount paymentStatus')
    .populate('customer', 'name email')
    .populate('technician', 'name email')
    .sort({ createdAt: -1 });

  return res.status(200).json({
    success: true,
    data: { payments, provider: getProviderName() },
  });
});

// POST /api/payments/:id/refund — Admin refunds a verified payment & debits technician wallet if credited
const refundPayment = asyncHandler(async (req, res) => {
  const { amount, reason = 'Refunded by admin' } = req.body || {};
  const payment = await Payment.findById(req.params.id);
  if (!payment) throw httpError(404, 'Payment not found');
  if (payment.status !== 'Paid') {
    throw httpError(400, 'Only Paid payments can be refunded');
  }

  const refundAmt = amount !== undefined ? Math.min(payment.amount, Math.max(0, Number(amount))) : payment.amount;
  payment.status = 'Refunded';
  payment.refundAmount = refundAmt;
  payment.refundReason = String(reason).trim();
  payment.refundedAt = new Date();
  await payment.save();

  const invoice = await Invoice.findById(payment.invoice);
  if (invoice) {
    invoice.paymentStatus = 'Refunded';
    await invoice.save();
  }

  const booking = await Booking.findById(payment.booking);
  if (booking) {
    booking.payment.status = 'Refunded';
    await booking.save();
  }

  await debitWalletForRefund({
    bookingId: payment.booking,
    paymentId: payment._id,
    amount: refundAmt,
    reason,
  });

  return res.status(200).json({
    success: true,
    message: 'Payment refunded',
    data: { payment },
  });
});

module.exports = {
  createPaymentOrder,
  verifyPayment,
  confirmMockPayment,
  handlePaymentWebhook,
  getPayments,
  refundPayment,
};
