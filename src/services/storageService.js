const crypto = require('crypto');
const path = require('path');
const { getSupabaseClient, SUPABASE_BUCKET } = require('../config/supabase');
const { isStorageConfigured } = require('../config/env');
const AppError = require('../utils/AppError');

const MIME_NORMALIZATION = {
  'audio/mp3': 'audio/mpeg',
  'audio/m4a': 'audio/mp4',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'application/ogg': 'audio/ogg'
};

function normalizeAudioMimeType(mimeType = '', originalName = '') {
  const lower = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (MIME_NORMALIZATION[lower]) {
    return MIME_NORMALIZATION[lower];
  }
  if (lower && lower.startsWith('audio/')) {
    return lower;
  }

  const ext = path.extname(originalName || '').toLowerCase();
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.m4a') return 'audio/x-m4a';
  if (ext === '.aac') return 'audio/aac';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.ogg' || ext === '.oga') return 'audio/ogg';
  return 'audio/mpeg';
}

function sanitizeFilename(filename = 'track.mp3') {
  const ext = path.extname(filename).toLowerCase();
  const base = path
    .basename(filename, ext)
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return `${base || 'track'}${ext || '.mp3'}`;
}

function createStorageService(customDeps = {}) {
  const resolveClient = () => customDeps.client || getSupabaseClient();
  const resolveBucket = () => customDeps.bucket || SUPABASE_BUCKET || 'musicfiles';

  async function uploadAudioFile({ buffer, originalName, mimeType }) {
    if (!buffer || !buffer.length) {
      throw AppError.badRequest('Audio file cannot be empty.');
    }

    const client = resolveClient();
    const bucket = resolveBucket();
    const safeName = sanitizeFilename(originalName);
    const normalizedMime = normalizeAudioMimeType(mimeType, originalName);
    const storagePath = `songs/${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeName}`;

    const { error: uploadError } = await client.storage
      .from(bucket)
      .upload(storagePath, buffer, {
        contentType: normalizedMime,
        upsert: false
      });

    if (uploadError) {
      throw new AppError(
        `Supabase Storage upload failed: ${uploadError.message}`,
        502,
        'STORAGE_UPLOAD_FAILED'
      );
    }

    const { data: urlData } = client.storage.from(bucket).getPublicUrl(storagePath);
    if (!urlData?.publicUrl) {
      await client.storage.from(bucket).remove([storagePath]).catch(() => { });
      throw new AppError(
        'Could not generate public audio URL from Supabase Storage.',
        502,
        'STORAGE_URL_FAILED'
      );
    }

    return {
      bucket,
      storagePath,
      publicUrl: urlData.publicUrl,
      mimeType: normalizedMime
    };
  }

  async function deleteAudioFile(storagePath) {
    if (!storagePath) return { removed: false };

    const client = resolveClient();
    const bucket = resolveBucket();

    const { error } = await client.storage.from(bucket).remove([storagePath]);
    if (error) {
      throw new AppError(
        `Supabase Storage delete failed: ${error.message}`,
        502,
        'STORAGE_DELETE_FAILED'
      );
    }

    return { removed: true, storagePath };
  }

  async function deleteAudioFiles(storagePaths = []) {
    const valid = storagePaths.filter(Boolean);
    if (!valid.length) return { removed: 0 };

    const client = resolveClient();
    const bucket = resolveBucket();

    const { error } = await client.storage.from(bucket).remove(valid);
    if (error) {
      throw new AppError(
        `Supabase Storage bulk delete failed: ${error.message}`,
        502,
        'STORAGE_DELETE_FAILED'
      );
    }

    return { removed: valid.length };
  }

  return {
    getBucket: resolveBucket,
    isConfigured: () => Boolean(customDeps.client) || isStorageConfigured(),
    normalizeAudioMimeType,
    uploadAudioFile,
    deleteAudioFile,
    deleteAudioFiles
  };
}

module.exports = {
  createStorageService,
  normalizeAudioMimeType,
  storageService: createStorageService()
};
