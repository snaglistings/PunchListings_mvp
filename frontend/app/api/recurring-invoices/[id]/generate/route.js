import {getUserFromRequest} from '@/lib/jwt';
import {uniqueDocument,documentOwner} from '@/lib/document-workflow.mjs';
import {db,json,quoteTotals} from '@/lib/api-helpers';
import {generateOccurrence,validateSchedule} from '@/lib/recurring-invoice.mjs';
export async function POST(req,{params}){
 try{
  const {id}=await params,D=await db();
  const s=await uniqueDocument(D,'recurring_invoices',id);
  if(!await documentOwner(D,await getUserFromRequest(req,D),s))return json({error:'not found'},404);
  const body=await req.json().catch(()=>({}));
  // The caller must specify the occurrence it intends to generate.
  // Repeated clicks cannot accidentally generate a future billing cycle.
  if(typeof body?.nextDueDate!=='string'||body.nextDueDate!==new Date(s.nextDueDate).toISOString())return json({error:'Schedule changed; reload before generating'},409);
  if(s.active!==true)return json({error:'Schedule is inactive'},409);
  try{validateSchedule(s,quoteTotals);}catch(e){return json({error:e.message},400);}
  const invoice=await generateOccurrence(D,s,quoteTotals);
  if(!invoice)return json({error:'Generation in progress or schedule changed; reload'},409);
  const {_id,...rest}=invoice;
  return json({ok:true,invoice:rest});
 }catch{return json({error:'Generation could not be confirmed; reload before retrying'},500);}
}
