// MEMBER 1 — BILWANATH (252U1R7095): Express server bootstrap.
// Wiring only: env config, middleware, routes, DB connection, listen.
// `app` is exported so automated tests can import it without opening a port;
// the server listens only when this file is run directly (`node server.js`).
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const deviceRoutes = require('./routes/deviceRoutes');
const ticketRoutes = require('./routes/ticketRoutes');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');

const app = express();

app.use(cors());
app.use(express.json());

// Frontend (static web UI in public/) — served at '/'
app.use(express.static(path.join(__dirname, 'public')));

// Health check
app.get('/api/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Mobile Repair Shop Management System API is running',
    data: { endpoints: ['/api/auth', '/api/devices', '/api/tickets'] },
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
app.use('/api/devices', ensureDB, deviceRoutes);
app.use('/api/tickets', ensureDB, ticketRoutes);

// SPA fallback: non-API page routes serve the frontend; unknown API routes 404 as JSON.
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use(notFound);
app.use(errorHandler);

const start = async () => {
  await connectDB();
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log(`Server running on port ${port}`));
};

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}

module.exports = app;
