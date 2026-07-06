/**
 * lib/geocode.js — OpenStreetMap Nominatim geocoder (no API key needed)
 *
 * Geocodes a street address + city/state/zip into { lat, lng }.
 * Keeps ZIP-table fallback so the app always has a coordinate.
 */
import { ZIPS, ATLANTA_CENTER } from '@/lib/zips';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const UA = 'Punchlistings/1.0 (contact@punchlistings.com)';

/**
 * Geocode an address string → { lat, lng }
 * Returns null on failure (caller should fall back to ZIP table).
 */
export async function geocodeAddress(address) {
  if (!address) return null;
  try {
    const url = `${NOMINATIM}?q=${encodeURIComponent(address)}&format=json&limit=1&countrycodes=us`;
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.length) return null;
    return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
  } catch {
    return null;
  }
}

/**
 * Best-effort geocode: try address → fall back to ZIP table → fall back to Atlanta.
 */
export async function bestEffortGeocode({ address, zip } = {}) {
  // 1. Full address geocode
  if (address) {
    const r = await geocodeAddress(address);
    if (r && Number.isFinite(r.lat)) return r;
  }
  // 2. ZIP-only geocode
  if (zip) {
    const r = await geocodeAddress(zip + ', USA');
    if (r && Number.isFinite(r.lat)) return r;
    const z = ZIPS[zip];
    if (z) return { lat: z.lat, lng: z.lng };
  }
  // 3. Fallback
  return ATLANTA_CENTER;
}
