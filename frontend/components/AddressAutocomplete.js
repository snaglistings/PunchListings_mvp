'use client';

/**
 * AddressAutocomplete — debounced Nominatim (OpenStreetMap) lookup.
 * Free, no API key. We respect Nominatim's usage policy:
 *   - Send a descriptive User-Agent via Referer (browser provides this).
 *   - Throttle queries (debounced 350ms).
 *   - Only fire when the user has typed ≥ 3 chars.
 *
 * Usage:
 *   <AddressAutocomplete
 *     value={street}
 *     onChange={(text) => setStreet(text)}
 *     onPick={(parts) => setAddress(parts)}      // { street, city, state, zipcode }
 *   />
 */
import { useState, useEffect, useRef } from 'react';
import { Input } from '@/components/ui/input';
import { MapPin, Loader2 } from 'lucide-react';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';

function normalize(item) {
  const a = item.address || {};
  // Nominatim sometimes returns `house_number` and `road` separately.
  const street = [a.house_number, a.road || a.pedestrian || a.footway].filter(Boolean).join(' ');
  return {
    street,
    city:    a.city || a.town || a.village || a.hamlet || a.suburb || '',
    state:   a.state_code || a.state || '',
    zipcode: a.postcode || '',
    displayName: item.display_name || street,
  };
}

export default function AddressAutocomplete({
  value,
  onChange,
  onPick,
  placeholder = 'Start typing an address…',
  testid = 'address-autocomplete',
  countryCodes = 'us',
  className = '',
  disabled = false,
}) {
  const [query, setQuery]       = useState(value || '');
  const [results, setResults]   = useState([]);
  const [loading, setLoading]   = useState(false);
  const [open, setOpen]         = useState(false);
  const debounceRef = useRef(null);
  const boxRef = useRef(null);

  // Sync external `value` (e.g. when parent resets the form).
  useEffect(() => { setQuery(value || ''); }, [value]);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    window.addEventListener('mousedown', handler);
    return () => window.removeEventListener('mousedown', handler);
  }, []);

  const search = (q) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!q || q.trim().length < 3) { setResults([]); setLoading(false); return; }
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const url = `${NOMINATIM}?format=jsonv2&addressdetails=1&limit=5&countrycodes=${countryCodes}&q=${encodeURIComponent(q)}`;
        const r = await fetch(url);
        if (!r.ok) { setResults([]); return; }
        const data = await r.json();
        setResults(Array.isArray(data) ? data.map(normalize) : []);
        setOpen(true);
      } catch { setResults([]); }
      finally { setLoading(false); }
    }, 350);
  };

  const handleChange = (e) => {
    const v = e.target.value;
    setQuery(v);
    onChange?.(v);
    search(v);
  };

  const pick = (item) => {
    setQuery(item.street || item.displayName);
    setOpen(false);
    onChange?.(item.street || item.displayName);
    onPick?.(item);
  };

  return (
    <div ref={boxRef} className={`relative ${className}`} data-testid={testid}>
      <div className="relative">
        <Input
          value={query}
          onChange={handleChange}
          onFocus={() => results.length > 0 && setOpen(true)}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          data-testid={`${testid}-input`}
        />
        {loading && (
          <Loader2 className="absolute right-2 top-2.5 h-4 w-4 animate-spin text-muted-foreground" />
        )}
      </div>

      {open && results.length > 0 && (
        <ul
          className="absolute z-50 mt-1 w-full max-h-64 overflow-auto rounded-lg border bg-popover shadow-lg"
          data-testid={`${testid}-results`}
        >
          {results.map((r, i) => (
            <li
              key={i}
              className="px-3 py-2 cursor-pointer hover:bg-muted text-sm flex items-start gap-2"
              onMouseDown={(e) => { e.preventDefault(); pick(r); }}
              data-testid={`${testid}-result-${i}`}
            >
              <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="font-medium truncate">{r.street || r.displayName}</div>
                <div className="text-xs text-muted-foreground truncate">
                  {[r.city, r.state, r.zipcode].filter(Boolean).join(', ')}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
