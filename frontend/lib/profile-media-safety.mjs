import {safeMapAvatar} from './map-avatar-safety.mjs';

// Preserve stored values; only authorize rendering of bounded local/raster media.
export function safeProfileImage(value) {
  return safeMapAvatar(value);
}
export function safePortfolioImages(values) {
  if (!Array.isArray(values)) return [];
  return values.map(safeProfileImage).filter(Boolean);
}
