import {MongoClient} from 'mongodb';
import {writeFile,mkdir} from 'node:fs/promises';
import {isolatedTarget} from '../tests/isolated-target.mjs';
const {base,uri,dbName}=isolatedTarget();
const response=await fetch(base+'/api/industries');if(!response.ok)throw Error('Fixture bootstrap failed');
const client=new MongoClient(uri);try{
 await client.connect();const D=client.db(dbName),accounts={};
 for(const [role,email,password] of [['client','client@example.com','client123'],['admin','admin@punchlistings.com','admin123']]){
  const u=await D.collection('users').findOne({email});if(!u||u.role!==role)throw Error('Missing isolated seed account');
  accounts[role]={id:u.id,email,password};
 }
 const pro=await D.collection('users').findOne({email:'pro1@example.com',role:'pro'});
 if(!pro)throw Error('Missing isolated professional account');
 accounts.pro={id:pro.id,email:pro.email,password:'pro123'};
 await mkdir('../generated-artifacts',{recursive:true});
 await writeFile(process.env.STAGING_BROWSER_FIXTURE,JSON.stringify({dbName,accounts}),{mode:0o600});
}finally{await client.close();}
