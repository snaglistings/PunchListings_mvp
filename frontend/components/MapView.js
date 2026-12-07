'use client';

import { useEffect, useRef, useState } from 'react';
import { safeMapAvatar } from '@/lib/map-avatar-safety.mjs';

export default function MapView({ center, pros = [], radius = 15, onPickPro, height = 480,
                                   jobs = [], onPickJob = null, ownPro = null }) {
  const mapRef        = useRef(null);
  const containerRef  = useRef(null);
  const markersRef    = useRef([]);
  const jobMarkersRef = useRef([]);
  const ownMarkerRef  = useRef(null);
  const maplibreRef   = useRef(null);
  const [mapReady, setMapReady] = useState(false);

  const externalTiles = process.env.NEXT_PUBLIC_OSM_TILES_APPROVED === 'true';

  // Initialize map once
  useEffect(() => {
    let mounted = true;
    (async () => {
      const maplibregl = (await import('maplibre-gl')).default;
      if (!mounted || mapRef.current) return;
      maplibreRef.current = maplibregl;
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: {
          version: 8,
          sources: externalTiles ? {
            osm: {
              type: 'raster',
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              attribution: '© OpenStreetMap contributors'
            }
          } : {},
          layers: externalTiles ? [{ id: 'osm', type: 'raster', source: 'osm' }]
            : [{ id: 'offline-background', type: 'background', paint: { 'background-color': '#e5e7eb' } }]
        },
        center: [center?.lng || -84.388, center?.lat || 33.749],
        zoom: 11
      });
      map.addControl(new maplibregl.NavigationControl(), 'top-right');
      map.addControl(
        new maplibregl.GeolocateControl({
          positionOptions: { enableHighAccuracy: true },
          trackUserLocation: false,
          showUserLocation: true
        }),
        'top-right'
      );
      mapRef.current = map;
      map.once('load', () => {
        if (mounted) setMapReady(true);
      });
      // If style already loaded synchronously
      if (map.isStyleLoaded()) setMapReady(true);
    })().catch(() => { if (mounted) setMapReady(false); });
    return () => { mounted = false; mapRef.current?.remove(); mapRef.current = null; maplibreRef.current = null; setMapReady(false); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update center & radius circle when map is ready
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !center) return;
    try {
      map.flyTo({ center: [center.lng, center.lat], zoom: 11 });
      const circle = makeCircle(center, radius);
      if (map.getSource('radius-src')) {
        map.getSource('radius-src').setData(circle);
      } else {
        map.addSource('radius-src', { type: 'geojson', data: circle });
        map.addLayer({
          id: 'radius-fill', type: 'fill', source: 'radius-src',
          paint: { 'fill-color': '#0d25c7', 'fill-opacity': 0.08 }
        });
        map.addLayer({
          id: 'radius-line', type: 'line', source: 'radius-src',
          paint: { 'line-color': '#0d25c7', 'line-width': 2, 'line-dasharray': [2, 2] }
        });
      }
    } catch (err) {
      // Radius circle is non-essential decoration — log at debug level, don't break the map.
      if (typeof console !== 'undefined') console.debug('MapView radius update skipped:', err?.message);
    }
  }, [center?.lat, center?.lng, radius, mapReady]);

  // ── Pro markers: circular avatar preview ──────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    pros.forEach((p) => {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
      const el = document.createElement('div');
      el.className = 'pl-map-marker';
      const img = document.createElement('img');
      const avatar = safeMapAvatar(p.avatarUrl);
      if (avatar) img.src = avatar;
      else { img.style.display = 'none'; el.classList.add('pl-map-marker-fallback'); }
      img.className = 'pl-map-marker-img';
      img.onerror = () => { img.style.display = 'none'; el.classList.add('pl-map-marker-fallback'); };
      el.appendChild(img);
      el.onclick = () => onPickPro && onPickPro(p);

      const popup = new maplibregl.Popup({ offset: 22, closeButton: false }).setHTML(`
        <div class="pl-map-popup-wrap">
          <div class="pl-map-popup-row">
            ${avatar ? `<img src="${escapeHtml(avatar)}" class="pl-map-popup-avatar" alt=""/>` : '<span class="pl-map-popup-avatar" aria-hidden="true"></span>'}
            <div>
              <div class="pl-map-popup-title">${escapeHtml(p.businessName)}</div>
              <div class="pl-map-popup-meta">★ ${Number(p.rating || 0).toFixed(1)} · ${escapeHtml(String(p.reviewsCount || 0))} reviews · ${escapeHtml(p.distanceMiles || '?')} mi</div>
            </div>
          </div>
        </div>`);

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([p.lng, p.lat])
        .setPopup(popup)
        .addTo(map);
      markersRef.current.push(marker);
    });
  }, [pros, onPickPro, mapReady]);

  // ── Job markers: locked (grey+lock) vs unlocked (amber+briefcase) ──
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl || !mapReady) return;

    jobMarkersRef.current.forEach((m) => m.remove());
    jobMarkersRef.current = [];

    jobs.forEach((j) => {
      if (!j.lat || !j.lng) return;
      const locked = j.location_locked;
      const fill   = locked ? '#9ca3af' : '#f59e0b';

      const el = document.createElement('div');
      el.className = 'pl-map-job-marker';
      el.appendChild(makePinSvg(fill, locked));
      el.onclick = () => onPickJob && onPickJob(j);

      const popup = new maplibregl.Popup({ offset: 20, closeButton: false }).setHTML(`
        <div class="pl-map-job-popup">
          <div class="pl-map-job-title">${escapeHtml(j.title)}</div>
          ${locked ? '<div class="pl-map-job-locked">&#128274; Reveal lead to see exact location</div>' : ''}
          <div class="pl-map-job-skills">${escapeHtml((j.skills || []).join(', ') || '—')}</div>
          <div class="pl-map-job-budget">${escapeHtml(j.budget || '')}${j.timing ? ' · ' + escapeHtml(j.timing) : ''}</div>
        </div>`);

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([j.lng, j.lat])
        .setPopup(popup)
        .addTo(map);
      jobMarkersRef.current.push(marker);
    });
  }, [jobs, onPickJob, mapReady]);

  // ── Own-pro marker: green-bordered avatar ─────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreRef.current;
    if (!map || !maplibregl || !mapReady || !ownPro?.lat || !ownPro?.lng) return;

    if (ownMarkerRef.current) { ownMarkerRef.current.remove(); ownMarkerRef.current = null; }

    const el = document.createElement('div');
    el.className = 'pl-map-own-marker';
    const img = document.createElement('img');
    const avatar = safeMapAvatar(ownPro.avatarUrl);
    if (avatar) img.src = avatar;
    else { img.style.display = 'none'; el.classList.add('pl-map-own-fallback'); }
    img.className = 'pl-map-marker-img';
    img.onerror = () => { img.style.display = 'none'; el.classList.add('pl-map-own-fallback'); };
    el.appendChild(img);

    const popup = new maplibregl.Popup({ offset: 26, closeButton: false }).setHTML(
      `<div class="pl-map-own-popup">${escapeHtml(ownPro.businessName || 'You')}</div>`
    );

    ownMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([ownPro.lng, ownPro.lat])
      .setPopup(popup)
      .addTo(map);
  }, [ownPro?.lat, ownPro?.lng, ownPro?.avatarUrl, mapReady]);

  return (
    <div ref={containerRef} style={{ height, width: '100%' }} className="rounded-2xl overflow-hidden border" />
  );
}

function makePinSvg(fill, locked) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '30'); svg.setAttribute('height', '38'); svg.setAttribute('viewBox', '0 0 30 38');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M15 1C8.4 1 3 6.2 3 12.7C3 21.7 15 37 15 37S27 21.7 27 12.7C27 6.2 21.6 1 15 1Z');
  path.setAttribute('fill', fill); path.setAttribute('stroke', 'white'); path.setAttribute('stroke-width', '1.5');
  svg.appendChild(path);
  if (locked) {
    const r1 = document.createElementNS(ns, 'rect');
    r1.setAttribute('x', '10'); r1.setAttribute('y', '12'); r1.setAttribute('width', '10');
    r1.setAttribute('height', '8'); r1.setAttribute('rx', '1.5'); r1.setAttribute('fill', 'white');
    svg.appendChild(r1);
    const r2 = document.createElementNS(ns, 'rect');
    r2.setAttribute('x', '12'); r2.setAttribute('y', '9'); r2.setAttribute('width', '6');
    r2.setAttribute('height', '6'); r2.setAttribute('rx', '3'); r2.setAttribute('fill', 'none');
    r2.setAttribute('stroke', 'white'); r2.setAttribute('stroke-width', '1.5');
    svg.appendChild(r2);
  } else {
    const r1 = document.createElementNS(ns, 'rect');
    r1.setAttribute('x', '9'); r1.setAttribute('y', '10'); r1.setAttribute('width', '12');
    r1.setAttribute('height', '9'); r1.setAttribute('rx', '1.5'); r1.setAttribute('fill', 'white');
    svg.appendChild(r1);
    const ln = document.createElementNS(ns, 'line');
    ln.setAttribute('x1', '9'); ln.setAttribute('y1', '14'); ln.setAttribute('x2', '21'); ln.setAttribute('y2', '14');
    ln.setAttribute('stroke', fill); ln.setAttribute('stroke-width', '1.2');
    svg.appendChild(ln);
    const r2 = document.createElementNS(ns, 'rect');
    r2.setAttribute('x', '13'); r2.setAttribute('y', '8'); r2.setAttribute('width', '4');
    r2.setAttribute('height', '4'); r2.setAttribute('rx', '1'); r2.setAttribute('fill', 'white');
    svg.appendChild(r2);
  }
  return svg;
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function makeCircle(center, radiusMi) {
  const points = 64;
  const km = radiusMi * 1.60934;
  const coords = [];
  const lat = (center.lat * Math.PI) / 180;
  for (let i = 0; i <= points; i++) {
    const angle = (i / points) * 2 * Math.PI;
    const dx = (km * Math.cos(angle)) / (111.32 * Math.cos(lat));
    const dy = (km * Math.sin(angle)) / 110.574;
    coords.push([center.lng + dx, center.lat + dy]);
  }
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] } };
}
