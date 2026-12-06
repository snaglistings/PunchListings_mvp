export function isolatedTarget(env=process.env){
 const dbName=env.DB_NAME;
 if(env.CONFIRM_ISOLATED_STAGING!=='true'||!/^policy_staging_[A-Za-z0-9_]+$/.test(dbName||'')||env.MONGO_URL!==`mongodb://127.0.0.1:42491/${dbName}`||env.APP_ORIGIN!=='http://127.0.0.1:5000')throw Error('Refusing non-isolated browser target');
 return {base:env.APP_ORIGIN,uri:env.MONGO_URL,dbName};
}
