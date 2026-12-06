// Read-only, credential-redacted probe. Does not use application startup, seed, or migrations.
import {MongoClient} from 'mongodb';
import {databaseConfig,verifyIdentity,verifyReadiness} from '../lib/database-config.mjs';
let client;
try{
 const c=databaseConfig();
 if(c.mode!=='staging'||c.name!=='punchlistings_staging'||c.host!=='pl-staging-01.ygcv3mk.mongodb.net'||c.instance!=='pl-staging-01-v1'||new URL(c.uri).username!=='pl_staging_app')throw Error('Staging target refused');
 client=new MongoClient(c.uri,{serverSelectionTimeoutMS:5000,connectTimeoutMS:5000,socketTimeoutMS:10000});
 await client.connect();const D=client.db(c.name);await D.command({ping:1});await verifyIdentity(D,c);
 console.log('PASS staging app-user ping and identity');
 // Negative privilege check against an unused, synthetic namespace, never production or development.
 let denied=false;
 try{await client.db('pl_permission_probe_unused').listCollections({}, {nameOnly:true}).toArray();}
 catch(e){if(e.code===13)denied=true;else throw e;}
 if(!denied)throw Error('Cross-database access unexpectedly permitted');
 console.log('PASS cross-database metadata permission denied');
 await verifyReadiness(D,c);console.log('PASS staging readiness indexes and settings');
}catch(e){console.error('Staging probe failed or blocked:',e.name,typeof e.code==='number'?e.code:'');process.exitCode=1}
finally{await client?.close()}
