const { validationResult } = require('express-validator');
const AppError = require('../utils/AppError');

function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) {
    return next();
  }

  const details = result.array().map((err) => ({
    field: err.path || err.param,
    message: err.msg
  }));

  return next(AppError.badRequest(details[0]?.message || 'Validation failed.', details));
}

module.exports = validate;

