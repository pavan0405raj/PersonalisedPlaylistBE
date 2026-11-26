const mongoose = require('mongoose');

const importItemSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true, trim: true },
    externalId: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    artist: { type: String, trim: true, default: 'Unknown artist' },
    album: { type: String, trim: true, default: '' },
    releaseYear: { type: Number, default: null },
    downloadUrl: { type: String, required: true, trim: true },
    sourceUrl: { type: String, trim: true, default: '' },
    license: { type: String, trim: true, default: '' },
    mimeType: { type: String, trim: true, default: 'audio/mpeg' },
    fileSize: { type: Number, default: 0 },
    duration: { type: Number, default: 0 },
    mood: { type: String, trim: true, default: '' },
    language: { type: String, trim: true, default: 'Instrumental' },
    tags: { type: [String], default: [] },
    status: {
      type: String,
      enum: ['pending', 'downloading', 'uploading', 'completed', 'skipped', 'failed', 'cancelled'],
      default: 'pending'
    },
    attempts: { type: Number, default: 0 },
    songId: { type: mongoose.Schema.Types.ObjectId, ref: 'Song', default: null },
    error: { type: String, trim: true, default: '' }
  },
  { _id: true }
);

const importJobSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['running', 'completed', 'cancelled', 'failed'],
      default: 'running'
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true
    },
    playlistId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Playlist',
      default: null
    },
    totalRequested: { type: Number, default: 0 },
    completedCount: { type: Number, default: 0 },
    skippedCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    items: [importItemSchema],
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

importJobSchema.index({ createdAt: -1 });
importJobSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('ImportJob', importJobSchema);

