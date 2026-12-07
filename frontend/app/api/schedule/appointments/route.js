import {withCalendarLock} from '@/lib/calendar-lock.mjs';
import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {v4 as uuid} from 'uuid';
import {validId,validWindow,ownCalendar,appointmentFilter,allowedJob,validAlarm,uniqueScheduleRecord,calendarProfessional,confirmedAppointmentStart} from '@/lib/schedule-security.mjs';
export async function GET(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);
  if(!actor)return json({error:'unauthorized'},401);
  const q=new URL(req.url).searchParams,filter=await appointmentFilter(D,actor,q.get('proId'),q.get('clientId'));
  if(!filter)return json({error:'forbidden'},403);
  const rows=await D.collection('appointments').find(filter).sort({date:1,startTime:1}).limit(1000).toArray();
  return Response.json(rows.map(a=>({...stripPwd(a),confirmedStartAt:confirmedAppointmentStart(a)})),{headers:{'Cache-Control':'no-store'}});
 }catch{return json({error:'Schedule unavailable'},500);}
}
export async function POST(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);
  if(!actor)return json({error:'unauthorized'},401);
  const body=await req.json();
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid request'},400);
  const {proId,clientId,clientName,slotId,date,startTime,endTime,service,notes,leadId,jobId,alarm}=body;
  const end=endTime||startTime;
  if(!validWindow(date,startTime,end)||!validAlarm(alarm)||[proId,clientId,slotId,leadId,jobId].some(v=>v!=null&&v!==''&&!validId(v))||[clientName,service,notes].some(v=>v!=null&&typeof v!=='string'))return json({error:'Invalid schedule data'},400);
  let pro=null,effectiveClientId=null,name=String(clientName||'Client').slice(0,120);
  if(actor.role==='client'){
   if(clientId&&clientId!==actor.id)return json({error:'forbidden'},403);
   effectiveClientId=actor.id;name=actor.name||'Client';
   if(proId){pro=await calendarProfessional(D,proId);if(!pro)return json({error:'Professional not found'},404);}
  }else if(actor.role==='pro'){
   pro=await ownCalendar(D,actor,proId);if(!pro)return json({error:'forbidden'},403);
   if(clientId)return json({error:'Cannot assign another account'},403);
  }else return json({error:'forbidden'},403);
  if(!await allowedJob(D,actor,jobId,pro?.id,effectiveClientId))return json({error:'Invalid job association'},403);
  if(leadId){
   const lead=await uniqueScheduleRecord(D,'leads',leadId);
   if(!lead||(actor.role==='client'?lead.clientId!==actor.id:!Array.isArray(lead.revealedBy)||!lead.revealedBy.includes(pro.id)))return json({error:'Invalid lead association'},403);
  }
  const appointments=D.collection('appointments'),slots=D.collection('schedule_slots');
  return await withCalendarLock(D,pro?.id||'client:'+actor.id,async()=>{
  if(pro){
   const rows=await appointments.find({proId:pro.id,date,status:{$nin:['cancelled','declined','rejected']}}).toArray();
   if(rows.some(a=>a.startTime<end&&startTime<(a.endTime||a.startTime)))return json({error:'Time slot conflicts with an existing appointment'},409);
  }
  const appt={id:uuid(),proId:pro?.id||null,clientId:effectiveClientId,clientName:name,slotId:slotId||null,leadId:leadId||null,jobId:jobId||null,date,startTime,endTime:end,service:String(service||'').slice(0,200),notes:String(notes||'').slice(0,2000),status:'pending',alarm:alarm?{enabled:alarm.enabled,minutesBefore:alarm.minutesBefore}:{enabled:false,minutesBefore:30},createdAt:new Date(),updatedAt:new Date()};
  const slot=slotId?await uniqueScheduleRecord(D,'schedule_slots',slotId):null;
  if(slotId){
   if(!pro)return json({error:'Slot requires professional'},400);
   if(!slot||slot.proId!==pro.id)return json({error:'Slot unavailable or does not match'},409);
   const claim=await slots.updateOne({_id:slot._id,id:slotId,proId:pro.id,date,startTime,endTime:end,isBooked:false},{$set:{isBooked:true,appointmentId:appt.id,bookingClaim:{createdAt:new Date(),appointmentId:appt.id}}});
   if(!claim.matchedCount)return json({error:'Slot unavailable or does not match'},409);
  }
  // On ambiguous insertion failure retain the claim; never make a potentially
  // committed appointment's slot available to another customer.
  await appointments.insertOne(appt);
  if(slot)await slots.updateOne({_id:slot._id,id:slotId,appointmentId:appt.id},{$unset:{bookingClaim:1}});
  const notices=[];
  if(pro)notices.push({userId:pro.userId,title:'Appointment request',link:'/pro/dashboard?tab=schedule'});
  if(effectiveClientId)notices.push({userId:effectiveClientId,title:'Appointment booked',link:'/client/dashboard?tab=appointments'});
  for(const n of notices)await D.collection('notifications').insertOne({...n,id:uuid(),type:'appointment',body:'Appointment pending confirmation',read:false,createdAt:new Date()}).catch(()=>{});
  // SMS deferred until consent and verified delivery are approved. No browser
  // supplied or hard-coded fallback destination is ever used.
  return json({ok:true,appointment:stripPwd(appt)});
  },()=>json({error:'Calendar busy or requires reconciliation'},409));
 }catch{return json({error:'Appointment creation could not be confirmed; reload before retrying'},500);}
}
