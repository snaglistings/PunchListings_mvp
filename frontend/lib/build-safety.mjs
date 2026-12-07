// Keep build mode separate from NODE_ENV: production is also a valid runtime.
export function isBuildPhase(env = process.env) {
  return env.PUNCHLISTINGS_BUILD === '1' || env.NEXT_PHASE === 'phase-production-build';
}

export function assertRuntime(operation, env = process.env) {
  if (isBuildPhase(env)) {
    throw new Error('Build isolation: ' + operation + ' is forbidden during compilation');
  }
}

export function shouldInitializeRuntime(env = process.env) {
  return env.NEXT_RUNTIME === 'nodejs' && !isBuildPhase(env);
}

export function buildEnvironment(env = process.env) {
  return { ...env, NODE_ENV: 'production', PUNCHLISTINGS_BUILD: '1',
    // Defense in depth: never expose the configured MongoDB URI to the build child.
    MONGO_URL: 'mongodb://127.0.0.1:1/?serverSelectionTimeoutMS=1000',
    DB_NAME: '__punchlistings_build_blocked__' };
}

 // Legacy taxonomy migrations include destructive cleanup. Automatic execution
 // is confined to a confirmed synthetic loopback database; original/managed
 // records require a separately reviewed migration procedure.
export function legacyMigrationAllowed(env=process.env,databaseName=env.DB_NAME){
  const name=env.DB_NAME;
  return !isBuildPhase(env)&&env.APP_ENV==='isolated'&&env.CONFIRM_ISOLATED_STAGING==='true'&&
    typeof name==='string'&&/^policy_staging_[A-Za-z0-9_]+$/.test(name)&&databaseName===name&&
    env.MONGO_URL==='mongodb://127.0.0.1:42491/'+name;
}
