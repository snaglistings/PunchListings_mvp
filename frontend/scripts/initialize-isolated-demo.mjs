// Offline, one-time fixture setup; run before either runtime starts.
import {MongoClient} from 'mongodb';
import {assertRuntime} from '../lib/build-safety.mjs';
import {isDisposableDemoDatabase} from '../lib/seed-safety.mjs';
import {seedDatabase} from '../lib/seed.js';

assertRuntime('Isolated demo initialization');
const name=process.env.DB_NAME;
// Reject unsafe configuration before constructing or connecting a client.
if(!isDisposableDemoDatabase({databaseName:name}))throw Error('Refusing non-disposable demo initialization');
const client=new MongoClient(process.env.MONGO_URL,{serverSelectionTimeoutMS:5000});
try{
 await client.connect();
 const D=client.db(name);
 await seedDatabase(D);
 const claim=await D.collection('demo_initialization').findOne({_id:'initial-demo-seed',state:'completed'});
 const settings=await D.collection('settings').findOne({id:'global'});
 if(!claim||!settings||!await D.collection('industries').findOne({}))throw Error('Incomplete isolated demo initialization');
 console.log('PASS: offline isolated demo initialization completed before runtime startup');
}finally{await client.close();}
