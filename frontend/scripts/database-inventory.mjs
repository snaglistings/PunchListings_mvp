// Read-only by default. No document contents, credentials or duplicate values are printed.
import {MongoClient} from 'mongodb';
import {databaseConfig,verifyIdentity} from '../lib/database-config.mjs';
const c=databaseConfig();
if(!['staging','isolated'].includes(c.mode))throw Error('Inventory restricted to nonproduction; historical source requires separately approved procedure');
const client=new MongoClient(c.uri,{serverSelectionTimeoutMS:5000});
try{
 await client.connect();const D=client.db(c.name);await verifyIdentity(D,c);
 const results=[];
 for(const {name,type} of await D.listCollections().toArray()){
  if(name.startsWith('system.')||type!=='collection')continue;
  const coll=D.collection(name);
  const indexes=await coll.listIndexes().toArray();
  results.push({name,count:await coll.countDocuments(),indexes:indexes.map(i=>({name:i.name,key:i.key,unique:!!i.unique,sparse:!!i.sparse,partialFilterExpression:i.partialFilterExpression??null}))});
 }
 const checks=[];
 for(const [name,key,match] of [['users','email',{}],['credits_transactions','stripeSessionId',{stripeSessionId:{$type:'string'}}]]){
  const duplicateGroups=await D.collection(name).aggregate([{$match:match},{$group:{_id:'$'+key,n:{$sum:1}}},{$match:{n:{$gt:1}}},{$count:'groups'}]).toArray();
  checks.push({collection:name,key,duplicateGroups:duplicateGroups[0]?.groups??0});
 }
 console.log(JSON.stringify({database:c.name,collections:results,checks},null,2));
}catch{console.error('Inventory failed; no database changes requested');process.exitCode=1}
finally{await client.close()}
