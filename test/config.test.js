// -----------------------------------------------------------------------------
// What the configuration form sends, turned into checked values.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  normalizeConfig,
  parseCount,
  parseHost,
  COUNT_RANGES,
} from '../src/config.js';

test('addresses: port 4196 by default, a port, a scheme, IPv6; garbage refused', () => {
  assert.deepEqual(parseHost('192.0.2.10'), { host: '192.0.2.10', port: 4196, valid: true });
  assert.deepEqual(parseHost(' 192.0.2.10:8888 '), { host: '192.0.2.10', port: 8888, valid: true });
  assert.deepEqual(parseHost('tcp://kc868.lan/'), { host: 'kc868.lan', port: 4196, valid: true });
  assert.deepEqual(parseHost('[2001:db8::1]:4196'), {
    host: '2001:db8::1',
    port: 4196,
    valid: true,
  });
  assert.deepEqual(parseHost(''), { host: '', port: 4196, valid: true });
  for (const bad of [
    'bad host',
    'http://192.0.2.10',
    '192.0.2.10:99999',
    'user:pw@192.0.2.10',
    'tcp://',
  ]) {
    assert.equal(parseHost(bad).valid, false, bad);
  }
});

test('channel counts: numbers or strings, clamped, the default when empty', () => {
  assert.equal(parseCount('16', COUNT_RANGES.relays), 16);
  assert.equal(parseCount(500, COUNT_RANGES.relays), 128);
  assert.equal(parseCount(0, COUNT_RANGES.relays), 1);
  assert.equal(parseCount('', COUNT_RANGES.relays), 8);
  assert.equal(parseCount(null, COUNT_RANGES.inputs), 0);
  assert.equal(parseCount('x', COUNT_RANGES.analog), 0);
  assert.equal(parseCount(4.7, COUNT_RANGES.analog), 4);
});

test('the defaults: no board, 5 s, French', () => {
  const config = normalizeConfig(DEFAULT_CONFIG);
  assert.deepEqual(config, { boards: [], invalidSlots: [], pollIntervalMs: 5000, language: 'fr' });
  assert.deepEqual(normalizeConfig(null).boards, []);
});

test('three slots, an invalid one reported, the others kept in their slot', () => {
  const config = normalizeConfig({
    board_1_host: 'bad host',
    board_2_host: '192.0.2.11',
    board_2_relays: '32',
    board_2_inputs: 6,
    board_3_host: '192.0.2.12:4197',
    poll_interval: '60',
    language: 'es',
  });
  assert.deepEqual(config.invalidSlots, [1]);
  assert.deepEqual(config.boards, [
    { slot: 2, host: '192.0.2.11', port: 4196, relays: 32, inputs: 6, analog: 0 },
    { slot: 3, host: '192.0.2.12', port: 4197, relays: 8, inputs: 0, analog: 0 },
  ]);
  assert.equal(config.pollIntervalMs, 60_000);
  assert.equal(config.language, 'es');
  assert.equal(normalizeConfig({ poll_interval: '7', language: 'it' }).pollIntervalMs, 5000);
});
