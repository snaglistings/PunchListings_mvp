'use client';
/**
 * lib/service-icons.js
 *
 * Shared icon registry for Industries & Services so the SAME set of Lucide
 * glyphs resolves everywhere (homepage cards, admin managers, pickers).
 *
 * Icons are stored on documents as plain strings (e.g. "Wrench"); this module
 * maps those names to Lucide components with a safe fallback. Adding a new icon
 * = add one import + one map entry here (and the name to the *_ICON_NAMES list
 * so admins can pick it). No other file needs to change.
 */
import {
  Wrench, Zap, Wind, Home, Trees, PaintBucket, Sparkles, Hammer, ChefHat, Bath,
  Bug, Square, HardHat, Factory, Truck, Blocks, Cog, Tractor, Car, CircuitBoard,
  Plane, Warehouse, Anchor, Sun, Cable, Droplets, Refrigerator, ClipboardCheck,
  Grid, Drill, Scissors, Laptop, Camera, GraduationCap, Heart, PawPrint, Briefcase,
} from 'lucide-react';

export const SERVICE_ICONS = {
  Wrench, Zap, Wind, Home, Trees, PaintBucket, Sparkles, Hammer, ChefHat, Bath,
  Bug, Square, HardHat, Factory, Truck, Blocks, Cog, Tractor, Car, CircuitBoard,
  Plane, Warehouse, Anchor, Sun, Cable, Droplets, Refrigerator, ClipboardCheck,
  Grid, Drill, Scissors, Laptop, Camera, GraduationCap, Heart, PawPrint, Briefcase,
};

/** Resolve an icon name → Lucide component, falling back to a wrench. */
export function resolveServiceIcon(name, fallback = Wrench) {
  return SERVICE_ICONS[name] || fallback;
}

/** Icon names offered in the Service icon picker. */
export const SERVICE_ICON_NAMES = [
  'Wrench', 'Zap', 'Wind', 'Home', 'Trees', 'PaintBucket', 'Sparkles', 'Hammer',
  'ChefHat', 'Bath', 'Bug', 'Square', 'HardHat', 'Factory', 'Truck', 'Blocks',
  'Cog', 'Tractor', 'Car', 'CircuitBoard', 'Plane', 'Warehouse', 'Anchor', 'Sun',
  'Cable', 'Droplets', 'Refrigerator', 'ClipboardCheck', 'Drill', 'Scissors',
];

/** Icon names offered in the Industry icon picker. */
export const INDUSTRY_ICON_NAMES = [
  'Grid', 'HardHat', 'Factory', 'Truck', 'Zap', 'Bug', 'ClipboardCheck', 'Home',
  'Wrench', 'Trees', 'Sparkles', 'Laptop', 'Camera', 'GraduationCap', 'Heart',
  'Car', 'PawPrint', 'Briefcase', 'Sun', 'Anchor', 'Warehouse', 'Cable',
];
