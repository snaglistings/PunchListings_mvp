import {withCalendarLock} from '@/lib/calendar-lock.mjs';
import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {ownCalendar,validWindow,uniqueScheduleRecord} from '@/lib/schedule-security.mjs';
export async function DELETE(req,{params}){
 try{
  const {slotId}=await params,D=await db(),actor=await getUserFromRequest(req,D),col=D.collection('schedule_slots'),s=await uniqueScheduleRecord(D,'schedule_slots',slotId);
  if(!s||!await ownCalendar(D,actor,s.proId))return json({error:'not found'},404);
  return await withCalendarLock(D,s.proId,async()=>{
  const result=await col.deleteOne({_id:s._id,id:slotId,proId:s.proId,isBooked:false,updatedAt:s.updatedAt??null});
  return result.deletedCount?json({ok:true}):json({error:'Booked or changed slot'},409);
  },()=>json({error:'Calendar busy or requires reconciliation'},409));
 }catch{return json({error:'Slot operation failed'},500);}
}
export async function PATCH(req,{params}){
 try{
  const {slotId}=await params,D=await db(),actor=await getUserFromRequest(req,D),col=D.collection('schedule_slots'),s=await uniqueScheduleRecord(D,'schedule_slots',slotId);
  if(!s||!await ownCalendar(D,actor,s.proId))return json({error:'not found'},404);
  return await withCalendarLock(D,s.proId,async()=>{
  if(s.isBooked)return json({error:'Booked slot'},409);
  const body=await req.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body))return json({error:'Invalid slot update'},400);
  const date=body.date??s.date,startTime=body.startTime??s.startTime,endTime=body.endTime??s.endTime;
  if(!validWindow(date,startTime,endTime))return json({error:'Invalid slot time'},400);
  const others=await col.find({proId:s.proId,date,id:{$ne:slotId}}).toArray();
  if(others.some(o=>o.startTime<endTime&&startTime<o.endTime))return json({error:'Slot overlaps existing slot'},409);
  const result=await col.updateOne({_id:s._id,id:slotId,proId:s.proId,isBooked:false,updatedAt:s.updatedAt??null},{$set:{date,startTime,endTime,updatedAt:new Date()}});
  if(!result.matchedCount)return json({error:'Booked or changed slot'},409);
  return json({ok:true,slot:stripPwd(await col.findOne({_id:s._id,id:slotId,proId:s.proId}))});
  },()=>json({error:'Calendar busy or requires reconciliation'},409));
 }catch{return json({error:'Slot operation failed'},500);}
}
