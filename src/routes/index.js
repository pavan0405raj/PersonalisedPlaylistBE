const express = require('express');
const requireDb = require('../middleware/requireDb');
const healthRoutes = require('./healthRoutes');
const categoryRoutes = require('./categoryRoutes');
const songRoutes = require('./songRoutes');
const playlistRoutes = require('./playlistRoutes');
const adminRoutes = require('./adminRoutes');

const router = express.Router();

router.use('/health', healthRoutes);
router.use(requireDb);
router.use('/categories', categoryRoutes);
router.use('/songs', songRoutes);
router.use('/playlists', playlistRoutes);
router.use('/admin', adminRoutes);

module.exports = router;

