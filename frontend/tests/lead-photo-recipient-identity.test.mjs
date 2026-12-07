import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resolvePhotoRecipient} from '../lib/lead-photo-email.mjs';
const hex='0123456789abcdef01234567';
const oid=()=>({_bsontype:'ObjectId',toHexString:()=>hex,equals:v=>v===hex||v?.toHexString?.()===hex});
const eventId=createHash('sha256').update(JSON.stringify(['lead-photo-request','lead','pro'])).digest('hex');
function fixture(replacement){
 const event={id:eventId,version:1,proId:'pro',proUserId:'professional',proDocumentId:hex,clientId:'client',clientDocumentId:hex};
 const lead={_id:hex,id:'lead',clientId:'client',status:'active',revealedBy:['pro'],photoEmailEvents:[event]};
 const profile={_id:hex,id:'pro',userId:'professional'};
 const users=[{id:'professional',role:'pro'},{_id:hex,id:'client',role:'client',email:'fixture@example.invalid',verifiedEmail:true,emailPreferences:{'lead-photo-request':true}}];
 if(replacement==='lead')lead._id=oid();
 if(replacement==='profile')profile._id=oid();
 if(replacement==='client')users[1]._id=oid();
 if(replacement==='event')event.proDocumentId=oid();
 const row={_id:eventId,name:'lead-photo-request',photoEventVersion:1,eventId:'lead',userId:'client',path:'/client/dashboard?tab=jobs',leadDocumentId:hex,proId:'pro',proUserId:'professional',proDocumentId:hex,clientDocumentId:hex};
 const rows={leads:[lead],pro_profiles:[profile],users};
 const matches=(r,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>matches(r,x)):v&&typeof v==='object'&&Object.hasOwn(v,'$ne')?r[k]!==v.$ne:r[k]===v);
 const D={collection:n=>({find:q=>({limit:k=>({toArray:async()=>rows[n].filter(r=>matches(r,q)).slice(0,k)})}),findOne:async q=>rows[n].find(r=>matches(r,q))??null})};
 return {D,row};
}
test('photo recipient accepts only unchanged typed document identities',async()=>{
 const F=fixture();assert.deepEqual(await resolvePhotoRecipient(F.D,F.row),{to:'fixture@example.invalid'});
 for(const changed of ['lead','profile','client','event']){
  const G=fixture(changed);
  assert.equal(await resolvePhotoRecipient(G.D,G.row),null,changed);
 }
});
