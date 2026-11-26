const express = require('express');
const playlistController = require('../controllers/playlistController');
const { playlistIdParam } = require('../validators/playlistValidators');
const validate = require('../middleware/validate');

const router = express.Router();

router.get('/', playlistController.listPlaylists);
router.get('/:id', playlistIdParam, validate, playlistController.getPlaylistById);

module.exports = router;

