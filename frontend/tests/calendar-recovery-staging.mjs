import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {isolatedTarget} from './isolated-target.mjs';
const {uri,dbName}=isolatedTarget();
const f=JSON.parse(await readFile(process.env.STAGING_RECOVERY_FIXTURE,'utf8'));
const client=new MongoClient(uri);
try{
 await client.connect();const D=client.db(dbName);
 const slots=D.collection('schedule_slots'),locks=D.collection('calendar_write_locks');
 const args=['scripts/reconcile-calendar.mjs',f.p],env={...process.env,CONFIRM_OFFLINE_CALENDAR_REPAIR:'true'};
 const plan=JSON.parse(execFileSync(process.execPath,args,{env,encoding:'utf8'}));assert.equal(plan.retain,1);assert.equal(plan.release,1);assert.equal(plan.apply,false);
 assert.equal((await slots.findOne({id:f.s1})).isBooked,true);assert.equal(await locks.countDocuments({_id:f.p}),1);
 execFileSync(process.execPath,[...args,'--apply'],{env,encoding:'utf8'});
 const a=await slots.findOne({id:f.s1}),b=await slots.findOne({id:f.s2});
 assert.equal(a.isBooked,false);assert.equal(a.appointmentId,null);assert.equal(a.bookingClaim,undefined);
 assert.equal(b.isBooked,true);assert.equal(b.appointmentId,f.committed);assert.equal(b.bookingClaim,undefined);
 assert.equal(await locks.countDocuments({_id:f.p}),0);assert.equal(await D.collection('appointments').countDocuments({id:f.committed}),1);
 console.log('PASS: real MongoDB offline reconciliation dry run, abandoned claim release, committed booking preservation and lock removal.');
}finally{await client.close();}
