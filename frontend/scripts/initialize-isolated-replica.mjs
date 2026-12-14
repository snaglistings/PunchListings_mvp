import { MongoClient } from 'mongodb';
import { isolatedTarget } from '../tests/isolated-target.mjs';

const { dbName, uri } = isolatedTarget();
if (!uri.startsWith(`mongodb://127.0.0.1:42491/${dbName}`)) {
  throw new Error('Refusing to initialize a replica set outside the disposable loopback database');
}

const direct = new MongoClient('mongodb://127.0.0.1:42491/admin?directConnection=true', {
  serverSelectionTimeoutMS: 3000,
});
try {
  await direct.connect();
  const admin = direct.db('admin');
  try {
    const status = await admin.command({ replSetGetStatus: 1 });
    if (status.set !== 'pl-isolated') {
      throw new Error('Unexpected disposable replica-set name');
    }
  } catch (error) {
    if (error?.code !== 94 && error?.codeName !== 'NotYetInitialized') throw error;
    await admin.command({
      replSetInitiate: {
        _id: 'pl-isolated',
        members: [{ _id: 0, host: '127.0.0.1:42491' }],
      },
    });
  }
} finally {
  await direct.close();
}

const deadline = Date.now() + 30_000;
while (Date.now() < deadline) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 1500 });
  try {
    await client.connect();
    const hello = await client.db('admin').command({ hello: 1 });
    if (hello.setName === 'pl-isolated' && hello.isWritablePrimary) {
      console.log('PASS: disposable loopback replica set elected its single-node primary');
      process.exit(0);
    }
  } catch {
    // Retry until the local single-node election finishes.
  } finally {
    await client.close();
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
}
throw new Error('Disposable loopback replica set did not become writable');
