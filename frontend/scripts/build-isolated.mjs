import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {buildEnvironment} from '../lib/build-safety.mjs';
const require=createRequire(import.meta.url);
const env=buildEnvironment(process.env);
for(const key of ['RESEND_API_KEY','STRIPE_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','TWILIO_AUTH_TOKEN','OPENAI_API_KEY','GROQ_API_KEY','GOOGLE_PLACES_API_KEY'])delete env[key];
const result=spawnSync(process.execPath,[require.resolve('next/dist/bin/next'),'build',...process.argv.slice(2)],{stdio:'inherit',env});
process.exitCode=result.status??1;
