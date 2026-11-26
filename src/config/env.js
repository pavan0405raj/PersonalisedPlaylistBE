const path = require('path');
const dotenv = require('dotenv');

const ENV_FILE_PATH = path.resolve(__dirname, '../../.env');
dotenv.config({ path: ENV_FILE_PATH });

const rawOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const env = {
  envFilePath: ENV_FILE_PATH,
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  mongoUri: (process.env.MONGODB_URI || '').trim(),
  supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
  supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  supabaseBucket: (process.env.SUPABASE_BUCKET || process.env.SUPABASE_STORAGE_BUCKET || 'musicfiles').trim() || 'musicfiles',
  jwtSecret: (process.env.JWT_SECRET || '').trim(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  adminPassword: process.env.ADMIN_PASSWORD || '',
  clientUrls: rawOrigins,
  youtubeApiKey: (process.env.YOUTUBE_API_KEY || '').trim()
};

function getStorageKeyDiagnostics() {
  const key = env.supabaseServiceRoleKey;
  if (!key) {
    return { keyType: 'missing', keyPrefix: 'none' };
  }
  if (/YOUR_|change-this|replace-with/i.test(key)) {
    return { keyType: 'placeholder', keyPrefix: 'placeholder' };
  }
  if (key.startsWith('sb_secret_')) {
    return { keyType: 'sb_secret', keyPrefix: 'sb_secret_' };
  }
  if (key.startsWith('sb_publishable_')) {
    return { keyType: 'sb_publishable', keyPrefix: 'sb_publishable_' };
  }
  if (key.startsWith('eyJ') && key.split('.').length === 3) {
    return { keyType: 'legacy_jwt', keyPrefix: 'eyJ...' };
  }
  return { keyType: 'unknown', keyPrefix: 'unrecognized' };
}

function isMongoConfigured() {
  return Boolean(
    env.mongoUri &&
    (env.mongoUri.startsWith('mongodb://') || env.mongoUri.startsWith('mongodb+srv://')) &&
    !env.mongoUri.includes('YOUR_CLUSTER')
  );
}

function isStorageConfigured() {
  const { keyType } = getStorageKeyDiagnostics();
  return Boolean(
    env.supabaseUrl &&
    env.supabaseBucket &&
    !env.supabaseUrl.includes('YOUR_PROJECT_REF') &&
    (keyType === 'sb_secret' || keyType === 'legacy_jwt')
  );
}

module.exports = {
  env,
  isMongoConfigured,
  isStorageConfigured,
  getStorageKeyDiagnostics
};
