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
const attendanceRoutes = require('./routes/attendance');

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
app.use('/api/attendance', attendanceRoutes);

// Free Agent Android APK Download Page (Play Store-like shareable link)
app.get('/download', (req, res) => {
  const apkUrl = process.env.AGENT_APK_URL || 'https://expo.dev/artifacts/eas/zapPRtaz6T3dvjt0-1WnK2JTA5ZP158y4aXbdzFK1zo.apk';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Download RecoverTrack Agent App (.apk)</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f172a; color: #0f172a; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .card { background: #fff; border-radius: 18px; max-width: 440px; width: 100%; padding: 28px; box-shadow: 0 24px 60px rgba(0,0,0,0.35); }
    .top { display: flex; align-items: center; gap: 14px; margin-bottom: 18px; }
    .icon { width: 62px; height: 62px; border-radius: 16px; background: linear-gradient(135deg, #2563eb, #10b981); display: flex; align-items: center; justify-content: center; color: #fff; font-size: 26px; font-weight: 800; flex-shrink: 0; }
    h1 { margin: 0; font-size: 20px; }
    .sub { color: #64748b; font-size: 13px; margin-top: 2px; }
    .pills { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 18px; }
    .pill { background: #eff6ff; color: #1d4ed8; font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px; }
    .dl-btn { display: block; text-align: center; background: #059669; color: #fff; text-decoration: none; font-weight: 700; font-size: 16px; padding: 14px 18px; border-radius: 12px; margin-bottom: 16px; }
    .dl-btn:hover { background: #047857; }
    .steps { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; font-size: 13px; color: #334155; line-height: 1.6; }
    .steps strong { color: #0f172a; }
    .footer { text-align: center; margin-top: 16px; font-size: 12px; color: #64748b; }
    .footer a { color: #2563eb; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <div class="top">
      <img src="/icon.png" alt="RecoverTrack" style="width:62px;height:62px;border-radius:16px;object-fit:cover;flex-shrink:0;" />
      <div>
        <h1>RecoverTrack Agent</h1>
        <div class="sub">Official Field Loan Recovery App · v1.1.0</div>
      </div>
    </div>
    <div class="pills">
      <span class="pill">Selfie Attendance & KM</span>
      <span class="pill">Nearby Route Planner</span>
      <span class="pill">GPS Watermarked Proof</span>
      <span class="pill">Broken PTP Alerts</span>
    </div>
    <a class="dl-btn" href="${apkUrl}">Download Android App (.apk)</a>
    <div class="steps">
      <strong>इंस्टॉल कैसे करें (How to Install):</strong><br/>
      1. ऊपर हरे बटन पर टैप करके <strong>.apk</strong> डाउनलोड करें।<br/>
      2. डाउनलोड पूरी होने पर फाइल खोलें (अगर पूछे तो <em>"Allow from this source"</em> ऑन करें)।<br/>
      3. ऐप खोलकर अपने <strong>Agent ID</strong> और <strong>Password</strong> से लॉगिन करें।
    </div>
    <div class="footer">
      Owner / Team Leader? <a href="/">Open Web Portal →</a>
    </div>
  </div>
</body>
</html>`);
});

// Serve built Admin Web Portal if present (single-server cloud deployment)
const adminDist = path.resolve(__dirname, '../../admin-web/dist');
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
