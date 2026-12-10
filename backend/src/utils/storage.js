const fs = require('node:fs');
const path = require('node:path');

const SUPABASE_URL = process.env.SUPABASE_URL ? String(process.env.SUPABASE_URL).trim().replace(/\/+$/, '') : '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ? String(process.env.SUPABASE_SERVICE_ROLE_KEY).trim() : '';
const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'visits';

const isCloudStorage = Boolean(SUPABASE_URL && SUPABASE_KEY);
const localVisitsDir = path.resolve(process.cwd(), process.env.UPLOADS_DIR || './uploads', 'visits');

let bucketReady = false;

async function ensureSupabaseBucket() {
  if (!isCloudStorage || bucketReady) return;
  const checkRes = await fetch(`${SUPABASE_URL}/storage/v1/bucket/${SUPABASE_BUCKET}`, {
    headers: { Authorization: `Bearer ${SUPABASE_KEY}`, apikey: SUPABASE_KEY },
  });
  if (checkRes.status === 404 || checkRes.status === 400) {
    await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SUPABASE_KEY}`,
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id: SUPABASE_BUCKET, name: SUPABASE_BUCKET, public: true }),
    });
  }
  bucketReady = true;
}

async function saveVisitPhoto(file) {
  if (!file) return '';
  const ext = path.extname(file.originalname || '.jpg') || '.jpg';
  const filename = `visit-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`;

  if (isCloudStorage) {
    await ensureSupabaseBucket();
    const uploadRes = await fetch(`${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${filename}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SUPABASE_KEY}`,
        apikey: SUPABASE_KEY,
        'Content-Type': file.mimetype || 'image/jpeg',
        'x-upsert': 'true',
      },
      body: file.buffer,
    });
    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      throw new Error(`Supabase photo upload failed: ${errText}`);
    }
    return `/uploads/visits/${filename}`;
  }

  fs.mkdirSync(localVisitsDir, { recursive: true });
  fs.writeFileSync(path.join(localVisitsDir, filename), file.buffer);
  return `/uploads/visits/${filename}`;
}

function getSupabasePublicUrl(filename) {
  if (!isCloudStorage) return null;
  return `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_BUCKET}/${encodeURIComponent(filename)}`;
}

module.exports = {
  isCloudStorage,
  localVisitsDir,
  saveVisitPhoto,
  getSupabasePublicUrl,
};
