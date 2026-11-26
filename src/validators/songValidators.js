const { body, param, query } = require('express-validator');

const mongoIdParam = [
  param('id').isMongoId().withMessage('Invalid song ID.')
];

const updateSongValidator = [
  ...mongoIdParam,
  body('title')
    .optional()
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Title cannot be empty.')
    .isLength({ max: 200 })
    .withMessage('Title cannot exceed 200 characters.'),
  body('artist')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 200 })
    .withMessage('Artist cannot exceed 200 characters.'),
  body('album')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 200 })
    .withMessage('Album cannot exceed 200 characters.'),
  body('releaseYear')
    .optional({ nullable: true, checkFalsy: true })
    .isInt({ min: 1900, max: 2100 })
    .withMessage('Release year must be between 1900 and 2100.'),
  body('mood')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 80 }),
  body('language')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 60 }),
  body('duration')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Duration must be a non-negative number.'),
  body('isFavorite')
    .optional()
    .isBoolean()
    .withMessage('isFavorite must be a boolean.'),
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be a boolean.')
];

const bulkDeleteValidator = [
  body('ids')
    .isArray({ min: 1 })
    .withMessage('ids must be a non-empty array of song IDs.'),
  body('ids.*').isMongoId().withMessage('Each song ID must be a valid MongoDB ObjectId.')
];

const searchSongsValidator = [
  query('q').optional().isString().trim().isLength({ max: 120 }),
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 })
];

module.exports = {
  mongoIdParam,
  updateSongValidator,
  bulkDeleteValidator,
  searchSongsValidator
};
