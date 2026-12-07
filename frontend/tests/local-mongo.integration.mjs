/**
 * Real crash/recovery test on an ephemeral port and a NEW, retained data path.
 * It never stops or modifies the normal MongoDB daemon/data directory.
 */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
const root=path.resolve('..');
const directory=path.join(root,'generated-artifacts',`mongo-recovery-${randomUUID()}`);
await mkdir(directory,{recursive:true});
const server=createServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
await new Promise(resolve=>server.close(resolve));
assert.notEqual(port,27017);
const helper=path.join(directory,'local-mongo.sh');
let source=await readFile(path.join(root,'scripts/local-mongo.sh'),'utf8');
source=source.replaceAll('/tmp/mongodb',directory).replaceAll('27017',String(port));
source=source.replaceAll('pgrep -x mongod',`pgrep -f '^mongod --dbpath ${directory}/data'`);
await writeFile(helper,source);
await writeFile(path.join(directory,'mongod.log'),'ISOLATED_RECOVERY_LOG_SENTINEL\n');
process.env.MONGO_URL=`mongodb://127.0.0.1:${port}`;
process.env.DB_NAME='isolated_recovery';
const {getDb}=await import('../lib/mongodb.js');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let watcher,daemon;
async function stopOwnDaemon(pid,signal){
  if(!pid)return;
  const command=await readFile(`/proc/${pid}/cmdline`,'utf8').catch(()=>'');
  assert.ok(command.includes(directory+'/data')&&command.includes(String(port)),'refusing to signal anything outside this fixture');
  process.kill(pid,signal);
}
try{
  await assert.rejects(getDb(),'initial unavailability must fail explicitly');
  execFileSync('bash',['-c','source "$1"; ensure_local_mongo','fixture',helper],{stdio:'pipe',timeout:30000});
  const D=await getDb();
  daemon=(await D.admin().serverStatus()).pid;
  const sentinel=randomUUID();
  await D.collection('sentinels').insertOne({id:sentinel,value:'preserved'}, {writeConcern:{j:true}});
  await stopOwnDaemon(daemon,'SIGKILL');
  daemon=null;
  await assert.rejects(D.collection('sentinels').findOne({id:sentinel}));
  watcher=spawn('bash',['-c','source "$1"; watch_local_mongo','fixture',helper],{detached:true,stdio:'ignore'});
  let recovered;
  for(let i=0;i<6&&!recovered;i++){
    try{recovered=await D.collection('sentinels').findOne({id:sentinel});}catch{await sleep(500);}
  }
  assert.equal(recovered?.value,'preserved');
  daemon=(await D.admin().serverStatus()).pid;
  assert.ok((await readFile(path.join(directory,'mongod.log'),'utf8')).includes('ISOLATED_RECOVERY_LOG_SENTINEL'));
  const result={port,dataDirectory:directory,checks:[
    'initial MongoDB connection failure can be retried',
    'real MongoDB crash produces a recoverable operation error',
    'one watcher restarts the isolated daemon without deleting its data',
    'existing driver reconnects and reads the journaled sentinel',
    'previous database log content is preserved',
  ]};
  await writeFile(path.join(root,'generated-artifacts/mongo-recovery-results.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result,null,2));
}finally{
  if(watcher){process.kill(-watcher.pid,'SIGTERM');await sleep(200);}
  if(daemon)await stopOwnDaemon(daemon,'SIGTERM');
  await global._punchlistings_mongo?.client?.close();
}
