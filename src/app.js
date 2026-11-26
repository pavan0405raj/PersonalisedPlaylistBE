const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { env } = require('./config/env');
const apiRoutes = require('./routes');
const errorHandler = require('./middleware/errorHandler');
const AppError = require('./utils/AppError');

function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (env.clientUrls.includes('*') || env.clientUrls.includes(origin)) {
          return callback(null, true);
        }
        return callback(AppError.forbidden(`CORS blocked for origin: ${origin}`));
      },
      credentials: true
    })
  );

  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 500,
      standardHeaders: true,
      legacyHeaders: false
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  app.get('/', (req, res) => {
    res.json({
      service: 'wedding-music-backend',
      status: 'running',
      apiBase: '/api'
    });
  });

  app.use('/api', apiRoutes);

  app.use((req, res, next) => {
    next(AppError.notFound(`Endpoint not found: ${req.method} ${req.originalUrl}`));
  });

  app.use(errorHandler);

  return app;
}

module.exports = { createApp };

