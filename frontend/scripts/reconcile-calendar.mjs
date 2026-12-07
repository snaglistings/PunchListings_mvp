// Offline repair only. Stop ALL application writers before running.
import {MongoClient} from 'mongodb';
const {MONGO_URL,DB_NAME,CONFIRM_OFFLINE_CALENDAR_REPAIR}=process.env;
if(CONFIRM_OFFLINE_CALENDAR_REPAIR!=='true'||!MONGO_URL||!DB_NAME)throw Error('Explicit offline repair confirmation and database configuration required');
const key=process.argv[2];
if(!key||! /^(?:client:)?[A-Za-z0-9_-]{1,128}$/.test(key))throw Error('Calendar key required');
const apply=process.argv.includes('--apply');
const client=new MongoClient(MONGO_URL,{serverSelectionTimeoutMS:5000});
try{
 await client.connect();const D=client.db(DB_NAME);
 const locks=D.collection('calendar_write_locks'),slots=D.collection('schedule_slots'),appointments=D.collection('appointments');
 const lock=await locks.findOne({_id:key});
 if(!lock)throw Error('No interrupted lock found');
 const claims=await slots.find({proId:key,bookingClaim:{$exists:true}}).toArray();
 const repairs=[];
 for(const slot of claims){
  const id=slot.bookingClaim?.appointmentId;
  if(!id||slot.appointmentId!==id||slot.isBooked!==true)throw Error('Inconsistent claim; manual review required');
  const a=await appointments.findOne({id});
  if(a&&(a.proId!==key||a.slotId!==slot.id||a.date!==slot.date||a.startTime!==slot.startTime||a.endTime!==slot.endTime))throw Error('Inconsistent appointment; manual review required');
  repairs.push({slot,id,keep:!!a&&a.status!=='cancelled'});
 }
 console.log(JSON.stringify({calendar:key,claims:repairs.length,retain:repairs.filter(x=>x.keep).length,release:repairs.filter(x=>!x.keep).length,apply}));
 if(apply){
  for(const {slot,id,keep} of repairs){
   const res=await slots.updateOne({_id:slot._id,appointmentId:id,'bookingClaim.appointmentId':id},{$unset:{bookingClaim:1},...(!keep?{$set:{isBooked:false,appointmentId:null}}:{})});
   if(res.matchedCount!==1)throw Error('Claim changed; lock retained');
  }
  const res=await locks.deleteOne({_id:key,owner:lock.owner});
  if(res.deletedCount!==1)throw Error('Lock changed; manual review required');
 }
}finally{await client.close();}
