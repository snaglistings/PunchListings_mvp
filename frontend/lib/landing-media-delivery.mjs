import { Readable } from 'node:stream';
import { parseMediaRange, sliceMediaStream } from './landing-media-range.js';

/** Build the streamed HTTP response used by the public landing-media asset route. */
export async function createLandingMediaAssetResponse({
  storage,
  storageKey,
  mimeType,
  sizeBytes,
  rangeHeader,
}) {
  const range = parseMediaRange(rangeHeader, sizeBytes);
  if (range?.invalid) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${sizeBytes}` },
    });
  }

  const exists = await storage.exists(storageKey);
  if (!exists.ok || !exists.value) return null;

  const stream = storage.downloadAsStream(storageKey);
  stream.on('error', (err) => {
    // Normal when a byte-range response or a browser cancels a media request.
    if (err?.name !== 'AbortError' && err?.code !== 'ABORT_ERR') {
      console.error('[landing-media] asset stream failed:', err?.message);
    }
  });
  const body = range
    ? Readable.toWeb(Readable.from(sliceMediaStream(stream, range.start, range.end)))
    : Readable.toWeb(stream);
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      'Content-Type': mimeType || 'application/octet-stream',
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
      ...(sizeBytes ? { 'Content-Length': String(range ? range.end - range.start + 1 : sizeBytes) } : {}),
      ...(range ? { 'Content-Range': `bytes ${range.start}-${range.end}/${sizeBytes}` } : {}),
    },
  });
}
