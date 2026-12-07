import {db,json} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueDocument,documentOwner,revisionFilter} from '@/lib/document-workflow.mjs';
import {newShareToken} from '@/lib/document-share.mjs';
export async function POST(req){
 try{
 const D=await db(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 const {kind,id,revoke}=await req.json();
 if(!['quotes','invoices'].includes(kind)||typeof id!=='string')return json({error:'Invalid document'},400);
 const col=D.collection(kind),doc=await uniqueDocument(D,kind,id);
 if(!await documentOwner(D,actor,doc))return json({error:'not found'},404);
 if(doc.clientId||doc.leadId)return json({error:'Registered or lead-linked documents require participant login'},409);
 const share=revoke?null:newShareToken();
 const filter={...revisionFilter(doc),clientId:null,leadId:null,shareTokenHash:doc.shareTokenHash??null};
 const result=await col.updateOne(filter,revoke?{$unset:{shareTokenHash:'',shareExpiresAt:''}}:{$set:{shareTokenHash:share.hash,shareExpiresAt:share.expiresAt}});
 if(!result.matchedCount)return json({error:'Document changed; reload'},409);
 return json(revoke?{ok:true}:{ok:true,token:share.token,expiresAt:share.expiresAt});
 }catch{return json({error:'Share link operation failed'},500);}
}
