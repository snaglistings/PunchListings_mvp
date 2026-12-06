import assert from 'node:assert/strict';
import {MongoClient} from 'mongodb';
import {databaseConfig} from '../lib/database-config.mjs';
const c=databaseConfig();assert.equal(c.mode,'isolated');
const client=new MongoClient(c.uri,{serverSelectionTimeoutMS:5000});
try{
 await client.connect();const D=client.db(c.name),R=client.db(c.name+'_archive');
 const names=(await D.listCollections().toArray()).map(x=>x.name).sort();
 assert.ok(names.includes('credits_transactions')&&names.includes('policy_versions'));
 assert.deepEqual((await R.listCollections().toArray()).map(x=>x.name).sort(),names);
 for(const name of names){
  assert.deepEqual(await R.collection(name).find({}).sort({_id:1}).toArray(),await D.collection(name).find({}).sort({_id:1}).toArray());
  const normalize=rows=>rows.map(({ns,...i})=>i).sort((a,b)=>a.name.localeCompare(b.name));
  assert.deepEqual(normalize(await R.collection(name).listIndexes().toArray()),normalize(await D.collection(name).listIndexes().toArray()));
 }
 console.log('PASS compressed mongodump/mongorestore archive, every fixture document and index preserved');
}finally{await client.close()}
