// MEMBER 1 — BILWANATH (252U1R7095): MongoDB connection (db.js)
// Establishes the Mongoose connection using MONGODB_URI from .env.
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
    throw new Error('MONGODB_URI is not set. Copy .env.example to .env and set your MongoDB connection string.');
  }
  cachedPromise = mongoose.connect(connectionString).then((conn) => {
    console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  }).catch((err) => {
    cachedPromise = null;
    throw err;
  });
  return cachedPromise;
};

module.exports = connectDB;
