import {getUserFromRequest} from '@/lib/jwt';
import {documentProfile,uniqueDocument} from '@/lib/document-workflow.mjs';
import { db, json, quoteTotals } from '@/lib/api-helpers';
import { v4 as uuidv4 } from 'uuid';

import {validateSchedule,generateOccurrence} from '@/lib/recurring-invoice.mjs';

// Preserve the existing catch-up limit; invalid legacy schedules must not
// prevent other schedules from being listed or generated.
async function generateDueForPro(D,proId){
 const now=new Date(),col=D.collection('recurring_invoices');
 const schedules=await col.find({proId,active:true}).toArray();
 for(let s of schedules){
  const unique=await uniqueDocument(D,'recurring_invoices',s.id);
  if(!unique||unique.proId!==proId||String(unique._id)!==String(s._id))continue;
  for(let i=0;i<12&&s?.active&&(s.pendingGeneration||new Date(s.nextDueDate)<=now);i++){
   try{
    if(!await generateOccurrence(D,s,quoteTotals,now))break;
    s=await col.findOne({_id:s._id,id:s.id,proId});
   }catch{console.warn('[recurring] schedule generation deferred');break;}
  }
 }
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const proId = searchParams.get('proId');
    if (!proId) return json([]);
    const D = await db();
    const pro=await documentProfile(D,await getUserFromRequest(req,D),proId);
    if(!pro)return json({error:'forbidden'},403);
    await generateDueForPro(D, pro.id);
    const items = await D.collection('recurring_invoices').find({ proId:pro.id }).sort({ createdAt: -1 }).toArray();
    return json(items.map(({ _id, ...rest }) => rest));
  } catch (err) {
    return json({error:'Recurring invoice operation failed'},500);
  }
}

export async function POST(req) {
  try {
    const body = await req.json();
    const { proId, clientName, clientEmail, lineItems, markup, tax, notes, frequency, startDate } = body;
    if (!proId || !clientName) return json({ error: 'proId and clientName required' }, 400);
    const D = await db();
    const pro=await documentProfile(D,await getUserFromRequest(req,D),proId);
    if(!pro)return json({error:'forbidden'},403);
    const start = startDate ?? new Date();
    let valid;try{valid=validateSchedule({clientName,clientEmail,lineItems,markup,tax,notes,frequency,nextDueDate:start,active:true},quoteTotals);}catch(e){return json({error:e.message},400);}
    const sched = {
      id: uuidv4(),
      proId:pro.id,
      ...valid,
      startDate:valid.nextDueDate,
      updatedAt:new Date(),
      lastGeneratedAt: null,
      active: true,
      createdAt: new Date().toISOString()
    };
    await D.collection('recurring_invoices').insertOne(sched);
    const { _id, ...rest } = sched;
    return json(rest, 201);
  } catch (err) {
    return json({error:'Recurring invoice operation failed'},500);
  }
}
