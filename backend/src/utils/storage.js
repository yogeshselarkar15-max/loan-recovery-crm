const fs = require('node:fs');
const path = require('node:path');
const Jimp = require('jimp');

const SUPABASE_URL = process.env.SUPABASE_URL ? String(process.env.SUPABASE_URL).trim().replace(/\/+$/, '') : '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ? String(process.env.SUPABASE_SERVICE_ROLE_KEY).trim() : '';
const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'visits';

const isCloudStorage = Boolean(SUPABASE_URL && SUPABASE_KEY);
const localVisitsDir = path.resolve(process.cwd(), process.env.UPLOADS_DIR || './uploads', 'visits');

let bucketReady = false;
let cachedFontPromise = null;

function getFont() {
  if (!cachedFontPromise) {
    cachedFontPromise = Jimp.loadFont(Jimp.FONT_SANS_16_WHITE).catch(() => null);
  }
  return cachedFontPromise;
}

/**
 * Burn a dark footer strip with white Date/Time/GPS/Agent watermark directly onto the JPEG buffer.
 * Gracefully returns original buffer if input is not a valid image (e.g., synthetic test bytes).
 */
async function watermarkPhotoBuffer(buffer, lines = []) {
  if (!buffer || !lines.length) return buffer;
  try {
    const img = await Jimp.read(buffer);
    if (img.bitmap.width > 1280) {
      img.scaleToFit(1280, 1280);
    }
    const font = await getFont();
    if (!font) return await img.quality(84).getBufferAsync(Jimp.MIME_JPEG);

    const w = img.bitmap.width;
    const h = img.bitmap.height;
    const barHeight = Math.min(h, Math.max(54, lines.length * 22 + 16));
    const overlay = new Jimp(w, barHeight, 0x0f172acc);
    img.composite(overlay, 0, h - barHeight);

    lines.forEach((line, idx) => {
      const clean = String(line || '').replace(/[^\x20-\x7E]/g, ' ').slice(0, 95);
      img.print(font, 12, h - barHeight + 8 + idx * 22, clean);
    });

    return await img.quality(84).getBufferAsync(Jimp.MIME_JPEG);
  } catch {
    return buffer;
  }
}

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

async function saveVisitPhoto(file, options = {}) {
  if (!file) return '';
  const prefix = options.prefix || 'visit';
  const watermarkLines = Array.isArray(options.watermarkLines) ? options.watermarkLines : [];

  const ext = path.extname(file.originalname || '.jpg') || '.jpg';
  const filename = `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`;
  const finalBuffer = watermarkLines.length
    ? await watermarkPhotoBuffer(file.buffer, watermarkLines)
    : file.buffer;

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
      body: finalBuffer,
    });
    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      throw new Error(`Supabase photo upload failed: ${errText}`);
    }
    return `/uploads/visits/${filename}`;
  }

  fs.mkdirSync(localVisitsDir, { recursive: true });
  fs.writeFileSync(path.join(localVisitsDir, filename), finalBuffer);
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
