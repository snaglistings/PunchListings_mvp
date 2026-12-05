import {currentPolicies,hasCurrentAcceptance} from '@/lib/legal-policies.mjs';
import {professionalVerification} from '@/lib/account-verification.mjs';
import { db, stripPwd } from '@/lib/api-helpers';
import { getSessionUser } from '@/lib/jwt';
import { NextResponse } from 'next/server';

export async function GET(req) {
  try {
    const D = await db();
    const user = await getSessionUser(req, D);
    if (!user) return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
    if(!hasCurrentAcceptance(user,await currentPolicies(D)))return NextResponse.json({error:'Policy acceptance required',code:'POLICY_ACCEPTANCE_REQUIRED'},{status:428});
    let profile = null;
    if (user.role === 'pro') profile = await D.collection('pro_profiles').findOne({ userId: user.id });
    if (user.role === 'pro' && profile) profile = professionalVerification(profile);
    if (user.role === 'client') profile = await D.collection('client_profiles').findOne({ userId: user.id });
    return NextResponse.json({ user: stripPwd(user), profile: stripPwd(profile) });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
