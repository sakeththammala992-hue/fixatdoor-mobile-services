// MongoDB connection helper (db.js)
// Logs connection lifecycle clearly while NEVER exposing credentials or full URI.
const mongoose = require('mongoose');

let cachedPromise = null;

const connectDB = async (uri) => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }
  if (cachedPromise) {
    return cachedPromise;
  }
  const connectionString = uri || process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!connectionString) {
    const err = new Error('MONGODB_URI is not set. Copy .env.example to .env and set your MongoDB connection string.');
    console.error('MongoDB connection failed:', err.message);
    throw err;
  }

  console.log('MongoDB connecting...');
  cachedPromise = mongoose
    .connect(connectionString)
    .then((conn) => {
      console.log('MongoDB connected successfully.');
      console.log(`Database name: ${conn.connection.name} (host: ${conn.connection.host})`);
      return conn;
    })
    .catch((err) => {
      cachedPromise = null;
      const msg = String(err.message || '');
      if (msg.includes('SSL alert number 80') || msg.includes('tlsv1 alert internal error')) {
        const friendly = new Error(
          'MongoDB Atlas rejected the TLS connection (SSL alert 80). Please allowlist your current IP in MongoDB Atlas Network Access (or disable VPN/TLS inspection) and try again.'
        );
        friendly.statusCode = 503;
        console.error('MongoDB connection failed:', friendly.message);
        throw friendly;
      }
      // Log safe error message only (never connection string or password)
      console.error('MongoDB connection failed:', msg);
      throw err;
    });
  return cachedPromise;
};

module.exports = connectDB;
