import {NextResponse} from 'next/server';
import {getDb} from '@/lib/mongodb';
import {sendEmail} from '@/lib/email';
import {renderTemplate} from '@/lib/transactional-templates.mjs';
import {receiptWorkerAuthorized} from '@/lib/payment-receipt-email.mjs';
import {accountDeliveryEnabled,lowCreditThreshold,recoverAccountEmails,drainAccountEmails} from '@/lib/account-email.mjs';
export const dynamic='force-dynamic';
export async function POST(req){
 if(!receiptWorkerAuthorized(req.headers.get('authorization'),process.env.EMAIL_SCHEDULER_SECRET))return NextResponse.json({error:'forbidden'},{status:403});
 if(!accountDeliveryEnabled())return NextResponse.json({recorded:0,processed:0,disabled:true});
 if(process.env.EMAIL_PROVIDER_ENABLED!=='true')return NextResponse.json({recorded:0,processed:0,disabled:true});
 const D=await getDb(),threshold=lowCreditThreshold(),recorded=await recoverAccountEmails(D,threshold);
 const processed=await drainAccountEmails(D,({to},row)=>{const m=renderTemplate(row.name,{path:row.path},process.env.APP_ORIGIN);return sendEmail({to,subject:m.subject,body:m.text,html:m.html});},threshold);
 return NextResponse.json({recorded,processed,lowCreditEnabled:threshold!==null});
}
