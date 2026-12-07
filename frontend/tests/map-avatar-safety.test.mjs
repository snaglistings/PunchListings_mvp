import test from 'node:test';
import assert from 'node:assert/strict';
import {safeMapAvatar} from '../lib/map-avatar-safety.mjs';
test('map avatar permits only bounded inline raster and local static images',()=>{
  for(const s of ['data:image/png;base64,AAAA','data:image/jpeg;base64,AA==','data:image/webp;base64,AAAA','/images/avatar_1.jpg'])
    assert.equal(safeMapAvatar(s),s);
});
test('map avatar blocks third-party URLs, protocol tricks, SVG and untrusted paths',()=>{
  for(const s of ['https://i.pravatar.cc/200?img=1','//tracker.test/a.png','http://tracker.test/a.jpg','blob:https://tracker.test/a','javascript:alert(1)','data:image/svg+xml;base64,AAAA','data:text/html;base64,AAAA','/api/redirect.png','/images/../x.png','/images/a%2fb.png','/images/a.png?target=https://tracker.test','/images/a.png#x','/images/a.png\n',' /images/a.png',null,{}])
    assert.equal(safeMapAvatar(s),null);
});
test('oversized inline data cannot be rendered on the map',()=>{
  assert.equal(safeMapAvatar('data:image/png;base64,'+'A'.repeat(2_000_001)),null);
});
