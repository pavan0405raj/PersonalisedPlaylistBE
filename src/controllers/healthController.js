const { isDbConnected, getDbStatus } = require('../config/db');
const { getSupabaseDiagnostics } = require('../config/supabase');

function getHealth(req, res) {
  const dbConnected = isDbConnected();

  res.status(dbConnected ? 200 : 503).json({
    success: dbConnected,
    ok: dbConnected,
    database: {
      provider: 'mongodb-atlas',
      connected: dbConnected,
      status: getDbStatus()
    },
    storage: getSupabaseDiagnostics(),
    timestamp: new Date().toISOString()
  });
}

module.exports = {
  getHealth
};
