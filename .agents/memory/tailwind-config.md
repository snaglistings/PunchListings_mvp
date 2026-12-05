---
name: Tailwind config required for Next.js
description: Missing tailwind.config.js + postcss.config.js causes Tailwind JIT to skip arbitrary value classes
---

## Problem
The frontend was missing `tailwind.config.js` and `postcss.config.js`. Without these, Tailwind JIT doesn't know which files to scan, so arbitrary value classes like `from-[#040833]`, `bg-[#0d25c7]`, `text-[#5cb4e8]` etc. are NOT compiled. The result: hero section background gradient not applied → white background → white text invisible on white.

## Symptoms
- Hero section shows background image but no overlay text
- Auth form left panel has dark blue background (from Tailwind theme classes) but arbitrary hex color classes not applied
- Only ~299 lines in compiled CSS vs thousands expected

## Fix
Created `frontend/tailwind.config.js` with:
- `content: ['./pages/**/*.{js,ts,jsx,tsx}', './components/**/*.{js,ts,jsx,tsx}', './app/**/*.{js,ts,jsx,tsx}', './lib/**/*.{js,ts,jsx,tsx}']`
- `theme.extend.colors` with shadcn/ui CSS variable mappings (primary, secondary, muted, etc.)
- `plugins: [require('tailwindcss-animate')]`

Created `frontend/postcss.config.js` with `{ tailwindcss: {}, autoprefixer: {} }`.

Must also clear `.next` cache after adding these files (`rm -rf frontend/.next`).

**Why:** Tailwind JIT v3 produces NO utility classes without content paths. Next.js doesn't auto-configure tailwind.config.js; it must exist explicitly.
