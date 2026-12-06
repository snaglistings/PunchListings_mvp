import {createHash} from 'node:crypto';
import {documentAmounts} from './document-amounts.mjs';
export const FREQ_DAYS=Object.freeze({weekly:7,biweekly:14,monthly:30,quarterly:90});
export function validateSchedule(s,quoteTotals){
 if(!Object.hasOwn(FREQ_DAYS,s.frequency))throw Error('Invalid frequency');
 if(typeof s.clientName!=='string'||!s.clientName.trim())throw Error('Client name required');
 if(s.active!==undefined&&typeof s.active!=='boolean')throw Error('Invalid active state');
 if(s.clientEmail!=null&&typeof s.clientEmail!=='string')throw Error('Invalid client email');
 if(typeof s.nextDueDate!=='string'&&! (s.nextDueDate instanceof Date))throw Error('Invalid due date');
 const date=new Date(s.nextDueDate);
 if(!Number.isFinite(+date))throw Error('Invalid due date');
 return {...documentAmounts(s,quoteTotals),clientName:s.clientName.trim().slice(0,120),clientEmail:(s.clientEmail||'').slice(0,200),notes:String(s.notes||'').slice(0,1000),frequency:s.frequency,nextDueDate:date.toISOString(),active:s.active??true};
}
export async function generateOccurrence(D,s,quoteTotals,now=new Date()){
 if(!s?._id)throw Error('Missing schedule document identity');
 const valid=validateSchedule(s,quoteTotals);
 if(!valid.active)throw Error('Schedule is inactive');
 const due=valid.nextDueDate;
 const key='recurring:'+createHash('sha256').update(JSON.stringify([s.proId,s.id,due])).digest('hex');
 const schedules=D.collection('recurring_invoices'),invoices=D.collection('invoices');
 const next=new Date(+new Date(due)+FREQ_DAYS[valid.frequency]*86400000).toISOString();
 const filter={_id:s._id,id:s.id,proId:s.proId,nextDueDate:s.nextDueDate,active:true,updatedAt:s.updatedAt??null};
 // Claim the occurrence by recording a durable snapshot on the schedule.
 // Schedule edits/deletion must reject pending generation.
 const snapshot={_id:key,id:key,proId:s.proId,recurringId:s.id,occurrenceDueAt:due,clientName:valid.clientName,clientEmail:valid.clientEmail,lineItems:valid.lineItems,markup:valid.markup,tax:valid.tax,notes:valid.notes,subtotal:valid.subtotal,markupAmt:valid.markupAmt,taxAmt:valid.taxAmt,total:valid.total,status:'unpaid',createdAt:now,updatedAt:now};
 let pending=s.pendingGeneration;
 if(!pending){
  const claim=await schedules.updateOne({...filter,pendingGeneration:null},{$set:{pendingGeneration:{invoice:snapshot,nextDueDate:next}}});
  if(!claim.matchedCount)return null;
  pending={invoice:snapshot,nextDueDate:next};
 }
 if(pending.invoice?.id!==key||pending.invoice?.proId!==s.proId||pending.invoice?.recurringId!==s.id||pending.nextDueDate!==next)throw Error('Pending occurrence conflict');
 try{await invoices.updateOne({_id:key},{$setOnInsert:pending.invoice},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
 const invoice=await invoices.findOne({_id:key});
 if(!invoice||invoice.proId!==s.proId||invoice.recurringId!==s.id||invoice.occurrenceDueAt!==due)throw Error('Invoice occurrence conflict');
 const advanced=await schedules.updateOne({...filter,'pendingGeneration.invoice.id':key},{$set:{nextDueDate:next,lastGeneratedAt:now.toISOString(),updatedAt:now},$unset:{pendingGeneration:''}});
 if(!advanced.matchedCount)return null;
 return invoice;
}
