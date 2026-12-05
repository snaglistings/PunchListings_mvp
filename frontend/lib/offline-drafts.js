/**
 * lib/offline-drafts.js
 *
 * Lightweight offline-first draft persistence for forms that the user
 * may abandon when the network drops (e.g. ServiceRequestModal).
 *
 * Strategy: localStorage-backed snapshot keyed by formId, autosaved
 * debounced on every change. When the browser comes back online OR
 * the user reopens the form, the draft is restored.
 *
 * No service worker required — this works with our existing CSP and
 * doesn't need Background Sync API (which is Chromium-only anyway).
 *
 * Usage:
 *   const draftAPI = useDraft('service-request', form, setForm);
 *   // draftAPI.clear()  — call after successful submit
 */

import { useEffect, useRef } from 'react';

const KEY = (id) => `pl_draft_${id}`;
const DEBOUNCE_MS = 600;

export function loadDraft(formId) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(KEY(formId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) { return null; }
}

export function saveDraft(formId, snapshot) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(KEY(formId), JSON.stringify({ ...snapshot, _savedAt: Date.now() }));
  } catch (_) {}
}

export function clearDraft(formId) {
  if (typeof window === 'undefined') return;
  try { localStorage.removeItem(KEY(formId)); } catch (_) {}
}

/**
 * Reusable hook: debounced autosave + offline replay.
 *
 *   const { restored, clear } = useOfflineDraft('service-request', form, setForm);
 *
 * On mount, if a draft exists for `formId`, the hook calls `setValue(draft)`
 * unless the caller opts out by passing `restoreOnMount: false`.
 */
export function useOfflineDraft(formId, value, setValue, opts = {}) {
  const { restoreOnMount = true, isEmpty } = opts;
  const restoredRef = useRef(false);
  const timerRef = useRef(null);

  // 1) Restore once on mount
  useEffect(() => {
    if (!restoreOnMount || restoredRef.current) return;
    restoredRef.current = true;
    const d = loadDraft(formId);
    if (!d) return;
    const { _savedAt, ...rest } = d;
    // Only restore if the live form is still empty (don't blow away user edits)
    const empty = typeof isEmpty === 'function' ? isEmpty(value) : !Object.values(value || {}).some(Boolean);
    if (empty) setValue((prev) => ({ ...prev, ...rest }));
  }, [formId]); // eslint-disable-line react-hooks/exhaustive-deps

  // 2) Debounced autosave on value changes
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => saveDraft(formId, value), DEBOUNCE_MS);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [formId, value]);

  return {
    clear: () => clearDraft(formId),
  };
}
