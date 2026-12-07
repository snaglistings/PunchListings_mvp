'use client';

import { safeLandingMediaUrl } from '@/lib/landing-media-safety.mjs';
import { cloneElement, isValidElement, useCallback, useEffect, useId, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowUp, ArrowDown, Eye, Film, GripVertical, ImagePlus, Loader2, RefreshCw, Save, Trash2, Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CinematicMediaBackground } from '@/components/CinematicMediaBackground';
import { DEFAULT_LANDING_MEDIA_SETTINGS } from '@/lib/landing-media-shared';

const EDITABLE_FIELDS = [
  'title',
  'durationSeconds',
  'transitionDurationMs',
  'transitionType',
  'videoStartSeconds',
  'videoEndSeconds',
  'playbackMode',
  'focalPosition',
];

function sendFiles(url, files, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const file of files) form.append(url.endsWith('/replace') ? 'file' : 'files', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onerror = () => reject(new Error('Upload could not reach the server.'));
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch {}
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(data.error || 'Upload failed.'));
        return;
      }
      resolve(data);
    };
    xhr.send(form);
  });
}

function Field({ label, children, hint }) {
  const fieldId = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={fieldId} className="text-xs font-semibold">{label}</Label>
      {isValidElement(children) ? cloneElement(children, { id: fieldId }) : children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function LandingMediaTab() {
  const [media, setMedia] = useState([]);
  const [settings, setSettings] = useState(DEFAULT_LANDING_MEDIA_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [draggedId, setDraggedId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/landing-media', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to load media.');
      setMedia(Array.isArray(data.media) ? data.media : []);
      setSettings({ ...DEFAULT_LANDING_MEDIA_SETTINGS, ...(data.settings || {}) });
    } catch (error) {
      toast.error(error.message || 'Failed to load the media library.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const uploadFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploadProgress(0);
    try {
      const data = await sendFiles('/api/admin/landing-media/upload', files, setUploadProgress);
      toast.success(`${data.media?.length || files.length} media file${files.length === 1 ? '' : 's'} uploaded.`);
      await load();
    } catch (error) {
      toast.error(error.message || 'Media upload failed.');
    } finally {
      setUploadProgress(null);
    }
  };

  const updateDraft = (id, patch) => {
    setMedia((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  };

  const saveMedia = async (item) => {
    const patch = Object.fromEntries(EDITABLE_FIELDS
      .filter((field) => item.mediaType === 'video' || !['videoStartSeconds', 'videoEndSeconds', 'playbackMode'].includes(field))
      .map((field) => [field, item[field]]));
    try {
      const response = await fetch(`/api/admin/landing-media/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save this item.');
      updateDraft(item.id, data.media);
      toast.success('Media settings saved.');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const toggleActive = async (item) => {
    const nextValue = !item.isActive;
    try {
      const response = await fetch(`/api/admin/landing-media/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: nextValue }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not change media status.');
      updateDraft(item.id, data.media);
      toast.success(nextValue ? 'Added to the slideshow.' : 'Removed from the slideshow.');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const replaceMedia = async (item, file) => {
    if (!file) return;
    setUploadProgress(0);
    try {
      const data = await sendFiles(`/api/admin/landing-media/${encodeURIComponent(item.id)}/replace`, [file], setUploadProgress);
      updateDraft(item.id, data.media);
      toast.success('Media file replaced.');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setUploadProgress(null);
    }
  };

  const deleteMedia = async (item) => {
    if (!window.confirm(`Permanently delete “${item.title || item.filename}”? This cannot be undone.`)) return;
    try {
      const response = await fetch(`/api/admin/landing-media/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not delete this file.');
      setMedia((items) => items.filter((current) => current.id !== item.id));
      setSettings((current) => ({
        ...current,
        fallbackMediaId: current.fallbackMediaId === item.id ? '' : current.fallbackMediaId,
        reducedMotionFallbackMediaId: current.reducedMotionFallbackMediaId === item.id ? '' : current.reducedMotionFallbackMediaId,
      }));
      toast.success('Media permanently deleted.');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const reorder = async (sourceId, targetId) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const ordered = [...media];
    const sourceIndex = ordered.findIndex((item) => item.id === sourceId);
    const targetIndex = ordered.findIndex((item) => item.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const [moved] = ordered.splice(sourceIndex, 1);
    ordered.splice(targetIndex, 0, moved);
    const withOrder = ordered.map((item, displayOrder) => ({ ...item, displayOrder }));
    setMedia(withOrder);
    try {
      const response = await fetch('/api/admin/landing-media/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: withOrder.map((item) => item.id) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save the media order.');
      toast.success('Slideshow order saved.');
    } catch (error) {
      toast.error(error.message);
      load();
    }
  };

  const updateSetting = (key, value) => setSettings((current) => ({ ...current, [key]: value }));

  const saveSettings = async () => {
    setSavingSettings(true);
    try {
      const response = await fetch('/api/admin/landing-media/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save slideshow settings.');
      setSettings({ ...DEFAULT_LANDING_MEDIA_SETTINGS, ...(data.settings || {}) });
      toast.success('Slideshow settings saved.');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const activeImages = media.filter((item) => item.isActive && item.mediaType === 'image');
  const uploadInput = (
    <input
      type="file"
      multiple
      accept=".jpg,.jpeg,.png,.webp,.mp4,.webm,image/jpeg,image/png,image/webp,video/mp4,video/webm"
      className="hidden"
      onChange={(event) => {
        uploadFiles(event.target.files);
        event.target.value = '';
      }}
      data-testid="landing-media-upload-input"
    />
  );

  return (
    <div className="space-y-5" data-testid="admin-landing-media">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Landing Page Media Manager</h2>
          <p className="text-sm text-muted-foreground">Manage the images and muted video clips behind the home-page search.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading} data-testid="landing-media-refresh">
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />Refresh
          </Button>
          <label className="inline-flex cursor-pointer">
            {uploadInput}
            <span className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:shadow-md">
              <Upload className="mr-1.5 h-3.5 w-3.5" />Add media
            </span>
          </label>
        </div>
      </div>

      {uploadProgress != null && (
        <Card className="space-y-2 p-3" data-testid="landing-media-upload-progress">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Uploading to persistent storage…</span>
            <span>{uploadProgress}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-[width]" style={{ width: `${uploadProgress}%` }} />
          </div>
        </Card>
      )}

      <Card className="space-y-4 p-4 card-soft">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-primary" />
          <h3 className="font-semibold">Live preview</h3>
          <Badge variant="outline" className="ml-auto">{media.filter((item) => item.isActive).length} active</Badge>
        </div>
        <div className="relative isolate min-h-64 overflow-hidden rounded-xl bg-[#040833]">
          <CinematicMediaBackground media={media} settings={settings} className="rounded-xl" />
          <div className="pointer-events-none relative z-10 flex min-h-64 items-center px-6 py-8 text-white md:px-10">
            <div className="max-w-lg">
              <div className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/75">Nationwide · Trusted local pros</div>
              <div className="text-3xl font-black leading-tight md:text-4xl">Hire trusted local pros.</div>
              <div className="mt-2 text-sm text-white/80">Your current search form remains in front of the background.</div>
              <div className="mt-5 inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground">Find Pros</div>
            </div>
          </div>
        </div>
      </Card>

      <Card className="space-y-4 p-4 card-soft" data-testid="landing-media-settings">
        <div>
          <h3 className="font-semibold">Slideshow settings</h3>
          <p className="text-xs text-muted-foreground">Changes apply to the public home page when saved.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.enabled} onChange={(e) => updateSetting('enabled', e.target.checked)} data-testid="landing-media-enabled" />
            Enable background slideshow
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.paused} onChange={(e) => updateSetting('paused', e.target.checked)} />
            Pause slideshow and videos
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.autoplayVideos} onChange={(e) => updateSetting('autoplayVideos', e.target.checked)} />
            Allow muted video autoplay
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.loopVideos} onChange={(e) => updateSetting('loopVideos', e.target.checked)} />
            Loop videos while displayed
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.zoomEnabled} onChange={(e) => updateSetting('zoomEnabled', e.target.checked)} />
            Enable subtle background zoom
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.overlayEnabled} onChange={(e) => updateSetting('overlayEnabled', e.target.checked)} />
            Show dark text-readability overlay
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.pauseWhenHidden} onChange={(e) => updateSetting('pauseWhenHidden', e.target.checked)} />
            Pause when page is hidden
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.mobileImageOnly} onChange={(e) => updateSetting('mobileImageOnly', e.target.checked)} />
            Use images only on mobile
          </label>
          <Field label="Default image duration (seconds)">
            <Input type="number" min="3" max="60" value={settings.defaultImageDurationSeconds}
              onChange={(e) => updateSetting('defaultImageDurationSeconds', Number(e.target.value))} />
          </Field>
          <Field label="Default video duration (seconds)">
            <Input type="number" min="3" max="60" value={settings.defaultVideoDurationSeconds}
              onChange={(e) => updateSetting('defaultVideoDurationSeconds', Number(e.target.value))} />
          </Field>
          <Field label="Global transition duration (ms)">
            <Input type="number" min="250" max="5000" step="50" value={settings.transitionDurationMs}
              onChange={(e) => updateSetting('transitionDurationMs', Number(e.target.value))} />
          </Field>
          <Field label="Transition effect">
            <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={settings.transitionType} onChange={(e) => updateSetting('transitionType', e.target.value)}>
              <option value="crossfade">Crossfade</option>
              <option value="fade">Fade</option>
            </select>
          </Field>
          <Field label="Overlay opacity">
            <div className="flex items-center gap-3">
              <input className="w-full accent-primary" type="range" min="0" max="0.8" step="0.05"
                value={settings.overlayOpacity} onChange={(e) => updateSetting('overlayOpacity', Number(e.target.value))} />
              <span className="w-10 text-right text-xs tabular-nums">{Math.round(settings.overlayOpacity * 100)}%</span>
            </div>
          </Field>
          <Field label="Reduced-motion fallback image" hint="Shown instead of autoplaying media for visitors who prefer less motion.">
            <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={settings.reducedMotionFallbackMediaId || ''} onChange={(e) => updateSetting('reducedMotionFallbackMediaId', e.target.value)}>
              <option value="">Use first active image</option>
              {activeImages.map((item) => <option key={item.id} value={item.id}>{item.title || item.filename}</option>)}
            </select>
          </Field>
          <Field label="Still-image fallback" hint="Used if a video cannot play or a media request fails.">
            <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={settings.fallbackMediaId || ''} onChange={(e) => updateSetting('fallbackMediaId', e.target.value)}>
              <option value="">Use first active image</option>
              {activeImages.map((item) => <option key={item.id} value={item.id}>{item.title || item.filename}</option>)}
            </select>
          </Field>
        </div>
        <div className="flex justify-end">
          <Button onClick={saveSettings} disabled={savingSettings} className="btn-primary" data-testid="landing-media-save-settings">
            {savingSettings ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Save slideshow settings
          </Button>
        </div>
      </Card>

      <div className="space-y-3" data-testid="landing-media-library">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold">Media library</h3>
            <p className="text-xs text-muted-foreground">Drag cards or use their arrows to reorder. Images: up to 15 MB. Videos: up to 50 MB. Eight files per batch, 120 MB total.</p>
          </div>
          <Badge variant="secondary">{media.length} items</Badge>
        </div>
        {loading ? (
          <Card className="flex h-36 items-center justify-center text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading media…</Card>
        ) : media.length === 0 ? (
          <Card className="flex flex-col items-center justify-center gap-2 p-8 text-center">
            <ImagePlus className="h-8 w-8 text-muted-foreground" />
            <p className="font-medium">No landing media yet</p>
            <p className="max-w-lg text-xs text-muted-foreground">Add JPG, JPEG, PNG, WEBP, MP4, or WEBM files. Uploaded files are stored persistently, not in the app's temporary filesystem.</p>
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {media.map((item) => (
              <Card key={item.id} draggable
                onDragStart={() => setDraggedId(item.id)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => { reorder(draggedId, item.id); setDraggedId(null); }}
                onDragEnd={() => setDraggedId(null)}
                className={`space-y-3 p-3 card-soft ${draggedId === item.id ? 'opacity-50' : ''}`}
                data-testid={`landing-media-card-${item.id}`}>
                <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-muted">
                  {item.mediaType === 'video' ? (
                    <video src={safeLandingMediaUrl(item) || undefined} controls muted playsInline preload="metadata"
                      className="h-full w-full object-cover" aria-label={`Preview ${item.title || item.filename}`} />
                  ) : (
                    <img src={safeLandingMediaUrl(item) || undefined} alt={item.title || item.filename} className="h-full w-full object-cover"
                      style={{ objectPosition: item.focalPosition || '50% 50%' }} />
                  )}
                  <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-[10px] font-medium text-white">
                    {item.mediaType === 'video' ? <Film className="h-3 w-3" /> : <ImagePlus className="h-3 w-3" />}
                    {item.mediaType === 'video' ? 'Video' : 'Image'}
                  </span>
                  <span className="absolute right-2 top-2 rounded-full bg-black/70 px-2 py-1 text-[10px] font-medium text-white">
                    <GripVertical className="mr-1 inline h-3 w-3" />Order {item.displayOrder + 1}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <Field label="Media title">
                      <Input value={item.title || ''} maxLength={120} onChange={(e) => updateDraft(item.id, { title: e.target.value })} />
                    </Field>
                    <p className="mt-1 truncate text-[11px] text-muted-foreground" title={item.filename}>{item.filename}</p>
                  </div>
                  <Badge variant={item.isActive ? 'default' : 'outline'} className="mt-5 shrink-0">{item.isActive ? 'Active' : 'Inactive'}</Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>Slideshow position {media.indexOf(item) + 1}</span>
                  <div className="flex gap-1">
                    <Button size="icon" variant="outline" className="h-7 w-7" disabled={media.indexOf(item) === 0}
                      aria-label={`Move ${item.title || item.filename} earlier`}
                      onClick={() => reorder(item.id, media[media.indexOf(item) - 1]?.id)}><ArrowUp /></Button>
                    <Button size="icon" variant="outline" className="h-7 w-7" disabled={media.indexOf(item) === media.length - 1}
                      aria-label={`Move ${item.title || item.filename} later`}
                      onClick={() => reorder(item.id, media[media.indexOf(item) + 1]?.id)}><ArrowDown /></Button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Display duration (seconds)" hint="Blank uses the slideshow default.">
                    <Input type="number" min="3" max="60" value={item.durationSeconds ?? ''}
                      placeholder={String(item.mediaType === 'video' ? settings.defaultVideoDurationSeconds : settings.defaultImageDurationSeconds)}
                      onChange={(e) => updateDraft(item.id, { durationSeconds: e.target.value === '' ? null : Number(e.target.value) })} />
                  </Field>
                  <Field label="Transition (ms)" hint="Blank uses the global transition speed.">
                    <Input type="number" min="250" max="5000" step="50" value={item.transitionDurationMs ?? ''}
                      placeholder={String(settings.transitionDurationMs)}
                      onChange={(e) => updateDraft(item.id, { transitionDurationMs: e.target.value === '' ? null : Number(e.target.value) })} />
                  </Field>
                  <Field label="Transition effect">
                    <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={item.transitionType || 'default'} onChange={(e) => updateDraft(item.id, { transitionType: e.target.value === 'default' ? null : e.target.value })}>
                      <option value="default">Use slideshow setting</option>
                      <option value="crossfade">Crossfade</option>
                      <option value="fade">Fade</option>
                    </select>
                  </Field>
                  {item.mediaType === 'video' ? (
                    <>
                      <Field label="Start position (seconds)">
                        <Input type="number" min="0" step="0.5" value={item.videoStartSeconds || 0}
                          onChange={(e) => updateDraft(item.id, { videoStartSeconds: Number(e.target.value) })} />
                      </Field>
                      <Field label="End position (0 = full clip)">
                        <Input type="number" min="0" step="0.5" value={item.videoEndSeconds || 0}
                          onChange={(e) => updateDraft(item.id, { videoEndSeconds: Number(e.target.value) })} />
                      </Field>
                      <Field label="Playback mode">
                        <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                          value={item.playbackMode || 'timed'} onChange={(e) => updateDraft(item.id, { playbackMode: e.target.value })}>
                          <option value="full">Play full clip</option>
                          <option value="timed">Play once for duration</option>
                          <option value="loop">Loop while displayed</option>
                        </select>
                      </Field>
                    </>
                  ) : (
                    <Field label="Image focal position">
                      <select className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={item.focalPosition || '50% 50%'} onChange={(e) => updateDraft(item.id, { focalPosition: e.target.value })}>
                        <option value="0% 0%">Top left</option>
                        <option value="50% 0%">Top center</option>
                        <option value="100% 0%">Top right</option>
                        <option value="0% 50%">Center left</option>
                        <option value="50% 50%">Center</option>
                        <option value="100% 50%">Center right</option>
                        <option value="0% 100%">Bottom left</option>
                        <option value="50% 100%">Bottom center</option>
                        <option value="100% 100%">Bottom right</option>
                      </select>
                    </Field>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => toggleActive(item)} data-testid={`landing-media-toggle-${item.id}`}>
                      {item.isActive ? 'Remove from slideshow' : 'Enable'}
                    </Button>
                    <label className="inline-flex cursor-pointer">
                      <input type="file" accept={item.mediaType === 'image' ? '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp' : '.mp4,.webm,video/mp4,video/webm'}
                        className="hidden" onChange={(event) => { replaceMedia(item, event.target.files?.[0]); event.target.value = ''; }} />
                      <span className="inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium hover:bg-accent hover:text-accent-foreground">Replace file</span>
                    </label>
                  </div>
                  <div className="flex gap-1">
                    <Button size="icon" variant="outline" className="h-8 w-8 text-destructive" onClick={() => deleteMedia(item)}
                      aria-label={`Permanently delete ${item.title || item.filename}`} data-testid={`landing-media-delete-${item.id}`}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" className="btn-primary" onClick={() => saveMedia(item)} data-testid={`landing-media-save-${item.id}`}>
                      <Save className="mr-1.5 h-3.5 w-3.5" />Save
                    </Button>
                  </div>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Uploaded {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : 'date unavailable'}
                  {item.sizeBytes ? ` · ${(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : ''}
                </p>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
