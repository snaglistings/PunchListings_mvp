// One-shot dependency-only preview in an isolated CI checkout. No repository
// credentials, commits, provider activation, or application database access.
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const semver=require('semver');
if(process.env.GITHUB_ACTIONS!=='true'||process.env.BROWSER_DATA_REFRESH_PREVIEW!=='true')throw Error('Explicit CI preview required');
const file=new URL('../package-lock.json',import.meta.url);
const lock=JSON.parse(readFileSync(file,'utf8'));
const key='node_modules/caniuse-lite',old=lock.packages[key];
if(lock.lockfileVersion!==3||!old||Object.keys(lock.packages).filter(k=>k.endsWith('/caniuse-lite')).length!==1)throw Error('Unexpected lock structure');
const meta=JSON.parse(execFileSync('npm',['view','caniuse-lite@latest','version','dist','dependencies','optionalDependencies','scripts','--json','--registry=https://registry.npmjs.org/'],{encoding:'utf8',timeout:60000,maxBuffer:65536}));
const version=meta.version,dist=meta.dist;
if(!semver.valid(version)||!/^1\.0\.\d+$/.test(version)||!semver.gte(version,old.version))throw Error('Unexpected data version');
if(dist?.tarball!=='https://registry.npmjs.org/caniuse-lite/-/caniuse-lite-'+version+'.tgz'||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(dist?.integrity??''))throw Error('Unexpected package source or integrity');
if(Object.keys(meta.dependencies??{}).length||Object.keys(meta.optionalDependencies??{}).length||['preinstall','install','postinstall','prepare'].some(k=>Object.hasOwn(meta.scripts??{},k)))throw Error('Unexpected dependency or lifecycle change');
for(const [name,p] of Object.entries(lock.packages)){
 const range=p.dependencies?.['caniuse-lite']??p.optionalDependencies?.['caniuse-lite'];
 if(range&&!semver.satisfies(version,range))throw Error('Incompatible data version: '+name);
}
lock.packages[key]={...old,version,resolved:dist.tarball,integrity:dist.integrity};
writeFileSync(file,JSON.stringify(lock,null,2)+'\n');
console.log('BROWSER_DATA_REFRESH '+JSON.stringify({previous:old.version,entry:lock.packages[key]}));
