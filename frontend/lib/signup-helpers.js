import { v4 as uuidv4 } from 'uuid';
import { ZIPS, ATLANTA_CENTER } from '@/lib/zips';

/**
 * Resolve the user's display name from a flexible set of signup inputs.
 * Prefers firstName + lastName, then any single value, finally falls back to email.
 */
export function resolveDisplayName({ firstName, lastName, name, email }) {
  if (firstName && lastName) return `${firstName} ${lastName}`;
  return firstName || lastName || name || email;
}

/**
 * Build a fresh pro_profile document for a newly-signed-up pro.
 * Coordinates are jittered slightly from the ZIP centroid so seeded pros
 * don't all stack on top of each other in the map view.
 */
export function buildProProfile({ userId, displayName, businessName, email, zip, body }) {
  const z = ZIPS[zip] || ATLANTA_CENTER;
  return {
    id: uuidv4(),
    userId,
    businessName: businessName || displayName,
    ownerName: displayName,
    firstName: body.firstName || '',
    lastName: body.lastName || '',
    phone: body.phone || '',
    email,
    street: body.street || '',
    city: body.city || '',
    state: body.state || '',
    zipcode: zip || '',
    businessStreet: body.businessStreet || '',
    businessCity: body.businessCity || '',
    businessState: body.businessState || '',
    businessZipcode: body.businessZipcode || zip || '',
    businessPhone: body.businessPhone || '',
    businessEmail: body.businessEmail || '',
    profileImage: body.profileImage || '',
    businessImage: body.businessImage || '',
    sameAsHomeAddress: body.sameAsHomeAddress ?? false,
    avatarUrl: `https://i.pravatar.cc/200?u=${userId}`,
    bio: 'Welcome to Punchlistings!',
    services: [],
    serviceIds: [],
    zip: zip || '30303',
    lat: (z.lat || ATLANTA_CENTER.lat) + (Math.random() - 0.5) * 0.01,
    lng: (z.lng || ATLANTA_CENTER.lng) + (Math.random() - 0.5) * 0.01,
    hourlyRate: 75,
    rating: 0,
    reviewsCount: 0,
    hireCount: 0,
    badges: ['Rising Star'],
    portfolio: [],
    verifiedPhone: false,
    verifiedEmail: true,
    responseHours: 24,
    completeness: 40,
    credits: 20,
    proInsurances: [],
    proLicenses: [],
    proCertificates: [],
    createdAt: new Date(),
  };
}

/** Build a fresh client_profile document for a newly-signed-up client. */
export function buildClientProfile({ userId, email, zip, body }) {
  return {
    id: uuidv4(),
    userId,
    firstName: body.firstName || '',
    lastName: body.lastName || '',
    street: body.street || '',
    address2: body.address2 || '',
    city: body.city || '',
    state: body.state || '',
    zipcode: zip || '',
    phone: body.phone || '',
    email,
    inspirationImages: [],
    favorites: [],
    moodboard: [],
  };
}
