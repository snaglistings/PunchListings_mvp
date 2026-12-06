import { Client } from '@replit/object-storage';

import {stagingMediaRoot,localMediaStorage} from './staging-media-storage.mjs';
let storageClient;

export function getLandingMediaStorage() {
  const root=stagingMediaRoot();
  if(root)return localMediaStorage(root);
  if (!storageClient) storageClient = new Client(
    process.env.LANDING_MEDIA_BUCKET_ID ? { bucketId: process.env.LANDING_MEDIA_BUCKET_ID } : undefined
  );
  return storageClient;
}
