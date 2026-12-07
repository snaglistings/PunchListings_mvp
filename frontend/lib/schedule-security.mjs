import {ownedProfile,uniqueProfile} from './core-integrity.mjs';
export const validId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
export const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export const validTime=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export const validWindow=(date,start,end)=>validDate(date)&&validTime(start)&&validTime(end)&&start<end;
export async function ownCalendar(D,actor,id){
 if(actor?.role!=='pro'||!validId(id))return null;
 const p=await ownedProfile(D,actor,id);
 return p?.id===id?p:null;
}
export async function appointmentRole(D,actor,appt){
 if(!actor||!appt)return null;
 if(actor.role==='client'&&appt.clientId===actor.id)return 'client';
 if(await ownCalendar(D,actor,appt.proId))return 'pro';
 return null;
}
export async function appointmentFilter(D,actor,proId,clientId){
 if(!actor)return null;
 if(proId&&!validId(proId)||clientId&&!validId(clientId))return null;
 if(actor.role==='client'){
  if(clientId&&clientId!==actor.id)return null;
  return {clientId:actor.id,...(proId?{proId}:{})};
 }
 if(actor.role==='pro'){
  const p=proId?await ownCalendar(D,actor,proId):await ownedProfile(D,actor,actor.id);
  if(!p)return null;
  return {proId:p.id,...(clientId?{clientId}:{})};
 }
 return null;
}
export async function allowedJob(D,actor,id,proId,clientId){
 if(id==null||id==='')return true;
 if(!validId(id))return false;
 const j=await uniqueScheduleRecord(D,'jobs',id);
 if(!j)return false;
 return actor.role==='client'?j.clientId===actor.id&&(!j.assignedProId||!proId||j.assignedProId===proId):actor.role==='pro'&&j.assignedProId===proId&&(!clientId||j.clientId===clientId);
}
export function validAlarm(a){return a==null||(typeof a==='object'&&!Array.isArray(a)&&typeof a.enabled==='boolean'&&Number.isInteger(a.minutesBefore)&&a.minutesBefore>=0&&a.minutesBefore<=10080);}
export const slotView=s=>({id:s.id,proId:s.proId,date:s.date,startTime:s.startTime,endTime:s.endTime,isBooked:!!s.isBooked});

export async function uniqueScheduleRecord(D,kind,id){
 if(!['appointments','schedule_slots','jobs','leads'].includes(kind)||!validId(id))return null;
 const c=D.collection(kind),row=await c.findOne({id});
 return row?._id!=null&&!await c.findOne({id,_id:{$ne:row._id}})?row:null;
}
export async function calendarProfessional(D,id){const p=await uniqueProfile(D,id);return p?.id===id?p:null;}

// Expose only the normalized confirmed instant, not the email recipient binding.
export function confirmedAppointmentStart(a){const e=a?.lifecycleEmailIntent;return a?.status==='confirmed'&&e?.version===1&&e.date===a.date&&e.startTime===a.startTime&&e.endTime===a.endTime&&e.startAt instanceof Date&&Number.isFinite(+e.startAt)?e.startAt.toISOString():null;}
