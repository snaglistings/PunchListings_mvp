import { Client } from '@replit/object-storage';
import { approvedCloudLandingStorage } from './landing-media-safety.mjs';

import {stagingMediaRoot,localMediaStorage} from './staging-media-storage.mjs';
let storageClient;

export function getLandingMediaStorage() {
  const root=stagingMediaRoot();
  if(root)return localMediaStorage(root);
  if (!approvedCloudLandingStorage()) throw new Error('Live landing media storage not approved');
  if (!storageClient) storageClient = new Client({ bucketId: process.env.LANDING_MEDIA_BUCKET_ID });
  return storageClient;
}
