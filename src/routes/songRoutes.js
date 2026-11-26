const express = require('express');
const { songController } = require('../controllers/songController');
const { mongoIdParam, searchSongsValidator } = require('../validators/songValidators');
const validate = require('../middleware/validate');

const router = express.Router();

router.get('/', songController.listSongs);
router.get('/search', searchSongsValidator, validate, songController.searchSongs);
router.get('/sections', songController.getCuratedSections);
router.get('/favorites', songController.getFavorites);
router.get('/recent', songController.getRecentlyPlayed);
router.get('/category/:slug', songController.getSongsByCategorySlug);
router.get('/:id', mongoIdParam, validate, songController.getSongById);
router.patch('/:id/favorite', mongoIdParam, validate, songController.toggleFavorite);
router.post('/:id/play', mongoIdParam, validate, songController.recordPlay);

module.exports = router;
