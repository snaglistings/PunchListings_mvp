import test from 'node:test';
import assert from 'node:assert/strict';
import {templates,renderTemplate} from '../lib/transactional-templates.mjs';
const origin='https://example.com';
test('all twenty templates render text and HTML',()=>{
  assert.equal(Object.keys(templates).length,20);
  for(const name of Object.keys(templates)){
    const result=renderTemplate(name,{firstName:'<script>',path:'/account'},origin);
    assert.ok(result.subject);
    assert.ok(result.text.includes('https://example.com/account'));
    assert.ok(result.html.includes('&lt;script&gt;'));
    assert.ok(!result.html.includes('<script>'));
  }
});
test('reject external links and unsafe origins',()=>{
  for(const path of ['//evil.example','/\\evil.example','https://evil.example']) assert.throws(()=>renderTemplate('password-reset',{path},origin));
  assert.throws(()=>renderTemplate('password-reset',{path:'/reset'},'http://example.com'));
  assert.throws(()=>renderTemplate('constructor',{path:'/reset'},origin));
});
