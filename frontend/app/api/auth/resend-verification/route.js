import {db} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {issueVerification} from '@/lib/email-verification';
import {NextResponse} from 'next/server';
export async function POST(req) {
 try {
 const D=await db(), user=await getUserFromRequest(req,D);
 if(!user) return NextResponse.json({ok:false},{status:401});
 await issueVerification(D,user);
 return NextResponse.json({ok:true});
 } catch {return NextResponse.json({ok:false},{status:503});}
}
