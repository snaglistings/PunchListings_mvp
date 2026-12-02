import { Client } from '@replit/object-storage';

let storageClient;

export function getLandingMediaStorage() {
  if (!storageClient) storageClient = new Client();
  return storageClient;
}
