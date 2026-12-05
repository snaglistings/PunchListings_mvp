import {getDb} from '@/lib/mongodb';
import {requireAdmin} from '@/lib/rbac';
export const dynamic='force-dynamic';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(req){
 try{
  const D=await getDb();
  if(!await requireAdmin(req,D))return reply({error:'forbidden'},403);
  const claims=D.collection('referral_redemptions');
  const raw=Number(new URL(req.url).searchParams.get('limit')||50);
  const limit=Number.isSafeInteger(raw)?Math.max(1,Math.min(100,raw)):50;
  const [pending,completed,rows,legacy]=await Promise.all([
   claims.countDocuments({state:'pending'}),claims.countDocuments({state:'completed'}),
   claims.find({state:'pending'},{projection:{_id:0,profileId:1,referrerId:1,state:1,attempts:1,createdAt:1,nextAttemptAt:1,referrerBonus:1,refereeBonus:1}}).sort({createdAt:1}).limit(limit).toArray(),
   D.collection('credits_transactions').find({type:'referral_bonus',_id:{$not:/^referral:/}},{projection:{_id:0,id:1,proId:1,amount:1,createdAt:1,'meta.referredProId':1,'meta.referrerProId':1}}).sort({createdAt:-1}).limit(limit).toArray()
  ]);
  const payments=D.collection('payment_transactions'),refunds=D.collection('refund_claims');
  const [paymentPending,paymentCompleted,paymentRows,legacyPayments,refundPending,refundCompleted,refundRows,legacyRefunds]=await Promise.all([
   payments.countDocuments({fulfillmentVersion:1,fulfillmentState:'pending'}),
   payments.countDocuments({fulfillmentVersion:1,fulfillmentState:'completed'}),
   payments.find({fulfillmentVersion:1,fulfillmentState:'pending'},{projection:{_id:0,id:1,proId:1,credits:1,attempts:1,nextAttemptAt:1,verifiedAt:1}}).sort({verifiedAt:1}).limit(limit).toArray(),
   payments.find({fulfillmentVersion:{$ne:1},paymentStatus:'paid'},{projection:{_id:0,id:1,proId:1,credits:1,amount:1,createdAt:1}}).sort({createdAt:-1}).limit(limit).toArray(),
   refunds.countDocuments({state:'pending'}),refunds.countDocuments({state:'completed'}),
   refunds.find({state:'pending'},{projection:{_id:0,decisionId:1,proId:1,amount:1,attempts:1,nextAttemptAt:1}}).sort({createdAt:1}).limit(limit).toArray(),
   D.collection('credits_transactions').find({type:'refund',_id:{$not:/^refund:/}},{projection:{_id:0,id:1,proId:1,amount:1,createdAt:1}}).sort({createdAt:-1}).limit(limit).toArray()
  ]);
  const reservationFilter={fulfillmentVersion:1,'couponSnapshot.reservationKey':{$exists:true},reservationReleased:{$ne:true},$or:[{status:{$in:['preparing','creating_session']},createdAt:{$lt:new Date(Date.now()-600000)}},{reservationError:'reconciliation_required'},{paymentStatus:'expired'}]};
  const [reservationPending,reservationRows]=await Promise.all([
   payments.countDocuments(reservationFilter),
   payments.find(reservationFilter,{projection:{_id:0,id:1,proId:1,status:1,paymentStatus:1,couponCode:1,reservationError:1,reservationNextCheckAt:1,createdAt:1,'couponSnapshot.bonus':1}}).sort({createdAt:1}).limit(limit).toArray()
  ]);
  return reply({reservations:{pending:reservationPending,rows:reservationRows},payments:{pending:paymentPending,completed:paymentCompleted,rows:paymentRows,legacy:legacyPayments},refunds:{pending:refundPending,completed:refundCompleted,rows:refundRows,legacy:legacyRefunds},pending,completed,rows,legacyReviewCandidates:legacy,legacyNotice:'Candidates only; historical balances require independent evidence. No credits changed.',limit});
 }catch{return reply({error:'Referral reporting unavailable'},503);}
}
