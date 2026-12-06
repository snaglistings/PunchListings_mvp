import {json} from '@/lib/api-helpers';
export async function POST(){return json({error:'HTTP seed/reset disabled; use disposable offline initialization'},409);}
