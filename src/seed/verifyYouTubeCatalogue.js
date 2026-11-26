const { env } = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { Song } = require('../models');
const youtubeService = require('../services/youtubeService');

const CONCURRENCY = 2;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function verifyAllCatalogueYouTubeTracks() {
  await connectDB(env.mongoUri);

  await Song.updateMany(
    { sourceType: 'youtube', youtubeVideoId: '' },
    { $set: { embedStatus: 'unverified', audioStatus: 'unavailable' } }
  );

  const pending = await Song.find({
    sourceType: 'youtube',
    isActive: true,
    $or: [{ youtubeVideoId: '' }, { embedStatus: { $in: ['unverified', ''] } }]
  }).sort({ categorySlug: 1, title: 1 });

  console.log(`Found ${pending.length} unverified YouTube catalogue tracks to verify.`);

  const existingIdsDocs = await Song.find({ youtubeVideoId: { $ne: '' } })
    .select('youtubeVideoId')
    .lean();
  const usedVideoIds = new Set(existingIdsDocs.map((d) => d.youtubeVideoId));

  let cursor = 0;
  let verifiedCount = 0;
  let restrictedCount = 0;
  let notFoundCount = 0;

  async function worker() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= pending.length) return;

      const song = pending[idx];
      const cleanTitle = song.title.replace(/\([^)]*\)/g, '').trim();
      const firstArtist = String(song.artist || '').split(',')[0].trim();
      const query = `${cleanTitle} ${firstArtist} ${song.album || ''} official song`.trim();

      let attempt = 0;
      let done = false;

      while (attempt < 2 && !done) {
        try {
          await sleep(250 + attempt * 1200);
          const searchRes = await youtubeService.searchYouTube({ q: query, limit: 6 });
          const playableCandidate = (searchRes.results || []).find(
            (r) =>
              r.playable &&
              r.youtubeVideoId &&
              !usedVideoIds.has(r.youtubeVideoId)
          );

          if (playableCandidate) {
            usedVideoIds.add(playableCandidate.youtubeVideoId);
            song.youtubeVideoId = playableCandidate.youtubeVideoId;
            song.youtubeUrl = playableCandidate.youtubeUrl;
            song.thumbnailUrl = playableCandidate.thumbnailUrl;
            song.embedStatus = 'verified';
            song.audioStatus = 'available';
            song.source = 'YouTube';
            song.sourceUrl = playableCandidate.youtubeUrl;
            if (!song.duration && playableCandidate.duration) {
              song.duration = playableCandidate.duration;
            }
            await song.save();
            verifiedCount += 1;
          } else {
            const anyRestricted = (searchRes.results || []).find(
              (r) => r.embedStatus === 'restricted'
            );
            song.embedStatus = anyRestricted ? 'restricted' : 'unavailable';
            song.audioStatus = 'unavailable';
            await song.save();
            if (anyRestricted) restrictedCount += 1;
            else notFoundCount += 1;
          }
          done = true;
        } catch (err) {
          attempt += 1;
          if (attempt >= 2) {
            notFoundCount += 1;
            console.warn(`Skipped "${song.title}": ${err.message}`);
          }
        }
      }

      const processed = idx + 1;
      if (processed % 25 === 0 || processed === pending.length) {
        console.log(
          `Progress: ${processed}/${pending.length} (verified: ${verifiedCount}, restricted: ${restrictedCount}, unavailable: ${notFoundCount})`
        );
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, pending.length || 1) }, () => worker())
  );

  console.log(
    `YouTube verification finished -> verified: ${verifiedCount}, restricted: ${restrictedCount}, unavailable: ${notFoundCount}`
  );
  await disconnectDB();
}

if (require.main === module) {
  verifyAllCatalogueYouTubeTracks()
    .then(() => process.exit(0))
    .catch(async (err) => {
      console.error('YouTube verification failed:', err);
      await disconnectDB().catch(() => { });
      process.exit(1);
    });
}

module.exports = { verifyAllCatalogueYouTubeTracks };
