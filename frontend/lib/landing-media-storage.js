import { Client } from '@replit/object-storage';

let storageClient;

export function getLandingMediaStorage() {
  if (!storageClient) storageClient = new Client(
    process.env.LANDING_MEDIA_BUCKET_ID ? { bucketId: process.env.LANDING_MEDIA_BUCKET_ID } : undefined
  );
  return storageClient;
}
