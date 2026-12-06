// Explicit, offline, synthetic readiness fixture only. Never run alongside application workers.
import {MongoClient} from 'mongodb';
import {provisionConfig,provisionSynthetic} from '../lib/staging-provision.mjs';
let client;
try{
 const c=provisionConfig();
 client=new MongoClient(c.uri,{serverSelectionTimeoutMS:5000,connectTimeoutMS:5000,socketTimeoutMS:10000});
 await client.connect();
 const result=await provisionSynthetic(client.db(c.name));
 console.log(JSON.stringify({database:c.name,...result}));
}catch(e){console.error('Synthetic provisioning refused or failed; review configuration and claim before retry. Error type:',e.name);process.exitCode=1}
finally{await client?.close()}
