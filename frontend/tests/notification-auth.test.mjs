import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
async function fixture(path,actor,rows=[],stale=false){
 const filters=[];
 const collection={findOne:async q=>rows.find(x=>x.id===q.id&&x.userId===q.userId&&(!q._id?.$ne||x._id!==q._id.$ne))||null,updateOne:async q=>{filters.push(q);return {matchedCount:stale?0:1};},find:f=>{filters.push(f);return {sort:()=>({limit:()=>({toArray:async()=>[]})})};},updateMany:async f=>filters.push(f)};
 const context=vm.createContext({URL,Request});
 const deps={'@/lib/review-recovery.mjs':{flushReviewRecovery:async()=>{}},'@/lib/document-workflow.mjs':{flushDocumentNotifications:async()=>{}},'@/lib/jwt':{getUserFromRequest:async()=>actor},'@/lib/core-integrity.mjs':{isAdmin:()=>false,ownedProfile:()=>null,ownsJob:()=>false,publicLead:()=>null,canSeeLead:()=>false},'@/lib/api-helpers':{db:async()=>({collection:()=>collection}),json:(body,status=200)=>({body,status}),stripPwd:x=>x}};
 const m=new vm.SourceTextModule(await readFile(new URL('../app/api/notifications/'+path+'/route.js',import.meta.url),'utf8'),{context});
 await m.link(s=>{const d=deps[s];return new vm.SyntheticModule(Object.keys(d),function(){for(const [k,v] of Object.entries(d))this.setExport(k,v);},{context});});await m.evaluate();return {api:m.namespace,filters};
}
for(const [label,actor,requested,status] of [['guest',null,null,401],['owner',{id:'a'},null,200],['explicit owner',{id:'a'},'a',200],['other account',{id:'a'},'b',403]]){
 test('notification list '+label,async()=>{const f=await fixture('.',actor);const r=await f.api.GET(new Request('https://example.test/api/notifications'+(requested?'?userId='+requested:'')));assert.equal(r.status,status);assert.equal(f.filters.length,status===200?1:0);if(status===200)assert.equal(f.filters[0].userId,'a');});
 test('notification bulk '+label,async()=>{const f=await fixture('mark-all-read',actor);const r=await f.api.POST(new Request('https://example.test/api/notifications/mark-all-read',{method:'POST',body:JSON.stringify(requested?{userId:requested}:{})}));assert.equal(r.status,status);assert.equal(f.filters.length,status===200?1:0);if(status===200)assert.equal(f.filters[0].userId,'a');});
}

test('single notification read binds owner and exact record and rejects ambiguity',async()=>{const row={_id:'doc-a',id:'n',userId:'a'},param={params:Promise.resolve({id:'n'})};for(const [actor,rows,status] of [[null,[row],401],[{id:'b'},[row],404],[{id:'a'},[row,{...row,_id:'dup'}],404],[{id:'a'},[row],200]]){const f=await fixture('[id]/read',actor,rows);assert.equal((await f.api.PATCH(new Request('https://example.test/api'),param)).status,status);assert.equal(f.filters.length,status===200?1:0);if(status===200)assert.equal(f.filters[0]._id,'doc-a');}const f=await fixture('[id]/read',{id:'a'},[row],true);assert.equal((await f.api.PATCH(new Request('https://example.test/api'),param)).status,409);});
