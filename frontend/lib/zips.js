// Curated Atlanta-area ZIP -> { lat, lng, city }
export const ZIPS = {
  '30303': { lat: 33.7537, lng: -84.3863, city: 'Atlanta (Downtown)' },
  '30305': { lat: 33.8298, lng: -84.3833, city: 'Atlanta (Buckhead S)' },
  '30306': { lat: 33.7836, lng: -84.3520, city: 'Atlanta (Virginia-Highland)' },
  '30308': { lat: 33.7714, lng: -84.3814, city: 'Atlanta (Midtown E)' },
  '30309': { lat: 33.7898, lng: -84.3895, city: 'Atlanta (Midtown)' },
  '30312': { lat: 33.7507, lng: -84.3598, city: 'Atlanta (Old Fourth Ward)' },
  '30315': { lat: 33.7034, lng: -84.3853, city: 'Atlanta (South)' },
  '30316': { lat: 33.7375, lng: -84.3309, city: 'Atlanta (East Atlanta)' },
  '30318': { lat: 33.7893, lng: -84.4348, city: 'Atlanta (West Midtown)' },
  '30319': { lat: 33.8704, lng: -84.3380, city: 'Brookhaven' },
  '30324': { lat: 33.8225, lng: -84.3554, city: 'Atlanta (Buckhead E)' },
  '30327': { lat: 33.8628, lng: -84.4149, city: 'Atlanta (Buckhead N)' },
  '30329': { lat: 33.8225, lng: -84.3185, city: 'Atlanta (NE)' },
  '30338': { lat: 33.9395, lng: -84.3132, city: 'Dunwoody' },
  '30342': { lat: 33.8932, lng: -84.3735, city: 'Sandy Springs S' },
  '30350': { lat: 33.9740, lng: -84.3460, city: 'Sandy Springs N' },
  '30060': { lat: 33.9526, lng: -84.5499, city: 'Marietta S' },
  '30067': { lat: 33.9244, lng: -84.4938, city: 'Marietta E' },
  '30144': { lat: 34.0234, lng: -84.6155, city: 'Kennesaw' },
  '30032': { lat: 33.7407, lng: -84.2647, city: 'Decatur' },
  '30030': { lat: 33.7748, lng: -84.2963, city: 'Decatur Central' },
  '30084': { lat: 33.8651, lng: -84.2104, city: 'Tucker' },
  '30341': { lat: 33.8853, lng: -84.2876, city: 'Chamblee' },
  '30033': { lat: 33.7976, lng: -84.2647, city: 'North Decatur' },
  '30024': { lat: 34.0537, lng: -84.1310, city: 'Suwanee' }
};

export const ATLANTA_CENTER = { lat: 33.7490, lng: -84.3880 };

export function lookupZip(zip) {
  return ZIPS[zip] || null;
}

export function suggestZips(q) {
  if (!q) return [];
  const s = String(q).toLowerCase();
  const out = [];
  for (const [zip, info] of Object.entries(ZIPS)) {
    if (zip.startsWith(s) || info.city.toLowerCase().includes(s)) {
      out.push({ zip, ...info });
    }
    if (out.length >= 8) break;
  }
  return out;
}
