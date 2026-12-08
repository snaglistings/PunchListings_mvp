export function clientOwnsDocument(actor, doc, lead) {
  if (actor?.role !== 'client' || !actor.id || !doc) return false;
  if (doc.clientId && doc.clientId !== actor.id) return false;
  if (doc.leadId) return lead?.id === doc.leadId && lead.clientId === actor.id;
  return doc.clientId === actor.id;
}
export function visibleDocument(doc, kind) {
  return Boolean(doc?.lastSentAt || doc?.acceptedAt || (kind === 'quotes' && ['sent','accepted','approved'].includes(doc?.status)));
}
export function canReview(doc, kind) {
  return !doc.acceptedAt && !['paid','approved','accepted','cancelled','void','declined'].includes(doc.status);
}
export function clientDocument(doc, kind, pro) {
  const keys=['id','clientName','createdAt','updatedAt','lastSentAt','status','total','subtotal','markup','markupAmt','tax','taxAmt','discount','notes','acceptedAt','reviewStatus'];
  const result=Object.fromEntries(keys.filter(k=>Object.hasOwn(doc,k)).map(k=>[k,doc[k]]));
  result.kind=kind;
  result.businessName=pro?.businessName || 'Professional';
  result.lineItems=(Array.isArray(doc.lineItems)?doc.lineItems:[]).map(i=>({desc:i.desc||i.description||i.name||'',qty:i.qty??i.quantity??1,unitPrice:i.unitPrice??i.price??0}));
  result.history=(Array.isArray(doc.history)?doc.history:[]).filter(h=>['sent','edit','accepted','declined','modification_requested'].includes(h.type)).map(h=>({type:h.type,at:h.at,actorRole:h.actorRole,...(['declined','modification_requested'].includes(h.type)&&h.note?{note:h.note}:{}),...(h.type==='edit'?{fields:h.fields}: {})}));
  result.canReview=canReview(doc,kind);
  return result;
}
