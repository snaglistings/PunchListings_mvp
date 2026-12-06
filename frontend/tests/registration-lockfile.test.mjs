import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeLockfile} from '../scripts/normalize-ci-lockfile.mjs';
const original=JSON.parse(readFileSync(new URL('../package-lock.json',import.meta.url),'utf8'));
test('actual pinned lock normalizes both Replit mirrors without changing any other data',()=>{
 const {lock,count}=normalizeLockfile(original);
 const mirrors=Object.entries(original.packages).filter(([,e])=>/^https?:\/\/package-firewall\.replit\.(local|internal)\/npm\//.test(e.resolved??''));
 assert.equal(count,mirrors.length);
 assert.ok(mirrors.some(([,e])=>e.resolved.includes('replit.local')));
 assert.ok(mirrors.some(([,e])=>e.resolved.includes('replit.internal')));
 for(const [key,entry] of mirrors){
  assert.equal(lock.packages[key].resolved,entry.resolved.replace(/^https?:\/\/package-firewall\.replit\.(local|internal)\/npm\//,'https://registry.npmjs.org/'));
  assert.equal(lock.packages[key].integrity,entry.integrity);
  lock.packages[key].resolved=entry.resolved;
 }
 assert.deepEqual(lock,original);
});
test('normalization is idempotent and refuses unpinned or unknown mirror URLs',()=>{
 const a=normalizeLockfile(original),b=normalizeLockfile(a.lock);
 assert.equal(b.count,0);assert.deepEqual(a.lock,b.lock);
 const fixture=structuredClone(original);
 const entry=Object.values(fixture.packages).find(e=>e.resolved?.includes('replit.internal'));
 delete entry.integrity;
 assert.throws(()=>normalizeLockfile(fixture),/safely relocate/);
 entry.resolved='http://unknown.replit.internal/npm/package/-/package-1.tgz';
 assert.throws(()=>normalizeLockfile(fixture),/Unrecognized/);
});
