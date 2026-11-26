const mongoose = require('mongoose');
const { Playlist, Song, Category } = require('../models');
const AppError = require('../utils/AppError');

async function validateSongIds(songIds = []) {
  if (!Array.isArray(songIds)) {
    throw AppError.badRequest('songIds must be an array.');
  }

  const normalized = songIds.map(String);
  const invalid = normalized.find((id) => !mongoose.Types.ObjectId.isValid(id));
  if (invalid) {
    throw AppError.badRequest(`Invalid song ID: "${invalid}".`);
  }

  if (!normalized.length) return [];

  const existing = await Song.find({ _id: { $in: normalized }, isActive: true })
    .select('_id')
    .lean();
  const validSet = new Set(existing.map((s) => String(s._id)));
  return normalized.filter((id) => validSet.has(id));
}

function populatePlaylistQuery(query) {
  return query
    .populate('categoryId', 'name slug icon')
    .populate({
      path: 'songIds',
      match: { isActive: true },
      populate: { path: 'categoryId', select: 'name slug icon' }
    });
}

async function listPlaylists({ includePrivate = false } = {}) {
  const filter = includePrivate ? {} : { isPublic: true };
  const playlists = await populatePlaylistQuery(
    Playlist.find(filter).sort({ updatedAt: -1 })
  ).lean();

  return playlists.map((playlist) => ({
    ...playlist,
    songIds: (playlist.songIds || []).filter(Boolean)
  }));
}

async function getPlaylistById(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw AppError.badRequest('Invalid playlist ID.');
  }

  const playlist = await populatePlaylistQuery(Playlist.findById(id)).lean();
  if (!playlist) {
    throw AppError.notFound('Playlist not found.');
  }

  playlist.songIds = (playlist.songIds || []).filter(Boolean);
  return playlist;
}

async function createPlaylist({ name, description = '', categoryId = null, songIds = [], isPublic = true }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw AppError.badRequest('Playlist name is required.');
  }

  const existing = await Playlist.findOne({ name: cleanName });
  if (existing) {
    throw AppError.conflict(`Playlist "${cleanName}" already exists.`);
  }

  let resolvedCategoryId = null;
  if (categoryId) {
    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      throw AppError.badRequest('Invalid categoryId.');
    }
    const categoryExists = await Category.exists({ _id: categoryId });
    if (!categoryExists) {
      throw AppError.notFound('Referenced category not found.');
    }
    resolvedCategoryId = categoryId;
  }

  const validSongIds = await validateSongIds(songIds);
  const playlist = await Playlist.create({
    name: cleanName,
    description: String(description || '').trim(),
    categoryId: resolvedCategoryId,
    songIds: validSongIds,
    isPublic: Boolean(isPublic)
  });

  return getPlaylistById(playlist._id);
}

async function updatePlaylist(id, updates = {}) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw AppError.badRequest('Invalid playlist ID.');
  }

  const playlist = await Playlist.findById(id);
  if (!playlist) {
    throw AppError.notFound('Playlist not found.');
  }

  if (updates.name !== undefined) {
    playlist.name = String(updates.name).trim();
  }
  if (updates.description !== undefined) {
    playlist.description = String(updates.description).trim();
  }
  if (updates.isPublic !== undefined) {
    playlist.isPublic = Boolean(updates.isPublic);
  }
  if (updates.categoryId !== undefined) {
    if (!updates.categoryId) {
      playlist.categoryId = null;
    } else {
      if (!mongoose.Types.ObjectId.isValid(updates.categoryId)) {
        throw AppError.badRequest('Invalid categoryId.');
      }
      const exists = await Category.exists({ _id: updates.categoryId });
      if (!exists) {
        throw AppError.notFound('Referenced category not found.');
      }
      playlist.categoryId = updates.categoryId;
    }
  }
  if (updates.songIds !== undefined) {
    playlist.songIds = await validateSongIds(updates.songIds);
  }

  await playlist.save();
  return getPlaylistById(playlist._id);
}

async function deletePlaylist(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw AppError.badRequest('Invalid playlist ID.');
  }

  const playlist = await Playlist.findById(id);
  if (!playlist) {
    throw AppError.notFound('Playlist not found.');
  }

  await playlist.deleteOne();
  return { deleted: true, id: playlist._id };
}

module.exports = {
  listPlaylists,
  getPlaylistById,
  createPlaylist,
  updatePlaylist,
  deletePlaylist
};

