import {ownedProfile,uniqueProfile,pick} from './core-integrity.mjs';
export const validChatId=v=>typeof v==='string'&&v.length>0&&v.length<=255;
const validId=validChatId;
export async function oneChatRecord(D,n,q){const rows=await D.collection(n).find(q).limit(2).toArray();return rows.length===1?rows[0]:null;}
export const roomFilter=r=>({_id:r._id,id:r.id,participants:r.participants,leadId:r.leadId??null});
export async function chatAccount(D,actor,claimed){
 if(!actor||!validId(actor.id)||!['client','pro'].includes(actor.role)||(claimed!=null&&claimed!==actor.id))return null;
 const u=await oneChatRecord(D,'users',{id:actor.id});
 return u&&u.role===actor.role&&(u.status==null||u.status==='active')?u:null;
}
export async function chatRoom(D,u,id){
 if(!u||!validId(id))return null;
 const r=await oneChatRecord(D,'chat_rooms',{id});
 return r&&r._id!=null&&Array.isArray(r.participants)&&r.participants.length===2&&r.participants.every(validId)&&new Set(r.participants).size===2&&r.participants.includes(u.id)?r:null;
}
export async function chatLeadPair(D,leadId,u,other){
 if(leadId==null)return true;
 if(!validId(leadId))return false;
 const l=await oneChatRecord(D,'leads',{id:leadId});
 if(!l||!['active','new','revealed'].includes(l.status))return false;
 const client=u.role==='client'?u:other.role==='client'?other:null,pro=u.role==='pro'?u:other.role==='pro'?other:null;
 if(!client||!pro||l.clientId!==client.id)return false;
 return !!await ownedProfile(D,pro,pro.id);
}
export const chatPublicAccount=u=>u?pick(u,['id','name','firstName','lastName','role','avatarUrl','profileImage']):null;
export function publicChatMessage(m){const {_id,password,attachment,attachments,communicationEmailIntent,communicationEmailRecordedAt,communicationEmailNextAt,communicationEmailError,...rest}=m;return {...rest,attachments:Array.isArray(attachments)?attachments:attachment?[attachment]:[]};}
