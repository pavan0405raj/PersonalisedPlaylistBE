const path = require('path');
const mongoose = require('mongoose');
const { ImportJob, Playlist, Song } = require('../models');
const categoryService = require('./categoryService');
const { storageService, normalizeAudioMimeType } = require('./storageService');
const AppError = require('../utils/AppError');

const MAX_BUCKET_FILE_SIZE = 30 * 1024 * 1024;
const DEFAULT_CONCURRENCY = 3;
const USER_AGENT = 'WeddingBeatsPlatform/2.0 (https://github.com/wedding-beats; legal-cc-importer)';

const activeCancellations = new Set();

const PRESETS = [
  {
    id: 'shehnai-indian-classical',
    label: 'Indian Classical, Sitar & Tabla',
    query: 'sitar OR tabla OR shehnai OR bansuri OR santoor',
    suggestedCategorySlug: 'instrumental-shehnai',
    mood: 'Traditional & Auspicious',
    language: 'Instrumental'
  },
  {
    id: 'wedding-processional',
    label: 'Wedding March & Ceremony Classics',
    query: 'wedding march OR mendelssohn OR pachelbel canon',
    suggestedCategorySlug: 'bride-entry',
    mood: 'Grand & Ceremonial',
    language: 'Instrumental'
  },
  {
    id: 'romantic-strings',
    label: 'Romantic Violin & Piano',
    query: 'violin sonata OR romantic piano OR cello',
    suggestedCategorySlug: 'couple-dance-romantic',
    mood: 'Romantic & Warm',
    language: 'Instrumental'
  },
  {
    id: 'festive-folk-percussion',
    label: 'Festive Folk & Percussion',
    query: 'dhol OR folk music OR celebration dance',
    suggestedCategorySlug: 'sangeet',
    mood: 'Festive & Energetic',
    language: 'Instrumental'
  },
  {
    id: 'serene-ceremony',
    label: 'Serene Flute & Meditation Ragas',
    query: 'flute raga OR meditation instrumental OR harp',
    suggestedCategorySlug: 'wedding-ceremony-pheras',
    mood: 'Serene & Sacred',
    language: 'Instrumental'
  }
];

function stripHtml(text = '') {
  return String(text).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function isPermittedLicense(licenseText = '', licenseUrl = '') {
  const combined = `${licenseText} ${licenseUrl}`.toLowerCase();
  if (!combined.trim()) return false;
  if (combined.includes('noncommercial') || combined.includes('-nc') || combined.includes('nd')) {
    return false;
  }
  return (
    combined.includes('public domain') ||
    combined.includes('publicdomain') ||
    combined.includes('cc0') ||
    combined.includes('cc-by') ||
    combined.includes('cc by') ||
    combined.includes('creativecommons.org/licenses/by')
  );
}

function parseDurationToSeconds(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const str = String(raw || '').trim();
  if (!str) return 0;
  if (/^\d+(\.\d+)?$/.test(str)) return Math.round(Number(str));
  const parts = str.split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + Math.round(parts[1]);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + Math.round(parts[2]);
  return 0;
}

async function extractDuration(buffer, mimeType) {
  try {
    const mm = await import('music-metadata');
    const meta = await mm.parseBuffer(buffer, { mimeType });
    const sec = meta?.format?.duration;
    return Number.isFinite(sec) && sec > 0 ? Math.round(sec) : 0;
  } catch {
    return 0;
  }
}

async function fetchJsonWithRetry(url, retries = 2) {
  let attempt = 0;
  while (attempt <= retries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal
      });
      clearTimeout(timer);

      if (res.status === 429 || res.status >= 500) {
        const retryAfter = Number(res.headers.get('retry-after')) || 1;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, Math.min(4000, retryAfter * 1000)));
          attempt += 1;
          continue;
        }
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from source`);
      }
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      if (attempt >= retries) throw err;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      attempt += 1;
    }
  }
  throw new Error('Failed to reach online source.');
}

async function searchWikimediaCommons(query, limit = 12) {
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6' +
    `&gsrsearch=${encodeURIComponent(`filetype:audio ${query}`)}` +
    `&gsrlimit=${Math.min(25, Math.max(1, limit))}` +
    '&prop=imageinfo&iiprop=url|mime|size|extmetadata&format=json';

  const data = await fetchJsonWithRetry(url);
  const pages = Object.values(data?.query?.pages || {});
  const results = [];

  for (const page of pages) {
    const info = page?.imageinfo?.[0];
    if (!info?.url) continue;

    const extMeta = info.extmetadata || {};
    const licenseName = stripHtml(extMeta.LicenseShortName?.value || '');
    const licenseUrl = stripHtml(extMeta.LicenseUrl?.value || '');
    if (!isPermittedLicense(licenseName, licenseUrl)) continue;

    const ext = path.extname(info.url.split('?')[0]).toLowerCase();
    if (!['.mp3', '.ogg', '.oga', '.wav', '.m4a', '.aac'].includes(ext)) continue;
    if (info.size && info.size > MAX_BUCKET_FILE_SIZE) continue;

    const rawTitle = String(page.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '');
    const cleanTitle = stripHtml(extMeta.ObjectName?.value || rawTitle).replace(/[_]+/g, ' ').slice(0, 180);
    const artist = stripHtml(extMeta.Artist?.value || extMeta.Credit?.value || 'Wikimedia Commons Contributor').slice(0, 160);
    const mimeType = normalizeAudioMimeType(info.mime, info.url.split('?')[0]);

    results.push({
      provider: 'wikimedia',
      externalId: String(page.pageid || info.url),
      title: cleanTitle || 'Untitled Recording',
      artist: artist || 'Wikimedia Commons Contributor',
      album: 'Wikimedia Commons Audio',
      releaseYear: null,
      downloadUrl: info.url.split('?')[0],
      sourceUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title)}`,
      license: licenseName || 'Creative Commons / Public Domain',
      mimeType,
      fileSize: Number(info.size) || 0,
      duration: 0,
      mood: 'Instrumental',
      language: 'Instrumental',
      tags: ['wikimedia', 'licensed-audio']
    });
  }

  return results;
}

async function searchInternetArchive(query, limit = 10) {
  const q = `(${query}) AND mediatype:audio AND (licenseurl:*publicdomain* OR licenseurl:*creativecommons.org/licenses/by*)`;
  const searchUrl =
    `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}` +
    '&fl[]=identifier,title,creator,licenseurl,year&rows=' +
    Math.min(15, Math.max(1, limit)) +
    '&output=json';

  const data = await fetchJsonWithRetry(searchUrl);
  const docs = data?.response?.docs || [];
  const results = [];

  for (const doc of docs.slice(0, 8)) {
    if (!doc.identifier) continue;
    if (!isPermittedLicense('', doc.licenseurl || '')) continue;

    try {
      const meta = await fetchJsonWithRetry(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`, 1);
      const files = Array.isArray(meta?.files) ? meta.files : [];
      const audioFile =
        files.find((f) => /\.mp3$/i.test(f.name || '') && Number(f.size || 0) > 0 && Number(f.size || 0) <= MAX_BUCKET_FILE_SIZE) ||
        files.find((f) => /\.ogg$/i.test(f.name || '') && Number(f.size || 0) > 0 && Number(f.size || 0) <= MAX_BUCKET_FILE_SIZE);

      if (!audioFile) continue;

      const yearNum = doc.year ? Number.parseInt(String(doc.year).slice(0, 4), 10) : null;
      const title = Array.isArray(doc.title) ? doc.title[0] : doc.title;
      const artist = Array.isArray(doc.creator) ? doc.creator[0] : doc.creator;

      results.push({
        provider: 'archive_org',
        externalId: `${doc.identifier}/${audioFile.name}`,
        title: String(title || audioFile.name).slice(0, 180),
        artist: String(artist || 'Internet Archive').slice(0, 160),
        album: 'Internet Archive Audio',
        releaseYear: Number.isFinite(yearNum) && yearNum >= 1900 && yearNum <= 2100 ? yearNum : null,
        downloadUrl: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(audioFile.name)}`,
        sourceUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
        license: doc.licenseurl,
        mimeType: normalizeAudioMimeType('', audioFile.name),
        fileSize: Number(audioFile.size) || 0,
        duration: parseDurationToSeconds(audioFile.length),
        mood: 'Classic & Ceremonial',
        language: 'Instrumental',
        tags: ['internet-archive', 'licensed-audio']
      });
    } catch {
      // Skip unreachable individual Archive.org item
    }
  }

  return results;
}

async function searchOnlineSources({ query = '', provider = 'all', categoryId = '', limit = 12 } = {}) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    throw AppError.badRequest('Please enter a search query or choose a preset.');
  }

  const tasks = [];
  if (provider === 'all' || provider === 'wikimedia') {
    tasks.push(searchWikimediaCommons(cleanQuery, limit).catch(() => []));
  }
  if (provider === 'all' || provider === 'archive_org') {
    tasks.push(searchInternetArchive(cleanQuery, Math.min(8, limit)).catch(() => []));
  }

  const batches = await Promise.all(tasks);
  const combined = batches.flat();

  const sourceUrls = combined.map((c) => c.sourceUrl).filter(Boolean);
  const existing = sourceUrls.length
    ? await Song.find({
        isActive: true,
        audioStatus: 'available',
        sourceUrl: { $in: sourceUrls }
      })
        .select('sourceUrl title categoryId')
        .lean()
    : [];

  const existingUrls = new Set(existing.map((e) => e.sourceUrl));

  return combined.map((item) => ({
    ...item,
    alreadyImported:
      existingUrls.has(item.sourceUrl) ||
      (categoryId
        ? existing.some(
            (e) =>
              String(e.categoryId) === String(categoryId) &&
              e.title.toLowerCase() === item.title.toLowerCase()
          )
        : false)
  }));
}

async function downloadAudioBuffer(url, retries = 2) {
  let attempt = 0;
  while (attempt <= retries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal
      });
      clearTimeout(timer);

      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
          attempt += 1;
          continue;
        }
      }

      if (!res.ok) {
        throw new Error(`Source returned HTTP ${res.status}`);
      }

      const contentLength = Number(res.headers.get('content-length') || 0);
      if (contentLength > MAX_BUCKET_FILE_SIZE) {
        throw new Error('Remote file exceeds 30 MB bucket limit.');
      }

      const arrayBuf = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (!buffer.length) {
        throw new Error('Downloaded file was empty.');
      }
      if (buffer.length > MAX_BUCKET_FILE_SIZE) {
        throw new Error('Downloaded file exceeds 30 MB bucket limit.');
      }

      const responseMime = res.headers.get('content-type') || '';
      return { buffer, responseMime };
    } catch (err) {
      clearTimeout(timer);
      if (attempt >= retries) throw err;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      attempt += 1;
    }
  }
  throw new Error('Download failed after retries.');
}

async function recalculateCounters(jobId) {
  const job = await ImportJob.findById(jobId);
  if (!job) return null;

  let completed = 0;
  let skipped = 0;
  let failed = 0;
  let pendingOrActive = 0;

  for (const item of job.items) {
    if (item.status === 'completed') completed += 1;
    else if (item.status === 'skipped') skipped += 1;
    else if (item.status === 'failed') failed += 1;
    else if (['pending', 'downloading', 'uploading'].includes(item.status)) pendingOrActive += 1;
  }

  job.completedCount = completed;
  job.skippedCount = skipped;
  job.failedCount = failed;

  if (pendingOrActive === 0) {
    job.status = activeCancellations.has(String(jobId)) ? 'cancelled' : 'completed';
    job.finishedAt = new Date();
    activeCancellations.delete(String(jobId));
  }

  await job.save();
  return job;
}

async function processJobItems(jobId, categoryDoc, playlistId) {
  const jobDoc = await ImportJob.findById(jobId);
  if (!jobDoc) return;

  const pendingIndices = [];
  jobDoc.items.forEach((item, idx) => {
    if (item.status === 'pending') pendingIndices.push(idx);
  });

  let cursor = 0;

  async function worker() {
    while (true) {
      if (activeCancellations.has(String(jobId))) {
        return;
      }
      const myPos = cursor;
      cursor += 1;
      if (myPos >= pendingIndices.length) return;

      const itemIdx = pendingIndices[myPos];
      const freshJob = await ImportJob.findById(jobId);
      if (!freshJob || activeCancellations.has(String(jobId))) return;
      const item = freshJob.items[itemIdx];
      if (!item || item.status !== 'pending') continue;

      item.attempts += 1;

      try {
        const duplicate = await Song.findOne({
          isActive: true,
          audioStatus: 'available',
          $or: [
            { sourceUrl: item.sourceUrl },
            { title: item.title, categoryId: categoryDoc._id }
          ]
        }).lean();

        if (duplicate) {
          item.status = 'skipped';
          item.songId = duplicate._id;
          item.error = 'Duplicate track already exists with playable audio.';
          await freshJob.save();
          continue;
        }

        item.status = 'downloading';
        await freshJob.save();

        const { buffer, responseMime } = await downloadAudioBuffer(item.downloadUrl);

        if (activeCancellations.has(String(jobId))) {
          item.status = 'cancelled';
          await freshJob.save();
          return;
        }

        const cleanName = path.basename(item.downloadUrl.split('?')[0]) || `${item.title}.mp3`;
        const normalizedMime = normalizeAudioMimeType(item.mimeType || responseMime, cleanName);
        const duration = item.duration || (await extractDuration(buffer, normalizedMime));

        const uploadingJob = await ImportJob.findById(jobId);
        if (uploadingJob?.items[itemIdx]) {
          uploadingJob.items[itemIdx].status = 'uploading';
          await uploadingJob.save();
        }

        const uploaded = await storageService.uploadAudioFile({
          buffer,
          originalName: cleanName,
          mimeType: normalizedMime
        });

        let savedSong;
        try {
          const sourceLabel = item.provider === 'wikimedia' ? 'Wikimedia Commons' : 'Internet Archive';
          savedSong = await Song.create({
            title: item.title,
            artist: item.artist || 'Unknown artist',
            album: item.album || sourceLabel,
            releaseYear: item.releaseYear || null,
            categoryId: categoryDoc._id,
            categorySlug: categoryDoc.slug,
            tags: item.tags || [],
            mood: item.mood || '',
            language: item.language || 'Instrumental',
            source: sourceLabel,
            sourceUrl: item.sourceUrl || item.downloadUrl,
            license: item.license || '',
            audioStatus: 'available',
            storagePath: uploaded.storagePath,
            publicUrl: uploaded.publicUrl,
            originalFileName: cleanName,
            mimeType: uploaded.mimeType,
            fileSize: buffer.length,
            duration,
            isActive: true,
            uploadedAt: new Date()
          });

          if (playlistId) {
            await Playlist.findByIdAndUpdate(playlistId, {
              $addToSet: { songIds: savedSong._id }
            });
          }
        } catch (dbErr) {
          await storageService.deleteAudioFile(uploaded.storagePath).catch(() => {});
          throw dbErr;
        }

        const doneJob = await ImportJob.findById(jobId);
        if (doneJob?.items[itemIdx]) {
          doneJob.items[itemIdx].status = 'completed';
          doneJob.items[itemIdx].songId = savedSong._id;
          doneJob.items[itemIdx].fileSize = buffer.length;
          doneJob.items[itemIdx].duration = duration;
          doneJob.items[itemIdx].error = '';
          await doneJob.save();
        }
      } catch (err) {
        const failJob = await ImportJob.findById(jobId);
        if (failJob?.items[itemIdx]) {
          failJob.items[itemIdx].status = 'failed';
          failJob.items[itemIdx].error = err.message || 'Import failed';
          await failJob.save();
        }
      }
    }
  }

  const workers = Array.from({ length: Math.min(DEFAULT_CONCURRENCY, pendingIndices.length || 1) }, () => worker());
  await Promise.all(workers);

  if (activeCancellations.has(String(jobId))) {
    const cancelledJob = await ImportJob.findById(jobId);
    if (cancelledJob) {
      cancelledJob.items.forEach((it) => {
        if (['pending', 'downloading', 'uploading'].includes(it.status)) {
          it.status = 'cancelled';
        }
      });
      await cancelledJob.save();
    }
  }

  await recalculateCounters(jobId);
}

async function startImportJob({ items = [], categoryId, playlistId = null }) {
  if (!Array.isArray(items) || !items.length) {
    throw AppError.badRequest('Select at least one track to import.');
  }

  const categoryDoc = await categoryService.resolveCategory(categoryId);

  let validPlaylistId = null;
  if (playlistId) {
    if (!mongoose.Types.ObjectId.isValid(playlistId)) {
      throw AppError.badRequest('Invalid playlistId.');
    }
    const exists = await Playlist.exists({ _id: playlistId });
    if (!exists) throw AppError.notFound('Target playlist not found.');
    validPlaylistId = playlistId;
  }

  const job = await ImportJob.create({
    status: 'running',
    categoryId: categoryDoc._id,
    playlistId: validPlaylistId,
    totalRequested: items.length,
    items: items.map((item) => ({
      provider: item.provider || 'wikimedia',
      externalId: String(item.externalId || item.downloadUrl),
      title: String(item.title || 'Untitled Track').trim(),
      artist: String(item.artist || 'Unknown artist').trim(),
      album: String(item.album || '').trim(),
      releaseYear: item.releaseYear ? Number(item.releaseYear) : null,
      downloadUrl: String(item.downloadUrl).trim(),
      sourceUrl: String(item.sourceUrl || item.downloadUrl).trim(),
      license: String(item.license || '').trim(),
      mimeType: String(item.mimeType || 'audio/mpeg').trim(),
      fileSize: Number(item.fileSize) || 0,
      duration: Number(item.duration) || 0,
      mood: String(item.mood || '').trim(),
      language: String(item.language || 'Instrumental').trim(),
      tags: Array.isArray(item.tags) ? item.tags : [],
      status: 'pending'
    }))
  });

  setImmediate(() => {
    processJobItems(job._id, categoryDoc, validPlaylistId).catch((err) => {
      console.error('Import job fatal error:', err.message);
    });
  });

  return job;
}

async function getImportJob(jobId) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    throw AppError.badRequest('Invalid import job ID.');
  }
  const job = await ImportJob.findById(jobId)
    .populate('categoryId', 'name slug icon')
    .populate('playlistId', 'name')
    .lean();
  if (!job) throw AppError.notFound('Import job not found.');
  return job;
}

async function listImportJobs(limit = 15) {
  return ImportJob.find()
    .populate('categoryId', 'name slug icon')
    .populate('playlistId', 'name')
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
}

async function cancelImportJob(jobId) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    throw AppError.badRequest('Invalid import job ID.');
  }
  const job = await ImportJob.findById(jobId);
  if (!job) throw AppError.notFound('Import job not found.');

  activeCancellations.add(String(jobId));
  job.status = 'cancelled';
  job.items.forEach((it) => {
    if (it.status === 'pending') it.status = 'cancelled';
  });
  await job.save();
  return getImportJob(jobId);
}

async function retryImportJob(jobId) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    throw AppError.badRequest('Invalid import job ID.');
  }
  const job = await ImportJob.findById(jobId);
  if (!job) throw AppError.notFound('Import job not found.');

  activeCancellations.delete(String(jobId));
  let resetCount = 0;
  job.items.forEach((it) => {
    if (it.status === 'failed' || it.status === 'cancelled') {
      it.status = 'pending';
      it.error = '';
      resetCount += 1;
    }
  });

  if (resetCount === 0) {
    throw AppError.badRequest('No failed or cancelled items to retry.');
  }

  job.status = 'running';
  job.finishedAt = null;
  await job.save();

  const categoryDoc = await categoryService.resolveCategory(job.categoryId);
  setImmediate(() => {
    processJobItems(job._id, categoryDoc, job.playlistId).catch((err) => {
      console.error('Retry import job error:', err.message);
    });
  });

  return getImportJob(jobId);
}

module.exports = {
  getPresets: () => PRESETS,
  searchOnlineSources,
  startImportJob,
  getImportJob,
  listImportJobs,
  cancelImportJob,
  retryImportJob,
  isPermittedLicense
};

