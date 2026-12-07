// Map marker images must never initiate third-party requests.
export function safeMapAvatar(value) {
  if (typeof value !== 'string' || value.length > 2_000_000 || value.trim() !== value) return null;
  // Only inline raster images and local static image filenames, never SVG/data HTML,
  // protocol-relative URLs, redirects through API routes, or encoded path separators.
  if (/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return value;
  if (/^\/images\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp|gif)$/i.test(value)) return value;
  return null;
}
