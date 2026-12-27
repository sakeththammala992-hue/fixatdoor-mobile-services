// FixAtDoor — Payment Provider Abstraction (Razorpay + Mock Mode for Dev/Tests)
// Never exposes secret keys to frontend and always verifies HMAC signatures on the server.
const crypto = require('crypto');

const getProviderName = () => {
  if (process.env.PAYMENT_PROVIDER === 'mock') return 'mock';
  if (process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) return 'razorpay';
  return 'mock';
};

const getSecret = () => {
  const provider = getProviderName();
  if (provider === 'razorpay') return process.env.RAZORPAY_KEY_SECRET;
  return process.env.PAYMENT_MOCK_SECRET || process.env.JWT_SECRET || 'dev-mock-payment-secret';
};

const getPublicKey = () => {
  if (getProviderName() === 'razorpay') return process.env.RAZORPAY_KEY_ID;
  return 'rzp_test_mock_key';
};

async function createGatewayOrder({ amountInRupees, currency = 'INR', receipt }) {
  const amountPaise = Math.round(Number(amountInRupees) * 100);
  const provider = getProviderName();

  if (provider === 'razorpay') {
    const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amount: amountPaise, currency, receipt }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error?.description || 'Failed to create Razorpay order');
    }
    return {
      provider: 'razorpay',
      orderId: data.id,
      amountPaise: data.amount,
      currency: data.currency,
      keyId: getPublicKey(),
    };
  }

  // Mock order for development/testing without live Razorpay credentials
  return {
    provider: 'mock',
    orderId: `order_mock_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    amountPaise,
    currency,
    keyId: getPublicKey(),
  };
}

function signPaymentPayload(orderId, paymentId) {
  return crypto.createHmac('sha256', getSecret()).update(`${orderId}|${paymentId}`).digest('hex');
}

function verifyPaymentSignature({ orderId, paymentId, signature }) {
  if (!orderId || !paymentId || !signature) return false;
  const expected = signPaymentPayload(orderId, paymentId);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(String(signature), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyWebhookSignature(rawBodyString, signature) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || getSecret();
  if (!rawBodyString || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBodyString).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(String(signature), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

module.exports = {
  getProviderName,
  getPublicKey,
  createGatewayOrder,
  signPaymentPayload,
  verifyPaymentSignature,
  verifyWebhookSignature,
};
