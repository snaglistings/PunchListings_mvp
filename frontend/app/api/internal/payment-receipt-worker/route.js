import {NextResponse} from 'next/server';
import {getDb} from '@/lib/mongodb';
import {sendEmail} from '@/lib/email';
import {receiptWorkerAuthorized,receiptDeliveryEnabled,drainReceiptEmail} from '@/lib/payment-receipt-email.mjs';
export const dynamic='force-dynamic';
export async function POST(req){
 if(!receiptWorkerAuthorized(req.headers.get('authorization'),process.env.EMAIL_SCHEDULER_SECRET))return NextResponse.json({error:'forbidden'},{status:403});
 if(!receiptDeliveryEnabled())return NextResponse.json({processed:0,disabled:true});
 const D=await getDb();
 const origin=new URL(process.env.APP_ORIGIN);
 const processed=await drainReceiptEmail(D,({to})=>sendEmail({to,subject:'Your PunchListings credit purchase receipt',
  body:'Your credit purchase has been confirmed. View your receipt: '+new URL('/pro/wallet',origin).href}));
 return NextResponse.json({processed});
}
