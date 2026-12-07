// Type-preserving account document binding for newly issued OAuth sessions.
export function accountRecordBinding(user){
  const id=user?._id;
  if(typeof id==='string'&&id.length>0&&id.length<=512)return 'string:'+id;
  if(id?._bsontype==='ObjectId'&&typeof id.toHexString==='function'){
    const hex=id.toHexString();
    if(typeof hex==='string'&&/^[a-fA-F0-9]{24}$/.test(hex))return 'objectid:'+hex.toLowerCase();
  }
  return null;
}
export function validSessionRecord(payload,user){
  if(!payload||!user)return false;
  // Legacy password sessions remain compatible. New OAuth sessions always carry a binding.
  if(!Object.hasOwn(payload,'record'))return true;
  const record=accountRecordBinding(user);
  return ['client','pro'].includes(user.role)&&record!==null&&payload.record===record;
}
export function sessionRecordClaims(user,bindRecord=false){
  if(!bindRecord)return {};
  const record=accountRecordBinding(user);
  if(!record||!['client','pro'].includes(user.role))throw Error('ACCOUNT_RECORD_BINDING_REQUIRED');
  return {record};
}
export function validSessionVersion(payload,user){
  const version=user?.tokenVersion??0,claimed=payload?.tv??0;
  return Number.isSafeInteger(version)&&version>=0&&Number.isSafeInteger(claimed)&&claimed===version;
}

export function sameAccountRecordId(a,b){
  const left=accountRecordBinding({_id:a});
  return left!==null&&left===accountRecordBinding({_id:b});
}
