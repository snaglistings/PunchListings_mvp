import {MongoClient} from 'mongodb';
const args=process.argv.slice(2);
const dbName=process.env.DB_NAME;
if(!process.env.MONGO_URL||!dbName) throw new Error('Explicit MONGO_URL and DB_NAME required');
const apply=args.includes('--apply');
if(apply&&!args.includes('--confirm-db='+dbName)) throw new Error('Explicit database confirmation required');
const client=new MongoClient(process.env.MONGO_URL);
try {
 await client.connect();
 const c=client.db(dbName).collection('email_logs');
 const filter={$or:[{body:{$exists:true}},{html:{$exists:true}},{text:{$exists:true}},{error:{$exists:true}}]};
 console.log('Matching rows:',await c.countDocuments(filter));
 if(apply) console.log('Redacted rows:',(await c.updateMany(filter,{$unset:{body:'',html:'',text:'',error:''}})).modifiedCount);
 else console.log('Dry run only');
} finally {await client.close();}
