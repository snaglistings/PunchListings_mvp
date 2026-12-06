import { Client } from '@replit/object-storage';

let storageClient;

export function getLandingMediaStorage() {
  if (['staging','isolated'].includes(process.env.APP_ENV)) {
    throw new Error('External media storage disabled during isolated database qualification');
  }
  if (!storageClient) storageClient = new Client(
    process.env.LANDING_MEDIA_BUCKET_ID ? { bucketId: process.env.LANDING_MEDIA_BUCKET_ID } : undefined
  );
  return storageClient;
}
