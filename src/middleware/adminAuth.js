const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const AppError = require('../utils/AppError');

const COOKIE_NAME = 'wedding_admin_token';

function safeStringEqual(a = '', b = '') {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getJwtSecret() {
  if (!env.jwtSecret) {
    throw AppError.serviceUnavailable('JWT_SECRET is not configured on the server.');
  }
  return env.jwtSecret;
}

function signAdminToken() {
  return jwt.sign({ role: 'admin' }, getJwtSecret(), {
    expiresIn: env.jwtExpiresIn
  });
}

function extractToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  return null;
}

function requireAdminAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return next(AppError.unauthorized('Admin authentication token is required.'));
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (decoded?.role !== 'admin') {
      return next(AppError.forbidden('Insufficient permissions.'));
    }
    req.admin = decoded;
    return next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    return next(AppError.unauthorized('Admin session expired or invalid. Please log in again.'));
  }
}

module.exports = {
  COOKIE_NAME,
  safeStringEqual,
  signAdminToken,
  requireAdminAuth
};

