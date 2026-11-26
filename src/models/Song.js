const mongoose = require('mongoose');

const songSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Song title is required'],
      trim: true,
      maxlength: [200, 'Song title cannot exceed 200 characters']
    },
    artist: {
      type: String,
      trim: true,
      default: 'Unknown artist',
      maxlength: [200, 'Artist name cannot exceed 200 characters']
    },
    album: {
      type: String,
      trim: true,
      default: '',
      maxlength: [200, 'Album name cannot exceed 200 characters']
    },
    releaseYear: {
      type: Number,
      min: [1900, 'Release year must be >= 1900'],
      max: [2100, 'Release year must be <= 2100'],
      default: null
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: [true, 'Wedding category is required']
    },
    categorySlug: {
      type: String,
      required: [true, 'Category slug is required'],
      trim: true,
      lowercase: true
    },
    tags: {
      type: [String],
      default: []
    },
    curationSections: {
      type: [String],
      default: []
    },
    mood: {
      type: String,
      trim: true,
      default: '',
      maxlength: [80, 'Mood cannot exceed 80 characters']
    },
    language: {
      type: String,
      trim: true,
      default: 'Hindi',
      maxlength: [60, 'Language cannot exceed 60 characters']
    },
    sourceType: {
      type: String,
      enum: {
        values: ['upload', 'youtube'],
        message: 'sourceType must be upload or youtube'
      },
      default: 'upload',
      required: true
    },
    source: {
      type: String,
      trim: true,
      default: 'Admin Upload',
      maxlength: [100, 'Source cannot exceed 100 characters']
    },
    sourceUrl: {
      type: String,
      trim: true,
      default: ''
    },
    license: {
      type: String,
      trim: true,
      default: ''
    },
    youtubeVideoId: {
      type: String,
      trim: true,
      default: ''
    },
    youtubeUrl: {
      type: String,
      trim: true,
      default: ''
    },
    thumbnailUrl: {
      type: String,
      trim: true,
      default: ''
    },
    embedStatus: {
      type: String,
      enum: {
        values: ['not_applicable', 'verified', 'unverified', 'restricted', 'unavailable'],
        message: 'Invalid embedStatus'
      },
      default: 'not_applicable'
    },
    audioStatus: {
      type: String,
      enum: {
        values: ['available', 'unavailable'],
        message: 'audioStatus must be available or unavailable'
      },
      default: 'available'
    },
    storagePath: {
      type: String,
      trim: true,
      default: ''
    },
    publicUrl: {
      type: String,
      trim: true,
      default: ''
    },
    originalFileName: {
      type: String,
      trim: true,
      default: ''
    },
    mimeType: {
      type: String,
      trim: true,
      default: ''
    },
    fileSize: {
      type: Number,
      min: [0, 'File size cannot be negative'],
      default: 0
    },
    duration: {
      type: Number,
      min: [0, 'Duration cannot be negative'],
      default: 0
    },
    coverImage: {
      type: String,
      trim: true,
      default: ''
    },
    isFavorite: {
      type: Boolean,
      default: false
    },
    isActive: {
      type: Boolean,
      default: true
    },
    playCount: {
      type: Number,
      min: [0, 'Play count cannot be negative'],
      default: 0
    },
    lastPlayedAt: {
      type: Date,
      default: null
    },
    uploadedAt: {
      type: Date,
      default: Date.now
    }
  },
  { timestamps: true }
);

songSchema.index(
  { storagePath: 1 },
  {
    unique: true,
    partialFilterExpression: { storagePath: { $type: 'string', $gt: '' } }
  }
);
songSchema.index(
  { youtubeVideoId: 1 },
  {
    unique: true,
    partialFilterExpression: { youtubeVideoId: { $type: 'string', $gt: '' } }
  }
);
songSchema.index({ isActive: 1, sourceType: 1, audioStatus: 1, uploadedAt: -1 });
songSchema.index({ isActive: 1, categoryId: 1, audioStatus: 1, uploadedAt: -1 });
songSchema.index({ isActive: 1, categorySlug: 1, uploadedAt: -1 });
songSchema.index({ isActive: 1, curationSections: 1, audioStatus: 1 });
songSchema.index({ isActive: 1, isFavorite: 1, uploadedAt: -1 });
songSchema.index({ isActive: 1, lastPlayedAt: -1 });
songSchema.index({ sourceUrl: 1 });
songSchema.index(
  {
    title: 'text',
    artist: 'text',
    album: 'text',
    tags: 'text',
    mood: 'text',
    categorySlug: 'text'
  },
  {
    default_language: 'english',
    language_override: 'textSearchLanguage'
  }
);

module.exports = mongoose.model('Song', songSchema);
