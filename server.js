const { env } = require('./src/config/env');
const { connectDB, disconnectDB } = require('./src/config/db');
const { getSupabaseDiagnostics } = require('./src/config/supabase');
const { createApp } = require('./src/app');

const app = createApp();



async function startServer() {
  try {
    await connectDB(env.mongoUri);
    const storageDiag = getSupabaseDiagnostics();
    console.log(
      `Supabase Storage diagnostics -> bucket: ${storageDiag.bucket}, configured: ${storageDiag.configured}, keyType: ${storageDiag.keyType}, sdk: ${storageDiag.sdkVersion}`
    );

    const server = app.listen(env.port, () => {
      console.log(`Wedding Music API running on port ${env.port} (${env.nodeEnv})`);
    });

    const shutdown = async (signal) => {
      console.log(`${signal} received, shutting down gracefully...`);
      server.close(async () => {
        await disconnectDB();
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error('Failed to start backend server:', err.message);
    process.exit(1);
  }
}

startServer();
