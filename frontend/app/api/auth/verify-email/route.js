import {db} from '@/lib/api-helpers';
import {hashToken} from '@/lib/auth-security';
import {NextResponse} from 'next/server';
export async function POST(req) {
 try {
 const {token}=await req.json();
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)) return NextResponse.json({ok:false},{status:400});
 const D=await db();
 const c=D.collection('email_verification_tokens');
 const record=await c.findOneAndDelete({_id:hashToken(token),expiresAt:{$gt:new Date()}});
 if(!record) return NextResponse.json({ok:false},{status:400});
 const result=await D.collection('users').updateOne({id:record.userId,email:record.email},{$set:{emailVerified:true,emailVerifiedAt:new Date()}});
 if(!result.matchedCount) return NextResponse.json({ok:false},{status:400});
 await D.collection('pro_profiles').updateOne({userId:record.userId,email:record.email},{$set:{verifiedEmail:true}});
 return NextResponse.json({ok:true});
 } catch {return NextResponse.json({ok:false},{status:500});}
}
