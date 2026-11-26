const mongoose = require('mongoose');
const { Category, Song } = require('../models');
const AppError = require('../utils/AppError');
const slugify = require('../utils/slugify');

async function listCategories({ includeInactive = false } = {}) {
  const match = includeInactive ? {} : { isActive: true };

  return Category.aggregate([
    { $match: match },
    { $sort: { sortOrder: 1, name: 1 } },
    {
      $lookup: {
        from: Song.collection.name,
        let: { catId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$categoryId', '$$catId'] },
                  { $eq: ['$isActive', true] }
                ]
              }
            }
          },
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              playable: {
                $sum: {
                  $cond: [{ $eq: ['$audioStatus', 'available'] }, 1, 0]
                }
              }
            }
          }
        ],
        as: 'songStats'
      }
    },
    {
      $addFields: {
        songCount: {
          $ifNull: [{ $arrayElemAt: ['$songStats.total', 0] }, 0]
        },
        playableCount: {
          $ifNull: [{ $arrayElemAt: ['$songStats.playable', 0] }, 0]
        }
      }
    },
    { $project: { songStats: 0 } }
  ]);
}

async function resolveCategory(identifier) {
  if (!identifier) {
    throw AppError.badRequest('Wedding category is required.');
  }

  const raw = String(identifier).trim();
  let category = null;

  if (mongoose.Types.ObjectId.isValid(raw)) {
    category = await Category.findById(raw);
  }

  if (!category) {
    const slug = slugify(raw);
    category = await Category.findOne({ $or: [{ slug }, { name: raw }] });
  }

  if (!category) {
    throw AppError.notFound(`Wedding category "${raw}" not found.`);
  }

  return category;
}

async function createCategory(payload = {}) {
  const name = String(payload.name || '').trim();
  if (!name) {
    throw AppError.badRequest('Category name is required.');
  }

  const slug = payload.slug ? slugify(payload.slug) : slugify(name);
  const duplicate = await Category.findOne({ $or: [{ slug }, { name }] });
  if (duplicate) {
    throw AppError.conflict(`Category "${name}" already exists.`);
  }

  return Category.create({
    name,
    slug,
    description: String(payload.description || '').trim(),
    icon: String(payload.icon || '🎵').trim() || '🎵',
    sortOrder: Number(payload.sortOrder) || 0,
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true
  });
}

async function updateCategory(id, updates = {}) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw AppError.badRequest('Invalid category ID.');
  }

  const category = await Category.findById(id);
  if (!category) {
    throw AppError.notFound('Category not found.');
  }

  const previousSlug = category.slug;

  if (updates.name !== undefined) {
    category.name = String(updates.name).trim();
    if (!updates.slug) {
      category.slug = slugify(category.name);
    }
  }
  if (updates.slug !== undefined) {
    category.slug = slugify(updates.slug);
  }
  if (updates.description !== undefined) {
    category.description = String(updates.description).trim();
  }
  if (updates.icon !== undefined) {
    category.icon = String(updates.icon).trim() || '🎵';
  }
  if (updates.sortOrder !== undefined) {
    category.sortOrder = Number(updates.sortOrder) || 0;
  }
  if (updates.isActive !== undefined) {
    category.isActive = Boolean(updates.isActive);
  }

  await category.save();

  if (category.slug !== previousSlug) {
    await Song.updateMany(
      { categoryId: category._id },
      { $set: { categorySlug: category.slug } }
    );
  }

  return category;
}

async function deleteCategory(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw AppError.badRequest('Invalid category ID.');
  }

  const category = await Category.findById(id);
  if (!category) {
    throw AppError.notFound('Category not found.');
  }

  const attachedCount = await Song.countDocuments({ categoryId: category._id });
  if (attachedCount > 0) {
    throw AppError.conflict(
      `Cannot delete "${category.name}" while ${attachedCount} song(s) reference it.`
    );
  }

  await category.deleteOne();
  return { deleted: true, id: category._id };
}

module.exports = {
  listCategories,
  resolveCategory,
  createCategory,
  updateCategory,
  deleteCategory
};
