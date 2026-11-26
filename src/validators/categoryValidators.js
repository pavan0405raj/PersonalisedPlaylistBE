const { body, param } = require('express-validator');

const createCategoryValidator = [
  body('name')
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Category name is required.')
    .isLength({ max: 100 })
    .withMessage('Category name cannot exceed 100 characters.'),
  body('description')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 300 })
    .withMessage('Description cannot exceed 300 characters.'),
  body('icon')
    .optional()
    .isString()
    .trim()
    .isLength({ max: 16 }),
  body('sortOrder')
    .optional()
    .isInt()
    .withMessage('sortOrder must be an integer.'),
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be a boolean.')
];

const updateCategoryValidator = [
  param('id').isMongoId().withMessage('Invalid category ID.'),
  body('name')
    .optional()
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Category name cannot be empty.')
    .isLength({ max: 100 }),
  body('description').optional().isString().trim().isLength({ max: 300 }),
  body('icon').optional().isString().trim().isLength({ max: 16 }),
  body('sortOrder').optional().isInt(),
  body('isActive').optional().isBoolean()
];

const categoryIdParam = [
  param('id').isMongoId().withMessage('Invalid category ID.')
];

module.exports = {
  createCategoryValidator,
  updateCategoryValidator,
  categoryIdParam
};

