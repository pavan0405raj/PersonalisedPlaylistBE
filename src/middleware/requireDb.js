const { isDbConnected } = require('../config/db');
const AppError = require('../utils/AppError');

function requireDb(req, res, next) {
  if (!isDbConnected()) {
    return next(
      AppError.serviceUnavailable(
        'MongoDB Atlas is not connected. Verify MONGODB_URI and cluster network access.'
      )
    );
  }
  return next();
}

module.exports = requireDb;

