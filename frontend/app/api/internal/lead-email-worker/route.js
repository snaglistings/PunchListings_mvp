import {NextResponse} from 'next/server';
import {getDb} from '@/lib/mongodb';
import {sendEmail} from '@/lib/email';
import {renderTemplate} from '@/lib/transactional-templates.mjs';
import {receiptWorkerAuthorized} from '@/lib/payment-receipt-email.mjs';
import {leadDeliveryEnabled,recoverLeadEmails,drainLeadEmails} from '@/lib/lead-email.mjs';
import {recoverPhotoEmails,drainPhotoEmails,photoEmailMessage} from '@/lib/lead-photo-email.mjs';
export const dynamic='force-dynamic';
export async function POST(req){
 if(!receiptWorkerAuthorized(req.headers.get('authorization'),process.env.EMAIL_SCHEDULER_SECRET))return NextResponse.json({error:'forbidden'},{status:403});
 if(!leadDeliveryEnabled())return NextResponse.json({recorded:0,processed:0,disabled:true});
 if(process.env.EMAIL_PROVIDER_ENABLED!=='true')return NextResponse.json({recorded:0,processed:0,disabled:true});
 const D=await getDb(),recorded=await recoverLeadEmails(D);
 const processed=await drainLeadEmails(D,({to},row)=>{const m=renderTemplate(row.name,{path:row.path},process.env.APP_ORIGIN);return sendEmail({to,subject:m.subject,body:m.text,html:m.html});});
 const photoRecorded=await recoverPhotoEmails(D),photoProcessed=await drainPhotoEmails(D,({to},row)=>sendEmail({to,...photoEmailMessage(row,process.env.APP_ORIGIN)}));
 return NextResponse.json({recorded,processed,photoRecorded,photoProcessed});
}
