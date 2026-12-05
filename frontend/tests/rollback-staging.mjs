import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {isolatedTarget} from './isolated-target.mjs';
import {stagingMediaRoot} from '../lib/staging-media-storage.mjs';
const {base,uri,dbName}=isolatedTarget();
const root=stagingMediaRoot();
assert.ok(root);
const id='rollback-fixture';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5E0AAAAASUVORK5CYII=','base64');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const client=new MongoClient(uri,{serverSelectionTimeoutMS:5000});
const mode=process.argv[2];
try {
 await client.connect();
 const D=client.db(dbName);
 const media=D.collection('landing_page_media');
 const fixture=D.collection('rollback_exercise');
 if(mode==='seed'){
  assert.equal((await fetch(base+'/api/industries')).status,200);
  await fixture.createIndex({marker:1},{unique:true});
  await fixture.insertOne({marker:id,value:'original',amount:123,createdAt:new Date('2026-01-01T00:00:00Z')});
  await mkdir(root,{recursive:true,mode:0o700});
  await writeFile(join(root,id+'.png'),png,{flag:'wx',mode:0o600});
  await media.insertOne({id,title:'Rollback fixture',filename:id+'.png',mediaType:'image',mimeType:'image/png',storageKey:'landing-page/'+id+'.png',sizeBytes:png.length,isActive:true,displayOrder:0,createdAt:new Date()});
 } else if(mode==='corrupt'){
  assert.equal((await fixture.updateOne({marker:id},{$set:{value:'mutated'}})).matchedCount,1);
  assert.equal((await media.deleteOne({id})).deletedCount,1);
  await writeFile(join(root,id+'.png'),Buffer.from('corrupted'));
  assert.notEqual(hash(await readFile(join(root,id+'.png'))),hash(png));
 } else if(mode==='verify'){
  const row=await fixture.findOne({marker:id});
  assert.equal(row?.value,'original'); assert.equal(row.amount,123);
  assert.equal(row.createdAt.toISOString(),'2026-01-01T00:00:00.000Z');
  assert.ok((await fixture.indexes()).some(i=>i.unique&&i.key.marker===1));
  assert.equal((await media.findOne({id}))?.storageKey,'landing-page/'+id+'.png');
  assert.equal(hash(await readFile(join(root,id+'.png'))),hash(png));
  const list=await fetch(base+'/api/landing-media');
  assert.equal(list.status,200); assert.ok((await list.json()).media.some(m=>m.id===id));
  const asset=await fetch(base+'/api/landing-media/assets/'+id);
  assert.equal(asset.status,200); assert.equal(hash(Buffer.from(await asset.arrayBuffer())),hash(png));
  assert.equal((await fetch(base+'/')).status,200);
 } else throw Error('Unknown rollback exercise mode');
}finally{await client.close();}
