import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as security from '../lib/schedule-security.mjs';
import * as lifecycle from '../lib/lifecycle-email.mjs';
const slot={id:'slot',proId:'p1',date:'2026-12-10',startTime:'09:00',endTime:'10:00',isBooked:false,appointmentId:null};
const appointment={id:'a1',proId:'p1',clientId:'c1',date:slot.date,startTime:slot.startTime,endTime:slot.endTime,status:'confirmed'};
const people=[{_id:'p1-doc',id:'p1',userId:'u1'},{_id:'p2-doc',id:'p2',userId:'u2'}];
async function fixture(path,actor,options={}){
 const writes=[],reads=[],slots=[{_id:'slot-doc',...slot,...options.slot},...(options.duplicateSlot?[{_id:'slot-duplicate',...slot}]:[])],appointments=options.empty?[]:[{_id:'appt-doc',...appointment,...options.appointment},...(options.duplicateAppointment?[{_id:'appt-duplicate',...appointment}]:[])];
 const collections={pro_profiles:[...people,...(options.duplicatePro?[{_id:'dup-pro',id:'p1',userId:'foreign'}]:[])],appointments,schedule_slots:slots,jobs:[{_id:'job-doc',id:'j1',clientId:'c1',assignedProId:'p1'}],leads:[{_id:'lead-doc',id:'l1',clientId:'c1',revealedBy:['p1']}],notifications:[],users:[{_id:'client-doc',id:'c1',role:'client'},{_id:'pro-user-doc',id:'u1',role:'pro'}]};
 const match=(d,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>match(d,x)):v===null?d[k]==null:typeof v==='object'&&v!==null?('$ne'in v?d[k]!==v.$ne:'$nin'in v?!v.$nin.includes(d[k]):true):d[k]===v);
 const D={collection(name){const rows=collections[name];return {
 findOne:async q=>{reads.push({name,q});return rows.find(d=>match(d,q))||null;},
 find:q=>{reads.push({name,q});const cursor={sort:()=>cursor,limit:()=>cursor,toArray:async()=>rows.filter(d=>match(d,q))};return cursor;},
 insertOne:async d=>{writes.push({name,method:'insert',d});rows.push(d);return {insertedId:d.id};},
 updateOne:async(q,u)=>{const d=rows.find(d=>match(d,q));if(!d)return {matchedCount:0};writes.push({name,method:'update',q,u});Object.assign(d,u.$set);return {matchedCount:1};},
 deleteOne:async q=>{const i=rows.findIndex(d=>match(d,q));if(i<0)return {deletedCount:0};writes.push({name,method:'delete',q});rows.splice(i,1);return {deletedCount:1};}
 };}};
 const context=vm.createContext({URL,Response,Date});
 const deps={'@/lib/calendar-lock.mjs':{withCalendarLock:async(D,key,work)=>work()},'@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>Response.json(body,{status}),stripPwd:x=>x},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/schedule-security.mjs':security,'@/lib/lifecycle-email.mjs':lifecycle,uuid:{v4:()=> 'fixture-'+writes.length}};
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/schedule/'+path+'/route.js',import.meta.url),'utf8'),{context});
 await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v)},{context}));await m.evaluate();
 return {writes,reads,slots,appointments,call:(method,body={},query='')=>m.namespace[method]({url:'https://example.test/api?'+query,json:async()=>body},{params:Promise.resolve({id:'a1',slotId:'slot'})})};
}
const client={id:'c1',role:'client'},other={id:'c2',role:'client'},pro={id:'u1',role:'pro'},foreign={id:'u2',role:'pro'};
test('appointment reads default to the authenticated owner, never the entire collection',async()=>{
 const f=await fixture('appointments',client);const res=await f.call('GET');assert.equal(res.status,200);assert.equal((await res.json()).length,1);
 assert.equal(f.reads.find(x=>x.name==='appointments').q.clientId,'c1');
 assert.equal((await f.call('GET',{},'clientId=c2')).status,403);
 const g=await fixture('appointments',foreign);assert.equal((await g.call('GET',{},'proId=p1')).status,403);
 const h=await fixture('appointments',null);assert.equal((await h.call('GET')).status,401);assert.equal(h.reads.length,0);
});
test('appointment modification requires participant and derives reschedule role on server',async()=>{
 const f=await fixture('appointments/[id]',foreign);assert.equal((await f.call('PATCH',{status:'cancelled'})).status,404);assert.equal(f.writes.length,0);
 const g=await fixture('appointments/[id]',pro);const res=await g.call('PATCH',{date:'2026-12-11',requesterRole:'client'});assert.equal(res.status,200);assert.equal(g.appointments[0].status,'pending_reschedule');assert.equal(g.appointments[0].date,appointment.date);
 assert.equal((await g.call('PATCH',{status:'reschedule_approved'})).status,403);
 const h=await fixture('appointments/[id]',client,{appointment:{status:'pending_reschedule',pendingDate:'2026-12-11',pendingStartTime:'09:00',pendingEndTime:'10:00'}});assert.equal((await h.call('PATCH',{status:'reschedule_approved'})).status,200);assert.equal(h.appointments[0].date,'2026-12-11');
});
test('slot writes require professional ownership and booked slots cannot change',async()=>{
 const f=await fixture('slots',foreign);assert.equal((await f.call('POST',slot)).status,403);assert.equal(f.writes.length,0);
 for(const actor of [foreign,client]){const g=await fixture('slots/[slotId]',actor);assert.equal((await g.call('DELETE')).status,404);assert.equal((await g.call('PATCH',{date:'2026-12-11'})).status,404);assert.equal(g.writes.length,0);}
 const h=await fixture('slots/[slotId]',pro,{slot:{isBooked:true}});assert.equal((await h.call('DELETE')).status,409);assert.equal((await h.call('PATCH',{date:'2026-12-11'})).status,409);
});
test('slot booking checks exact ownership and time, ignores supplied SMS destination',async()=>{
 const body={proId:'p1',clientId:'c1',slotId:'slot',date:slot.date,startTime:slot.startTime,endTime:slot.endTime,clientPhone:'+15555550100'};
 const f=await fixture('appointments',other,{empty:true});assert.equal((await f.call('POST',body)).status,403);assert.equal(f.writes.length,0);
 const g=await fixture('appointments',client,{empty:true});assert.equal((await g.call('POST',{...body,proId:'p2'})).status,409);assert.equal(g.writes.length,0);
 assert.equal((await g.call('POST',body)).status,200);assert.equal(g.slots[0].isBooked,true);assert.equal(g.appointments.length,1);assert.equal(Object.hasOwn(g.appointments[0],'clientPhone'),false);
 assert.equal((await g.call('POST',body)).status,409);assert.equal(g.appointments.length,1);
});
test('schedule validation rejects invalid dates and unauthorized job associations',async()=>{
 assert.equal(security.validWindow('2026-02-30','09:00','10:00'),false);assert.equal(security.validWindow('2026-12-10','25:00','26:00'),false);
 const f=await fixture('appointments',other,{empty:true});assert.equal((await f.call('POST',{proId:'p1',date:slot.date,startTime:slot.startTime,endTime:slot.endTime,jobId:'j1'})).status,403);assert.equal(f.writes.length,0);
});

test('duplicate appointment and profile identities fail closed and valid updates bind the exact document',async()=>{
 const dup=await fixture('appointments/[id]',client,{duplicateAppointment:true});assert.equal((await dup.call('PATCH',{status:'cancelled'})).status,404);assert.equal(dup.writes.length,0);
 const owner=await fixture('appointments/[id]',pro,{duplicatePro:true});assert.equal((await owner.call('PATCH',{status:'cancelled'})).status,404);assert.equal(owner.writes.length,0);
 const good=await fixture('appointments/[id]',client);assert.equal((await good.call('PATCH',{notes:'Updated'})).status,200);assert.equal(good.writes[0].q._id,'appt-doc');
 const book=await fixture('appointments',client,{empty:true,duplicateSlot:true});assert.equal((await book.call('POST',{proId:'p1',clientId:'c1',slotId:'slot',date:slot.date,startTime:slot.startTime,endTime:slot.endTime})).status,409);assert.equal(book.writes.length,0);
});

test('appointment confirmation captures durable intent and only explicit future offset enables reminders',async()=>{
 const date='2099-12-10',f=await fixture('appointments/[id]',pro,{appointment:{status:'pending',date}});
 assert.equal((await f.call('PATCH',{status:'confirmed',confirmedStartAt:date+'T09:00:00'})).status,422);assert.equal(f.writes.length,0);
 assert.equal((await f.call('PATCH',{status:'confirmed',confirmedStartAt:date+'T09:00:00-05:00'})).status,200);assert.deepEqual(f.appointments[0].lifecycleEmailIntent.names,['appointment-confirmed','appointment-reminder']);assert.equal(f.appointments[0].lifecycleEmailIntent.startAt.toISOString(),date+'T14:00:00.000Z');
 const g=await fixture('appointments/[id]',pro,{appointment:{status:'pending'}});assert.equal((await g.call('PATCH',{status:'confirmed'})).status,200);assert.deepEqual(g.appointments[0].lifecycleEmailIntent.names,['appointment-confirmed']);
});

test('slot update/delete require unique exact BSON identity and client read rejects ambiguous calendar',async()=>{
 const dup=await fixture('slots/[slotId]',pro,{duplicateSlot:true});assert.equal((await dup.call('PATCH',{date:'2026-12-11'})).status,404);assert.equal((await dup.call('DELETE')).status,404);assert.equal(dup.writes.length,0);
 const valid=await fixture('slots/[slotId]',pro);assert.equal((await valid.call('PATCH',{date:'2026-12-11'})).status,200);assert.equal(valid.writes[0].q._id,'slot-doc');assert.equal((await valid.call('DELETE')).status,200);assert.equal(valid.writes[1].q._id,'slot-doc');
 const calendar=await fixture('slots',client,{duplicatePro:true});assert.equal((await calendar.call('GET',{},'proId=p1')).status,404);assert.equal(calendar.writes.length,0);
});

test('reserved appointments must be cancelled and rebooked; cancellation releases the claimed slot',async()=>{
 const booked=await fixture('appointments/[id]',pro,{appointment:{slotId:'slot'},slot:{isBooked:true,appointmentId:'a1'}});
 assert.equal((await booked.call('PATCH',{date:'2026-12-11',startTime:'11:00',endTime:'12:00'})).status,409);
 assert.equal(booked.writes.length,0);
 const cancelled=await fixture('appointments/[id]',pro,{appointment:{slotId:'slot'},slot:{isBooked:true,appointmentId:'a1'}});
 assert.equal((await cancelled.call('PATCH',{status:'cancelled'})).status,200);
 assert.equal(cancelled.appointments[0].status,'cancelled');
 assert.equal(cancelled.slots[0].isBooked,false);
 assert.equal(cancelled.slots[0].appointmentId,null);
});

test('confirmed instant projection rejects pending or stale appointment evidence',()=>{const a={...appointment,lifecycleEmailIntent:{version:1,date:appointment.date,startTime:appointment.startTime,endTime:appointment.endTime,startAt:new Date('2026-12-10T14:00:00Z')}};assert.equal(security.confirmedAppointmentStart(a),'2026-12-10T14:00:00.000Z');for(const b of [{...a,status:'pending'},{...a,status:'cancelled'},{...a,startTime:'08:00'},{...a,lifecycleEmailIntent:{...a.lifecycleEmailIntent,startAt:null}}])assert.equal(security.confirmedAppointmentStart(b),null);});
