import test from 'node:test';
import assert from 'node:assert/strict';
import {readAuthResponse} from '../lib/auth-response.mjs';
test('authentication rejects empty and non-JSON responses',async()=>{
 for(const response of [new Response(null,{status:502}),new Response('<html>error</html>',{status:500}),new Response('{"user":',{status:200})])await assert.rejects(readAuthResponse(response),/incomplete or invalid response/);
});
test('authentication preserves structured credential and lockout errors',async()=>{
 for(const status of [401,423])await assert.rejects(readAuthResponse(Response.json({error:'Login denied'},{status})),/Login denied/);
});
test('authentication requires a valid user on successful responses',async()=>{
 for(const data of [null,{},[],{user:{id:'u',role:'unknown'}}])await assert.rejects(readAuthResponse(Response.json(data)),/incomplete or invalid response/);
 const data={user:{id:'u',role:'client'},profile:null};
 assert.deepEqual(await readAuthResponse(Response.json(data)),data);
});
