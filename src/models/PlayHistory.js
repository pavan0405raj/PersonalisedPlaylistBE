const mongoose = require('mongoose');

const playHistorySchema = new mongoose.Schema(
  {
    songId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Song',
      required: [true, 'Song ID is required']
    },
    playedAt: {
      type: Date,
      default: Date.now,
      required: true
    }
  },
  { timestamps: false }
);

playHistorySchema.index({ playedAt: -1 });
playHistorySchema.index({ songId: 1, playedAt: -1 });

module.exports = mongoose.model('PlayHistory', playHistorySchema);

