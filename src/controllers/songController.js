const { songService: defaultSongService } = require('../services/songService');
const asyncHandler = require('../utils/asyncHandler');

function extractFiles(req) {
  if (Array.isArray(req.files)) return req.files;
  if (req.files && typeof req.files === 'object') {
    return Object.values(req.files).flat();
  }
  if (req.file) return [req.file];
  return [];
}

function createSongController(songService = defaultSongService) {
  const listSongs = asyncHandler(async (req, res) => {
    const result = await songService.listSongs({
      search: req.query.search ?? req.query.q ?? '',
      category: req.query.category ?? '',
      favorite: req.query.favorite,
      sourceType: req.query.sourceType ?? 'all',
      curationSection: req.query.curationSection ?? req.query.section ?? '',
      audioStatus: req.query.audioStatus ?? 'all',
      includeInactive: req.query.includeInactive === 'true',
      page: req.query.page,
      limit: req.query.limit,
      sort: req.query.sort
    });
    res.json({ success: true, data: result.songs, pagination: result.pagination });
  });

  const searchSongs = asyncHandler(async (req, res) => {
    const result = await songService.searchSongs({
      q: req.query.q ?? '',
      category: req.query.category ?? '',
      sourceType: req.query.sourceType ?? 'all',
      audioStatus: req.query.audioStatus ?? 'all',
      page: req.query.page,
      limit: req.query.limit
    });
    res.json({ success: true, data: result.songs, pagination: result.pagination });
  });

  const getSongsByCategorySlug = asyncHandler(async (req, res) => {
    const result = await songService.getSongsByCategorySlug(req.params.slug, {
      page: req.query.page,
      limit: req.query.limit,
      sort: req.query.sort,
      sourceType: req.query.sourceType ?? 'all',
      audioStatus: req.query.audioStatus ?? 'all'
    });
    res.json({
      success: true,
      category: result.category,
      data: result.songs,
      pagination: result.pagination
    });
  });

  const getFavorites = asyncHandler(async (req, res) => {
    const result = await songService.getFavorites({
      page: req.query.page,
      limit: req.query.limit
    });
    res.json({ success: true, data: result.songs, pagination: result.pagination });
  });

  const getCuratedSections = asyncHandler(async (req, res) => {
    const sections = await songService.getCuratedSections();
    res.json({ success: true, data: sections });
  });

  const getRecentlyPlayed = asyncHandler(async (req, res) => {
    const songs = await songService.getRecentlyPlayed(req.query.limit);
    res.json({ success: true, data: songs });
  });

  const getSongById = asyncHandler(async (req, res) => {
    const song = await songService.getSongById(req.params.id);
    res.json({ success: true, data: song });
  });

  const uploadSongs = asyncHandler(async (req, res) => {
    const files = extractFiles(req);
    const songs = await songService.uploadSongs({
      files,
      body: req.body || {}
    });
    res.status(201).json({
      success: true,
      uploaded: songs.length,
      data: songs
    });
  });

  const updateSong = asyncHandler(async (req, res) => {
    const song = await songService.updateSong(req.params.id, req.body);
    res.json({ success: true, data: song });
  });

  const deleteSong = asyncHandler(async (req, res) => {
    const result = await songService.deleteSong(req.params.id);
    res.json({ success: true, data: result });
  });

  const bulkDeleteSongs = asyncHandler(async (req, res) => {
    const result = await songService.bulkDeleteSongs(req.body?.ids || []);
    res.json({ success: true, data: result });
  });

  const toggleFavorite = asyncHandler(async (req, res) => {
    const explicit =
      typeof req.body?.isFavorite === 'boolean' ? req.body.isFavorite : undefined;
    const song = await songService.toggleFavorite(req.params.id, explicit);
    res.json({ success: true, data: song });
  });

  const recordPlay = asyncHandler(async (req, res) => {
    const song = await songService.recordPlay(req.params.id);
    res.json({ success: true, data: song });
  });

  const getStorageStats = asyncHandler(async (req, res) => {
    const stats = await songService.getStorageStats();
    res.json({ success: true, data: stats });
  });

  return {
    listSongs,
    searchSongs,
    getSongsByCategorySlug,
    getFavorites,
    getCuratedSections,
    getRecentlyPlayed,
    getSongById,
    uploadSongs,
    updateSong,
    deleteSong,
    bulkDeleteSongs,
    toggleFavorite,
    recordPlay,
    getStorageStats
  };
}

module.exports = {
  createSongController,
  songController: createSongController()
};
