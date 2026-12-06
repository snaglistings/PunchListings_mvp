/**
 * POST /api/leads/[id]/verify-phone  { action: 'send' | 'verify', otp? }
 */
import { db, json } from '@/lib/api-helpers';

// Legacy demo OTP disclosed both the code and recipient. Disable until real verification is implemented.
export function POST(req, { params }) { return json({error:'Verification temporarily unavailable'},503); }
