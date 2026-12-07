// Schema/index contract for separately reviewed provisioning. No automatic changes.
export const GOOGLE_AUTH_INDEXES=Object.freeze({
  google_oauth_states:[{key:{expiresAt:1},name:'google_oauth_state_expiry',expireAfterSeconds:0}],
  google_oauth_start_limits:[{key:{expiresAt:1},name:'google_oauth_rate_expiry',expireAfterSeconds:0}],
  google_auth_identities:[{key:{userId:1},name:'google_identity_one_per_user',unique:true}],
});
export async function assertGoogleAuthIndexes(D){
  for(const [collection,specs] of Object.entries(GOOGLE_AUTH_INDEXES)){
    const found=await D.collection(collection).listIndexes().toArray();
    for(const spec of specs){
      const matches=found.filter(i=>i.name===spec.name&&JSON.stringify(i.key)===JSON.stringify(spec.key)&&
        (spec.unique!==true||i.unique===true)&&(!Object.hasOwn(spec,'expireAfterSeconds')||i.expireAfterSeconds===spec.expireAfterSeconds)&&
        !i.sparse&&!i.partialFilterExpression&&!i.hidden);
      if(matches.length!==1)throw Error('GOOGLE_AUTH_STORAGE_UNQUALIFIED');
    }
  }
}
