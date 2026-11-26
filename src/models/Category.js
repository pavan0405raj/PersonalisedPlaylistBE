const mongoose = require('mongoose');
const slugify = require('../utils/slugify');

const categorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Category name is required'],
      trim: true,
      maxlength: [100, 'Category name cannot exceed 100 characters']
    },
    slug: {
      type: String,
      required: [true, 'Category slug is required'],
      trim: true,
      lowercase: true,
      maxlength: [120, 'Category slug cannot exceed 120 characters']
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [300, 'Description cannot exceed 300 characters']
    },
    icon: {
      type: String,
      trim: true,
      default: '🎵',
      maxlength: [16, 'Icon cannot exceed 16 characters']
    },
    sortOrder: {
      type: Number,
      default: 0
    },
    isActive: {
      type: Boolean,
      default: true
    }
  },
  { timestamps: true }
);

categorySchema.pre('validate', function ensureSlug(next) {
  if ((!this.slug || this.isModified('name')) && this.name && !this.isModified('slug')) {
    this.slug = slugify(this.name);
  }
  next();
});

categorySchema.index({ slug: 1 }, { unique: true });
categorySchema.index({ name: 1 }, { unique: true });
categorySchema.index({ isActive: 1, sortOrder: 1, name: 1 });

module.exports = mongoose.model('Category', categorySchema);

