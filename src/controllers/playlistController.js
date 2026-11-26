const playlistService = require('../services/playlistService');
const asyncHandler = require('../utils/asyncHandler');

const listPlaylists = asyncHandler(async (req, res) => {
  const includePrivate = req.query.includePrivate === 'true';
  const playlists = await playlistService.listPlaylists({ includePrivate });
  res.json({ success: true, data: playlists });
});

const getPlaylistById = asyncHandler(async (req, res) => {
  const playlist = await playlistService.getPlaylistById(req.params.id);
  res.json({ success: true, data: playlist });
});

const createPlaylist = asyncHandler(async (req, res) => {
  const playlist = await playlistService.createPlaylist(req.body || {});
  res.status(201).json({ success: true, data: playlist });
});

const updatePlaylist = asyncHandler(async (req, res) => {
  const playlist = await playlistService.updatePlaylist(req.params.id, req.body || {});
  res.json({ success: true, data: playlist });
});

const deletePlaylist = asyncHandler(async (req, res) => {
  const result = await playlistService.deletePlaylist(req.params.id);
  res.json({ success: true, data: result });
});

module.exports = {
  listPlaylists,
  getPlaylistById,
  createPlaylist,
  updatePlaylist,
  deletePlaylist
};

