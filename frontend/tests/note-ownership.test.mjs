import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {ownedNoteProfile} from '../lib/note-ownership.mjs';

const owner={id:'owner',role:'pro'};
function store(profiles, notes=[]) {
  const writes=[];
  const match=(row,q)=>Object.entries(q).every(([key,expected])=>{
    if(key==='$or') return expected.some(part=>match(row,part));
    if(expected && typeof expected==='object' && '$ne' in expected) return row[key]!==expected.$ne;
    if(expected && typeof expected==='object' && '$in' in expected) return expected.$in.includes(row[key]);
    return row[key]===expected;
  });
  const D={collection:name=>{
    const rows=name==='pro_profiles'?profiles:notes;
    return {
      findOne: async q=>rows.find(row=>match(row,q))||null,
      find: q=>({sort:()=>({toArray:async()=>rows.filter(row=>match(row,q))})}),
      createIndex:async()=>{},
      insertOne:async row=>{writes.push(['insert',row]);rows.push(row);return {insertedId:'new'}},
      updateOne:async(q,patch)=>{writes.push(['update',q,patch]);return {matchedCount:rows.some(row=>match(row,q))?1:0}},
      deleteOne:async q=>{writes.push(['delete',q]);return {deletedCount:rows.some(row=>match(row,q))?1:0}}
    };
  }};
  return {D,writes};
}
async function route(path,D,actor) {
  const ctx=vm.createContext({URL,Date});
  const source=await readFile(new URL('../app/api/pro/notes/'+path,import.meta.url),'utf8');
  const bindings={
    '@/lib/jwt':{getUserFromRequest:async()=>actor},
    '@/lib/note-ownership.mjs':{ownedNoteProfile},
    '@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status}),stripPwd:x=>x},
    'uuid':{v4:()=> 'generated-note'},
  };
  const mod=new vm.SourceTextModule(source,{context:ctx});
  await mod.link(spec=>new vm.SyntheticModule(Object.keys(bindings[spec]),function(){for(const [k,v] of Object.entries(bindings[spec]))this.setExport(k,v)},{context:ctx}));
  await mod.evaluate();
  return mod.namespace;
}
const request=(url='https://fixture.test/api?proId=profile',body={})=>({url,json:async()=>body});
const byId={params:Promise.resolve({id:'note'})};

test('canonical and legacy notes are visible only for an unambiguous owner; new writes use canonical profile ID', async()=>{
  const profiles=[{_id:'owner-doc',id:'profile',userId:'owner'}];
  const notes=[{_id:'a',id:'note',proId:'owner',title:'Legacy'},{_id:'b',id:'other',proId:'profile',title:'Canonical'}];
  const {D,writes}=store(profiles,notes);
  const list=await route('route.js',D,owner);
  assert.equal((await list.GET(request())).body.length,2);
  assert.equal((await list.GET(request('https://fixture.test/api?proId=owner'))).body.length,2);
  assert.equal((await list.POST(request(undefined,{proId:'owner',title:'New'}))).status,200);
  assert.equal(writes[0][1].proId,'profile');
  const mutation=await route('[id]/route.js',D,owner);
  assert.equal((await mutation.PUT(request(undefined,{title:'Edited'}),byId)).status,200);
  assert.equal((await mutation.DELETE(request(),byId)).status,200);
  assert.equal(writes[1][1].proId,'owner');
  assert.equal(writes[2][1].proId,'owner');
});

test('ambiguous profile or legacy user keys fail closed for all four routes',async()=>{
  for(const extra of [{_id:'other',id:'profile',userId:'foreign'},{_id:'other',id:'foreign',userId:'profile'},{_id:'other',id:'foreign',userId:'owner'}]){
    const {D,writes}=store([{_id:'owner-doc',id:'profile',userId:'owner'},extra],[{_id:'a',id:'note',proId:'profile'}]);
    const list=await route('route.js',D,owner),mutation=await route('[id]/route.js',D,owner);
    assert.equal((await list.GET(request())).status,403);
    assert.equal((await list.POST(request(undefined,{proId:'profile'}))).status,403);
    assert.equal((await mutation.PUT(request(undefined,{title:'changed'}),byId)).status,403);
    assert.equal((await mutation.DELETE(request(),byId)).status,404);
    assert.equal(writes.length,0);
  }
});

test('foreign actors and missing IDs cannot read or mutate private notes',async()=>{
  const {D,writes}=store([{_id:'owner-doc',id:'profile',userId:'owner'}],[{_id:'a',id:'note',proId:'profile'}]);
  for(const actor of [null,{id:'other',role:'pro'},{id:'owner',role:'client'}]){
    const list=await route('route.js',D,actor), mutation=await route('[id]/route.js',D,actor);
    assert.equal((await list.GET(request())).status,403);
    assert.equal((await list.POST(request(undefined,{proId:'profile'}))).status,403);
    assert.notEqual((await mutation.PUT(request(undefined,{title:'x'}),byId)).status,200);
    assert.notEqual((await mutation.DELETE(request(),byId)).status,200);
  }
  assert.equal(writes.length,0);
});

test('duplicate legacy note ID is not edited or deleted',async()=>{
  const {D,writes}=store([{_id:'owner-doc',id:'profile',userId:'owner'}],[
    {_id:'a',id:'note',proId:'profile'}, {_id:'b',id:'note',proId:'owner'}]);
  const mutation=await route('[id]/route.js',D,owner);
  assert.equal((await mutation.PUT(request(undefined,{title:'changed'}),byId)).status,409);
  assert.equal((await mutation.DELETE(request(),byId)).status,409);
  assert.equal(writes.length,0);
});
