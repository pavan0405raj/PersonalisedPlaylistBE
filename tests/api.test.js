const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const http = require('node:http');
const mongoose = require('mongoose');

process.env.JWT_SECRET = 'test-jwt-secret-for-automated-suite';
process.env.ADMIN_PASSWORD = 'super-secret-admin-pass';
process.env.SUPABASE_BUCKET = 'musicfiles';

const { createApp } = require('../src/app');
const { createStorageService, normalizeAudioMimeType } = require('../src/services/storageService');
const { isPermittedLicense } = require('../src/services/importerService');
const { extractYouTubeVideoId, buildThumbnailUrl } = require('../src/services/youtubeService');
const { createSongService } = require('../src/services/songService');
const { Song, Playlist, PlayHistory } = require('../src/models');
const categoryService = require('../src/services/categoryService');
const errorHandler = require('../src/middleware/errorHandler');
const AppError = require('../src/utils/AppError');

function invokeApp(app, { method = 'GET', url = '/', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new PassThrough();
    socket.remoteAddress = '127.0.0.1';
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.headers = { host: 'localhost', ...headers };

    let payloadBuffer = null;
    if (body !== null && body !== undefined) {
      const jsonStr = typeof body === 'string' ? body : JSON.stringify(body);
      payloadBuffer = Buffer.from(jsonStr);
      req.headers['content-type'] = req.headers['content-type'] || 'application/json';
      req.headers['content-length'] = String(payloadBuffer.length);
    }

    const res = new http.ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      return origWrite(chunk, encoding, cb);
    };

    res.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      const raw = Buffer.concat(chunks).toString('utf8');
      let parsed = raw;
      try {
        parsed = raw ? JSON.parse(raw) : null;
      } catch {
        parsed = raw;
      }
      resolve({
        status: res.statusCode,
        headers: res.getHeaders(),
        body: parsed
      });
      return origEnd(chunk, encoding, cb);
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
    });

    process.nextTick(() => {
      if (payloadBuffer) req.push(payloadBuffer);
      req.push(null);
    });
  });
}

test('GET /api/health returns 503 when MongoDB is disconnected and blocks /api/songs', async () => {
  const app = createApp();
  const healthRes = await invokeApp(app, { url: '/api/health' });
  assert.equal(healthRes.status, 503);
  assert.equal(healthRes.body.database.provider, 'mongodb-atlas');
  assert.equal(healthRes.body.database.connected, false);
  assert.equal(healthRes.body.storage.bucket, 'musicfiles');

  const songsRes = await invokeApp(app, { url: '/api/songs' });
  assert.equal(songsRes.status, 503);
  assert.equal(songsRes.body.code, 'SERVICE_UNAVAILABLE');
});

test('Admin JWT login, session verification (/api/admin/me), and rejection work when DB connected', async () => {
  const origReadyState = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  Object.defineProperty(mongoose.connection, 'readyState', {
    configurable: true,
    get: () => 1
  });

  try {
    const app = createApp();

    const healthRes = await invokeApp(app, { url: '/api/health' });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.body.ok, true);

    const badLogin = await invokeApp(app, {
      method: 'POST',
      url: '/api/admin/login',
      body: { password: 'wrong-password' }
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await invokeApp(app, {
      method: 'POST',
      url: '/api/admin/login',
      body: { password: 'super-secret-admin-pass' }
    });
    assert.equal(goodLogin.status, 200);
    assert.ok(goodLogin.body.token);

    const unauthMe = await invokeApp(app, { url: '/api/admin/me' });
    assert.equal(unauthMe.status, 401);

    const authMe = await invokeApp(app, {
      url: '/api/admin/me',
      headers: { authorization: `Bearer ${goodLogin.body.token}` }
    });
    assert.equal(authMe.status, 200);
    assert.equal(authMe.body.authenticated, true);
    assert.equal(authMe.body.admin.role, 'admin');
  } finally {
    if (origReadyState) {
      Object.defineProperty(mongoose.connection, 'readyState', origReadyState);
    } else {
      delete mongoose.connection.readyState;
    }
  }
});

test('storageService uploads unique paths to bucket musicfiles and deletes cleanly', async () => {
  const uploadedPaths = [];
  const removedPaths = [];

  const mockSupabase = {
    storage: {
      from(bucket) {
        assert.equal(bucket, 'musicfiles');
        return {
          async upload(storagePath, buffer, options) {
            uploadedPaths.push({ storagePath, size: buffer.length, options });
            return { data: { path: storagePath }, error: null };
          },
          getPublicUrl(storagePath) {
            return {
              data: {
                publicUrl: `https://example.supabase.co/storage/v1/object/public/musicfiles/${storagePath}`
              }
            };
          },
          async remove(paths) {
            removedPaths.push(...paths);
            return { data: paths, error: null };
          }
        };
      }
    }
  };

  const storage = createStorageService({ client: mockSupabase, bucket: 'musicfiles' });
  const result = await storage.uploadAudioFile({
    buffer: Buffer.from('fake-mp3-data'),
    originalName: 'Bridal Entry Song!.mp3',
    mimeType: 'audio/mpeg'
  });

  assert.match(result.storagePath, /^songs\/\d+-[a-f0-9]+-Bridal_Entry_Song\.mp3$/);
  assert.ok(result.publicUrl.includes('musicfiles'));
  assert.equal(uploadedPaths.length, 1);

  await storage.deleteAudioFile(result.storagePath);
  assert.deepEqual(removedPaths, [result.storagePath]);
});

test('songService rolls back Supabase upload if MongoDB creation fails', async () => {
  const removed = [];
  const mockStorage = {
    async uploadAudioFile() {
      return {
        bucket: 'musicfiles',
        storagePath: 'songs/123-abc-test.mp3',
        publicUrl: 'https://example.supabase.co/storage/v1/object/public/musicfiles/songs/123-abc-test.mp3'
      };
    },
    async deleteAudioFile(path) {
      removed.push(path);
      return { removed: true };
    }
  };

  const originalResolve = categoryService.resolveCategory;
  const originalFindOne = Song.findOne;
  const originalCreate = Song.create;

  categoryService.resolveCategory = async () => ({
    _id: new mongoose.Types.ObjectId(),
    name: 'Mehndi',
    slug: 'mehndi'
  });
  Song.findOne = async () => null;
  Song.create = async () => {
    throw new Error('Simulated DB write failure');
  };

  try {
    const service = createSongService(mockStorage);
    await assert.rejects(
      () =>
        service.uploadSongs({
          files: [
            {
              originalname: 'test.mp3',
              mimetype: 'audio/mpeg',
              size: 1200,
              buffer: Buffer.from('abc')
            }
          ],
          body: { categoryId: 'mehndi' }
        }),
      /Simulated DB write failure/
    );
    assert.deepEqual(removed, ['songs/123-abc-test.mp3']);
  } finally {
    categoryService.resolveCategory = originalResolve;
    Song.findOne = originalFindOne;
    Song.create = originalCreate;
  }
});

test('songService.deleteSong removes file from Supabase Storage and deletes MongoDB references', async () => {
  const removed = [];
  const mockStorage = {
    async deleteAudioFile(path) {
      removed.push(path);
      return { removed: true };
    }
  };

  const songId = new mongoose.Types.ObjectId();
  let deletedFromMongo = false;
  let pulledFromPlaylists = false;
  let clearedHistory = false;

  const originalFindById = Song.findById;
  const originalPlaylistUpdate = Playlist.updateMany;
  const originalHistoryDelete = PlayHistory.deleteMany;

  Song.findById = async () => ({
    _id: songId,
    storagePath: 'songs/999-test.mp3',
    async deleteOne() {
      deletedFromMongo = true;
    }
  });
  Playlist.updateMany = async () => {
    pulledFromPlaylists = true;
  };
  PlayHistory.deleteMany = async () => {
    clearedHistory = true;
  };

  try {
    const service = createSongService(mockStorage);
    const res = await service.deleteSong(String(songId));
    assert.equal(res.deleted, true);
    assert.deepEqual(removed, ['songs/999-test.mp3']);
    assert.equal(deletedFromMongo, true);
    assert.equal(pulledFromPlaylists, true);
    assert.equal(clearedHistory, true);
  } finally {
    Song.findById = originalFindById;
    Playlist.updateMany = originalPlaylistUpdate;
    PlayHistory.deleteMany = originalHistoryDelete;
  }
});

test('errorHandler formats duplicate records, validation errors, cast errors, and missing songs', () => {
  const makeRes = () => ({
    statusCode: 200,
    payload: null,
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.payload = data;
      return this;
    }
  });

  const dupRes = makeRes();
  errorHandler({ code: 11000, keyPattern: { storagePath: 1 } }, {}, dupRes, () => { });
  assert.equal(dupRes.statusCode, 409);
  assert.equal(dupRes.payload.code, 'DUPLICATE_RECORD');

  const castRes = makeRes();
  errorHandler({ name: 'CastError', path: 'id' }, {}, castRes, () => { });
  assert.equal(castRes.statusCode, 400);
  assert.equal(castRes.payload.code, 'INVALID_ID');

  const notFoundRes = makeRes();
  errorHandler(AppError.notFound('Song not found.'), {}, notFoundRes, () => { });
  assert.equal(notFoundRes.statusCode, 404);
  assert.equal(notFoundRes.payload.error, 'Song not found.');
});

test('importerService enforces permitted licenses and normalizes audio MIME types', () => {
  assert.equal(isPermittedLicense('CC BY-SA 4.0', ''), true);
  assert.equal(isPermittedLicense('CC0', ''), true);
  assert.equal(isPermittedLicense('Public domain', ''), true);
  assert.equal(isPermittedLicense('CC BY-NC 4.0', ''), false);
  assert.equal(isPermittedLicense('All rights reserved', ''), false);
  assert.equal(normalizeAudioMimeType('application/ogg', 'track.ogg'), 'audio/ogg');
  assert.equal(normalizeAudioMimeType('audio/mp3', 'track.mp3'), 'audio/mpeg');
});

test('youtubeService extracts video IDs from watch, short, embed, and raw formats', () => {
  assert.equal(extractYouTubeVideoId('BddP6PYo2gs'), 'BddP6PYo2gs');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=1LVpuWpRs3I&list=PL123'), '1LVpuWpRs3I');
  assert.equal(extractYouTubeVideoId('https://youtu.be/BddP6PYo2gs?si=abc'), 'BddP6PYo2gs');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/embed/BddP6PYo2gs'), 'BddP6PYo2gs');
  assert.equal(extractYouTubeVideoId('not-a-valid-id'), null);
  assert.equal(buildThumbnailUrl('BddP6PYo2gs'), 'https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg');
});

test('CORS allows Vercel project origins, configured origins, localhost, preflight OPTIONS, and blocks untrusted origins', async () => {
  const app = createApp({ extraOrigins: ['https://custom-wedding.example.com/'] });

  const prodOpt = await invokeApp(app, {
    method: 'OPTIONS',
    url: '/api/health',
    headers: {
      origin: 'https://personalised-playlist.vercel.app',
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'Content-Type, Authorization'
    }
  });
  assert.equal(prodOpt.status, 204);
  assert.equal(prodOpt.headers['access-control-allow-origin'], 'https://personalised-playlist.vercel.app');
  assert.equal(prodOpt.headers['access-control-allow-credentials'], 'true');

  const prodGet = await invokeApp(app, {
    method: 'GET',
    url: '/api/songs/sections',
    headers: { origin: 'https://personalised-playlist.vercel.app' }
  });
  assert.equal(prodGet.headers['access-control-allow-origin'], 'https://personalised-playlist.vercel.app');

  const feGet = await invokeApp(app, {
    method: 'GET',
    url: '/api/health',
    headers: { origin: 'https://personalised-fe.vercel.app' }
  });
  assert.equal(feGet.headers['access-control-allow-origin'], 'https://personalised-fe.vercel.app');

  const previewGet = await invokeApp(app, {
    method: 'GET',
    url: '/api/health',
    headers: { origin: 'https://personalised-playlist-git-main-pavan0405raj.vercel.app' }
  });
  assert.equal(
    previewGet.headers['access-control-allow-origin'],
    'https://personalised-playlist-git-main-pavan0405raj.vercel.app'
  );

  const customGet = await invokeApp(app, {
    method: 'GET',
    url: '/api/health',
    headers: { origin: 'https://custom-wedding.example.com' }
  });
  assert.equal(customGet.headers['access-control-allow-origin'], 'https://custom-wedding.example.com');

  const localGet = await invokeApp(app, {
    method: 'GET',
    url: '/api/health',
    headers: { origin: 'http://localhost:5173' }
  });
  assert.equal(localGet.headers['access-control-allow-origin'], 'http://localhost:5173');

  const blockedGet = await invokeApp(app, {
    method: 'GET',
    url: '/api/health',
    headers: { origin: 'https://untrusted-site.example.org' }
  });
  assert.equal(blockedGet.status, 403);
  assert.equal(blockedGet.headers['access-control-allow-origin'], undefined);
});
