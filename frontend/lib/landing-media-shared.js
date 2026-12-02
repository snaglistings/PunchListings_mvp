export const LANDING_MEDIA_COLLECTION = 'landing_page_media';
export const LANDING_MEDIA_SETTINGS_COLLECTION = 'landing_page_media_settings';

export const DEFAULT_LANDING_MEDIA_SETTINGS = Object.freeze({
  enabled: true,
  paused: false,
  defaultImageDurationSeconds: 7,
  defaultVideoDurationSeconds: 15,
  transitionDurationMs: 1200,
  transitionType: 'crossfade',
  autoplayVideos: true,
  loopVideos: false,
  zoomEnabled: true,
  overlayEnabled: true,
  overlayOpacity: 0.4,
  pauseWhenHidden: true,
  mobileImageOnly: true,
  fallbackMediaId: '',
  reducedMotionFallbackMediaId: '',
});

export const IMAGE_TYPES = Object.freeze({
  jpg: { mime: 'image/jpeg', signature: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: 'image/jpeg', signature: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  png: { mime: 'image/png', signature: (b) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  webp: { mime: 'image/webp', signature: (b) => b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
  mp4: { mime: 'video/mp4', signature: (b) => b.length >= 12 && b.toString('ascii', 4, 8) === 'ftyp' },
  webm: { mime: 'video/webm', signature: (b) => b.length >= 4 && b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) },
});

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_BATCH_BYTES = 120 * 1024 * 1024;
export const MAX_BATCH_FILES = 8;

export function normalizeSettings(input = {}) {
  const settings = { ...DEFAULT_LANDING_MEDIA_SETTINGS, ...input };
  const numberBetween = (value, min, max, fallback) => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  return {
    enabled: settings.enabled !== false,
    paused: settings.paused === true,
    defaultImageDurationSeconds: Math.round(numberBetween(settings.defaultImageDurationSeconds, 3, 60, 7)),
    defaultVideoDurationSeconds: Math.round(numberBetween(settings.defaultVideoDurationSeconds, 3, 60, 15)),
    transitionDurationMs: Math.round(numberBetween(settings.transitionDurationMs, 250, 5000, 1200)),
    transitionType: ['crossfade', 'fade'].includes(settings.transitionType) ? settings.transitionType : 'crossfade',
    autoplayVideos: settings.autoplayVideos !== false,
    loopVideos: settings.loopVideos === true,
    zoomEnabled: settings.zoomEnabled !== false,
    overlayEnabled: settings.overlayEnabled !== false,
    overlayOpacity: Number(numberBetween(settings.overlayOpacity, 0, 0.8, 0.4).toFixed(2)),
    pauseWhenHidden: settings.pauseWhenHidden !== false,
    mobileImageOnly: settings.mobileImageOnly === true,
    fallbackMediaId: typeof settings.fallbackMediaId === 'string' ? settings.fallbackMediaId.slice(0, 80) : '',
    reducedMotionFallbackMediaId: typeof settings.reducedMotionFallbackMediaId === 'string'
      ? settings.reducedMotionFallbackMediaId.slice(0, 80)
      : '',
  };
}

export function publicLandingMedia(item) {
  return {
    id: item.id,
    title: item.title,
    filename: item.filename,
    mediaType: item.mediaType,
    mimeType: item.mimeType,
    mediaUrl: `/api/landing-media/assets/${encodeURIComponent(item.id)}?v=${encodeURIComponent(new Date(item.updatedAt || item.createdAt || Date.now()).getTime())}`,
    thumbnailUrl: '',
    durationSeconds: item.durationSeconds,
    transitionDurationMs: item.transitionDurationMs,
    transitionType: item.transitionType,
    videoStartSeconds: item.videoStartSeconds,
    videoEndSeconds: item.videoEndSeconds,
    playbackMode: item.playbackMode,
    focalPosition: item.focalPosition,
    displayOrder: item.displayOrder,
    isActive: item.isActive,
  };
}

export function publicLandingSettings(settings) {
  const {
    enabled,
    paused,
    defaultImageDurationSeconds,
    defaultVideoDurationSeconds,
    transitionDurationMs,
    transitionType,
    autoplayVideos,
    loopVideos,
    zoomEnabled,
    overlayEnabled,
    overlayOpacity,
    pauseWhenHidden,
    mobileImageOnly,
    fallbackMediaId,
    reducedMotionFallbackMediaId,
  } = normalizeSettings(settings);
  return {
    enabled,
    paused,
    defaultImageDurationSeconds,
    defaultVideoDurationSeconds,
    transitionDurationMs,
    transitionType,
    autoplayVideos,
    loopVideos,
    zoomEnabled,
    overlayEnabled,
    overlayOpacity,
    pauseWhenHidden,
    mobileImageOnly,
    fallbackMediaId,
    reducedMotionFallbackMediaId,
  };
}

export function sanitizeFilename(filename = '') {
  const base = String(filename).split(/[\\/]/).pop() || 'upload';
  return base.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[^\w.\- ()]/g, '_').slice(0, 120) || 'upload';
}

export function validateMediaFile(file, buffer) {
  const filename = sanitizeFilename(file?.name);
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const type = IMAGE_TYPES[ext];
  if (!type) return { error: 'Use JPG, JPEG, PNG, WEBP, MP4, or WEBM files.' };
  const mediaType = ['mp4', 'webm'].includes(ext) ? 'video' : 'image';
  const maxBytes = mediaType === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (!file?.size || file.size > maxBytes || buffer.length > maxBytes) {
    return { error: `${mediaType === 'video' ? 'Video' : 'Image'} files must be smaller than ${mediaType === 'video' ? '50 MB' : '15 MB'}.` };
  }
  if (file.type && file.type !== type.mime && file.type !== 'application/octet-stream') {
    return { error: 'The file extension and media type do not match.' };
  }
  if (!type.signature(buffer)) return { error: 'The uploaded file content does not match its file type.' };
  return { filename, ext, mimeType: type.mime, mediaType };
}
