const express = require('express');
const rateLimit = require('express-rate-limit');
const adminAuthController = require('../controllers/adminAuthController');
const categoryController = require('../controllers/categoryController');
const playlistController = require('../controllers/playlistController');
const importerController = require('../controllers/importerController');
const youtubeController = require('../controllers/youtubeController');
const { songController } = require('../controllers/songController');
const { requireAdminAuth } = require('../middleware/adminAuth');
const upload = require('../middleware/upload');
const validate = require('../middleware/validate');
const { loginValidator } = require('../validators/authValidators');
const {
  mongoIdParam,
  updateSongValidator,
  bulkDeleteValidator
} = require('../validators/songValidators');
const {
  createCategoryValidator,
  updateCategoryValidator,
  categoryIdParam
} = require('../validators/categoryValidators');
const {
  createPlaylistValidator,
  updatePlaylistValidator,
  playlistIdParam
} = require('../validators/playlistValidators');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many login attempts. Please wait 15 minutes and try again.',
    code: 'RATE_LIMITED'
  }
});

const multiUpload = upload.fields([
  { name: 'songs', maxCount: 40 },
  { name: 'song', maxCount: 1 },
  { name: 'files', maxCount: 40 },
  { name: 'file', maxCount: 40 }
]);

// Auth routes
router.post('/login', loginLimiter, loginValidator, validate, adminAuthController.login);
router.post('/logout', adminAuthController.logout);
router.get('/me', requireAdminAuth, adminAuthController.me);

// Storage stats
router.get('/storage/stats', requireAdminAuth, songController.getStorageStats);

// Protected admin song routes
router.get('/songs', requireAdminAuth, songController.listSongs);
router.post('/songs/upload', requireAdminAuth, multiUpload, songController.uploadSongs);
router.post('/songs/bulk-upload', requireAdminAuth, multiUpload, songController.uploadSongs);
router.delete('/songs/bulk-delete', requireAdminAuth, bulkDeleteValidator, validate, songController.bulkDeleteSongs);
router.put('/songs/:id', requireAdminAuth, updateSongValidator, validate, songController.updateSong);
router.delete('/songs/:id', requireAdminAuth, mongoIdParam, validate, songController.deleteSong);

// YouTube Catalogue Manager routes
router.get('/youtube/search', requireAdminAuth, youtubeController.searchYouTube);
router.post('/youtube/verify', requireAdminAuth, youtubeController.verifyYouTubeVideo);
router.post('/youtube/songs', requireAdminAuth, youtubeController.addYouTubeSong);
router.post('/youtube/bulk-add', requireAdminAuth, youtubeController.bulkAddYouTubeSongs);
router.post('/youtube/recheck', requireAdminAuth, youtubeController.recheckAvailability);
router.delete('/youtube/unavailable', requireAdminAuth, youtubeController.removeUnavailable);

// Online Music Library Importer routes
router.get('/import/presets', requireAdminAuth, importerController.getPresets);
router.get('/import/search', requireAdminAuth, importerController.searchOnline);
router.post('/import/jobs', requireAdminAuth, importerController.startImport);
router.get('/import/jobs', requireAdminAuth, importerController.listJobs);
router.get('/import/jobs/:jobId', requireAdminAuth, importerController.getJob);
router.post('/import/jobs/:jobId/cancel', requireAdminAuth, importerController.cancelJob);
router.post('/import/jobs/:jobId/retry', requireAdminAuth, importerController.retryJob);

// Protected admin category routes
router.post('/categories', requireAdminAuth, createCategoryValidator, validate, categoryController.createCategory);
router.put('/categories/:id', requireAdminAuth, updateCategoryValidator, validate, categoryController.updateCategory);
router.delete('/categories/:id', requireAdminAuth, categoryIdParam, validate, categoryController.deleteCategory);

// Protected admin playlist routes
router.post('/playlists', requireAdminAuth, createPlaylistValidator, validate, playlistController.createPlaylist);
router.put('/playlists/:id', requireAdminAuth, updatePlaylistValidator, validate, playlistController.updatePlaylist);
router.delete('/playlists/:id', requireAdminAuth, playlistIdParam, validate, playlistController.deletePlaylist);

module.exports = router;
