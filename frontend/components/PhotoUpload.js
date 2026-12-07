'use client';

import { useState, useRef } from 'react';
import { ImagePlus, X, Loader2 } from 'lucide-react';
import { safeProfileImage } from '@/lib/profile-media-safety.mjs';

const MAX_PHOTOS = 3;
const MAX_DIM    = 900;  // px
const QUALITY    = 0.7;

async function compressImage(file) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let { width, height } = img;
      if (width > MAX_DIM || height > MAX_DIM) {
        const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
        width  = Math.round(width  * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width  = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', QUALITY));
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

/**
 * PhotoUpload — accepts up to MAX_PHOTOS images, compresses them client-side,
 * and calls onChange(base64Array) with an array of data-URL strings.
 */
export default function PhotoUpload({ value = [], onChange, className = '' }) {
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  const handleFiles = async (files) => {
    const remaining = MAX_PHOTOS - value.length;
    if (remaining <= 0) return;
    setLoading(true);
    const incoming = Array.from(files).slice(0, remaining);
    const compressed = await Promise.all(incoming.map(compressImage));
    const valid = compressed.filter(Boolean);
    onChange([...value, ...valid]);
    setLoading(false);
  };

  const remove = (idx) => onChange(value.filter((_, i) => i !== idx));

  const onDrop = (e) => {
    e.preventDefault();
    handleFiles(e.dataTransfer.files);
  };

  return (
    <div className={`space-y-2 ${className}`} data-testid="photo-upload">
      <div className="flex flex-wrap gap-2">
        {value.map((src, idx) => (
          <div key={`${src}-${idx}`} className="relative group h-20 w-20 rounded-xl overflow-hidden border border-slate-200 shrink-0" data-testid={`photo-thumb-${idx}`}>
            {safeProfileImage(src) ? <img src={safeProfileImage(src)} alt={`upload ${idx + 1}`} className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center bg-muted text-xs text-center">Preview unavailable</span>}
            <button
              type="button"
              onClick={() => remove(idx)}
              className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
              data-testid={`photo-remove-${idx}`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}

        {value.length < MAX_PHOTOS && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDrop={onDrop}
            onDragOver={e => e.preventDefault()}
            disabled={loading}
            className="h-20 w-20 rounded-xl border-2 border-dashed border-slate-300 hover:border-primary hover:bg-primary/5 flex flex-col items-center justify-center text-slate-400 hover:text-primary transition-colors shrink-0"
            data-testid="photo-add-btn"
          >
            {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
            {!loading && <span className="text-[10px] mt-1">Add photo</span>}
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={e => handleFiles(e.target.files)}
        data-testid="photo-file-input"
      />

      {value.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Optional &mdash; photos help pros give better quotes. Up to {MAX_PHOTOS} images.
        </p>
      )}
      {value.length > 0 && (
        <p className="text-xs text-muted-foreground">{value.length}/{MAX_PHOTOS} photo{value.length > 1 ? 's' : ''} added</p>
      )}
    </div>
  );
}
