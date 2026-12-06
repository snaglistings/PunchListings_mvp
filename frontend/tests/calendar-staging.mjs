import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {randomUUID} from 'node:crypto';
import {isolatedTarget} from './isolated-target.mjs';
const {base,uri,dbName}=isolatedTarget();
const client=new MongoClient(uri);
async function login(email,password,role){
 const res=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,role})});
 assert.equal(res.status,200);const data=await res.json();
 const headers={'Content-Type':'application/json',Authorization:'Bearer '+data.token};
 const policies=await (await fetch(base+'/api/legal',{headers})).json();
 const accepted=await fetch(base+'/api/legal',{method:'POST',headers,body:JSON.stringify({agreements:Object.fromEntries(policies.policies.map(p=>[p.slug,p.version]))})});assert.equal(accepted.status,200);
 return {headers,...data};
}
try{
 await client.connect();const D=client.db(dbName);
 const actor=await login('client@example.com','client123','client');
 const pro=await login('pro1@example.com','pro123','pro');
 const p=pro.profile.id,date='2099-12-01',slotId=randomUUID();
 const post=(path,headers,body)=>fetch(base+path,{method:'POST',headers,body:JSON.stringify(body)});
 const slot={id:slotId,proId:p,date,startTime:'09:00',endTime:'10:00',isBooked:false,createdAt:new Date()};
 await D.collection('schedule_slots').insertOne(slot);
 const body={proId:p,slotId,date,startTime:'09:00',endTime:'10:00',service:'Isolated concurrency fixture'};
 const responses=await Promise.all(Array.from({length:12},()=>post('/api/schedule/appointments',actor.headers,body)));
 assert.equal(responses.filter(r=>r.status===200).length,1);assert.equal(responses.filter(r=>r.status===409).length,11);
 assert.equal(await D.collection('appointments').countDocuments({slotId}),1);
 const booked=await D.collection('schedule_slots').findOne({id:slotId});
 assert.equal(booked.isBooked,true);assert.ok(booked.appointmentId);assert.equal(booked.bookingClaim,undefined);
 const direct=await Promise.all(Array.from({length:10},()=>post('/api/schedule/appointments',actor.headers,{proId:p,date,startTime:'11:00',endTime:'12:00'})));
 assert.equal(direct.filter(r=>r.status===200).length,1);assert.equal(direct.filter(r=>r.status===409).length,9);
 assert.equal(await D.collection('appointments').countDocuments({proId:p,date,startTime:'11:00'}),1);
 assert.equal(await D.collection('calendar_write_locks').countDocuments({_id:p}),0);
 console.log('PASS: real MongoDB concurrent same-slot booking and overlapping direct appointments; no residual calendar lock.');
 // Create two interrupted-operation fixtures for the offline recovery stage.
 const recoveryDate='2099-12-02',missing=randomUUID(),committed=randomUUID(),s1=randomUUID(),s2=randomUUID();
 await D.collection('calendar_write_locks').insertOne({_id:p,owner:randomUUID(),createdAt:new Date()});
 await D.collection('schedule_slots').insertMany([{id:s1,proId:p,date:recoveryDate,startTime:'09:00',endTime:'10:00',isBooked:true,appointmentId:missing,bookingClaim:{appointmentId:missing,createdAt:new Date()}},{id:s2,proId:p,date:recoveryDate,startTime:'10:00',endTime:'11:00',isBooked:true,appointmentId:committed,bookingClaim:{appointmentId:committed,createdAt:new Date()}}]);
 await D.collection('appointments').insertOne({id:committed,slotId:s2,proId:p,clientId:actor.user.id,date:recoveryDate,startTime:'10:00',endTime:'11:00',status:'pending'});
 const denied=await post('/api/schedule/appointments',actor.headers,{proId:p,date:recoveryDate,startTime:'12:00',endTime:'13:00'});assert.equal(denied.status,409);
 const {writeFile}=await import('node:fs/promises');await writeFile(process.env.STAGING_RECOVERY_FIXTURE,JSON.stringify({p,s1,s2,committed,missing}),{mode:0o600});
 console.log('PASS: interrupted calendar lock denies further writes; recovery fixtures prepared.');
}finally{await client.close();}
