import {withCalendarLock} from '@/lib/calendar-lock.mjs';
import {db,json,stripPwd} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {v4 as uuid} from 'uuid';
import {ownCalendar,validId,validDate,validWindow,slotView,calendarProfessional} from '@/lib/schedule-security.mjs';
export async function GET(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D);
  if(!actor)return json({error:'unauthorized'},401);
  const q=new URL(req.url).searchParams,proId=q.get('proId'),date=q.get('date');
  if(!validId(proId)||date&&!validDate(date))return json({error:'Invalid calendar'},400);
  const owner=await ownCalendar(D,actor,proId);
  if(!owner&&actor.role!=='client')return json({error:'forbidden'},403);
  if(!owner&&!await calendarProfessional(D,proId))return json({error:'Calendar unavailable'},404);
  const filter={proId,date:date||{$gte:new Date().toISOString().slice(0,10),$lte:new Date(Date.now()+21*86400000).toISOString().slice(0,10)},...(!owner?{isBooked:false}:{})};
  const rows=await D.collection('schedule_slots').find(filter).sort({date:1,startTime:1}).limit(1000).toArray();
  return Response.json(rows.map(owner?stripPwd:slotView),{headers:{'Cache-Control':'no-store'}});
 }catch{return json({error:'Calendar unavailable'},500);}
}
export async function POST(req){
 try{
  const D=await db(),actor=await getUserFromRequest(req,D),body=await req.json();
  if(!actor)return json({error:'unauthorized'},401);
  const {proId,date,startTime,endTime}=body||{};
  const pro=await ownCalendar(D,actor,proId);if(!pro)return json({error:'forbidden'},403);
  if(!validWindow(date,startTime,endTime))return json({error:'Invalid slot time'},400);
  return await withCalendarLock(D,pro.id,async()=>{
  const col=D.collection('schedule_slots'),rows=await col.find({proId:pro.id,date}).toArray();
  if(rows.some(s=>s.startTime<endTime&&startTime<s.endTime))return json({error:'Slot overlaps existing slot'},409);
  const slot={id:uuid(),proId:pro.id,date,startTime,endTime,isBooked:false,appointmentId:null,createdAt:new Date(),updatedAt:new Date()};
  await col.insertOne(slot);return json({ok:true,slot:stripPwd(slot)});
  },()=>json({error:'Calendar busy or requires reconciliation'},409));
 }catch{return json({error:'Slot creation failed'},500);}
}
