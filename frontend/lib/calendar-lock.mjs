import {randomUUID} from 'node:crypto';
// The unique Mongo _id serializes every write to one calendar across workers.
// No lease expiry: a paused process must never regain access after another
// worker starts. Interrupted operations require explicit offline reconciliation.
export async function withCalendarLock(D,key,work,busy){
 const locks=D.collection('calendar_write_locks'),owner=randomUUID();
 try{await locks.insertOne({_id:key,owner,createdAt:new Date()});}
 catch(e){if(e?.code===11000)return busy();throw e;}
 const result=await work(); // ambiguous failure retains the lock, fail closed
 const released=await locks.deleteOne({_id:key,owner});
 if(released.deletedCount!==1)throw Error('Calendar lock ownership lost');
 return result;
}
