const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { isOriginAllowed } = require('./config/env');
const apiRoutes = require('./routes');
const errorHandler = require('./middleware/errorHandler');
const AppError = require('./utils/AppError');

function createApp(options = {}) {
  const app = express();
  const extraOrigins = Array.isArray(options.extraOrigins) ? options.extraOrigins : [];

  app.set('trust proxy', 1);

  const corsOptions = {
    origin(origin, callback) {
      if (isOriginAllowed(origin, extraOrigins)) {
        return callback(null, true);
      }
      console.warn(`CORS blocked origin: ${origin}`);
      return callback(AppError.forbidden(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
    optionsSuccessStatus: 204
  };

  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }
    })
  );

  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 500,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => req.method === 'OPTIONS'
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
