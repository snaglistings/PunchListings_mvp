import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {validId} from '@/lib/schedule-security.mjs';
import {createHash} from 'node:crypto';
const publicReview=r=>({id:r.id,proId:r.proId,author:r.author,rating:r.rating,comment:r.comment,createdAt:r.createdAt});
export async function GET(req){
 try{
  const q=new URL(req.url).searchParams,D=await db(),filter={};
  if(q.has('proId')){if(!validId(q.get('proId')))return json({error:'Invalid professional'},400);filter.proId=q.get('proId');}
  if(q.has('authorId')){
   const actor=await getUserFromRequest(req,D);
   if(!actor)return json({error:'unauthorized'},401);
   if(q.get('authorId')!==actor.id)return json({error:'forbidden'},403);
   filter.authorId=actor.id;
  }
  const n=Number.parseInt(q.get('limit')||'100',10),limit=Number.isFinite(n)?Math.min(200,Math.max(1,n)):100;
  const rows=await D.collection('reviews').find(filter,{projection:{_id:0,id:1,proId:1,author:1,rating:1,comment:1,createdAt:1}}).sort({createdAt:-1}).limit(limit).toArray();
  return Response.json(rows.map(publicReview),{headers:{'Cache-Control':'no-store'}});
 }catch{return json({error:'Reviews unavailable'},500);}
}
export async function POST(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);
  if(!actor)return json({error:'unauthorized'},401);
  if(actor.role!=='client')return json({error:'Only clients may submit reviews'},403);
  const body=await req.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid review'},400);
  const {proId,rating,comment}=body;
  if(!validId(proId)||!Number.isInteger(rating)||rating<1||rating>5||typeof comment!=='string'||!comment.trim()||comment.length>3000)return json({error:'Invalid review'},400);
  if(body.authorId!==undefined&&body.authorId!==actor.id)return json({error:'forbidden'},403);
  const pro=await D.collection('pro_profiles').findOne({id:proId});
  if(!pro)return json({error:'Professional not found'},404);
  const reviews=D.collection('reviews');
  if(await reviews.findOne({proId,authorId:actor.id}))return json({error:'Already reviewed this pro'},409);
  // Stable unique Mongo _id prevents simultaneous requests from creating duplicates.
  const id=createHash('sha256').update(JSON.stringify([proId,actor.id])).digest('hex');
  const review={_id:'client-review:'+id,id,proId,authorId:actor.id,author:typeof actor.name==='string'?actor.name.slice(0,120):'Client',rating,comment:comment.trim(),createdAt:new Date()};
  try{await reviews.insertOne(review);}catch(e){if(e?.code===11000)return json({error:'Already reviewed this pro'},409);throw e;}
  // A committed review must not be reported as failed if a secondary update fails.
  let summaryPending=false;
  try{
   const [agg]=await reviews.aggregate([{$match:{proId}},{$group:{_id:null,avg:{$avg:'$rating'},count:{$sum:1}}}]).toArray();
   await D.collection('pro_profiles').updateOne({id:proId},{$set:{rating:Math.round(agg.avg*10)/10,reviewsCount:agg.count}});
  }catch{summaryPending=true;}
  let notificationPending=false;
  try{await D.collection('notifications').insertOne({id:'review-'+id,userId:pro.userId,type:'review',title:'New review posted',body:'A client submitted a review',link:'/pro/'+proId,read:false,createdAt:new Date()});}catch{notificationPending=true;}
  return json({ok:true,review:publicReview(review),summaryPending,notificationPending});
 }catch{return json({error:'Review operation could not be confirmed; reload before retrying'},500);}
}
