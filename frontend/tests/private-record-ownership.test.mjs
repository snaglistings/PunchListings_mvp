import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {ownedNoteProfile} from '../lib/note-ownership.mjs';

const owner={id:'owner',role:'pro'};
const profile={_id:'pdoc',id:'profile',userId:'owner',credits:20};
const args={params:Promise.resolve({id:'record'})};
const req=(body={},id='profile')=>({url:'https://fixture.test/api?proId='+id,json:async()=>body});
function fixture(collection,profiles=[profile],rows=[{_id:'doc',id:'record',proId:'owner',kind:'both'}],stale=false){
 const writes=[];
 const match=(row,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>match(row,x)):v&&typeof v==='object'&&'$ne' in v?row[k]!==v.$ne:v&&typeof v==='object'&&'$in' in v?v.$in.includes(row[k]):row[k]===v);
 const D={collection:name=>{
  const data=name==='pro_profiles'?profiles:name===collection?rows:[];
  return {findOne:async q=>data.find(row=>match(row,q))||null,
   find:q=>({sort:()=>({toArray:async()=>data.filter(row=>match(row,q))})}),
   createIndex:async()=>{},insertOne:async row=>{writes.push(['insert',row]);},
   updateOne:async(q,p)=>{writes.push(['update',q,p]);return {matchedCount:stale?0:1}},
   deleteOne:async q=>{writes.push(['delete',q]);return {deletedCount:stale?0:1}}};
 }};
 return {D,writes};
}
async function load(path,D,actor,writes){
 const context=vm.createContext({URL,Date});
 const bindings={
  '@/lib/jwt':{getUserFromRequest:async()=>actor},
  '@/lib/note-ownership.mjs':{ownedNoteProfile},
  '@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status}),stripPwd:x=>x},
  '@/lib/boost-ledger.mjs':{BOOST_COST:10,BOOST_DAYS:7,purchaseBoost:async(_D,p)=>{writes.push(['boost',p._id]);return {status:200,balance:10,boost:{id:'fixture'}}}},
  'uuid':{v4:()=> 'new-id'},
 };
 const route=new vm.SourceTextModule(await readFile(new URL('../app/api/pro/'+path+'/route.js',import.meta.url),'utf8'),{context});
 await route.link(name=>new vm.SyntheticModule(Object.keys(bindings[name]),function(){for(const [k,v] of Object.entries(bindings[name]))this.setExport(k,v)},{context}));
 await route.evaluate();return route.namespace;
}
for(const [path,col] of [['templates','pro_doc_templates'],['projects','pro_projects']]){
 const body={proId:'owner',name:'Test',title:'Test'};
 test(path+' list/create/edit/delete require an unambiguous authenticated owner',async()=>{
  for(const [actor,profiles] of [[null,[profile]],[{id:'foreign',role:'pro'},[profile]],[owner,[profile,{_id:'other',id:'other',userId:'profile'}]]]){
   const {D,writes}=fixture(col,profiles);
   const list=await load(path,D,actor,writes),mut=await load(path+'/[id]',D,actor,writes);
   assert.equal((await list.GET(req())).status,403);
   assert.equal((await list.POST(req(body))).status,403);
   assert.ok([403,404].includes((await mut.PUT(req(body),args)).status));
   assert.equal((await mut.DELETE(req(),args)).status,404);
   assert.equal(writes.length,0);
  }
 });
 test(path+' canonical creation and document-bound legacy mutations',async()=>{
  const {D,writes}=fixture(col);
  const list=await load(path,D,owner,writes),mut=await load(path+'/[id]',D,owner,writes);
  assert.equal((await list.GET(req())).body.length,1);
  assert.equal((await list.POST(req(body))).status,200);
  assert.equal(writes[0][1].proId,'profile');
  assert.equal((await mut.PUT(req(body),args)).status,200);
  assert.equal((await mut.DELETE(req(),args)).status,200);
  for(const w of writes.slice(1))assert.deepEqual({...w[1]},{_id:'doc',id:'record',proId:'owner'});
 });
 test(path+' rejects duplicate record IDs and stale mutation matches',async()=>{
  const rows=[{_id:'doc',id:'record',proId:'owner'},{_id:'other',id:'record',proId:'profile'}];
  const dup=fixture(col,[profile],rows),api=await load(path+'/[id]',dup.D,owner,dup.writes);
  assert.equal((await api.PUT(req(body),args)).status,409);
  assert.equal((await api.DELETE(req(),args)).status,409);
  assert.equal(dup.writes.length,0);
  const stale=fixture(col,[profile],rows.slice(0,1),true),staleApi=await load(path+'/[id]',stale.D,owner,stale.writes);
  assert.equal((await staleApi.PUT(req(body),args)).status,404);
  assert.equal((await staleApi.DELETE(req(),args)).status,404);
 });
}
test('boost rejects ambiguous profile identity before calling the ledger',async()=>{
 const f=fixture('pro_profiles',[profile,{_id:'other',id:'profile',userId:'foreign'}]);
 const api=await load('boost',f.D,owner,f.writes);
 assert.equal((await api.GET(req())).status,404);
 assert.equal((await api.POST(req({proId:'profile'}))).status,404);
 assert.equal(f.writes.length,0);
 const valid=fixture('pro_profiles');
 const allowed=await load('boost',valid.D,owner,valid.writes);
 assert.equal((await allowed.GET(req())).status,200);
 assert.equal((await allowed.POST(req({proId:'profile'}))).status,200);
 assert.equal(valid.writes[0][1],'pdoc');
});
