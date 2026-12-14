export function isolatedTarget(env=process.env){
 const dbName=env.DB_NAME;
 let appOrigin;
 try{appOrigin=new URL(env.APP_ORIGIN)}catch{throw Error('Refusing non-isolated browser target')}
 if(env.CONFIRM_ISOLATED_STAGING!=='true'||!/^policy_staging_[A-Za-z0-9_]+$/.test(dbName||'')||
   env.MONGO_URL!==`mongodb://127.0.0.1:42491/${dbName}`||appOrigin.protocol!=='http:'||
   appOrigin.hostname!=='127.0.0.1'||!appOrigin.port||appOrigin.username||appOrigin.password||
   appOrigin.pathname!=='/'||appOrigin.search||appOrigin.hash)throw Error('Refusing non-isolated browser target');
 return {base:env.APP_ORIGIN,uri:env.MONGO_URL,dbName};
}
