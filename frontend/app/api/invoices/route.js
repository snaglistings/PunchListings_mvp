import {db,json,stripPwd,quoteTotals} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {ownedProfile} from '@/lib/core-integrity.mjs';
import {resolveRecipient} from '@/lib/document-workflow.mjs';
import {v4 as uuid} from 'uuid';
export async function GET(req){
 try{
 const D=await db(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 const pro=await D.collection('pro_profiles').findOne({userId:actor.id});
 const requested=new URL(req.url).searchParams.get('proId');
 if(actor.role!=='pro'||!pro||(requested&&requested!==pro.id))return json({error:'forbidden'},403);
 return json((await D.collection('invoices').find({proId:pro.id}).sort({createdAt:-1}).toArray()).map(stripPwd));
 }catch{return json({error:'Unable to load documents'},500);}
}
export async function POST(req){
 try{
 const D=await db(),actor=await getUserFromRequest(req,D),body=await req.json();
 if(!actor)return json({error:'unauthorized'},401);
 const pro=await ownedProfile(D,actor,body.proId);
 if(!pro)return json({error:'forbidden'},403);
 let recipient;try{recipient=await resolveRecipient(D,pro,body);}catch(e){return json({error:e.message},400);}
 if(!Array.isArray(body.lineItems)||!body.lineItems.length||body.lineItems.length>200)return json({error:'Add 1–200 line items'},400);
 const lineItems=body.lineItems.map(i=>({desc:String(i.desc||i.description||'').slice(0,500),qty:Number(i.qty??1),unitPrice:Number(i.unitPrice??i.price??0)}));
 const markup=Number(body.markup||0),tax=Number(body.tax||0);
 if([...lineItems.flatMap(i=>[i.qty,i.unitPrice]),markup,tax].some(n=>!Number.isFinite(n)||n<0))return json({error:'Invalid document amounts'},400);
 const now=new Date(),doc={id:uuid(),proId:pro.id,...recipient,lineItems,markup,tax,notes:String(body.notes||'').slice(0,10000),...quoteTotals({lineItems,markup,tax}),status:'unpaid',createdAt:now,updatedAt:now,history:[{id:uuid(),type:'created',actorRole:'pro',actorId:actor.id,at:now}]};
 await D.collection('invoices').insertOne(doc);
 return json({ok:true,invoice:stripPwd(doc)});
 }catch{return json({error:'Unable to create document'},500);}
}
