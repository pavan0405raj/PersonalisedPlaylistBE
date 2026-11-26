const { body, param } = require('express-validator');

const createPlaylistValidator = [
  body('name')
    .isString()
    .trim()
    .notEmpty()
    .withMessage('Playlist name is required.')
    .isLength({ max: 120 })
    .withMessage('Playlist name cannot exceed 120 characters.'),
  body('description').optional().isString().trim().isLength({ max: 300 }),
  body('categoryId').optional({ nullable: true }).isMongoId().withMessage('Invalid categoryId.'),
  body('songIds').optional().isArray().withMessage('songIds must be an array.'),
  body('songIds.*').optional().isMongoId().withMessage('Each songId must be a valid MongoDB ObjectId.'),
  body('isPublic').optional().isBoolean()
];

const updatePlaylistValidator = [
  param('id').isMongoId().withMessage('Invalid playlist ID.'),
  body('name').optional().isString().trim().notEmpty().isLength({ max: 120 }),
  body('description').optional().isString().trim().isLength({ max: 300 }),
  body('categoryId').optional({ nullable: true }).isMongoId().withMessage('Invalid categoryId.'),
  body('songIds').optional().isArray(),
  body('songIds.*').optional().isMongoId(),
  body('isPublic').optional().isBoolean()
];

const playlistIdParam = [
  param('id').isMongoId().withMessage('Invalid playlist ID.')
];

module.exports = {
  createPlaylistValidator,
  updatePlaylistValidator,
  playlistIdParam
};

