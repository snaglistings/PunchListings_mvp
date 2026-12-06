// Explicit DDL for disposable loopback fixtures only. No deletion or duplicate repair.
import {MongoClient} from 'mongodb';
import {databaseConfig} from '../lib/database-config.mjs';
const c=databaseConfig();
if(c.mode!=='isolated'||process.env.CONFIRM_ISOLATED_INDEXES!=='true')throw Error('Explicit isolated index approval required');
const client=new MongoClient(c.uri,{serverSelectionTimeoutMS:5000});
try{
 await client.connect();const D=client.db(c.name);
 for(const [name,key,filter] of [['users','email',{}],['credits_transactions','stripeSessionId',{stripeSessionId:{$type:'string'}}]]){
  const result=await D.collection(name).aggregate([{$match:filter},{$group:{_id:'$'+key,n:{$sum:1}}},{$match:{n:{$gt:1}}},{$limit:1}]).toArray();
  if(result.length)throw Error('Duplicate records must be reconciled; no automatic repair');
 }
 await D.collection('users').createIndex({email:1},{unique:true});
 await D.collection('credits_transactions').createIndex({stripeSessionId:1},{unique:true,partialFilterExpression:{stripeSessionId:{$type:'string'}},name:'uniq_stripeSessionId'});
 console.log('PASS isolated index qualification');
}finally{await client.close()}
