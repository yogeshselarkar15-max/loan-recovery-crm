const { queryGet, queryRun } = require('../db');

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Sum Haversine distances along ordered GPS breadcrumbs, ignoring unrealistic GPS jumps (>25 km in 1 hop).
 */
function calculateTrailKm(points) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const p1 = points[i - 1];
    const p2 = points[i];
    if (
      Number.isFinite(Number(p1.latitude)) &&
      Number.isFinite(Number(p1.longitude)) &&
      Number.isFinite(Number(p2.latitude)) &&
      Number.isFinite(Number(p2.longitude))
    ) {
      const dist = haversineKm(Number(p1.latitude), Number(p1.longitude), Number(p2.latitude), Number(p2.longitude));
      if (dist >= 0.01 && dist <= 25) {
        total += dist;
      }
    }
  }
  return Math.round(total * 100) / 100;
}

/**
 * Geocode Indian pincode / city via OpenStreetMap Nominatim with DB caching.
 */
async function geocodeAreaCached({ pincode, city, area_zone }) {
  const pin = String(pincode || '').trim();
  const cty = String(city || '').trim();
  const area = String(area_zone || '').trim();
  const rawKey = pin ? `${pin} ${cty} India` : (cty || area ? `${area} ${cty} India` : '');
  const cacheKey = rawKey.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!cacheKey) return null;

  const cached = await queryGet('SELECT latitude, longitude FROM geo_cache WHERE cache_key = ?', [cacheKey]);
  if (cached) return { latitude: Number(cached.latitude), longitude: Number(cached.longitude) };

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(rawKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      headers: { 'User-Agent': 'RecoverTrackCRM/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data[0]) {
      const lat = Number(data[0].lat);
      const lng = Number(data[0].lon);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        await queryRun(
          `INSERT INTO geo_cache (cache_key, latitude, longitude, updated_at)
           VALUES (?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(cache_key) DO UPDATE SET latitude = excluded.latitude, longitude = excluded.longitude`,
          [cacheKey, lat, lng]
        );
        return { latitude: lat, longitude: lng };
      }
    }
  } catch {
    return null;
  }
  return null;
}

module.exports = {
  haversineKm,
  calculateTrailKm,
  geocodeAreaCached,
};
