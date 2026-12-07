import {NextResponse} from 'next/server';
import {getDb} from '@/lib/mongodb';
import {sendEmail} from '@/lib/email';
import {renderTemplate} from '@/lib/transactional-templates.mjs';
import {receiptWorkerAuthorized,receiptDeliveryEnabled,drainReceiptEmail} from '@/lib/payment-receipt-email.mjs';
export const dynamic='force-dynamic';
export async function POST(req){
 if(!receiptWorkerAuthorized(req.headers.get('authorization'),process.env.EMAIL_SCHEDULER_SECRET))return NextResponse.json({error:'forbidden'},{status:403});
 if(!receiptDeliveryEnabled())return NextResponse.json({processed:0,disabled:true});
 if(process.env.EMAIL_PROVIDER_ENABLED!=='true')return NextResponse.json({recorded:0,processed:0,disabled:true});
 const D=await getDb();
 const message=renderTemplate('credit-purchase',{path:'/pro/wallet'},process.env.APP_ORIGIN);
 const processed=await drainReceiptEmail(D,({to})=>sendEmail({to,subject:message.subject,body:message.text,html:message.html}));
 return NextResponse.json({processed});
}
