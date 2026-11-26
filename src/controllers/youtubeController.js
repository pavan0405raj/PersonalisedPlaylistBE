const youtubeService = require('../services/youtubeService');
const asyncHandler = require('../utils/asyncHandler');

const searchYouTube = asyncHandler(async (req, res) => {
  const result = await youtubeService.searchYouTube({
    q: req.query.q || '',
    artist: req.query.artist || '',
    category: req.query.category || '',
    limit: Number(req.query.limit) || 12
  });
  res.json({ success: true, ...result });
});

const verifyYouTubeVideo = asyncHandler(async (req, res) => {
  const check = await youtubeService.verifyYouTubeVideo(
    req.body?.videoIdOrUrl || req.query.v || ''
  );
  res.json({ success: true, data: check });
});

const addYouTubeSong = asyncHandler(async (req, res) => {
  const song = await youtubeService.addYouTubeSong(req.body || {});
  res.status(201).json({ success: true, data: song });
});

const bulkAddYouTubeSongs = asyncHandler(async (req, res) => {
  const result = await youtubeService.bulkAddYouTubeSongs({
    items: req.body?.items || [],
    categoryId: req.body?.categoryId,
    playlistId: req.body?.playlistId || null
  });
  res.status(201).json({ success: true, data: result });
});

const recheckAvailability = asyncHandler(async (req, res) => {
  const result = await youtubeService.recheckYouTubeAvailability({
    songIds: req.body?.songIds || [],
    limit: Number(req.body?.limit) || 50
  });
  res.json({ success: true, data: result });
});

const removeUnavailable = asyncHandler(async (req, res) => {
  const result = await youtubeService.removeUnavailableYouTubeSongs();
  res.json({ success: true, data: result });
});

module.exports = {
  searchYouTube,
  verifyYouTubeVideo,
  addYouTubeSong,
  bulkAddYouTubeSongs,
  recheckAvailability,
  removeUnavailable
};

