const multer = require('multer');
const AppError = require('../utils/AppError');

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {})
    });
  }

  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Audio file exceeds the 50 MB size limit.'
        : err.code === 'LIMIT_FILE_COUNT'
          ? 'Too many audio files in a single upload (max 40).'
          : err.message;
    return res.status(400).json({
      success: false,
      error: message,
      code: err.code
    });
  }

  if (err?.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((item) => ({
      field: item.path,
      message: item.message
    }));
    return res.status(400).json({
      success: false,
      error: details[0]?.message || 'Validation failed.',
      code: 'VALIDATION_ERROR',
      details
    });
  }

  if (err?.name === 'CastError') {
    return res.status(400).json({
      success: false,
      error: `Invalid ${err.path || 'identifier'}.`,
      code: 'INVALID_ID'
    });
  }

  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
    return res.status(409).json({
      success: false,
      error: fields.length
        ? `Duplicate record: ${fields.join(', ')} already exists.`
        : 'Duplicate record already exists.',
      code: 'DUPLICATE_RECORD'
    });
  }

  if (
    err?.name === 'MongoNetworkError' ||
    err?.name === 'MongoServerSelectionError' ||
    err?.name === 'MongooseServerSelectionError'
  ) {
    return res.status(503).json({
      success: false,
      error: 'Database connection unavailable. Check MongoDB Atlas connectivity.',
      code: 'DATABASE_UNAVAILABLE'
    });
  }

  console.error('Unhandled API error:', err);
  return res.status(500).json({
    success: false,
    error: 'Internal server error.',
    code: 'INTERNAL_ERROR'
  });
}

module.exports = errorHandler;

