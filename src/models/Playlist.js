const mongoose = require('mongoose');

const playlistSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Playlist name is required'],
      trim: true,
      maxlength: [120, 'Playlist name cannot exceed 120 characters']
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [300, 'Description cannot exceed 300 characters']
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      default: null
    },
    songIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Song'
      }
    ],
    isPublic: {
      type: Boolean,
      default: true
    }
  },
  { timestamps: true }
);

playlistSchema.index({ name: 1 }, { unique: true });
playlistSchema.index({ isPublic: 1, updatedAt: -1 });
playlistSchema.index({ categoryId: 1 });

module.exports = mongoose.model('Playlist', playlistSchema);

