import {db,json,quoteTotals} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueDocument,documentOwner} from '@/lib/document-workflow.mjs';
import {documentAmounts} from '@/lib/document-amounts.mjs';
export async function PATCH(req,{params}){
 try{
  const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D),body=await req.json();
  const col=D.collection('estimate_templates'),tpl=await uniqueDocument(D,'estimate_templates',id);
  if(!await documentOwner(D,actor,tpl))return json({error:'not found'},404);
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid request'},400);
  const upd={updatedAt:new Date()};
  for(const k of ['name','description','notes'])if(body[k]!==undefined){
   if(typeof body[k]!=='string'||(k==='name'&&!body[k].trim()))return json({error:'Invalid template text'},400);
   upd[k]=body[k].slice(0,k==='name'?100:k==='description'?300:1000);
  }
  try{Object.assign(upd,documentAmounts({...tpl,...Object.fromEntries(['lineItems','markup','tax'].filter(k=>Object.hasOwn(body,k)).map(k=>[k,body[k]]))},quoteTotals));}catch(e){return json({error:e.message},400);}
  const changed=await col.updateOne({_id:tpl._id,id,proId:tpl.proId,updatedAt:tpl.updatedAt??null},{$set:upd});
  if(!changed.matchedCount)return json({error:'Template changed; reload'},409);
  const current=await col.findOne({_id:tpl._id,id,proId:tpl.proId});
  if(!current)return json({error:'Template changed; reload'},409);
  const {_id,...rest}=current;return json(rest);
 }catch{return json({error:'Template operation failed'},500);}
}
export async function DELETE(req,{params}){
 try{
  const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D),col=D.collection('estimate_templates'),tpl=await uniqueDocument(D,'estimate_templates',id);
  if(!await documentOwner(D,actor,tpl))return json({error:'not found'},404);
  const result=await col.deleteOne({_id:tpl._id,id,proId:tpl.proId,updatedAt:tpl.updatedAt??null});
  return result.deletedCount?json({ok:true}):json({error:'Template changed; reload'},409);
 }catch{return json({error:'Template operation failed'},500);}
}
