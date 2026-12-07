import {lifecycleIntent,explicitAppointmentStart} from '@/lib/lifecycle-email.mjs';
import {withCalendarLock} from '@/lib/calendar-lock.mjs';
import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {v4 as uuid} from 'uuid';
import {appointmentRole,validWindow,validAlarm,allowedJob,uniqueScheduleRecord,calendarProfessional,confirmedAppointmentStart} from '@/lib/schedule-security.mjs';
export async function PATCH(req,{params}){
 try{
  const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D),body=await req.json();
  if(!actor)return json({error:'unauthorized'},401);
  const col=D.collection('appointments'),a=await uniqueScheduleRecord(D,'appointments',id),role=await appointmentRole(D,actor,a);
  if(!role)return json({error:'not found'},404);
  return await withCalendarLock(D,a.proId||'client:'+actor.id,async()=>{
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid request'},400);
  const {status,date,startTime,endTime,notes,jobId,alarm,confirmedStartAt}=body;
  const changeTime=['date','startTime','endTime'].some(k=>Object.hasOwn(body,k));
  const resolution=['reschedule_approved','reschedule_rejected'].includes(status);
  if(['cancelled','completed','declined','rejected'].includes(a.status))return json({error:'Appointment closed'},409);
  if(status!==undefined&&!['confirmed','cancelled','completed','reschedule_approved','reschedule_rejected'].includes(status))return json({error:'Invalid status'},400);
  if(status!==undefined&&changeTime)return json({error:'Separate status and time changes'},400);
  if(resolution&&(role!=='client'||a.status!=='pending_reschedule'))return json({error:'Reschedule approval requires the booked client'},403);
  if(['confirmed','completed'].includes(status)&&role!=='pro'&&a.proId)return json({error:'Professional confirmation required'},403);
  if(status==='confirmed'&&a.status!=='pending'||status==='completed'&&a.status!=='confirmed')return json({error:'Invalid status transition'},409);
  if(notes!==undefined&&typeof notes!=='string'||!validAlarm(alarm))return json({error:'Invalid schedule data'},400);
  if(jobId!==undefined&&!await allowedJob(D,actor,jobId,a.proId,a.clientId))return json({error:'Invalid job association'},403);
  const upd={updatedAt:new Date()};
  if(notes!==undefined)upd.notes=notes.slice(0,2000);
  if(jobId!==undefined)upd.jobId=jobId||null;
  if(alarm!==undefined)upd.alarm=alarm?{enabled:alarm.enabled,minutesBefore:alarm.minutesBefore}:null;
  if(changeTime||status==='reschedule_approved'){
   if(a.slotId)return json({error:'Booked slots must be cancelled and rebooked'},409);
   const d=status==='reschedule_approved'?a.pendingDate:date??a.date;
   const s=status==='reschedule_approved'?a.pendingStartTime:startTime??a.startTime;
   const e=status==='reschedule_approved'?a.pendingEndTime:endTime??a.endTime;
   if(!validWindow(d,s,e))return json({error:'Invalid appointment time'},400);
   if(a.proId){
    const others=await col.find({proId:a.proId,date:d,id:{$ne:id},status:{$nin:['cancelled','declined','rejected']}}).toArray();
    if(others.some(o=>o.startTime<e&&s<(o.endTime||o.startTime)))return json({error:'Appointment conflict'},409);
   }
   if(changeTime&&role==='pro'&&a.clientId)Object.assign(upd,{status:'pending_reschedule',pendingDate:d,pendingStartTime:s,pendingEndTime:e});
   else Object.assign(upd,{date:d,startTime:s,endTime:e,...(resolution?{status:'confirmed',pendingDate:null,pendingStartTime:null,pendingEndTime:null}:{})});
  }else if(status==='reschedule_rejected')Object.assign(upd,{status:'confirmed',pendingDate:null,pendingStartTime:null,pendingEndTime:null});
  else if(status){upd.status=status;if(status==='cancelled')upd.cancelledAt=new Date();if(status==='completed')upd.completedAt=new Date();}
  // Only a confirmed schedule can create new durable confirmation/reminder intents.
  const confirms=upd.status==='confirmed'&&(a.status!=='confirmed'||status==='reschedule_approved'||status==='reschedule_rejected');
  const schedule={...a,...upd};
  const refresh=confirms||(changeTime&&schedule.status==='confirmed')||(confirmedStartAt!==undefined&&schedule.status==='confirmed');
  if(confirmedStartAt!==undefined&&!refresh)return json({error:'Explicit time requires confirmed appointment'},422);
  if(refresh){
   const start=confirmedStartAt===undefined?null:explicitAppointmentStart(schedule.date,schedule.startTime,confirmedStartAt);
   if(confirmedStartAt!==undefined&&(!start||+start<=Date.now()))return json({error:'Provide an unambiguous future appointment time including UTC offset'},422);
   const intent=await lifecycleIntent(D,'appointments',schedule,'confirmed',upd.updatedAt,start);
   if(intent&&intent.revision!==a.lifecycleEmailIntent?.revision){upd.lifecycleEmailIntent=intent;upd.lifecycleEmailPending=true;}
  }
  const slot=status==='cancelled'&&a.slotId?await uniqueScheduleRecord(D,'schedule_slots',a.slotId):null;
  if(status==='cancelled'&&a.slotId&&(!slot||slot.proId!==a.proId||slot.appointmentId!==a.id))return json({error:'Booking identity requires reconciliation'},409);
  const result=await col.updateOne({_id:a._id,id,proId:a.proId??null,clientId:a.clientId??null,status:a.status,updatedAt:a.updatedAt??null},{$set:upd,...(upd.lifecycleEmailPending?{$unset:{lifecycleEmailNextAt:1,lifecycleEmailError:1}}:{})});
  if(!result.matchedCount)return json({error:'Appointment changed; reload'},409);
  if(slot)await D.collection('schedule_slots').updateOne({_id:slot._id,id:a.slotId,proId:a.proId,appointmentId:id},{$set:{isBooked:false,appointmentId:null}}).catch(()=>{});
  if(upd.status||changeTime){
   const pro=a.proId?await calendarProfessional(D,a.proId):null;
   const recipient=role==='client'?pro?.userId:a.clientId;
   if(recipient)await D.collection('notifications').insertOne({id:uuid(),userId:recipient,type:'appointment',title:'Appointment updated',body:'Open your schedule to review the change.',link:role==='client'?'/pro/dashboard?tab=schedule':'/client/dashboard?tab=appointments',read:false,createdAt:new Date()}).catch(()=>{});
  }
  const saved=await col.findOne({_id:a._id,id,proId:a.proId??null,clientId:a.clientId??null});
  if(!saved)return json({error:'Appointment changed; reload'},409);
  return json({ok:true,appointment:{...stripPwd(saved),confirmedStartAt:confirmedAppointmentStart(saved)}});
  },()=>json({error:'Calendar busy or requires reconciliation'},409));
 }catch{return json({error:'Appointment operation failed'},500);}
}
