import {ownedProfile} from './core-integrity.mjs';

// Historical notes may use either the professional profile ID or its user ID.
// Neither field is a safe owner key if another profile also uses that value.
export async function ownedNoteProfile(D, actor, requestedId) {
  if (!actor || actor.role !== 'pro' || typeof actor.id !== 'string' || !actor.id.trim() ||
      typeof requestedId !== 'string' || !requestedId.trim() || requestedId !== requestedId.trim()) return null;
  const profile = await ownedProfile(D, actor, requestedId);
  if (!profile || typeof profile.id !== 'string' || !profile.id.trim() ||
      typeof profile.userId !== 'string' || !profile.userId.trim() ||
      profile.userId !== actor.id ||
      ![profile.id, profile.userId].includes(requestedId) || !profile._id) return null;

  const identifiers = [...new Set([profile.id, profile.userId])];
  const other = await D.collection('pro_profiles').findOne({
    _id: {$ne: profile._id},
    $or: identifiers.flatMap(value => [{id: value}, {userId: value}]),
  }, {projection: {_id: 1}});
  return other ? null : {profile, identifiers};
}
