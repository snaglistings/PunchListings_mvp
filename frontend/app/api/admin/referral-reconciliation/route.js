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
  return reply({pending,completed,rows,legacyReviewCandidates:legacy,legacyNotice:'Candidates only; historical balances require independent evidence. No credits changed.',limit});
 }catch{return reply({error:'Referral reporting unavailable'},503);}
}
