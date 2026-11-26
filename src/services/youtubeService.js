const mongoose = require('mongoose');
const { env } = require('../config/env');
const { Song, Playlist } = require('../models');
const categoryService = require('./categoryService');
const AppError = require('../utils/AppError');

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const YT_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

function extractYouTubeVideoId(input = '') {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (YT_ID_REGEX.test(raw)) return raw;

  try {
    const parsed = new URL(raw);
    if (parsed.hostname.includes('youtu.be')) {
      const candidate = parsed.pathname.replace(/^\//, '').split('/')[0];
      return YT_ID_REGEX.test(candidate) ? candidate : null;
    }
    if (parsed.hostname.includes('youtube.com')) {
      const vParam = parsed.searchParams.get('v');
      if (vParam && YT_ID_REGEX.test(vParam)) return vParam;
      const parts = parsed.pathname.split('/').filter(Boolean);
      const embedIdx = parts.findIndex((p) => ['embed', 'shorts', 'live', 'v'].includes(p));
      if (embedIdx >= 0 && parts[embedIdx + 1] && YT_ID_REGEX.test(parts[embedIdx + 1])) {
        return parts[embedIdx + 1];
      }
    }
  } catch {
    return null;
  }

  return null;
}

function buildThumbnailUrl(videoId) {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function buildYouTubeUrl(videoId) {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

async function verifyYouTubeVideo(videoIdOrUrl) {
  const videoId = extractYouTubeVideoId(videoIdOrUrl);
  if (!videoId) {
    return {
      validFormat: false,
      videoId: null,
      playable: false,
      embedStatus: 'unavailable',
      reason: 'Invalid YouTube video ID or URL.'
    };
  }

  const youtubeUrl = buildYouTubeUrl(videoId);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(youtubeUrl)}&format=json`;
    const res = await fetch(oembedUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal
    });
    clearTimeout(timer);

    if (res.status === 401 || res.status === 403) {
      return {
        validFormat: true,
        videoId,
        playable: false,
        embedStatus: 'restricted',
        youtubeUrl,
        thumbnailUrl: buildThumbnailUrl(videoId),
        reason: 'Embedding is disabled by the video owner on YouTube.'
      };
    }

    if (!res.ok) {
      return {
        validFormat: true,
        videoId,
        playable: false,
        embedStatus: 'unavailable',
        youtubeUrl,
        thumbnailUrl: buildThumbnailUrl(videoId),
        reason: `YouTube returned status ${res.status} for this video.`
      };
    }

    const data = await res.json();
    return {
      validFormat: true,
      videoId,
      playable: true,
      embedStatus: 'verified',
      title: data.title || '',
      authorName: data.author_name || '',
      youtubeUrl,
      thumbnailUrl: data.thumbnail_url || buildThumbnailUrl(videoId),
      reason: ''
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      validFormat: true,
      videoId,
      playable: false,
      embedStatus: 'unverified',
      youtubeUrl,
      thumbnailUrl: buildThumbnailUrl(videoId),
      reason: err.message || 'Verification request timed out.'
    };
  }
}

function extractBalancedJson(source, startIndex) {
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = startIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(startIndex, i + 1);
      }
    }
  }
  return null;
}

function collectVideoRenderers(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectVideoRenderers(item, out);
    return out;
  }
  if (node.videoRenderer && node.videoRenderer.videoId) {
    out.push(node.videoRenderer);
    return out;
  }
  for (const key of Object.keys(node)) {
    collectVideoRenderers(node[key], out);
  }
  return out;
}

function parseDurationText(text = '') {
  const parts = String(text).trim().split(':').map(Number);
  if (!parts.length || parts.some(Number.isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

async function searchWithDataApi(query, limit = 12) {
  const searchUrl =
    'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true' +
    `&maxResults=${Math.min(20, Math.max(1, limit))}` +
    `&q=${encodeURIComponent(query)}` +
    `&key=${encodeURIComponent(env.youtubeApiKey)}`;

  const searchRes = await fetch(searchUrl);
  if (!searchRes.ok) {
    const errBody = await searchRes.text();
    throw AppError.serviceUnavailable(`YouTube Data API error: ${errBody.slice(0, 180)}`);
  }
  const searchJson = await searchRes.json();
  const ids = (searchJson.items || []).map((it) => it.id?.videoId).filter(Boolean);
  if (!ids.length) return [];

  const detailsUrl =
    'https://www.googleapis.com/youtube/v3/videos?part=snippet,status,contentDetails' +
    `&id=${encodeURIComponent(ids.join(','))}` +
    `&key=${encodeURIComponent(env.youtubeApiKey)}`;

  const detailsRes = await fetch(detailsUrl);
  const detailsJson = detailsRes.ok ? await detailsRes.json() : { items: [] };
  const detailsMap = new Map((detailsJson.items || []).map((v) => [v.id, v]));

  return (searchJson.items || []).map((item) => {
    const videoId = item.id.videoId;
    const detail = detailsMap.get(videoId);
    const embeddable = detail?.status?.embeddable !== false;
    return {
      youtubeVideoId: videoId,
      youtubeUrl: buildYouTubeUrl(videoId),
      title: item.snippet?.title || 'Untitled Video',
      channelTitle: item.snippet?.channelTitle || 'YouTube',
      artist: item.snippet?.channelTitle || 'YouTube',
      thumbnailUrl:
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        buildThumbnailUrl(videoId),
      duration: 0,
      playable: embeddable,
      embedStatus: embeddable ? 'verified' : 'restricted'
    };
  });
}

async function searchWithPublicFallback(query, limit = 12) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  let html = '';
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en-US,en;q=0.9'
      },
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) {
      throw new Error(`YouTube search returned HTTP ${res.status}`);
    }
    html = await res.text();
  } catch (err) {
    clearTimeout(timer);
    throw AppError.serviceUnavailable(`YouTube search request failed: ${err.message}`);
  }

  let candidates = [];
  const marker = 'var ytInitialData = ';
  const markerIdx = html.indexOf(marker);
  if (markerIdx >= 0) {
    const jsonStart = html.indexOf('{', markerIdx);
    const jsonStr = jsonStart >= 0 ? extractBalancedJson(html, jsonStart) : null;
    if (jsonStr) {
      try {
        const parsed = JSON.parse(jsonStr);
        const renderers = collectVideoRenderers(parsed);
        const seen = new Set();
        for (const vr of renderers) {
          if (!YT_ID_REGEX.test(vr.videoId) || seen.has(vr.videoId)) continue;
          seen.add(vr.videoId);
          const title = vr.title?.runs?.map((r) => r.text).join('') || vr.title?.simpleText || '';
          const channel = vr.ownerText?.runs?.[0]?.text || vr.shortBylineText?.runs?.[0]?.text || 'YouTube';
          const duration = parseDurationText(vr.lengthText?.simpleText || '');
          candidates.push({
            youtubeVideoId: vr.videoId,
            youtubeUrl: buildYouTubeUrl(vr.videoId),
            title: title || 'YouTube Video',
            channelTitle: channel,
            artist: channel,
            thumbnailUrl: buildThumbnailUrl(vr.videoId),
            duration
          });
          if (candidates.length >= Math.min(15, limit)) break;
        }
      } catch {
        candidates = [];
      }
    }
  }

  // Verify embeddability via official YouTube oEmbed with small parallel batch
  const verified = await Promise.all(
    candidates.map(async (item) => {
      const check = await verifyYouTubeVideo(item.youtubeVideoId);
      return {
        ...item,
        title: item.title || check.title || 'YouTube Track',
        thumbnailUrl: check.thumbnailUrl || item.thumbnailUrl,
        playable: check.playable,
        embedStatus: check.embedStatus,
        reason: check.reason || ''
      };
    })
  );

  return verified;
}

async function searchYouTube({ q = '', artist = '', category = '', limit = 12 } = {}) {
  const parts = [q, artist, category ? `${category} wedding song` : ''].map((s) => String(s || '').trim()).filter(Boolean);
  const combinedQuery = parts.join(' ').trim();
  if (!combinedQuery) {
    throw AppError.badRequest('Enter a song title, artist, or event keyword to search YouTube.');
  }

  // Check if user pasted a direct YouTube URL or Video ID
  const directId = extractYouTubeVideoId(combinedQuery);
  let results = [];
  let mode = env.youtubeApiKey ? 'youtube_data_api_v3' : 'oembed_verified_fallback';

  if (directId) {
    const check = await verifyYouTubeVideo(directId);
    results = [
      {
        youtubeVideoId: directId,
        youtubeUrl: buildYouTubeUrl(directId),
        title: check.title || `YouTube Video (${directId})`,
        channelTitle: check.authorName || 'YouTube',
        artist: check.authorName || 'YouTube',
        thumbnailUrl: check.thumbnailUrl || buildThumbnailUrl(directId),
        duration: 0,
        playable: check.playable,
        embedStatus: check.embedStatus,
        reason: check.reason || ''
      }
    ];
    mode = 'direct_video_verification';
  } else if (env.youtubeApiKey) {
    results = await searchWithDataApi(combinedQuery, limit);
  } else {
    results = await searchWithPublicFallback(combinedQuery, limit);
  }

  const ids = results.map((r) => r.youtubeVideoId).filter(Boolean);
  const existing = ids.length
    ? await Song.find({ youtubeVideoId: { $in: ids } }).select('youtubeVideoId _id title').lean()
    : [];
  const existingSet = new Set(existing.map((e) => e.youtubeVideoId));

  return {
    mode,
    apiKeyConfigured: Boolean(env.youtubeApiKey),
    results: results.map((item) => ({
      ...item,
      alreadyInLibrary: existingSet.has(item.youtubeVideoId)
    }))
  };
}

async function addYouTubeSong(payload = {}) {
  const videoId = extractYouTubeVideoId(payload.youtubeVideoId || payload.youtubeUrl || payload.videoId);
  if (!videoId) {
    throw AppError.badRequest('A valid YouTube video ID or URL is required.');
  }

  const duplicate = await Song.findOne({ youtubeVideoId: videoId });
  if (duplicate) {
    throw AppError.conflict(`YouTube video "${duplicate.title}" (${videoId}) is already in the library.`);
  }

  const categoryIdentifier = payload.categoryId || payload.categorySlug || payload.category;
  const categoryDoc = await categoryService.resolveCategory(categoryIdentifier);

  const verification = await verifyYouTubeVideo(videoId);
  if (!verification.playable && payload.allowUnavailable !== true) {
    throw AppError.badRequest(
      verification.reason || `YouTube video ${videoId} cannot be embedded or is unavailable.`
    );
  }

  const title = String(payload.title || verification.title || '').trim();
  if (!title) {
    throw AppError.badRequest('Song title is required.');
  }

  const tags = Array.isArray(payload.tags)
    ? payload.tags.map((t) => String(t).trim()).filter(Boolean)
    : [];
  const curationSections = Array.isArray(payload.curationSections)
    ? payload.curationSections.map((s) => String(s).trim()).filter(Boolean)
    : [];

  const song = await Song.create({
    title,
    artist: String(payload.artist || verification.authorName || 'Unknown artist').trim(),
    album: String(payload.album || '').trim(),
    releaseYear: payload.releaseYear ? Number(payload.releaseYear) : null,
    categoryId: categoryDoc._id,
    categorySlug: categoryDoc.slug,
    tags,
    curationSections,
    mood: String(payload.mood || '').trim(),
    language: String(payload.language || 'Hindi').trim(),
    sourceType: 'youtube',
    source: 'YouTube',
    sourceUrl: buildYouTubeUrl(videoId),
    youtubeVideoId: videoId,
    youtubeUrl: buildYouTubeUrl(videoId),
    thumbnailUrl: payload.thumbnailUrl || verification.thumbnailUrl || buildThumbnailUrl(videoId),
    embedStatus: verification.embedStatus,
    audioStatus: verification.playable ? 'available' : 'unavailable',
    storagePath: '',
    publicUrl: '',
    mimeType: 'video/youtube',
    fileSize: 0,
    duration: Number(payload.duration) || 0,
    isActive: true,
    uploadedAt: new Date()
  });

  if (payload.playlistId && mongoose.Types.ObjectId.isValid(payload.playlistId)) {
    await Playlist.findByIdAndUpdate(payload.playlistId, {
      $addToSet: { songIds: song._id }
    });
  }

  await song.populate('categoryId', 'name slug icon');
  return song;
}

async function bulkAddYouTubeSongs({ items = [], categoryId, playlistId = null }) {
  if (!Array.isArray(items) || !items.length) {
    throw AppError.badRequest('Select at least one YouTube track to add.');
  }

  const categoryDoc = await categoryService.resolveCategory(categoryId);
  const added = [];
  const skipped = [];
  const failed = [];

  for (const item of items) {
    const videoId = extractYouTubeVideoId(item.youtubeVideoId || item.youtubeUrl || item.videoId);
    if (!videoId) {
      failed.push({ title: item.title || 'Unknown', error: 'Invalid YouTube video ID.' });
      continue;
    }

    const exists = await Song.findOne({ youtubeVideoId: videoId }).lean();
    if (exists) {
      skipped.push({ youtubeVideoId: videoId, title: exists.title, reason: 'Duplicate video ID' });
      continue;
    }

    try {
      const song = await addYouTubeSong({
        ...item,
        youtubeVideoId: videoId,
        categoryId: categoryDoc._id,
        playlistId
      });
      added.push(song);
    } catch (err) {
      failed.push({ youtubeVideoId: videoId, title: item.title || videoId, error: err.message });
    }
  }

  return { added, skipped, failed };
}

async function recheckYouTubeAvailability({ songIds = [], limit = 50 } = {}) {
  const filter = { sourceType: 'youtube', youtubeVideoId: { $ne: '' } };
  if (Array.isArray(songIds) && songIds.length) {
    filter._id = { $in: songIds };
  }

  const songs = await Song.find(filter).limit(Math.min(100, limit));
  let verified = 0;
  let restricted = 0;
  let unavailable = 0;

  for (const song of songs) {
    const check = await verifyYouTubeVideo(song.youtubeVideoId);
    song.embedStatus = check.embedStatus;
    song.audioStatus = check.playable ? 'available' : 'unavailable';
    if (check.thumbnailUrl) song.thumbnailUrl = check.thumbnailUrl;
    await song.save();

    if (check.playable) verified += 1;
    else if (check.embedStatus === 'restricted') restricted += 1;
    else unavailable += 1;
  }

  return {
    checked: songs.length,
    verified,
    restricted,
    unavailable
  };
}

async function removeUnavailableYouTubeSongs() {
  const targets = await Song.find({
    sourceType: 'youtube',
    $or: [{ audioStatus: 'unavailable' }, { embedStatus: { $in: ['restricted', 'unavailable'] } }]
  }).select('_id');

  const ids = targets.map((t) => t._id);
  if (!ids.length) return { deletedCount: 0 };

  await Promise.all([
    Song.deleteMany({ _id: { $in: ids } }),
    Playlist.updateMany({ songIds: { $in: ids } }, { $pull: { songIds: { $in: ids } } })
  ]);

  return { deletedCount: ids.length };
}

module.exports = {
  extractYouTubeVideoId,
  verifyYouTubeVideo,
  searchYouTube,
  addYouTubeSong,
  bulkAddYouTubeSongs,
  recheckYouTubeAvailability,
  removeUnavailableYouTubeSongs,
  buildThumbnailUrl,
  buildYouTubeUrl
};

