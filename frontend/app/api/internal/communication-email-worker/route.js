import {NextResponse} from 'next/server';
import {getDb} from '@/lib/mongodb';
import {sendEmail} from '@/lib/email';
import {renderTemplate} from '@/lib/transactional-templates.mjs';
import {receiptWorkerAuthorized} from '@/lib/payment-receipt-email.mjs';
import {communicationDeliveryEnabled,recoverCommunicationEmails,drainCommunicationEmails} from '@/lib/communication-email.mjs';
export const dynamic='force-dynamic';
export async function POST(req){
 if(!receiptWorkerAuthorized(req.headers.get('authorization'),process.env.EMAIL_SCHEDULER_SECRET))return NextResponse.json({error:'forbidden'},{status:403});
 if(!communicationDeliveryEnabled())return NextResponse.json({recorded:0,processed:0,disabled:true});
 if(process.env.EMAIL_PROVIDER_ENABLED!=='true')return NextResponse.json({recorded:0,processed:0,disabled:true});
 const D=await getDb(),recorded=await recoverCommunicationEmails(D);
 const processed=await drainCommunicationEmails(D,({to},row)=>{const m=renderTemplate(row.name,{path:row.path},process.env.APP_ORIGIN);return sendEmail({to,subject:m.subject,body:m.text,html:m.html});});
 return NextResponse.json({recorded,processed});
}
