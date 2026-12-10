require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const cors = require('cors');

const { initDb, isPg } = require('./db');
const { isCloudStorage, localVisitsDir, getSupabasePublicUrl } = require('./utils/storage');

const authRoutes = require('./routes/auth');
const agentRoutes = require('./routes/agents');
const caseRoutes = require('./routes/cases');
const visitRoutes = require('./routes/visits');
const locationRoutes = require('./routes/locations');
const dashboardRoutes = require('./routes/dashboard');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

const uploadsRoot = path.resolve(process.cwd(), process.env.UPLOADS_DIR || './uploads');
fs.mkdirSync(localVisitsDir, { recursive: true });

// Serve local visit photos or redirect to Supabase cloud storage
app.get('/uploads/visits/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename);
  const localFile = path.join(localVisitsDir, safeName);
  if (fs.existsSync(localFile)) {
    return res.sendFile(localFile);
  }
  const cloudUrl = getSupabasePublicUrl(safeName);
  if (cloudUrl) {
    return res.redirect(302, cloudUrl);
  }
  return res.status(404).json({ error: 'Photo not found' });
});

app.use('/uploads', express.static(uploadsRoot));

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'loan-recovery-crm-api',
    database: isPg ? 'postgresql' : 'sqlite',
    storage: isCloudStorage ? 'supabase' : 'local',
    time: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/cases', caseRoutes);
app.use('/api/visits', visitRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/dashboard', dashboardRoutes);

// Serve built Admin Web Portal if present (single-server cloud deployment)
const adminDist = path.resolve(process.cwd(), '../admin-web/dist');
if (fs.existsSync(adminDist)) {
  app.use(express.static(adminDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(path.join(adminDist, 'index.html'));
  });
}

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

initDb()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Loan Recovery CRM API running on http://0.0.0.0:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
