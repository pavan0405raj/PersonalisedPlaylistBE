const mongoose = require('mongoose');
const { Song, Playlist, PlayHistory } = require('../models');
const AppError = require('../utils/AppError');
const categoryService = require('./categoryService');
const { storageService: defaultStorageService } = require('./storageService');

const CURATION_SECTION_DEFS = [
  { id: 'best-of-the-best', label: 'Best of the Best', icon: '⭐' },
  { id: 'most-popular', label: 'Most Popular', icon: '🔥' },
  { id: 'dance-floor-hits', label: 'Dance Floor Hits', icon: '💃' },
  { id: 'romantic-picks', label: 'Romantic Picks', icon: '❤️' },
  { id: 'emotional-picks', label: 'Emotional Picks', icon: '🥹' },
  { id: 'new-and-trending', label: 'New & Trending', icon: '🆕' },
  { id: 'wedding-essentials', label: 'Wedding Essentials', icon: '👑' }
];

function escapeRegex(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function extractAudioDuration(buffer, mimeType) {
  try {
    const mm = await import('music-metadata');
    const metadata = await mm.parseBuffer(buffer, { mimeType });
    const seconds = metadata?.format?.duration;
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : 0;
  } catch {
    return 0;
  }
}

function buildSortSpec(sort = 'playable_first') {
  switch (sort) {
    case 'oldest':
      return { uploadedAt: 1, _id: 1 };
    case 'title':
      return { title: 1, _id: 1 };
    case 'popular':
      return { playCount: -1, audioStatus: 1, uploadedAt: -1 };
    case 'recent_played':
      return { lastPlayedAt: -1, uploadedAt: -1 };
    case 'newest':
      return { uploadedAt: -1, _id: -1 };
    case 'playable_first':
    default:
      return { audioStatus: 1, sourceType: 1, uploadedAt: -1, _id: -1 };
  }
}

function normalizeTags(tags) {
  if (Array.isArray(tags)) {
    return tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 15);
  }
  if (typeof tags === 'string') {
    return tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 15);
  }
  return undefined;
}

function isSongRecordPlayable(song) {
  if (!song || song.audioStatus !== 'available') return false;
  if (song.sourceType === 'youtube') {
    return Boolean(song.youtubeVideoId && song.embedStatus === 'verified');
  }
  return Boolean(song.publicUrl);
}

function createSongService(storageService = defaultStorageService) {
  async function listSongs({
    search = '',
    category = '',
    favorite,
    sourceType = 'all',
    curationSection = '',
    audioStatus = 'all',
    includeInactive = false,
    page = 1,
    limit = 20,
    sort = 'playable_first'
  } = {}) {
    const filter = {};

    if (!includeInactive) {
      filter.isActive = true;
    }

    if (sourceType && sourceType !== 'all') {
      if (!['upload', 'youtube'].includes(sourceType)) {
        throw AppError.badRequest('sourceType must be upload, youtube, or all.');
      }
      if (sourceType === 'upload') {
        filter.$and = filter.$and || [];
        filter.$and.push({
          $or: [{ sourceType: 'upload' }, { sourceType: { $exists: false } }]
        });
      } else {
        filter.sourceType = sourceType;
      }
    }

    if (curationSection && curationSection !== 'all') {
      filter.curationSections = curationSection;
    }

    if (audioStatus && audioStatus !== 'all') {
      if (!['available', 'unavailable'].includes(audioStatus)) {
        throw AppError.badRequest('audioStatus must be available, unavailable, or all.');
      }
      filter.audioStatus = audioStatus;
    }

    if (category && category !== 'all') {
      const catDoc = await categoryService.resolveCategory(category);
      filter.categoryId = catDoc._id;
    }

    if (favorite === true || favorite === 'true') {
      filter.isFavorite = true;
    } else if (favorite === false || favorite === 'false') {
      filter.isFavorite = false;
    }

    const trimmed = String(search || '').trim();
    if (trimmed) {
      const regex = new RegExp(escapeRegex(trimmed), 'i');
      filter.$or = [
        { title: regex },
        { artist: regex },
        { album: regex },
        { mood: regex },
        { language: regex },
        { tags: regex },
        { categorySlug: regex }
      ];
    }

    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
    const skip = (safePage - 1) * safeLimit;

    const [songs, total] = await Promise.all([
      Song.find(filter)
        .populate('categoryId', 'name slug icon')
        .sort(buildSortSpec(sort))
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      Song.countDocuments(filter)
    ]);

    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    return {
      songs,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages,
        hasNextPage: safePage < totalPages,
        hasPrevPage: safePage > 1
      }
    };
  }

  async function searchSongs({
    q = '',
    category = '',
    sourceType = 'all',
    audioStatus = 'all',
    page = 1,
    limit = 20
  } = {}) {
    return listSongs({ search: q, category, sourceType, audioStatus, page, limit });
  }

  async function getSongsByCategorySlug(
    slug,
    { page = 1, limit = 50, sort = 'playable_first', sourceType = 'all', audioStatus = 'all' } = {}
  ) {
    const category = await categoryService.resolveCategory(slug);
    const result = await listSongs({
      category: category._id,
      sourceType,
      audioStatus,
      page,
      limit,
      sort
    });
    return {
      category,
      ...result
    };
  }

  async function getFavorites({ page = 1, limit = 50 } = {}) {
    return listSongs({ favorite: true, page, limit });
  }

  async function getCuratedSections() {
    const counts = await Song.aggregate([
      { $match: { isActive: true, curationSections: { $exists: true, $ne: [] } } },
      { $unwind: '$curationSections' },
      {
        $group: {
          _id: '$curationSections',
          total: { $sum: 1 },
          playable: {
            $sum: { $cond: [{ $eq: ['$audioStatus', 'available'] }, 1, 0] }
          }
        }
      }
    ]);

    const map = new Map(counts.map((c) => [c._id, c]));
    return CURATION_SECTION_DEFS.map((sec) => ({
      ...sec,
      total: map.get(sec.id)?.total || 0,
      playable: map.get(sec.id)?.playable || 0
    }));
  }

  async function getSongById(id) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.badRequest('Invalid song ID.');
    }

    const song = await Song.findById(id).populate('categoryId', 'name slug icon').lean();
    if (!song) {
      throw AppError.notFound('Song not found.');
    }
    return song;
  }

  async function uploadSongs({ files = [], body = {} }) {
    if (!files.length) {
      throw AppError.badRequest('Please select at least one audio file to upload.');
    }

    const categoryIdentifier = body.categoryId || body.categorySlug || body.category;
    const categoryDoc = await categoryService.resolveCategory(categoryIdentifier);
    const allowDuplicate = body.allowDuplicate === true || body.allowDuplicate === 'true';

    const created = [];

    for (const file of files) {
      if (!allowDuplicate && file.originalname && file.size > 0) {
        const duplicate = await Song.findOne({
          categoryId: categoryDoc._id,
          originalFileName: file.originalname,
          fileSize: file.size,
          isActive: true
        });
        if (duplicate) {
          throw AppError.conflict(
            `"${file.originalname}" is already uploaded in "${categoryDoc.name}".`
          );
        }
      }

      const detectedDuration =
        files.length === 1 && Number(body.duration) > 0
          ? Math.round(Number(body.duration))
          : await extractAudioDuration(file.buffer, file.mimetype);

      const uploaded = await storageService.uploadAudioFile({
        buffer: file.buffer,
        originalName: file.originalname,
        mimeType: file.mimetype || 'audio/mpeg'
      });

      const baseTitle = file.originalname.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const title =
        files.length === 1 && body.title && String(body.title).trim()
          ? String(body.title).trim()
          : baseTitle || 'Untitled Track';

      const parsedTags = normalizeTags(body.tags) || [];
      const releaseYear = body.releaseYear ? Number.parseInt(body.releaseYear, 10) : null;

      try {
        const song = await Song.create({
          title,
          artist: (body.artist && String(body.artist).trim()) || 'Unknown artist',
          album: (body.album && String(body.album).trim()) || '',
          releaseYear: Number.isFinite(releaseYear) ? releaseYear : null,
          categoryId: categoryDoc._id,
          categorySlug: categoryDoc.slug,
          tags: parsedTags,
          mood: (body.mood && String(body.mood).trim()) || '',
          language: (body.language && String(body.language).trim()) || 'Hindi',
          sourceType: 'upload',
          source: (body.source && String(body.source).trim()) || 'Admin Upload',
          license: (body.license && String(body.license).trim()) || '',
          embedStatus: 'not_applicable',
          audioStatus: 'available',
          storagePath: uploaded.storagePath,
          publicUrl: uploaded.publicUrl,
          originalFileName: file.originalname,
          mimeType: uploaded.mimeType || file.mimetype || 'audio/mpeg',
          fileSize: file.size,
          duration: detectedDuration,
          coverImage: (body.coverImage && String(body.coverImage).trim()) || '',
          isActive: body.isActive !== undefined ? body.isActive !== 'false' && body.isActive !== false : true,
          uploadedAt: new Date()
        });

        await song.populate('categoryId', 'name slug icon');
        created.push(song);
      } catch (err) {
        await storageService.deleteAudioFile(uploaded.storagePath).catch(() => {});
        throw err;
      }
    }

    return created;
  }

  async function updateSong(id, updates = {}) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.badRequest('Invalid song ID.');
    }

    const song = await Song.findById(id);
    if (!song) {
      throw AppError.notFound('Song not found.');
    }

    if (updates.title !== undefined) song.title = String(updates.title).trim();
    if (updates.artist !== undefined) song.artist = String(updates.artist).trim() || 'Unknown artist';
    if (updates.album !== undefined) song.album = String(updates.album).trim();
    if (updates.releaseYear !== undefined) {
      song.releaseYear =
        updates.releaseYear === null || updates.releaseYear === ''
          ? null
          : Number.parseInt(updates.releaseYear, 10);
    }
    if (updates.mood !== undefined) song.mood = String(updates.mood).trim();
    if (updates.language !== undefined) song.language = String(updates.language).trim();
    if (updates.tags !== undefined) song.tags = normalizeTags(updates.tags) || [];
    if (updates.curationSections !== undefined && Array.isArray(updates.curationSections)) {
      song.curationSections = updates.curationSections.map((s) => String(s).trim()).filter(Boolean);
    }
    if (updates.coverImage !== undefined) song.coverImage = String(updates.coverImage).trim();
    if (updates.duration !== undefined) song.duration = Number(updates.duration);
    if (updates.isFavorite !== undefined) song.isFavorite = Boolean(updates.isFavorite);
    if (updates.isActive !== undefined) song.isActive = Boolean(updates.isActive);

    const categoryIdentifier = updates.categoryId || updates.categorySlug || updates.category;
    if (categoryIdentifier !== undefined) {
      const categoryDoc = await categoryService.resolveCategory(categoryIdentifier);
      song.categoryId = categoryDoc._id;
      song.categorySlug = categoryDoc.slug;
    }

    await song.save();
    await song.populate('categoryId', 'name slug icon');
    return song;
  }

  async function deleteSong(id) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.badRequest('Invalid song ID.');
    }

    const song = await Song.findById(id);
    if (!song) {
      throw AppError.notFound('Song not found.');
    }

    if (song.sourceType !== 'youtube' && song.storagePath && !song.storagePath.startsWith('sample/')) {
      await storageService.deleteAudioFile(song.storagePath);
    }

    await Promise.all([
      song.deleteOne(),
      Playlist.updateMany({ songIds: song._id }, { $pull: { songIds: song._id } }),
      PlayHistory.deleteMany({ songId: song._id })
    ]);

    return { deleted: true, id: song._id, storagePath: song.storagePath };
  }

  async function bulkDeleteSongs(ids = []) {
    if (!Array.isArray(ids) || !ids.length) {
      throw AppError.badRequest('Please provide at least one song ID to delete.');
    }

    const invalid = ids.find((id) => !mongoose.Types.ObjectId.isValid(id));
    if (invalid) {
      throw AppError.badRequest(`Invalid song ID: "${invalid}".`);
    }

    const songs = await Song.find({ _id: { $in: ids } });
    if (!songs.length) {
      throw AppError.notFound('No matching songs found for deletion.');
    }

    const storagePaths = songs
      .filter((s) => s.sourceType !== 'youtube')
      .map((s) => s.storagePath)
      .filter((p) => p && !p.startsWith('sample/'));

    if (storagePaths.length) {
      await storageService.deleteAudioFiles(storagePaths);
    }

    const deletedIds = songs.map((s) => s._id);
    await Promise.all([
      Song.deleteMany({ _id: { $in: deletedIds } }),
      Playlist.updateMany({ songIds: { $in: deletedIds } }, { $pull: { songIds: { $in: deletedIds } } }),
      PlayHistory.deleteMany({ songId: { $in: deletedIds } })
    ]);

    return {
      deletedCount: deletedIds.length,
      deletedIds
    };
  }

  async function toggleFavorite(id, explicitFavorite) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.badRequest('Invalid song ID.');
    }

    const song = await Song.findById(id);
    if (!song) {
      throw AppError.notFound('Song not found.');
    }

    song.isFavorite =
      typeof explicitFavorite === 'boolean' ? explicitFavorite : !song.isFavorite;
    await song.save();
    await song.populate('categoryId', 'name slug icon');
    return song;
  }

  async function recordPlay(id) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw AppError.badRequest('Invalid song ID.');
    }

    const existing = await Song.findById(id).lean();
    if (!existing) {
      throw AppError.notFound('Song not found.');
    }
    if (!isSongRecordPlayable(existing)) {
      throw AppError.badRequest('Audio is unavailable for this track.');
    }

    const now = new Date();
    const song = await Song.findByIdAndUpdate(
      id,
      { $inc: { playCount: 1 }, $set: { lastPlayedAt: now } },
      { new: true }
    ).populate('categoryId', 'name slug icon');

    await PlayHistory.create({ songId: song._id, playedAt: now });
    return song;
  }

  async function getRecentlyPlayed(limit = 20) {
    const safeLimit = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20));

    const recent = await PlayHistory.aggregate([
      { $sort: { playedAt: -1 } },
      {
        $group: {
          _id: '$songId',
          lastPlayedAt: { $first: '$playedAt' }
        }
      },
      { $sort: { lastPlayedAt: -1 } },
      { $limit: safeLimit },
      {
        $lookup: {
          from: Song.collection.name,
          localField: '_id',
          foreignField: '_id',
          as: 'songDoc'
        }
      },
      { $unwind: '$songDoc' },
      {
        $match: {
          'songDoc.isActive': true,
          'songDoc.audioStatus': 'available'
        }
      },
      {
        $replaceRoot: {
          newRoot: {
            $mergeObjects: ['$songDoc', { lastPlayedAt: '$lastPlayedAt' }]
          }
        }
      }
    ]);

    return Song.populate(recent, { path: 'categoryId', select: 'name slug icon' });
  }

  async function getStorageStats() {
    const [stats] = await Song.aggregate([
      {
        $group: {
          _id: null,
          totalTracks: { $sum: 1 },
          availableTracks: {
            $sum: { $cond: [{ $eq: ['$audioStatus', 'available'] }, 1, 0] }
          },
          unavailableTracks: {
            $sum: { $cond: [{ $eq: ['$audioStatus', 'unavailable'] }, 1, 0] }
          },
          uploadTracks: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$sourceType', 'upload'] }, { $eq: ['$audioStatus', 'available'] }] },
                1,
                0
              ]
            }
          },
          youtubeVerifiedTracks: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$sourceType', 'youtube'] }, { $eq: ['$audioStatus', 'available'] }] },
                1,
                0
              ]
            }
          },
          totalBytesStored: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$sourceType', 'upload'] }, { $eq: ['$audioStatus', 'available'] }] },
                '$fileSize',
                0
              ]
            }
          }
        }
      }
    ]);

    return {
      bucket: storageService.getBucket(),
      maxFileSizeBytes: 30 * 1024 * 1024,
      totalTracks: stats?.totalTracks || 0,
      availableTracks: stats?.availableTracks || 0,
      unavailableTracks: stats?.unavailableTracks || 0,
      uploadTracks: stats?.uploadTracks || 0,
      youtubeVerifiedTracks: stats?.youtubeVerifiedTracks || 0,
      totalBytesStored: stats?.totalBytesStored || 0
    };
  }

  return {
    listSongs,
    searchSongs,
    getSongsByCategorySlug,
    getFavorites,
    getCuratedSections,
    getSongById,
    uploadSongs,
    updateSong,
    deleteSong,
    bulkDeleteSongs,
    toggleFavorite,
    recordPlay,
    getRecentlyPlayed,
    getStorageStats
  };
}

module.exports = {
  createSongService,
  songService: createSongService(),
  CURATION_SECTION_DEFS
};
