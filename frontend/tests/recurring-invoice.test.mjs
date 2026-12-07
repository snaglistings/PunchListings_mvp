import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSchedule,generateOccurrence} from '../lib/recurring-invoice.mjs';
const totals=({lineItems,markup,tax})=>{const subtotal=lineItems.reduce((s,i)=>s+i.qty*i.unitPrice,0),markupAmt=subtotal*markup/100,taxAmt=(subtotal+markupAmt)*tax/100;return {subtotal,markupAmt,taxAmt,total:subtotal+markupAmt+taxAmt};};
const original={_id:'schedule-db',id:'schedule',proId:'pro',clientName:'Test',frequency:'monthly',active:true,nextDueDate:'2026-12-01T00:00:00.000Z',lineItems:[{qty:2,unitPrice:100}],markup:10,tax:5};
function fixture(){
 let s=structuredClone(original),fail=false;const invoices=new Map();
 const get=(o,k)=>k.split('.').reduce((v,x)=>v?.[x],o);
 const matches=(q)=>Object.entries(q).every(([k,v])=>{const a=get(s,k);return v==null?a==null:a instanceof Date&&v instanceof Date?+a===+v:a===v;});
 const D={collection(name){return name==='invoices'?{
  updateOne:async(q,u)=>{if(fail){fail=false;throw Error('fixture interruption');}if(!invoices.has(q._id))invoices.set(q._id,structuredClone(u.$setOnInsert));return {matchedCount:1};},
  findOne:async q=>structuredClone(invoices.get(q._id))
 }:{
  updateOne:async(q,u)=>{if(!matches(q))return {matchedCount:0};Object.assign(s,structuredClone(u.$set));for(const k of Object.keys(u.$unset||{}))delete s[k];return {matchedCount:1};}
 };}};
 return {D,invoices,schedule:()=>structuredClone(s),interrupt:()=>{fail=true;}};
}
test('recurring validation rejects malformed schedules and preserves totals',()=>{
 assert.equal(validateSchedule(original,totals).total,231);
 for(const patch of [{frequency:'constructor'},{nextDueDate:'invalid'},{active:'true'},{lineItems:[]},{markup:-1},{lineItems:[{qty:1e12,unitPrice:1e12}]}])assert.throws(()=>validateSchedule({...original,...patch},totals));
});
test('simultaneous occurrence claims generate exactly one invoice',async()=>{
 const f=fixture();const results=await Promise.all([generateOccurrence(f.D,f.schedule(),totals),generateOccurrence(f.D,f.schedule(),totals)]);
 assert.equal(f.invoices.size,1);assert.equal(results.filter(Boolean).length,1);
 assert.equal(f.schedule().nextDueDate,'2026-12-31T00:00:00.000Z');assert.equal(f.schedule().pendingGeneration,undefined);
});
test('interrupted generation resumes durable occurrence without duplicate',async()=>{
 const f=fixture();f.interrupt();await assert.rejects(generateOccurrence(f.D,f.schedule(),totals));
 const pending=f.schedule().pendingGeneration;assert.ok(pending);
 const result=await generateOccurrence(f.D,f.schedule(),totals);
 assert.equal(result.id,pending.invoice.id);assert.equal(f.invoices.size,1);assert.equal(f.schedule().pendingGeneration,undefined);
});
test('inactive schedule does not generate',async()=>{
 const f=fixture();await assert.rejects(generateOccurrence(f.D,{...original,active:false},totals));assert.equal(f.invoices.size,0);
});

test('stale or missing schedule document identity cannot claim a recurring invoice',async()=>{
 const f=fixture();
 assert.equal(await generateOccurrence(f.D,{...f.schedule(),_id:'other-document'},totals),null);
 await assert.rejects(generateOccurrence(f.D,{...f.schedule(),_id:null},totals),/Missing schedule/);
 assert.equal(f.invoices.size,0);assert.equal(f.schedule().pendingGeneration,undefined);
});
