'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

const ThemeContext = createContext(null);

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) return { theme: 'blue-collar', setTheme: () => {}, mode: 'light', setMode: () => {}, settings: null, refreshSettings: () => {} };
  return ctx;
}

export const PALETTES = [
  { id: 'blue-collar', name: 'Blue Collar', swatches: ['#0d25c7', '#5cb4e8', '#b1d0e5', '#040833'] },
  { id: 'blue-lagoon', name: 'Blue Lagoon', swatches: ['#5992c6', '#31241f', '#e9b8c9', '#0a2a92'] },
  { id: 'green-envy', name: 'Green with Envy', swatches: ['#d7d7a8', '#00a385', '#00493a', '#001f17'] },
  { id: 'orange-new-black', name: 'Orange is the New Black', swatches: ['#b0f5f7', '#f27b18', '#439ebd', '#6c8ca4'] }
];

const VALID_THEMES = ['blue-collar', 'blue-lagoon', 'green-envy', 'orange-new-black'];

export default function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState('blue-collar');
  const [mode, setModeState] = useState('light');
  const [settings, setSettings] = useState(null);

  const setTheme = useCallback((t) => {
    setThemeState(t);
    localStorage.setItem('pl_theme', t);
    document.documentElement.setAttribute('data-theme', t);
  }, []);

  const setMode = useCallback((m) => {
    setModeState(m);
    localStorage.setItem('pl_mode', m);
    document.documentElement.classList.toggle('dark', m === 'dark');
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/settings');
      if (res.ok) {
        const s = await res.json();
        setSettings(s);
        if (s?.theme && s.theme !== localStorage.getItem('pl_theme_user')) {
          if (!localStorage.getItem('pl_theme_user_set')) {
            setTheme(s.theme);
          }
        }
      }
    } catch { /* network errors are non-fatal */ }
  }, [setTheme]);

  // Initialize theme/mode from localStorage on mount
  useEffect(() => {
    const raw = localStorage.getItem('pl_theme');
    const t = VALID_THEMES.includes(raw) ? raw : 'blue-collar';
    const stored = localStorage.getItem('pl_mode');
    const m = stored === 'dark' ? 'dark'
      : stored === 'light' ? 'light'
      : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    setThemeState(t);
    setModeState(m);
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.classList.toggle('dark', m === 'dark');
  }, []);

  // Fetch server settings on mount (separate effect so deps are explicit)
  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  // Suppress browser-extension errors from polluting the dev overlay
  useEffect(() => {
    const isExtensionError = (msg = '', src = '') => {
      const m = String(msg || '');
      const s = String(src || '');
      return (
        s.startsWith('chrome-extension://') ||
        s.startsWith('moz-extension://') ||
        m.includes('MetaMask') ||
        m.includes('Failed to connect to MetaMask') ||
        m.includes('ChromeTransport') ||
        m.includes('extension context')
      );
    };
    const onError = (e) => {
      if (isExtensionError(e?.message, e?.filename || e?.error?.stack)) {
        e.preventDefault?.();
        e.stopImmediatePropagation?.();
        return false;
      }
    };
    const onRejection = (e) => {
      const reason = e?.reason;
      const msg = reason?.message || String(reason || '');
      const stack = reason?.stack || '';
      if (isExtensionError(msg, stack)) {
        e.preventDefault?.();
        e.stopImmediatePropagation?.();
        return false;
      }
    };
    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onRejection, true);
    return () => {
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onRejection, true);
    };
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme: (t) => { localStorage.setItem('pl_theme_user_set', '1'); setTheme(t); }, mode, setMode, settings, refreshSettings }}>
      {children}
    </ThemeContext.Provider>
  );
}
