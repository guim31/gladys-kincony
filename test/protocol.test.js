// -----------------------------------------------------------------------------
// The KinCony text protocol: the examples of the KinCony documents, the bit
// order of the groups, the framing of a stream without line endings.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  bitsOf,
  commands,
  isError,
  parseAdc,
  parseBytes,
  parsePush,
  parseScan,
  parseSet,
  replyPrefix,
  splitMessages,
  volts,
} from '../src/kincony/protocol.js';

const examples = JSON.parse(
  await readFile(new URL('./fixtures/kincony/protocol-examples.json', import.meta.url), 'utf8'),
);

const channels = (bits, wanted = true) =>
  bits.flatMap((bit, index) => (bit === wanted ? [index + 1] : []));

test('relay states: the A64 example of KinCony, outputs 8, 9 and 11 on', () => {
  const bytes = parseBytes(examples.state_a64.reply, replyPrefix(commands.state()));
  assert.deepEqual(bytes, [0, 0, 0, 0, 0, 0, 5, 128]);
  assert.deepEqual(channels(bitsOf(bytes, 64)), examples.state_a64.on);
  // An 8-relay board reads the last byte only.
  assert.deepEqual(channels(bitsOf([128], 8)), [8]);
  assert.equal(bitsOf([128], 16), null, 'fewer channels than wanted');
});

test('inputs: bit 0 is triggered', () => {
  const bytes = parseBytes(examples.inputs_a64.reply, replyPrefix(commands.inputs()));
  assert.deepEqual(channels(bitsOf(bytes, 64), false), examples.inputs_a64.triggered);
});

test('commands and their replies', () => {
  assert.equal(commands.adc(1), examples.adc.command);
  assert.equal(parseAdc(examples.adc.reply, 1), examples.adc.raw);
  assert.equal(parseAdc('RELAY-GET_ADC-255,2,100,OK', 1), null, 'another channel');
  assert.equal(parseAdc('RELAY-GET_ADC-255,1,5000,OK', 1), null, 'out of range');
  assert.equal(commands.set(1, false), examples.set.command);
  assert.equal(parseSet(examples.set.reply, 1), false);
  assert.equal(parseSet('RELAY-SET-255,1,1,OK', 1), true);
  assert.equal(parseSet('RELAY-SET-255,1,1,ERROR', 1), null);
  assert.equal(commands.scan(), examples.scan_h32.command);
  assert.equal(parseScan(examples.scan_h32.reply), 32);
  assert.equal(replyPrefix(commands.scan()), 'RELAY-SCAN_DEVICE-');
  assert.ok(examples.test_h.reply.startsWith(replyPrefix(commands.test())));
  assert.equal(replyPrefix('RELAY-SET-255,3,1'), 'RELAY-SET-255');
  assert.ok(isError('RELAY-SET-255,3,1,ERROR'));
  assert.ok(isError('RELAY-ERROR'));
  assert.ok(!isError(examples.set.reply));
  assert.equal(parseBytes('RELAY-STATE-255,0,256,OK', 'RELAY-STATE-255'), null);
  assert.equal(parseBytes('RELAY-STATE-255,ERROR', 'RELAY-STATE-255'), null);
});

test('pushes: NOTIFY of an output, ALARM of an input', () => {
  assert.deepEqual(parsePush(examples.notify.message), { kind: 'relay', relay: 3, on: true });
  assert.deepEqual(parsePush(examples.alarm_h.message), { kind: 'input', input: 2 });
  assert.equal(parsePush('RELAY-STATE-255,0,OK'), null);
});

test('framing: messages glued together, cut in the middle, or with line endings', () => {
  assert.deepEqual(splitMessages('RELAY-SET-255,1,1,OKRELAY-NOTIFY-255,1,1'), {
    messages: ['RELAY-SET-255,1,1,OK', 'RELAY-NOTIFY-255,1,1'],
    rest: '',
  });
  assert.deepEqual(splitMessages('RELAY-STATE-255,0,0,0,0,0,0,5,1'), {
    messages: [],
    rest: 'RELAY-STATE-255,0,0,0,0,0,0,5,1',
  });
  assert.deepEqual(splitMessages('RELAY-STATE-255,0,5,128,OK\r\nRELAY-TEST-START\r\n'), {
    messages: ['RELAY-STATE-255,0,5,128,OK', 'RELAY-TEST-START'],
    rest: '',
  });
  assert.deepEqual(splitMessages('RELAY-NOTIFY-255,1'), {
    messages: [],
    rest: 'RELAY-NOTIFY-255,1',
  });
  assert.deepEqual(splitMessages(''), { messages: [], rest: '' });
});

test('analog: 0-4095 is 0-5 V', () => {
  assert.equal(volts(0), 0);
  assert.equal(volts(4095), 5);
  assert.equal(volts(1638), 2);
});
