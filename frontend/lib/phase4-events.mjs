export const phase4Names=['credit-purchase','low-credit-balance','dispute-opened','dispute-resolved'];
export function lowCreditCrossed(before,after,threshold=5){
 return [before,after,threshold].every(Number.isSafeInteger)&&threshold>=0&&before>threshold&&after>=0&&after<=threshold;
}
export function disputeAccess(actor,dispute,pro){
 return !!actor&&(['admin','subAdmin'].includes(actor.role)||(actor.role==='client'&&actor.id===dispute.clientId)||(actor.role==='pro'&&pro?.id===dispute.proId&&pro.userId===actor.id));
}
export function disputeEvents(dispute,pro,name){
 if(!['dispute-opened','dispute-resolved'].includes(name))throw new Error('invalid event');
 return [...new Set([dispute.clientId,pro?.id===dispute.proId?pro.userId:null].filter(Boolean))].map(userId=>({name,eventId:dispute.id,userId,path:'/dispute/'+encodeURIComponent(dispute.id)}));
}
// Only a future atomic settlement writer may create this versioned proof.
export function receiptEvent(order,pro){
 if(order?.settlementVersion!==1||order.paymentStatus!=='paid'||order.providerVerified!==true||order.settledAt==null||order.proId!==pro?.id||!pro?.userId||typeof order.sessionId!=='string'||!order.sessionId||!Number.isSafeInteger(order.credits)||order.credits<=0)return null;
 return {name:'credit-purchase',eventId:order.sessionId,userId:pro.userId,path:'/credits'};
}
