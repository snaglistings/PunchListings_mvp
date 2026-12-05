import {MongoClient} from 'mongodb';
import {writeFile,mkdir} from 'node:fs/promises';
import {isolatedTarget} from '../tests/isolated-target.mjs';
import {currentPolicies,POLICY_FIELDS} from '../lib/legal-policies.mjs';
const {base,uri,dbName}=isolatedTarget();
const response=await fetch(base+'/api/industries');if(!response.ok)throw Error('Fixture bootstrap failed');
const client=new MongoClient(uri);try{
 await client.connect();const D=client.db(dbName),accounts={};
 for(const [role,email,password] of [['client','client@example.com','client123'],['admin','admin@punchlistings.com','admin123']]){
  const u=await D.collection('users').findOne({email});if(!u||u.role!==role)throw Error('Missing isolated seed account');
  accounts[role]={id:u.id,email,password};
 }
 const policies=await currentPolicies(D);
 await D.collection('users').updateOne({id:accounts.admin.id},{$set:Object.fromEntries(policies.map(p=>[POLICY_FIELDS[p.slug],{version:p.version,at:new Date()}]))});
 await mkdir('../generated-artifacts',{recursive:true});
 await writeFile(process.env.STAGING_BROWSER_FIXTURE,JSON.stringify({dbName,accounts}),{mode:0o600});
}finally{await client.close();}
