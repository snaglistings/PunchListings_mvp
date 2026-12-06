import {db,json,homeProScore} from '@/lib/api-helpers';
import {getUserFromRequest} from '@/lib/jwt';
import {ownedNoteProfile} from '@/lib/note-ownership.mjs';
import {profilePatch,privateProfile,publicProfile} from '@/lib/core-integrity.mjs';
import {loadCatalog,legacyQualifications,qualificationProjection,validateQualifications,validateMatch,validateFilters,CatalogError} from '@/lib/trade-catalog.mjs';
const view=async(D,p,c)=>{const joins=p.taxonomyVersion===1?[]:await D.collection('pro_skills').find({proId:p.id}).toArray();const legacy=p.taxonomyVersion===1?{qualifications:p.qualifications,issues:[]}:legacyQualifications(p,c,joins);return {...legacy,legacyMatchingReview:p.autoMatch?.enabled===true&&!(p.autoMatch?.selections??[]).length}};
export async function GET(req,{params}){
 try{
  const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D);
  const rows=await D.collection('pro_profiles').find({$or:[{id},{userId:id}]}).limit(2).toArray();
  if(rows.length!==1)return json({error:'Profile not found or ambiguous'},404);
  const p=rows[0],c=await loadCatalog(D),v=await view(D,p,c),owner=await ownedNoteProfile(D,actor,id);
  const reviews=await D.collection('reviews').find({proId:p.id}).sort({createdAt:-1}).toArray();
  const industry=c.industries.find(i=>i.id===p.industryId)??null;
  const skills=c.skills.filter(s=>v.qualifications.flatMap(q=>q.skillIds).includes(s.id)).map(({_id,...s})=>s);
  return json({...((owner&&owner.profile.userId===p.userId)?{...privateProfile(p),...v}: {...publicProfile(p),qualifications:v.qualifications}),industry:industry?{id:industry.id,name:industry.name,slug:industry.slug}:null,skills,reviews:reviews.map(r=>({id:r.id,rating:r.rating,comment:r.comment,authorName:r.authorName,createdAt:r.createdAt,source:r.source})),homeProScore:homeProScore(p),appointmentCount:await D.collection('appointments').countDocuments({proId:p.id})});
 }catch{return json({error:'Profile unavailable'},503)}
}
export async function PUT(req,{params}){
 try{
  const {id}=await params,D=await db(),actor=await getUserFromRequest(req,D),owned=await ownedNoteProfile(D,actor,id);
  if(!owned)return json({error:'forbidden'},403);
  const p=owned.profile,b=await req.json(),c=await loadCatalog(D);
  if(!b||typeof b!=='object'||Array.isArray(b))return json({error:'Invalid profile update'},400);
  if(['services','serviceIds','skillIds','industryId'].some(k=>Object.hasOwn(b,k)))return json({error:'Use canonical Trades & Skills editor'},409);
  const patch=profilePatch(b);delete patch.services;delete patch.autoMatch;
  const v=await view(D,p,c);
  if(Object.hasOwn(b,'qualifications')){
   if(v.issues.length)return json({error:'Unresolved historical qualifications require review',issues:v.issues},409);
   const q=validateQualifications(b.qualifications,c);
   if(!q.length)return json({error:'Select at least one Trade'},422);
   patch.qualifications=q;patch.taxonomyVersion=1;
   Object.assign(patch,qualificationProjection(q,c));
   if(p.taxonomyVersion!==1)patch.taxonomyLegacy={services:p.services??null,serviceIds:p.serviceIds??null,skillIds:p.skillIds??null,industryId:p.industryId??null,autoMatch:p.autoMatch??null,joinSkillIds:(await D.collection('pro_skills').find({proId:p.id}).toArray()).map(j=>j.skillId)};
   // Qualification edits cannot silently expand matching or remove selected capabilities.
   const existing=p.autoMatch?.selections??[];
   if(existing.some(s=>!q.some(x=>x.tradeId===s.tradeId&&s.skillIds.every(k=>x.skillIds.includes(k)))))return json({error:'Remove affected automatic matching selections first'},409);
   if(p.taxonomyVersion!==1){if(p.autoMatch==null)patch.autoMatch={selections:[]};else patch['autoMatch.selections']=[];}
  }
  if(Object.hasOwn(b,'autoMatch')){
   if(p.taxonomyVersion!==1&&!patch.qualifications)return json({error:'Confirm Trades & Skills first'},409);
   const am=validateMatch(b.autoMatch,patch.qualifications??v.qualifications,c);
   if(p.autoMatch==null)patch.autoMatch=am;else for(const [k,val] of Object.entries(am))patch['autoMatch.'+k]=val;
  }
  if(Object.hasOwn(b,'leadFilters'))patch.leadFilters=validateFilters(b.leadFilters,c);
  if(patch.sameAsHomeAddress){patch.businessStreet=patch.street??p.street??'';patch.businessCity=patch.city??p.city??'';patch.businessState=patch.state??p.state??'';patch.businessZipcode=patch.zipcode??p.zipcode??''}
  if((patch.firstName||patch.lastName)&&!patch.ownerName)patch.ownerName=[patch.firstName??p.firstName,patch.lastName??p.lastName].filter(Boolean).join(' ');
  patch.updatedAt=new Date();
  const guard={_id:p._id,id:p.id,userId:p.userId,updatedAt:p.updatedAt??null,qualifications:p.qualifications??{$exists:false},autoMatch:p.autoMatch??{$exists:false}};
  const result=await D.collection('pro_profiles').updateOne(guard,{$set:patch});
  if(!result.matchedCount)return json({error:'Profile changed; reload and retry'},409);
  const next=await D.collection('pro_profiles').findOne({_id:p._id,id:p.id,userId:p.userId});
  return json({ok:true,pro:{...privateProfile(next),...await view(D,next,c),homeProScore:homeProScore(next)}});
 }catch(e){return json({error:e instanceof CatalogError?e.message:'Profile update unavailable'},e instanceof CatalogError?422:503)}
}
export async function PATCH(req,ctx){return PUT(req,ctx)}
