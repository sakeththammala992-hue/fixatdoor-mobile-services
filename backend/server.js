// FixAtDoor Mobile Services — Multi-Technician Mobile Repair Service Marketplace Server
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const deviceRoutes = require('./routes/deviceRoutes');
const ticketRoutes = require('./routes/ticketRoutes');
const inventoryRoutes = require('./routes/inventoryRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const technicianRoutes = require('./routes/technicianRoutes');
const bookingRoutes = require('./routes/bookingRoutes');
const marketplaceRoutes = require('./routes/marketplaceRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const walletRoutes = require('./routes/walletRoutes');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');
const { startAutoAssignScheduler } = require('./utils/autoAssignScheduler');

const app = express();

// Security headers
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || !allowedOrigins.length || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  })
);

app.use(
  express.json({
    limit: '4mb',
    verify: (req, res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '4mb' }));
app.use(express.static(path.join(__dirname, '..', 'frontend')));

app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'FixAtDoor Mobile Services Marketplace API is running',
    data: {
      mode: 'multi-technician-marketplace',
      endpoints: [
        '/api/auth',
        '/api/technicians',
        '/api/bookings',
        '/api/marketplace',
        '/api/payments',
        '/api/wallet',
        '/api/devices',
        '/api/tickets',
        '/api/inventory',
        '/api/notifications',
      ],
    },
  });
});

const ensureDB = async (req, res, next) => {
  try {
    await connectDB();
    return next();
  } catch (err) {
    return next(err);
  }
};

app.use('/api/auth', ensureDB, authRoutes);
app.use('/api/technicians', ensureDB, technicianRoutes);
app.use('/api/bookings', ensureDB, bookingRoutes);
app.use('/api/marketplace', ensureDB, marketplaceRoutes);
app.use('/api/payments', ensureDB, paymentRoutes);
app.use('/api/wallet', ensureDB, walletRoutes);
app.use('/api/devices', ensureDB, deviceRoutes);
app.use('/api/tickets', ensureDB, ticketRoutes);
app.use('/api/inventory', ensureDB, inventoryRoutes);
app.use('/api/notifications', ensureDB, notificationRoutes);

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  return res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});

app.use(notFound);
app.use(errorHandler);

const start = async () => {
  const port = process.env.PORT || 5000;
  try {
    await connectDB();
    startAutoAssignScheduler();
  } catch (err) {
    console.error('Initial MongoDB connection failed (server will still start and retry on requests):', err.message);
  }
  app.listen(port, () => console.log(`FixAtDoor Mobile Services Marketplace running on port ${port}`));
};

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}

module.exports = app;
