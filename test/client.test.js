// -----------------------------------------------------------------------------
// The TCP client against fake boards (no network): the H-series wake-up, the
// A series that ignores it, one connection kept open, replies cut in two or
// glued to a push, a silent board, a refused command, a board that reboots.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../src/kincony/client.js';
import { createFakeBoard, createNetwork } from './helpers/fakeKincony.js';
import { CLIENT_OPTIONS } from './helpers/world.js';

const HOST = '192.0.2.20';

function client(fake, options = {}) {
  const network = createNetwork({ [HOST]: fake });
  const pushes = [];
  const c = createClient({
    host: HOST,
    port: 4196,
    connect: network,
    ...CLIENT_OPTIONS,
    onPush: (push) => pushes.push(push),
    ...options,
  });
  return { c, network, pushes };
}

test('H series: woken up once per connection, then read on the same connection', async (t) => {
  const fake = createFakeBoard({ family: 'h', relays: 32, inputs: 6 });
  fake.relays[31] = true;
  fake.inputs[1] = true;
  const { c, network } = client(fake);
  t.after(() => c.close());
  const status = await c.read({ relays: 32, inputs: 6, analog: 0 });
  assert.deepEqual(fake.commands.slice(0, 4), [
    'RELAY-SCAN_DEVICE-NOW',
    'RELAY-TEST-NOW',
    'RELAY-STATE-255',
    'RELAY-GET_INPUT-255',
  ]);
  assert.equal(status.relays.length, 32);
  assert.deepEqual(
    status.relays.filter((r) => r.on).map((r) => r.id),
    [32],
  );
  assert.deepEqual(
    status.inputs.filter((i) => i.active).map((i) => i.id),
    [2],
  );
  await c.read({ relays: 32, inputs: 6, analog: 0 });
  assert.equal(network.connections, 1, 'one connection kept open');
  assert.equal(fake.commands.filter((cmd) => cmd === 'RELAY-SCAN_DEVICE-NOW').length, 1);
});

test('A series: the wake-up gets no answer, the client goes on; analog inputs', async (t) => {
  const fake = createFakeBoard({ family: 'a', relays: 16, inputs: 16, adc: [10, 20, 4095, 0] });
  fake.chunked = true;
  fake.eol = '\r\n';
  const { c } = client(fake);
  t.after(() => c.close());
  const status = await c.read({ relays: 16, inputs: 16, analog: 4 });
  assert.deepEqual(
    status.analog.map((a) => a.raw),
    [10, 20, 4095, 0],
  );
  assert.ok(status.inputs.every((input) => !input.active));
});

test('a command is echoed; the NOTIFY glued after it is a push', async (t) => {
  const fake = createFakeBoard({ family: 'a', relays: 8 });
  const { c, pushes } = client(fake);
  t.after(() => c.close());
  assert.equal(await c.setRelay(3, true), true);
  assert.equal(fake.relays[2], true);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(pushes, [{ kind: 'relay', relay: 3, on: true }]);
  fake.refuseCommands = true;
  await assert.rejects(c.setRelay(3, false), { kind: 'refused' });
  await assert.rejects(c.setRelay(0, true), RangeError);
});

test('errors: refused connection, silent board, too few channels, then back', async (t) => {
  const fake = createFakeBoard({ family: 'a', relays: 8, inputs: 4 });
  const { c, network } = client(fake);
  t.after(() => c.close());
  fake.down = true;
  await assert.rejects(c.read({ relays: 8, inputs: 0, analog: 0 }), { kind: 'unreachable' });
  fake.down = false;
  fake.silent = true;
  await assert.rejects(c.read({ relays: 8, inputs: 0, analog: 0 }), { kind: 'no_answer' });
  fake.silent = false;
  await assert.rejects(c.read({ relays: 16, inputs: 0, analog: 0 }), { kind: 'channels' });
  await assert.rejects(c.read({ relays: 8, inputs: 0, analog: 1 }), { kind: 'refused' });
  const status = await c.read({ relays: 8, inputs: 4, analog: 0 });
  assert.equal(status.inputs.length, 4);
  assert.ok(network.connections >= 3, 'a new connection after the silent one');
});

test('a board that reboots: the next request opens a new connection', async (t) => {
  const fake = createFakeBoard({ family: 'h', relays: 8, inputs: 0 });
  const { c, network } = client(fake);
  t.after(() => c.close());
  await c.read({ relays: 8, inputs: 0, analog: 0 });
  fake.dropConnections();
  await new Promise((resolve) => setTimeout(resolve, 5));
  await c.read({ relays: 8, inputs: 0, analog: 0 });
  assert.equal(network.connections, 2);
});

test('a closed client refuses, and requests run one at a time', async () => {
  const fake = createFakeBoard({ family: 'a', relays: 8, inputs: 0 });
  const { c } = client(fake);
  const results = await Promise.all([
    c.setRelay(1, true),
    c.read({ relays: 8, inputs: 0, analog: 0 }),
    c.setRelay(2, true),
  ]);
  assert.equal(results[0], true);
  assert.equal(results[1].relays[0].on, true);
  c.close();
  await assert.rejects(c.read({ relays: 8, inputs: 0, analog: 0 }), { kind: 'unreachable' });
});
