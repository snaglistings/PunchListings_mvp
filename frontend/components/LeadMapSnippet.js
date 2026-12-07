'use client';

import { Lock } from 'lucide-react';

/**
 * Approximate map snippet for locked leads.
 * Shows an OSM tile (~1 mile area) with a circle overlay indicating the
 * approximate area of the lead. The circle hides the exact location while
 * still giving the pro a sense of where the work is.
 * Props: lat, lng, zoom (default 12 ≈ wide neighborhood), size (px)
 */
export default function LeadMapSnippet({ lat, lng, zoom = 12, size = 140, label = 'Approximate area' }) {
  if (lat == null || lng == null) return null;
  // Compute OSM tile x/y from lat/lng at given zoom
  const n = 2 ** zoom;
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  const externalTiles = process.env.NEXT_PUBLIC_OSM_TILES_APPROVED === 'true';
  const tileUrl = `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;

  return (
    <div
      className="relative overflow-hidden rounded-xl border"
      style={{ width: '100%', height: size }}
      data-testid="lead-map-snippet"
      aria-label={label}
    >
      {externalTiles && <img
        src={tileUrl}
        alt="approximate area"
        className="absolute inset-0 w-full h-full object-cover"
        loading="lazy"
      />}
      {/* soft overlay */}
      <div className="absolute inset-0 bg-black/5 dark:bg-black/15" />
      {/* circle indicator */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div
          className="rounded-full border-2 shadow-lg"
          style={{
            width: size * 0.55,
            height: size * 0.55,
            borderColor: 'hsl(var(--primary))',
            background: 'hsl(var(--primary) / 0.18)',
          }}
        />
      </div>
      <div className="absolute bottom-1 left-1 right-1 flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/55 text-white text-[10px] font-medium">
        <Lock className="h-2.5 w-2.5" />
        <span className="truncate">{label}</span>
      </div>
    </div>
  );
}
