import {NextResponse} from 'next/server';
import {getDb} from '@/lib/mongodb';
import {sendEmail} from '@/lib/email';
import {renderTemplate} from '@/lib/transactional-templates.mjs';
import {receiptWorkerAuthorized} from '@/lib/payment-receipt-email.mjs';
import {jobPostedDeliveryEnabled,recoverJobPosted,drainJobPosted} from '@/lib/job-posted-email.mjs';
import {recoverJobLifecycle,drainJobLifecycle,jobLifecycleMessage} from '@/lib/job-lifecycle-email.mjs';
export const dynamic='force-dynamic';
export async function POST(req){
 if(!receiptWorkerAuthorized(req.headers.get('authorization'),process.env.EMAIL_SCHEDULER_SECRET))return NextResponse.json({error:'forbidden'},{status:403});
 if(!jobPostedDeliveryEnabled())return NextResponse.json({recorded:0,processed:0,disabled:true});
 const D=await getDb(),recorded=await recoverJobPosted(D);
 const message=renderTemplate('job-posted',{path:'/client/dashboard?tab=jobs'},process.env.APP_ORIGIN);
 const processed=await drainJobPosted(D,({to})=>sendEmail({to,subject:message.subject,body:message.text,html:message.html}));
 const lifecycleRecorded=await recoverJobLifecycle(D),lifecycleProcessed=await drainJobLifecycle(D,({to},row)=>sendEmail({to,...jobLifecycleMessage(row,process.env.APP_ORIGIN)}));
 return NextResponse.json({recorded,processed,lifecycleRecorded,lifecycleProcessed});
}
