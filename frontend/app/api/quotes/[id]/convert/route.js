import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {uniqueDocument,documentOwner,recipientFor,revisionFilter,notifyDocument} from '@/lib/document-workflow.mjs';
import {createHash} from 'node:crypto';
export async function POST(req,{params}){
 try{
 const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D);
 if(!actor)return json({error:'unauthorized'},401);
 const quotes=D.collection('quotes'),invoices=D.collection('invoices'),quote=await uniqueDocument(D,'quotes',id);
 if(!await documentOwner(D,actor,quote))return json({error:'not found'},404);
 if(!quote.acceptedAt||!['accepted','approved'].includes(quote.status))return json({error:'Estimate must be accepted before conversion'},409);
 // Deterministic MongoDB _id is a uniqueness constraint even on standalone MongoDB.
 const key='quote-invoice:'+createHash('sha256').update(id).digest('hex');
 const recipient=await recipientFor(D,quote);
 if((quote.clientId||quote.leadId)&&!recipient)return json({error:'Recipient identity requires reconciliation'},409);
 const expectedClient=recipient?.id??quote.clientId??null;
 let invoice=await invoices.findOne({quoteId:id,proId:quote.proId});
 if(invoice&&(!invoice._id||await invoices.findOne({quoteId:id,proId:quote.proId,_id:{$ne:invoice._id}})))return json({error:'Conversion identity conflict'},409);
 if(!invoice){
 const now=new Date();
 const candidate={_id:key,id:key,quoteId:id,leadId:quote.leadId??null,proId:quote.proId,clientId:recipient?.id??quote.clientId??null,clientName:quote.clientName,clientEmail:quote.clientEmail,lineItems:quote.lineItems,markup:quote.markup,tax:quote.tax,notes:quote.notes||'',subtotal:quote.subtotal,markupAmt:quote.markupAmt,taxAmt:quote.taxAmt,discount:quote.discount,total:quote.total,status:'unpaid',createdAt:now,updatedAt:now,history:[{id:key+':created',type:'created',actorRole:'pro',actorId:actor.id,at:now}]};
 try{await invoices.updateOne({_id:key},{$setOnInsert:candidate},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
 invoice=await invoices.findOne({_id:key});
 }
 if(!invoice||invoice.proId!==quote.proId||invoice.quoteId!==id||(invoice.clientId??null)!==expectedClient||(invoice.leadId??null)!==(quote.leadId??null))return json({error:'Conversion conflict'},409);
 if(quote.status!=='approved'){
 const changed=await quotes.updateOne(revisionFilter(quote),{$set:{status:'approved',convertedInvoiceId:invoice.id,updatedAt:new Date()}});
 if(!changed.matchedCount){const latest=await quotes.findOne({_id:quote._id,id,proId:quote.proId});if(latest?.status!=='approved'||latest.convertedInvoiceId!==invoice.id)return json({error:'Conversion state changed; reload'},409);}
 }
 return json({ok:true,invoice:stripPwd(invoice)});
 }catch{return json({error:'Conversion failed; reload before retrying'},500);}
}
