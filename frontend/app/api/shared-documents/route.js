import {db,json} from '@/lib/api-helpers';
import {uniqueDocument} from '@/lib/document-workflow.mjs';
import {validShareToken} from '@/lib/document-share.mjs';
import {clientDocument} from '@/lib/client-documents.mjs';
export async function POST(req){
 try{
 const {kind,id,token}=await req.json();
 if(!['quotes','invoices'].includes(kind)||typeof id!=='string')return json({error:'not found'},404);
 const D=await db(),doc=await uniqueDocument(D,kind,id);
 if(!validShareToken(doc,token))return json({error:'not found'},404);
 const pro=await D.collection('pro_profiles').findOne({id:doc.proId});
 const view=clientDocument(doc,kind,pro);
 delete view.history;
 const response=json({...view,canReview:false});
 response.headers.set('Cache-Control','no-store');
 return response;
 }catch{return json({error:'Document unavailable'},500);}
}
