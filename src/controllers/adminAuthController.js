const { env } = require('../config/env');
const { COOKIE_NAME, safeStringEqual, signAdminToken } = require('../middleware/adminAuth');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');

const login = asyncHandler(async (req, res) => {
  if (!env.adminPassword) {
    throw AppError.serviceUnavailable('ADMIN_PASSWORD is not configured on the server.');
  }

  const { password } = req.body;
  if (!safeStringEqual(password, env.adminPassword)) {
    throw AppError.unauthorized('Incorrect admin password.');
  }

  const token = signAdminToken();

  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
    secure: env.nodeEnv === 'production',
    maxAge: 12 * 60 * 60 * 1000
  });

  res.json({
    success: true,
    token,
    admin: { role: 'admin' },
    expiresIn: env.jwtExpiresIn
  });
});

const logout = asyncHandler(async (req, res) => {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: env.nodeEnv === 'production' ? 'none' : 'lax',
    secure: env.nodeEnv === 'production'
  });

  res.json({ success: true, message: 'Logged out successfully.' });
});

const me = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    authenticated: true,
    admin: {
      role: req.admin.role,
      iat: req.admin.iat,
      exp: req.admin.exp
    }
  });
});

module.exports = {
  login,
  logout,
  me
};

