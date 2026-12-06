import {json} from '@/lib/api-helpers';
import {getDb} from '@/lib/mongodb';
import {databaseConfig,verifyReadiness} from '@/lib/database-config.mjs';
export const dynamic='force-dynamic';
export async function GET(){try{await verifyReadiness(await getDb(),databaseConfig());return json({ok:true,name:'Punchlistings API',version:'2.0',database:'ready'});}catch{return json({ok:false,database:'unavailable'},503);}}
