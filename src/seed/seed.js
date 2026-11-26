const { env } = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { Category, Playlist, Song } = require('../models');
const { CATEGORIES_30, WEDDING_CATALOGUE_300 } = require('./weddingCatalogue300');

const CURATED_PLAYLISTS = [
  { name: 'Best of Haldi', description: 'Sunlit, playful tracks for turmeric rituals.', categorySlug: 'haldi' },
  { name: 'Mehndi Celebration', description: 'Classic and contemporary henna ceremony favorites.', categorySlug: 'mehndi' },
  { name: 'Sangeet Dance Hits', description: 'Show-stopping choreography numbers for the sangeet stage.', categorySlug: 'sangeet' },
  { name: 'Baraat Power Playlist', description: 'Dhol-heavy anthems to keep the baraat dancing.', categorySlug: 'baraat' },
  { name: 'Bride Entry – Grand Moments', description: 'Dreamy and emotional bridal processional tracks.', categorySlug: 'bride-entry' },
  { name: 'Groom Entry', description: 'High-swag and heartfelt tracks for the groom arrival.', categorySlug: 'groom-entry' },
  { name: 'Romantic Couple Moments', description: 'First dance and varmala love ballads.', categorySlug: 'couple-dance' },
  { name: 'Evergreen Wedding Classics', description: 'Golden-era 90s and 2000s Hindi wedding classics.', categorySlug: '90s-evergreen' },
  { name: 'Family Dance', description: 'Fun and nostalgic numbers for parents, siblings, and family.', categorySlug: 'family-dance' },
  { name: 'Bollywood Dance Party', description: 'Late-night DJ floor hits for the after-party.', categorySlug: 'dj-dance-floor' },
  { name: 'Emotional Vidaai', description: 'Tender farewell songs for the vidaai ceremony.', categorySlug: 'vidaai' },
  { name: 'Shehnai & Instrumentals', description: 'Traditional shehnai, sitar, and classical wedding instrumentals.', categorySlug: 'shehnai-instrumental' },
  { name: 'Latest Wedding Hits', description: 'Modern 2020–2025 Bollywood wedding favorites.', categorySlug: 'latest-bollywood-hits' }
];

async function migrateIndexes() {
  try {
    const indexes = await Song.collection.indexes();
    for (const idx of indexes) {
      if (idx.name === 'storagePath_1' && !idx.partialFilterExpression) {
        await Song.collection.dropIndex('storagePath_1');
      }
      if (idx.name === 'youtubeVideoId_1' && !idx.partialFilterExpression) {
        await Song.collection.dropIndex('youtubeVideoId_1');
      }
      if (idx.key?._fts === 'text' && idx.language_override !== 'textSearchLanguage') {
        await Song.collection.dropIndex(idx.name);
      }
    }
  } catch {
    // Collection may not exist yet
  }
  await Song.syncIndexes();
}

async function runSeed() {
  await connectDB(env.mongoUri);
  await migrateIndexes();

  await Song.updateMany(
    { storagePath: { $ne: '' }, sourceType: { $exists: false } },
    { $set: { sourceType: 'upload', embedStatus: 'not_applicable' } }
  );

  const categoryMap = new Map();

  for (const catDef of CATEGORIES_30) {
    const { legacySlugs = [], ...fields } = catDef;
    let cat = await Category.findOne({ slug: fields.slug });
    if (!cat && legacySlugs.length) {
      cat = await Category.findOne({ slug: { $in: legacySlugs } });
    }

    if (cat) {
      const oldSlug = cat.slug;
      cat.name = fields.name;
      cat.slug = fields.slug;
      cat.description = fields.description;
      cat.icon = fields.icon;
      cat.sortOrder = fields.sortOrder;
      cat.isActive = true;
      await cat.save();
      if (oldSlug !== fields.slug) {
        await Song.updateMany({ categoryId: cat._id }, { $set: { categorySlug: fields.slug } });
      }
    } else {
      cat = await Category.create({ ...fields, isActive: true });
    }

    categoryMap.set(fields.slug, cat);

    for (const leg of legacySlugs) {
      if (leg === fields.slug) continue;
      const leftover = await Category.findOne({ slug: leg });
      if (leftover && String(leftover._id) !== String(cat._id)) {
        await Song.updateMany(
          { categoryId: leftover._id },
          { $set: { categoryId: cat._id, categorySlug: cat.slug } }
        );
        await Playlist.updateMany(
          { categoryId: leftover._id },
          { $set: { categoryId: cat._id } }
        );
        await Category.deleteOne({ _id: leftover._id });
      }
    }
  }

  console.log(`Synced ${categoryMap.size} wedding categories.`);

  let insertedCount = 0;
  let updatedCount = 0;

  for (const item of WEDDING_CATALOGUE_300) {
    const cat = categoryMap.get(item.categorySlug);
    if (!cat) continue;

    // Match by title + category OR title + artist across migrated categories to avoid duplicates
    let existing = await Song.findOne({
      $or: [
        { title: item.title, categoryId: cat._id },
        { title: item.title, artist: item.artist, sourceType: { $ne: 'upload' } }
      ]
    });

    if (existing) {
      existing.album = existing.album || item.album;
      existing.releaseYear = existing.releaseYear || item.releaseYear;
      existing.mood = existing.mood || item.mood;
      existing.language = existing.language || item.language;
      existing.curationSections = Array.from(
        new Set([...(existing.curationSections || []), ...(item.curationSections || [])])
      );
      existing.tags = Array.from(new Set([...(existing.tags || []), ...(item.tags || [])]));
      await existing.save();
      updatedCount += 1;
    } else {
      await Song.create({
        title: item.title,
        artist: item.artist,
        album: item.album,
        releaseYear: item.releaseYear,
        categoryId: cat._id,
        categorySlug: cat.slug,
        tags: item.tags,
        curationSections: item.curationSections,
        mood: item.mood,
        language: item.language,
        sourceType: 'youtube',
        source: 'Curated Wedding Catalogue',
        embedStatus: 'unverified',
        audioStatus: 'unavailable',
        storagePath: '',
        publicUrl: '',
        mimeType: '',
        fileSize: 0,
        duration: 0,
        isActive: true
      });
      insertedCount += 1;
    }
  }

  console.log(
    `300-song catalogue synced: ${insertedCount} inserted, ${updatedCount} enriched (${WEDDING_CATALOGUE_300.length} curated definitions).`
  );

  for (const plDef of CURATED_PLAYLISTS) {
    const cat = plDef.categorySlug ? categoryMap.get(plDef.categorySlug) : null;
    const songDocs = cat
      ? await Song.find({ categoryId: cat._id, isActive: true })
          .sort({ audioStatus: 1, uploadedAt: -1 })
          .select('_id')
          .lean()
      : [];

    const songIds = songDocs.map((s) => s._id);
    const existingPl = await Playlist.findOne({ name: plDef.name });
    if (existingPl) {
      const mergedIds = Array.from(
        new Set([...existingPl.songIds.map(String), ...songIds.map(String)])
      );
      existingPl.description = plDef.description;
      existingPl.categoryId = cat ? cat._id : null;
      existingPl.songIds = mergedIds;
      existingPl.isPublic = true;
      await existingPl.save();
    } else {
      await Playlist.create({
        name: plDef.name,
        description: plDef.description,
        categoryId: cat ? cat._id : null,
        songIds,
        isPublic: true
      });
    }
  }

  console.log(`Ensured ${CURATED_PLAYLISTS.length} curated playlists.`);
  await disconnectDB();
}

if (require.main === module) {
  runSeed()
    .then(() => {
      console.log('MongoDB 30-category seed completed.');
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await disconnectDB().catch(() => {});
      process.exit(1);
    });
}

module.exports = { runSeed };
