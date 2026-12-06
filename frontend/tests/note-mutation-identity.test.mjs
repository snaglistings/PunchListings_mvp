import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

test('note mutations bind the authorized document and report a stale match', async () => {
 const context=vm.createContext({});
 const note={_id:'document',id:'legacy-id',proId:'profile',title:'Before'};
 let matches=1;
 const check=query=>assert.deepEqual({...query},{_id:note._id,id:note.id,proId:note.proId});
 const D={collection:()=>({
  findOne:async query=>query._id?.$ne===note._id ? null : note,
  updateOne:async query=>{check(query);return {matchedCount:matches}},
  deleteOne:async query=>{check(query);return {deletedCount:matches}}
 })};
 const bindings={
  '@/lib/jwt':{getUserFromRequest:async()=>({id:'owner',role:'pro'})},
  '@/lib/note-ownership.mjs':{ownedNoteProfile:async()=>({profile:{id:note.proId},identifiers:[note.proId]})},
  '@/lib/api-helpers':{db:async()=>D,json:(body,status=200)=>({body,status}),stripPwd:row=>row}
 };
 const route=new vm.SourceTextModule(await readFile(new URL('../app/api/pro/notes/[id]/route.js',import.meta.url),'utf8'),{context});
 await route.link(name=>new vm.SyntheticModule(Object.keys(bindings[name]),function(){
  for(const [key,value] of Object.entries(bindings[name])) this.setExport(key,value);
 },{context}));
 await route.evaluate();
 const req={json:async()=>({title:'After'})}, args={params:Promise.resolve({id:note.id})};
 for (const count of [1,0]){
  matches=count;
  for(const method of ['PUT','DELETE']) assert.equal((await route.namespace[method](req,args)).status,count ? 200 : 404);
 }
});
