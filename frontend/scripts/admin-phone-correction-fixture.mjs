import bcrypt from 'bcryptjs';
import { MongoClient } from 'mongodb';
import { readFile, writeFile } from 'node:fs/promises';
import { isolatedTarget } from '../tests/isolated-target.mjs';

const { dbName, uri } = isolatedTarget();
const fixturePath = process.env.STAGING_BROWSER_FIXTURE;
if (!fixturePath) throw new Error('Missing isolated browser fixture path');

const password = 'phone-correction-test-only-password';
const account = {
  id: `phone-correction-${dbName}`,
  email: `phone-correction-${dbName}@staging.invalid`,
  password,
};
const now = new Date();
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
try {
  await client.connect();
  const D = client.db(dbName);
  await D.collection('users').deleteMany({ id: account.id });
  await D.collection('client_profiles').deleteMany({ userId: account.id });
  await D.collection('users').insertOne({
    id: account.id,
    email: account.email,
    password: await bcrypt.hash(password, 10),
    role: 'client',
    status: 'active',
    name: 'Phone Correction Browser Client',
    firstName: 'Phone Correction',
    lastName: 'Browser Client',
    phone: '+14045550100',
    tokenVersion: 4,
    verifiedPhone: true,
    verifiedPhoneAt: now,
    verifiedPhoneDestination: '+14045550100',
    createdAt: now,
    updatedAt: now,
  });
  await D.collection('client_profiles').insertOne({
    id: `${account.id}-profile`,
    userId: account.id,
    email: account.email,
    name: 'Phone Correction Browser Client',
    firstName: 'Phone Correction',
    lastName: 'Browser Client',
    phone: '+16785550100',
    verifiedPhone: true,
    verifiedPhoneAt: now,
    verifiedPhoneDestination: '+16785550100',
    createdAt: now,
    updatedAt: now,
  });

  const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
  if (fixture.dbName !== dbName) throw new Error('Browser fixture database does not match isolated target');
  await writeFile(
    fixturePath,
    JSON.stringify({ ...fixture, phoneCorrectionAccount: account }),
    { mode: 0o600 },
  );
  console.log('PASS: created an isolated client with deliberately mismatched phone records');
} finally {
  await client.close();
}
