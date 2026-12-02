'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_LANDING_MEDIA_SETTINGS } from '@/lib/landing-media-shared';

const EXISTING_HERO_FALLBACK = 'https://static.prod-images.emergentagent.com/jobs/c6aeb2f5-8a2b-4cc8-8cd1-c0f98c3d38ac/images/efc474d3a86e95a57b663b2945ca1a44bcb25d724c61d759714ea5983bfb22a9.png';

function mediaUrl(item) {
  return item?.mediaUrl || item?.url || '';
}

function MediaLayer({
  item,
  fallbackImage,
  settings,
  isCurrent,
  zoom,
  videoRef,
  onVideoEnded,
  onVideoTime,
  onVideoFailure,
  shouldPlay = false,
}) {
  const localVideoRef = useRef(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const isVideo = item?.mediaType === 'video' || item?.type === 'video';
  const position = item?.focalPosition || '50% 50%';

  useEffect(() => {
    setVideoFailed(false);
  }, [item?.id, item?.updatedAt]);

  useEffect(() => {
    const video = localVideoRef.current;
    if (!video) return;
    if (!shouldPlay) video.pause();
    else video.play().catch((error) => {
      if (error?.name !== 'AbortError') onVideoFailure?.();
    });
  }, [shouldPlay, item?.id, videoRef, onVideoFailure]);

  if (!item || (isVideo && videoFailed)) {
    return (
      <img
        src={item?.thumbnailUrl || fallbackImage || EXISTING_HERO_FALLBACK}
        alt=""
        aria-hidden="true"
        className={`h-full w-full object-cover ${zoom ? 'hero-media-zoom' : ''}`}
        style={{ objectPosition: position }}
      />
    );
  }

  if (isVideo) {
    return (
      <video
        ref={(node) => {
          localVideoRef.current = node;
          if (videoRef) videoRef.current = node;
        }}
        src={mediaUrl(item)}
        poster={item.thumbnailUrl || fallbackImage || EXISTING_HERO_FALLBACK}
        muted
        playsInline
        autoPlay={false}
        preload={isCurrent ? 'metadata' : 'none'}
        onEnded={onVideoEnded}
        onTimeUpdate={onVideoTime}
        onError={() => {
          setVideoFailed(true);
          onVideoFailure?.();
        }}
        onLoadedMetadata={(event) => {
          const startAt = Math.max(0, Number(item.videoStartSeconds) || 0);
          if (startAt > 0) {
            try { event.currentTarget.currentTime = startAt; } catch {}
          }
        }}
        aria-hidden="true"
        className={`h-full w-full object-cover ${zoom ? 'hero-media-zoom' : ''}`}
        style={{ objectPosition: position }}
      />
    );
  }

  return (
    <img
      src={mediaUrl(item) || fallbackImage || EXISTING_HERO_FALLBACK}
      alt=""
      aria-hidden="true"
      loading={isCurrent ? 'eager' : 'lazy'}
      onError={onVideoFailure}
      className={`h-full w-full object-cover ${zoom ? 'hero-media-zoom' : ''}`}
      style={{ objectPosition: position }}
    />
  );
}

export function CinematicMediaBackground({
  media = [],
  settings = DEFAULT_LANDING_MEDIA_SETTINGS,
  className = '',
  fallbackImage = EXISTING_HERO_FALLBACK,
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [previousIndex, setPreviousIndex] = useState(null);
  const [transitionStarted, setTransitionStarted] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);
  const [isMobile, setIsMobile] = useState(true);
  const [inViewport, setInViewport] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  const [failedIds, setFailedIds] = useState([]);
  const containerRef = useRef(null);
  const transitionTimerRef = useRef(null);
  const advanceTimerRef = useRef(null);
  const videoRef = useRef(null);

  const normalizedSettings = useMemo(
    () => ({ ...DEFAULT_LANDING_MEDIA_SETTINGS, ...(settings || {}) }),
    [settings]
  );

  useEffect(() => {
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotionChange = () => setReducedMotion(motionQuery.matches);
    const onResize = () => setIsMobile(window.innerWidth < 768);
    const onVisibility = () => setPageVisible(document.visibilityState === 'visible');
    onMotionChange();
    onResize();
    onVisibility();
    motionQuery.addEventListener?.('change', onMotionChange);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      motionQuery.removeEventListener?.('change', onMotionChange);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || !('IntersectionObserver' in window)) return undefined;
    const observer = new IntersectionObserver(([entry]) => setInViewport(entry.isIntersecting), { threshold: 0.01 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const playableMedia = useMemo(() => {
    const active = (Array.isArray(media) ? media : []).filter((item) =>
      item?.isActive !== false && mediaUrl(item) && !failedIds.includes(item.id));
    const images = active.filter((item) => item.mediaType !== 'video' && item.type !== 'video');
    const fallbackId = reducedMotion
      ? normalizedSettings.reducedMotionFallbackMediaId || normalizedSettings.fallbackMediaId
      : normalizedSettings.fallbackMediaId;
    const selectedFallback = images.find((item) => item.id === fallbackId) || images[0];
    if (reducedMotion || !normalizedSettings.enabled) return selectedFallback ? [selectedFallback] : [];
    if (isMobile && normalizedSettings.mobileImageOnly) return images.length ? images : [];
    return active;
  }, [failedIds, isMobile, media, normalizedSettings, reducedMotion]);

  const fallbackMedia = useMemo(() => {
    const images = (Array.isArray(media) ? media : []).filter((item) =>
      item?.isActive !== false && item.mediaType !== 'video' && item.type !== 'video' && mediaUrl(item) && !failedIds.includes(item.id)
    );
    const fallbackId = reducedMotion
      ? normalizedSettings.reducedMotionFallbackMediaId || normalizedSettings.fallbackMediaId
      : normalizedSettings.fallbackMediaId;
    return images.find((item) => item.id === fallbackId) || images[0] || null;
  }, [media, normalizedSettings, reducedMotion, failedIds]);

  useEffect(() => {
    setCurrentIndex(0);
    setPreviousIndex(null);
    setTransitionStarted(false);
    setFailedIds([]);
  }, [media]);

  const clearTimers = useCallback(() => {
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    advanceTimerRef.current = null;
    transitionTimerRef.current = null;
  }, []);

  const advance = useCallback(() => {
    if (transitionTimerRef.current) clearTimeout(transitionTimerRef.current);
    if (playableMedia.length <= 1) return;
    const nextIndex = (currentIndex + 1) % playableMedia.length;
    setPreviousIndex(currentIndex);
    setCurrentIndex(nextIndex);
    setTransitionStarted(false);
    requestAnimationFrame(() => requestAnimationFrame(() => setTransitionStarted(true)));
    const duration = Math.max(250, Number(playableMedia[nextIndex]?.transitionDurationMs) || normalizedSettings.transitionDurationMs);
    transitionTimerRef.current = setTimeout(() => setPreviousIndex(null), duration);
  }, [currentIndex, normalizedSettings.transitionDurationMs, playableMedia]);

  useEffect(() => {
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
    const clearAdvance = () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    };
    const current = playableMedia[currentIndex];
    if (!current || reducedMotion || !normalizedSettings.enabled || normalizedSettings.paused ||
      !inViewport || (normalizedSettings.pauseWhenHidden && !pageVisible)) return clearAdvance;
    const isVideo = current.mediaType === 'video' || current.type === 'video';
    if (isVideo && current.playbackMode === 'full' && normalizedSettings.autoplayVideos) return clearAdvance;
    const defaultDuration = isVideo
      ? normalizedSettings.defaultVideoDurationSeconds
      : normalizedSettings.defaultImageDurationSeconds;
    const seconds = Math.max(3, Number(current.durationSeconds) || defaultDuration);
    advanceTimerRef.current = setTimeout(() => {
      if (playableMedia.length === 1) videoRef.current?.pause();
      else advance();
    }, seconds * 1000);
    return clearAdvance;
  }, [advance, clearTimers, currentIndex, normalizedSettings, playableMedia, reducedMotion, inViewport, pageVisible]);

  useEffect(() => {
    const current = playableMedia[currentIndex];
    const next = playableMedia[(currentIndex + 1) % Math.max(1, playableMedia.length)];
    if (!current || !next || next.mediaType === 'video' || next.type === 'video') return;
    const image = new Image();
    image.src = mediaUrl(next);
  }, [currentIndex, playableMedia]);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const current = playableMedia[currentIndex] || playableMedia[0];
  const previous = previousIndex == null ? null : playableMedia[previousIndex];
  const transitionDuration = Math.max(
    250,
    Number(current?.transitionDurationMs) || normalizedSettings.transitionDurationMs
  );
  const fallbackSource = fallbackMedia?.mediaUrl || fallbackImage;
  const shouldPlay = inViewport && (!normalizedSettings.pauseWhenHidden || pageVisible) && normalizedSettings.enabled &&
    !normalizedSettings.paused && !reducedMotion && normalizedSettings.autoplayVideos;
  const fadeOnly = (current?.transitionType || normalizedSettings.transitionType) === 'fade';
  const markCurrentFailed = useCallback(() => {
    if (!current?.id) return;
    setFailedIds((ids) => ids.includes(current.id) ? ids : [...ids, current.id]);
    setCurrentIndex(0);
    setPreviousIndex(null);
  }, [current?.id]);

  const handleVideoEnded = () => {
    if (current?.playbackMode === 'loop' || (normalizedSettings.loopVideos && current?.playbackMode !== 'full')) {
      const video = videoRef.current;
      const startAt = Math.max(0, Number(current.videoStartSeconds) || 0);
      if (video) {
        video.currentTime = startAt;
        video.play().catch(() => setFailedIds((ids) => [...ids, current.id]));
      }
      return;
    }
    if (playableMedia.length > 1) advance();
  };

  const handleVideoTime = (event) => {
    const endAt = Number(current?.videoEndSeconds) || 0;
    if (!endAt || event.currentTarget.currentTime < endAt) return;
    if (current?.playbackMode === 'loop' || (normalizedSettings.loopVideos && current?.playbackMode !== 'full')) {
      event.currentTarget.currentTime = Math.max(0, Number(current.videoStartSeconds) || 0);
      return;
    }
    event.currentTarget.pause();
    if (playableMedia.length > 1) advance();
  };

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`}
      aria-hidden="true"
      data-testid="landing-media-background"
    >
      <div className="absolute inset-0 bg-gradient-to-br from-[#040833] via-[#0d25c7] to-[#5cb4e8]" />
      {!current && (
        <img
          src={fallbackSource || EXISTING_HERO_FALLBACK}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-25 mix-blend-luminosity"
        />
      )}
      {[...(previous ? [{ item: previous, active: false }] : []), ...(current ? [{ item: current, active: true }] : [])].map(({ item, active }) => (
        <div
          key={`${item.id}-${item.updatedAt || ''}`}
          className="absolute inset-0 transition-opacity ease-in-out"
          style={{
            opacity: active ? (previousIndex == null || transitionStarted ? 1 : 0) : (transitionStarted ? 0 : 1),
            transitionDuration: `${fadeOnly ? transitionDuration / 2 : transitionDuration}ms`,
            transitionDelay: active && previousIndex != null && fadeOnly ? `${transitionDuration / 2}ms` : '0ms',
          }}
        >
          <MediaLayer
            item={item}
            fallbackImage={fallbackSource}
            settings={normalizedSettings}
            isCurrent={active}
            zoom={normalizedSettings.zoomEnabled && !reducedMotion}
            videoRef={active ? videoRef : null}
            onVideoEnded={active ? handleVideoEnded : undefined}
            onVideoTime={active ? handleVideoTime : undefined}
            onVideoFailure={active ? markCurrentFailed : undefined}
            shouldPlay={active && shouldPlay}
          />
        </div>
      ))}
      {normalizedSettings.overlayEnabled && (
        <div
          className="absolute inset-0 bg-black"
          style={{ opacity: Math.max(0, Math.min(0.8, Number(normalizedSettings.overlayOpacity) || 0)) }}
        />
      )}
    </div>
  );
}

export default function LandingHeroBackground() {
  const [media, setMedia] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_LANDING_MEDIA_SETTINGS);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/landing-media', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setMedia(Array.isArray(data.media) ? data.media : []);
        setSettings({ ...DEFAULT_LANDING_MEDIA_SETTINGS, ...(data.settings || {}) });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  return <CinematicMediaBackground media={media} settings={settings} />;
}
