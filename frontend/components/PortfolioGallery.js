'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { safePortfolioImages } from '@/lib/profile-media-safety.mjs';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function PortfolioGallery({ images = [], alt = 'Portfolio image' }) {
  const [openIdx, setOpenIdx] = useState(-1);
  const [mounted, setMounted] = useState(false);
  const visibleImages = useMemo(() => safePortfolioImages(images), [images]);
  const activeImage = visibleImages[openIdx];
  useEffect(() => { if (openIdx !== -1 && !activeImage) setOpenIdx(-1); }, [openIdx, activeImage]);

  useEffect(() => { setMounted(true); }, []);

  const open = useCallback((i) => setOpenIdx(i), []);
  const close = useCallback(() => setOpenIdx(-1), []);
  const next = useCallback(() => setOpenIdx((i) => visibleImages.length ? (i + 1) % visibleImages.length : -1), [visibleImages.length]);
  const prev = useCallback(() => setOpenIdx((i) => visibleImages.length ? (i - 1 + visibleImages.length) % visibleImages.length : -1), [visibleImages.length]);

  useEffect(() => {
    if (openIdx === -1) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prev();
      } else if (e.key === ' ' || e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'Home' || e.key === 'End' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        // Prevent background scroll while lightbox is open
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [openIdx, close, next, prev]);

  if (!visibleImages.length) {
    return <p className="text-sm text-muted-foreground">No locally renderable portfolio images.</p>;
  }

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3" data-testid="portfolio-gallery">
        {visibleImages.map((url, i) => (
          <button
            key={`${i}-${url}`}
            onClick={() => open(i)}
            className="group relative aspect-square overflow-hidden rounded-xl bg-muted focus:outline-none focus:ring-2 focus:ring-primary"
            data-testid={`portfolio-thumb-${i}`}
          >
            <img
              src={url}
              alt={`${alt} ${i + 1}`}
              loading="lazy"
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-2 text-[10px] text-white font-medium">
              View larger
            </div>
          </button>
        ))}
      </div>

      {activeImage && mounted && createPortal((
        <div
          className="fixed inset-0 z-[200] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={close}
          data-testid="portfolio-lightbox"
        >
          <button
            onClick={(e) => { e.stopPropagation(); close(); }}
            className="absolute top-4 right-4 text-white/80 hover:text-white p-2 rounded-full bg-black/40 hover:bg-black/60 transition-colors"
            aria-label="Close"
            data-testid="lightbox-close"
          >
            <X className="h-5 w-5" />
          </button>

          <Button
            variant="secondary"
            size="icon"
            onClick={(e) => { e.stopPropagation(); prev(); }}
            className="absolute left-4 z-10 h-11 w-11 rounded-full"
            aria-label="Previous"
            data-testid="lightbox-prev"
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            onClick={(e) => { e.stopPropagation(); next(); }}
            className="absolute right-4 z-10 h-11 w-11 rounded-full"
            aria-label="Next"
            data-testid="lightbox-next"
          >
            <ChevronRight className="h-5 w-5" />
          </Button>

          <div className="max-w-5xl w-full max-h-[85vh] flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
            <img
              src={activeImage}
              alt={`${alt} ${openIdx + 1}`}
              className="max-h-[80vh] w-auto rounded-xl shadow-2xl object-contain"
            />
            <div className="mt-3 flex items-center gap-3 text-white/90 text-sm">
              <span className="tabular-nums">{openIdx + 1} / {visibleImages.length}</span>
              <a
                href={activeImage}
                rel="noopener noreferrer"
                download
                className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-white/10 hover:bg-white/20 transition-colors"
              >
                <Download className="h-3 w-3" /> Download image
              </a>
            </div>
          </div>
        </div>
      ), document.body)}
    </>
  );
}
