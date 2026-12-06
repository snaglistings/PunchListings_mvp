import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {documentAmounts} from '../lib/document-amounts.mjs';
import {uniqueDocument} from '../lib/document-workflow.mjs';
async function fixture(role='pro',template=null,duplicate=false){
 const writes=[],queries=[];
 const context=vm.createContext({Date,Response});
 const totals=({lineItems,markup,tax})=>{const subtotal=lineItems.reduce((a,i)=>a+i.qty*i.unitPrice,0),markupAmt=subtotal*markup/100,taxAmt=(subtotal+markupAmt)*tax/100;return {subtotal,markupAmt,taxAmt,total:subtotal+markupAmt+taxAmt};};
 const D={collection:name=>({findOne:async q=>{queries.push(q);if(q._id?.$ne)return duplicate?{...template,_id:'other-template'}:null;return template?.id===q.id?{_id:'template-db',...template}:null;},insertOne:async d=>writes.push(d)})};
 const deps={'@/lib/document-amounts.mjs':{documentAmounts},'@/lib/jwt':{getUserFromRequest:async()=>({id:'owner',role})},'@/lib/document-workflow.mjs':{uniqueDocument,documentProfile:async(D,a,id)=>a.role==='pro'&&id==='p'?{id:'p'}:null},'@/lib/api-helpers':{db:async()=>D,json:(b,s=200)=>Response.json(b,{status:s}),quoteTotals:totals},uuid:{v4:()=>String(writes.length+1)}};
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/invoices/batch/route.js',import.meta.url),'utf8'),{context});
 await m.link(s=>new vm.SyntheticModule(Object.keys(deps[s]),function(){for(const [k,v] of Object.entries(deps[s]))this.setExport(k,v)},{context}));await m.evaluate();
 return {writes,queries,call:async body=>m.namespace.POST({json:async()=>body})};
}
const valid={proId:'p',clients:[{name:'First'},{name:'Second'}],lineItems:[{qty:2,unitPrice:100}],markup:10,tax:5};
test('batch validates all recipients and amounts before writing',async()=>{
 const f=await fixture();
 for(const patch of [{clients:[{name:'Valid'},null]},{clients:Array.from({length:101},()=>({name:'X'}))},{lineItems:[{qty:-1,unitPrice:1}]},{tax:'Infinity'},{lineItems:[{qty:1e12,unitPrice:1e12}]}]){
  assert.equal((await f.call({...valid,...patch})).status,400);assert.equal(f.writes.length,0);
 }
});
test('batch rejects other owners and foreign templates',async()=>{
 const f=await fixture('client');assert.equal((await f.call(valid)).status,403);assert.equal(f.writes.length,0);
 const g=await fixture('pro',{id:'t',proId:'other',lineItems:valid.lineItems});assert.equal((await g.call({...valid,templateId:'t'})).status,404);assert.equal(g.writes.length,0);
});
test('batch creates validated totals for every recipient',async()=>{
 const f=await fixture();const res=await f.call({...valid,total:1});assert.equal(res.status,201);assert.equal(f.writes.length,2);assert.ok(f.writes.every(d=>d.total===231&&d.proId==='p'));
});

test('batch refuses an ambiguous template before creating invoices',async()=>{
 const f=await fixture('pro',{id:'t',proId:'p',lineItems:valid.lineItems},true);
 assert.equal((await f.call({...valid,templateId:'t'})).status,404);assert.equal(f.writes.length,0);
});
