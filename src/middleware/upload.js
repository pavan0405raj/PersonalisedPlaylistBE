const path = require('path');
const multer = require('multer');
const AppError = require('../utils/AppError');

const ALLOWED_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
  'application/ogg'
]);

const ALLOWED_EXTENSIONS = new Set(['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.oga']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 30 * 1024 * 1024,
    files: 40
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();

    if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_MIME_TYPES.has(mime)) {
      return cb(
        AppError.badRequest(
          `Unsupported file "${file.originalname}". Allowed formats: MP3, M4A, AAC, WAV, OGG.`
        )
      );
    }

    if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
      return cb(
        AppError.badRequest(
          `Unsupported extension "${ext}" on "${file.originalname}". Allowed: .mp3, .m4a, .aac, .wav, .ogg.`
        )
      );
    }

    return cb(null, true);
  }
});

module.exports = upload;
