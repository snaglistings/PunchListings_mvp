'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { X, Search, Check, Plus, AlertCircle, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';

/**
 * CategorySkillsEditor
 *
 * Mobile-first editor for a Pro's Category + Services.
 *  - `value`     : { categoryId: string|null, skillIds: string[] }
 *  - `onChange`  : (next) => void              (controlled)
 *  - `readOnly`  : boolean                     (renders chips only, no controls)
 *
 * Services are filtered to the chosen category so the multi-select stays focused.
 */
export default function CategorySkillsEditor({ value, onChange, readOnly = false }) {
  const [categories, setCategories] = useState([]);
  const [allSkills, setAllSkills]   = useState([]);
  const [skillQuery, setSkillQuery] = useState('');
  const [showPicker, setShowPicker] = useState(false);
  const [loadError, setLoadError]   = useState(null);
  const pickerRef = useRef(null);

  const categoryId = value?.categoryId || null;
  const skillIds   = useMemo(() => Array.isArray(value?.skillIds) ? value.skillIds : [], [value]);

  // Fetch categories + services once on mount
  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch('/api/categories').then(r => r.ok ? r.json() : Promise.reject(new Error(`categories ${r.status}`))),
      fetch('/api/services').then(r => r.ok ? r.json() : Promise.reject(new Error(`services ${r.status}`))),
    ])
      .then(([c, s]) => {
        if (!alive) return;
        setCategories(Array.isArray(c) ? c : []);
        setAllSkills(Array.isArray(s) ? s : []);
      })
      .catch((err) => {
        if (!alive) return;
        setCategories([]);
        setAllSkills([]);
        setLoadError(err.message || 'Failed to load categories/services');
        toast.error("Couldn't load categories — try again in a moment.");
      });
    return () => { alive = false; };
  }, []);

  // Close picker when clicking outside
  useEffect(() => {
    if (!showPicker) return;
    const onClick = (e) => { if (pickerRef.current && !pickerRef.current.contains(e.target)) setShowPicker(false); };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [showPicker]);

  const skillsForCategory = useMemo(() => {
    if (!categoryId) return [];
    const cat = categories.find(c => c.id === categoryId);
    if (!cat) return [];
    return allSkills
      .filter(s => s.categorySlug === cat.slug)
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }, [allSkills, categories, categoryId]);

  const filteredSkills = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    if (!q) return skillsForCategory;
    return skillsForCategory.filter(s => s.name.toLowerCase().includes(q));
  }, [skillsForCategory, skillQuery]);

  const selectedSkills = useMemo(
    () => skillIds.map(id => allSkills.find(s => s.id === id)).filter(Boolean),
    [skillIds, allSkills]
  );

  const handleCategoryChange = (newId) => {
    const newCat = categories.find(c => c.id === newId);
    const validIds = skillIds.filter(sid => allSkills.find(s => s.id === sid && s.categorySlug === newCat?.slug));
    onChange?.({ categoryId: newId, skillIds: validIds });
  };

  const toggleSkill = (skillId) => {
    const next = skillIds.includes(skillId)
      ? skillIds.filter(id => id !== skillId)
      : [...skillIds, skillId];
    onChange?.({ categoryId, skillIds: next });
  };

  // Read-only display (chips + label)
  if (readOnly) {
    const cat = categories.find(c => c.id === categoryId);
    return (
      <div className="space-y-2" data-testid="category-skills-readonly">
        {cat && (
          <div className="text-xs text-muted-foreground">
            Category: <span className="font-semibold text-foreground">{cat.name}</span>
          </div>
        )}
        {selectedSkills.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {selectedSkills.map(s => (
              <Badge key={s.id} variant="secondary" className="text-xs" data-testid={`skill-chip-readonly-${s.slug}`}>
                {s.name}
              </Badge>
            ))}
          </div>
        ) : (
          <div className="text-xs text-muted-foreground italic">No services selected</div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="category-skills-editor">
      {loadError && (
        <div
          className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
          data-testid="category-skills-load-error"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>Couldn't load categories/services — refresh the page to try again.</span>
        </div>
      )}
      {/* Category dropdown (native <select> — bulletproof on mobile, no Radix
          auto-scroll mis-mapping when options exceed viewport height). */}
      <div>
        <Label htmlFor="pro-category-select">Category</Label>
        <div className="relative">
          <select
            id="pro-category-select"
            value={categoryId || ''}
            onChange={(e) => handleCategoryChange(e.target.value || null)}
            className="w-full appearance-none rounded-md border border-input bg-background px-3 py-2 pr-9 text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="category-select-trigger"
          >
            <option value="" data-testid="category-option-none">— No category —</option>
            {categories.map(c => (
              <option key={c.id} value={c.id} data-testid={`category-option-${c.slug}`}>
                {c.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        </div>
        <p className="text-[11px] text-muted-foreground mt-1">
          Pick the main category that best fits your business.
        </p>
      </div>

      {/* Services multi-select */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <Label>Services</Label>
          <span className="text-[11px] text-muted-foreground">
            {selectedSkills.length} selected
          </span>
        </div>

        {/* Selected chips with remove (X) */}
        <div
          className="min-h-[44px] flex flex-wrap gap-1.5 p-2 rounded-lg border bg-background"
          data-testid="skill-chips-container"
        >
          {selectedSkills.length === 0 && (
            <span className="text-xs text-muted-foreground self-center px-1">
              {categoryId ? 'No services yet — add some below' : 'Select a category first'}
            </span>
          )}
          {selectedSkills.map(s => (
            <Badge
              key={s.id}
              variant="secondary"
              className="text-xs gap-1 pl-2 pr-1 py-1"
              data-testid={`skill-chip-${s.slug}`}
            >
              {s.name}
              <button
                type="button"
                onClick={() => toggleSkill(s.id)}
                className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full hover:bg-muted-foreground/20 active:bg-muted-foreground/30 transition-colors"
                aria-label={`Remove ${s.name}`}
                data-testid={`skill-chip-remove-${s.slug}`}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>

        {/* Add-skill picker */}
        {categoryId && (
          <div className="relative mt-2" ref={pickerRef}>
            <button
              type="button"
              onClick={() => setShowPicker(v => !v)}
              className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-dashed hover:bg-muted/50 active:bg-muted transition-colors"
              data-testid="skills-picker-toggle"
            >
              <Plus className="h-3.5 w-3.5" />
              {showPicker ? 'Hide services' : 'Add / remove services'}
            </button>

            {showPicker && (
              <div
                className="absolute z-30 left-0 right-0 mt-1 max-h-72 overflow-hidden rounded-lg border bg-popover shadow-md"
                data-testid="skills-picker"
              >
                <div className="p-2 border-b sticky top-0 bg-popover">
                  <div className="relative">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      autoFocus
                      placeholder="Search services…"
                      value={skillQuery}
                      onChange={(e) => setSkillQuery(e.target.value)}
                      className="pl-7 h-8 text-sm"
                      data-testid="skills-search-input"
                    />
                  </div>
                </div>
                <div className="max-h-56 overflow-y-auto py-1">
                  {filteredSkills.length === 0 && (
                    <div className="px-3 py-4 text-xs text-muted-foreground text-center">
                      No skills match “{skillQuery}”
                    </div>
                  )}
                  {filteredSkills.map(s => {
                    const isSelected = skillIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleSkill(s.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-left hover:bg-muted/60 active:bg-muted transition-colors ${
                          isSelected ? 'bg-primary/5' : ''
                        }`}
                        data-testid={`skill-option-${s.slug}`}
                      >
                        <span className="truncate">{s.name}</span>
                        {isSelected && <Check className="h-4 w-4 text-primary shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        <p className="text-[11px] text-muted-foreground mt-1">
          Services shown depend on the selected category. Chips can be removed with the &times; icon.
        </p>
      </div>
    </div>
  );
}
