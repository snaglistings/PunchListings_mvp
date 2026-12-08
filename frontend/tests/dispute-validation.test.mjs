import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDisputeInput } from '../lib/dispute-validation.mjs';

const valid = {
  clientId: 'client-1',
  proId: 'pro-1',
  leadId: 'lead-1',
  subject: '  Help request  ',
  description: '  More details  ',
};

test('normalizes a linked dispute request', () => {
  assert.deepEqual(normalizeDisputeInput(valid), {
    clientId: 'client-1',
    proId: 'pro-1',
    leadId: 'lead-1',
    subject: 'Help request',
    description: 'More details',
  });
});

test('rejects unlinked, non-string, empty, and oversized dispute fields', () => {
  for (const input of [
    null,
    [],
    { ...valid, leadId: '' },
    { ...valid, proId: 7 },
    { ...valid, subject: { text: 'invalid' } },
    { ...valid, subject: 'x'.repeat(201) },
    { ...valid, description: 'x'.repeat(5001) },
    { ...valid, description: '   ' },
  ]) {
    assert.equal(normalizeDisputeInput(input), null);
  }
});

test('accepts the exact dispute field limits', () => {
  assert.ok(normalizeDisputeInput({
    ...valid,
    clientId: 'c'.repeat(128),
    proId: 'p'.repeat(128),
    leadId: 'l'.repeat(128),
    subject: 's'.repeat(200),
    description: 'd'.repeat(5000),
  }));
});
