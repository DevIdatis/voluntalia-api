const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const errorHandler = require('./middleware/errorHandler');
const checkSecrets = require('./config/checkSecrets');
const { sequelize } = require('./models');
require('dotenv').config();

// Routes 
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const notificationRoutes = require('./routes/notification');
const documentRoutes = require('./routes/documents');
const activityRoutes = require('./routes/activity');
const workLogRoutes = require('./routes/worklog');
const skillRoutes = require('./routes/skill');
const dashboardRoutes = require('./routes/dashboard');
const projectRoutes = require('./routes/project');

const app = express();

app.disable('x-powered-by');

// * Number of trusted reverse proxies (e.g. 1 behind Nginx) so req.ip is the real client
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));

// * CORS_ORIGINS: comma-separated list of allowed origins. Any origin if not set.
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// * For container healthchecks: before the logger so it does not fill the logs
app.get('/health', (_req, res) => res.json({ ok: true }));

app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : true, credentials: true }));
app.use(express.json());
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev')); // * Useful for viewing HTTP requests via console

// Config path in each route
app.use('/auth', authRoutes);
app.use('/users', userRoutes);
app.use('/notification', notificationRoutes);
app.use('/document', documentRoutes);
app.use('/activity', activityRoutes);
app.use('/worklog', workLogRoutes);
app.use('/skill', skillRoutes);
app.use('/dashboard', dashboardRoutes);
app.use('/project', projectRoutes);

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

app.use(errorHandler); // * Middleware to manage errors 

const port = process.env.PORT || 4000;

async function start() {
  const problems = checkSecrets();
  if (problems.length) {
    console.error(`❌ The API cannot start:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }

  try {
    await sequelize.authenticate();
    console.log('✅ Successful connection to Postgres with Sequelize');

    app.listen(port, () => {
      console.log(`API running on http://localhost:${port}`);
    });
  } catch (err) {
    console.error('❌ Error starting Sequelize:', err);
    process.exit(1);
  }
}

// * Only listen when run directly, so tests can import the app
if (require.main === module) start();

module.exports = app;
