const { createClient } = require('@supabase/supabase-js');
const { version: supabaseSdkVersion } = require('@supabase/supabase-js/package.json');
const { env, isStorageConfigured, getStorageKeyDiagnostics } = require('./env');
const AppError = require('../utils/AppError');

let cachedClient = null;

function getSupabaseDiagnostics() {
  const { keyType, keyPrefix } = getStorageKeyDiagnostics();
  return {
    provider: 'supabase-storage',
    bucket: env.supabaseBucket,
    configured: isStorageConfigured(),
    keyType,
    keyPrefix,
    sdkVersion: supabaseSdkVersion
  };
}

function getSupabaseClient() {
  if (cachedClient) return cachedClient;

  const diag = getStorageKeyDiagnostics();
  if (!isStorageConfigured()) {
    throw AppError.serviceUnavailable(
      `Supabase Storage is not properly configured (keyType: ${diag.keyType}). Set SUPABASE_URL, a valid secret/service_role key, and SUPABASE_BUCKET=musicfiles in backend/.env.`
    );
  }

  cachedClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });

  return cachedClient;
}

module.exports = {
  getSupabaseClient,
  getSupabaseDiagnostics,
  SUPABASE_BUCKET: env.supabaseBucket
};
