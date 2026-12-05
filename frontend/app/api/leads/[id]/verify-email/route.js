/**
 * POST /api/leads/[id]/verify-email  — Step 1: send OTP  { action: 'send' }
 *                                    — Step 2: verify    { action: 'verify', otp: '123456' }
 * POST /api/leads/[id]/verify-phone  — same pattern
 */
import { db, json } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

// Shared handler for email + phone verification
// Legacy demo OTP disclosed both the code and recipient. Disable until real verification is implemented.
export function POST(req, { params }) { return json({error:'Verification temporarily unavailable'},503); }
