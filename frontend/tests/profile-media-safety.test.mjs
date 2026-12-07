import test from 'node:test';
import assert from 'node:assert/strict';
import {safeProfileImage,safePortfolioImages} from '../lib/profile-media-safety.mjs';

test('profile media rejects external and unsafe resource URLs',()=>{
  for(const value of ['https://i.pravatar.cc/200?img=1','https://images.unsplash.com/photo-test','//tracker.invalid/a.png','data:image/svg+xml;base64,AAAA','javascript:alert(1)','/api/redirect.png','/images/a%2fb.png','/images/a.png?next=https://tracker.invalid',null,{},''])
    assert.equal(safeProfileImage(value),null);
});
test('locally stored and bounded inline raster media are preserved',()=>{
  for(const value of ['/images/avatar.jpg','data:image/jpeg;base64,AAAA','data:image/png;base64,AAAA','data:image/webp;base64,AAAA'])
    assert.equal(safeProfileImage(value),value);
  assert.equal(safeProfileImage('data:image/jpeg;base64,'+'A'.repeat(2_000_001)),null);
});
test('portfolio selection preserves order and original records while filtering unsafe entries',()=>{
  const first='/images/first.jpg',second='data:image/png;base64,AAAA';
  const original=Object.freeze([first,'https://tracker.invalid/a.png',second,first,null]);
  assert.deepEqual(safePortfolioImages(original),[first,second,first]);
  assert.deepEqual(original,[first,'https://tracker.invalid/a.png',second,first,null]);
  for(const value of [undefined,null,{},'https://tracker.invalid/a.png'])
    assert.deepEqual(safePortfolioImages(value),[]);
});
