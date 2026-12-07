import {db,json,quoteTotals} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {documentProfile} from '@/lib/document-workflow.mjs';
import {documentAmounts} from '@/lib/document-amounts.mjs';
import {v4 as uuid} from 'uuid';
export async function GET(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);
  const id=new URL(req.url).searchParams.get('proId');
  if(!actor)return json({error:'unauthorized'},401);
  const pro=await documentProfile(D,actor,id);
  if(!pro)return json({error:'forbidden'},403);
  return json((await D.collection('estimate_templates').find({proId:pro.id}).sort({createdAt:-1}).toArray()).map(({_id,...rest})=>rest));
 }catch{return json({error:'Template operation failed'},500);}
}
export async function POST(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D),body=await req.json();
  if(!actor)return json({error:'unauthorized'},401);
  const pro=await documentProfile(D,actor,body?.proId);
  if(!pro)return json({error:'forbidden'},403);
  if(typeof body.name!=='string'||!body.name.trim())return json({error:'Template name required'},400);
  let amounts;try{amounts=documentAmounts(body,quoteTotals);}catch(e){return json({error:e.message},400);}
  const tpl={id:uuid(),proId:pro.id,name:body.name.trim().slice(0,100),description:String(body.description||'').slice(0,300),notes:String(body.notes||'').slice(0,1000),...amounts,createdAt:new Date().toISOString(),updatedAt:new Date()};
  await D.collection('estimate_templates').insertOne(tpl);
  const {_id,...rest}=tpl;return json(rest,201);
 }catch{return json({error:'Template operation failed'},500);}
}
