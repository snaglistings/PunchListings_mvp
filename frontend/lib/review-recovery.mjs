// Durable pending markers live on the review itself. Never recreate a read notification.
export async function recoverReview(D,review,pro){
 const reviews=D.collection('reviews'),profiles=D.collection('pro_profiles');
 let summaryPending=review.summaryPending!==false,notificationPending=review.notificationPending!==false;
 if(summaryPending){
  try{
   const [agg]=await reviews.aggregate([{$match:{proId:review.proId}},{$group:{_id:null,avg:{$avg:'$rating'},count:{$sum:1}}}]).toArray();
   if(!agg||!Number.isFinite(agg.avg))throw Error('Summary unavailable');
   // Review count only increases through the review API; stale snapshots cannot overwrite newer counts.
   await profiles.updateOne({id:review.proId,$or:[{reviewSummaryCount:{$exists:false}},{reviewSummaryCount:{$lte:agg.count}}]},{$set:{rating:Math.round(agg.avg*10)/10,reviewsCount:agg.count,reviewSummaryCount:agg.count}});
   await reviews.updateOne({_id:review._id},{$set:{summaryPending:false}});summaryPending=false;
  }catch{}
 }
 if(notificationPending){
  try{
   const id='review-'+review.id;
   await D.collection('notifications').updateOne({_id:id},{$setOnInsert:{id,userId:pro.userId,type:'review',title:'New review posted',body:'A client submitted a review',link:'/pro/'+review.proId,read:false,createdAt:review.createdAt}},{upsert:true});
   await reviews.updateOne({_id:review._id},{$set:{notificationPending:false}});notificationPending=false;
  }catch{}
 }
 return {summaryPending,notificationPending};
}
export async function flushReviewRecovery(D,userId){
 const pro=await D.collection('pro_profiles').findOne({userId});
 if(!pro)return;
 const rows=await D.collection('reviews').find({proId:pro.id,$or:[{summaryPending:true},{notificationPending:true}]}).sort({createdAt:1}).limit(20).toArray();
 for(const row of rows)await recoverReview(D,row,pro);
}
