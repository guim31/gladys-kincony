// -----------------------------------------------------------------------------
// Commands: the switch of Gladys, the "pulse" scene action, the widget button
// and the "test the connection" action. Every failure is thrown (red in
// Gladys, `success: false` with the multi-language message), only real
// successes are returned (green).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOST_1, HOST_2, boardA8, boardH32, createWorld, slot1, wait } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const failure = (ack, pattern) => {
  assert.equal(ack.success, false);
  assert.equal(typeof ack.error.fr, 'string');
  assert.ok(ack.error.en && ack.error.de && ack.error.es);
  if (pattern) assert.match(ack.error.en, pattern);
};

const stateFeature = (device) => device.features.find((f) => f.external_id.endsWith(':state'));

test('the switch: RELAY-SET, echoed, published at once', async (t) => {
  const w = await world(t);
  const relay3 = w.device('relay:board1-3');
  assert.deepEqual(await w.gladys.fake.setValue(relay3, stateFeature(relay3), 1), {
    success: true,
  });
  assert.equal(w.board.relays[2], true);
  assert.ok(w.board.commands.includes('RELAY-SET-255,3,1'));
  assert.equal(w.state('relay:board1-3', 'state'), 1);
  assert.deepEqual(await w.gladys.fake.setValue(relay3, stateFeature(relay3), 0), {
    success: true,
  });
  assert.equal(w.board.relays[2], false);
  assert.equal(w.state('relay:board1-3', 'state'), 0);
  assert.equal(w.logs.at('info').at(-1).text, 'Switch: off KinCony relais 3');
});

test('the switch on an H-series board (pack 255, no NOTIFY)', async (t) => {
  const w = await world(t, {
    boards: { [HOST_1]: boardH32() },
    config: slot1({ board_1_relays: 32, board_1_inputs: 6, board_1_analog: 0 }),
  });
  const relay32 = w.device('relay:board1-32');
  assert.equal((await w.gladys.fake.setValue(relay32, stateFeature(relay32), 1)).success, true);
  assert.equal(w.board.relays[31], true);
  assert.equal(w.state('relay:board1-32', 'state'), 1);
});

test('inputs and analog inputs cannot be switched', async (t) => {
  const w = await world(t);
  const input = w.device('input:board1-1');
  assert.equal((await w.gladys.fake.setValue(input, input.features[0], 1)).success, false);
  failure(
    await w.gladys.fake.sceneAction('pulse_relay', { relay: input.external_id, duration: 1 }),
    /Choose a relay/,
  );
});

test('a command the board refuses or ignores fails, and the real state is sent again', async (t) => {
  const w = await world(t);
  const relay1 = w.device('relay:board1-1');
  w.board.ignoreCommands = true;
  const ack = await w.gladys.fake.setValue(relay1, stateFeature(relay1), 1);
  assert.equal(ack.success, false);
  assert.equal(w.state('relay:board1-1', 'state'), 0);
  w.board.ignoreCommands = false;

  w.board.refuseCommands = true;
  const refused = await w.gladys.fake.setValue(relay1, stateFeature(relay1), 1);
  assert.equal(refused.success, false);
  w.board.refuseCommands = false;

  w.board.down = true;
  w.board.dropConnections();
  await wait();
  const down = await w.gladys.fake.setValue(relay1, stateFeature(relay1), 1);
  assert.equal(down.success, false);
  assert.equal(w.gladys.fake.sceneEvents.at(-1).key, 'kincony_unreachable');
});

test('pulse scene action: on, then off after its length; green only on success', async (t) => {
  const w = await world(t);
  const relay4 = w.device('relay:board1-4').external_id;
  const ack = await w.gladys.fake.sceneAction('pulse_relay', { relay: relay4, duration: 3 });
  assert.equal(ack.success, true);
  assert.equal(w.board.relays[3], true);
  const [pending] = [...w.pulseTimer.pending.values()];
  assert.equal(pending.ms, 3000);
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[3], false);
  assert.equal(w.state('relay:board1-4', 'state'), 0);
  assert.equal(w.app.pulses.size, 0);

  failure(
    await w.gladys.fake.sceneAction('pulse_relay', { relay: relay4, duration: 0 }),
    /whole number of seconds/,
  );
  failure(
    await w.gladys.fake.sceneAction('pulse_relay', { relay: relay4, duration: 1.5 }),
    /whole number/,
  );
  failure(
    await w.gladys.fake.sceneAction('pulse_relay', { relay: 'kincony:unknown', duration: 1 }),
    /Choose a relay/,
  );
  w.board.down = true;
  w.board.dropConnections();
  await wait();
  const down = await w.gladys.fake.sceneAction('pulse_relay', { relay: relay4, duration: 1 });
  failure(down, /command not applied/);
  assert.match(down.error.fr, /pas de connexion/);
  assert.equal(w.pulseTimer.pending.size, 0, 'nothing went out: no end to send');
});

test('a pulse whose answer is lost: red, but its end is still sent', async (t) => {
  const w = await world(t);
  const id = w.device('relay:board1-2').external_id;
  const original = w.board.handle;
  w.board.handle = (command) => {
    const reply = original(command);
    return command === 'RELAY-SET-255,2,1' ? null : reply;
  };
  const ack = await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 2 });
  failure(ack, /command not applied/);
  assert.equal(w.board.relays[1], true, 'the board took it');
  w.board.handle = original;
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[1], false);
});

test('pulse: another command cancels the pending end; a new pulse restarts it', async (t) => {
  const w = await world(t);
  const relay5 = w.device('relay:board1-5');
  const id = relay5.external_id;
  await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 60 });
  await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 2 });
  assert.equal(w.pulseTimer.pending.size, 1);
  assert.equal([...w.pulseTimer.pending.values()][0].ms, 2000);
  await w.gladys.fake.setValue(relay5, stateFeature(relay5), 1);
  assert.equal(w.pulseTimer.pending.size, 0, 'switched on by hand: stays on');
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[4], true);
});

test('a command that fails during a pulse leaves its end due (an "off" retried soon)', async (t) => {
  const w = await world(t);
  const relay1 = w.device('relay:board1-1');
  const id = relay1.external_id;
  assert.deepEqual(await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 30 }), {
    success: true,
  });
  w.board.down = true;
  w.board.dropConnections();
  await wait(10);
  assert.equal((await w.gladys.fake.setValue(relay1, stateFeature(relay1), 0)).success, false);
  assert.equal(w.pulseTimer.pending.size, 1, 'the end of the pulse is still due');
  assert.equal([...w.pulseTimer.pending.values()][0].ms, 5000);
  assert.equal((await w.gladys.fake.setValue(relay1, stateFeature(relay1), 1)).success, false);
  assert.equal(w.pulseTimer.pending.size, 1, 'an "on" that did not reach the board neither');
  w.board.down = false;
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[0], false, 'switched off when the board is back');
  assert.equal(w.app.pulses.size, 0);
});

test('a pulse end on a board not read yet switches the relay off once', async (t) => {
  const w = await world(t);
  const id = w.device('relay:board1-1').external_id;
  await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 5 });
  // More relays than the board has: the new reading fails, no status.
  await w.gladys.fake.configUpdated(slot1({ board_1_relays: 64 }));
  assert.equal(w.app.records.get(1).status, null);
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[0], false);
  assert.equal(w.app.pulses.size, 0, 'nothing left to retry');
  assert.equal(w.pulseTimer.pending.size, 0);
});

test('pulse end retried while the board is away, once said; ended at once when stopping', async () => {
  const w = await createWorld();
  const id = w.device('relay:board1-6').external_id;
  await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 1 });
  w.board.down = true;
  w.board.dropConnections();
  await wait();
  for (let i = 0; i < 20; i += 1) await w.pulseTimer.fire();
  assert.deepEqual(
    [...w.pulseTimer.pending.values()].map((timer) => timer.ms),
    [60_000],
    'still retried, at most once a minute',
  );
  assert.equal(w.logs.at('warn').filter((l) => /Pulse/.test(l.text)).length, 1, 'said once');
  w.board.down = false;
  await w.pulseTimer.fire();
  assert.equal(w.board.relays[5], false);

  await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 600 });
  assert.equal(w.board.relays[5], true);
  await w.app.stop();
  assert.equal(w.board.relays[5], false, 'not left on');
  assert.equal(w.pulseTimer.pending.size, 0);
  failure(await w.gladys.fake.sceneAction('pulse_relay', { relay: id, duration: 1 }), /stopping/);
});

test('a pulse end goes to the corrected address of its board', async (t) => {
  const moved = boardA8();
  const w = await world(t, { boards: { [HOST_1]: boardA8(), [HOST_2]: moved } });
  await w.gladys.fake.sceneAction('pulse_relay', {
    relay: w.device('relay:board1-1').external_id,
    duration: 5,
  });
  w.board.down = true;
  w.board.dropConnections();
  moved.relays[0] = true; // same board, new address
  await w.gladys.fake.configUpdated(slot1({ board_1_host: HOST_2 }));
  await w.pulseTimer.fire();
  assert.equal(moved.relays[0], false);
});

test('widget button: on, off and pulse through the form', async (t) => {
  const w = await world(t);
  const send = (values, params = { board: 1 }) =>
    w.gladys.fake.widgetAction('board', 'control', params, { settings: {}, values });
  const on = await send({ relay: '2', command: 'on' });
  assert.equal(on.success, true);
  assert.equal(w.board.relays[1], true);
  assert.equal((await send({ relay: '2', command: 'off' })).success, true);
  assert.equal(w.board.relays[1], false);
  const pulse = await send({ relay: '2', command: 'pulse', duration: 5 });
  assert.equal(pulse.success, true);
  assert.equal(w.board.relays[1], true);
  assert.equal([...w.pulseTimer.pending.values()][0].ms, 5000);
  failure(await send({ relay: '2', command: 'explode' }), /Unknown command/);
  failure(await send({ relay: '2', command: 'on' }, { board: 3 }), /Choose a relay/);
  failure(await send({ relay: '9', command: 'on' }), /Choose a relay/);
});

test('test the connection: green with what was found, red with what failed', async (t) => {
  const w = await world(t);
  const ok = await w.gladys.fake.action('test_connection', {});
  assert.equal(ok.success, true);
  assert.equal(
    ok.data.message.fr,
    'KinCony : OK, 8 relais, 8 entrée(s), 4 entrée(s) analogique(s)',
  );

  w.board.down = true;
  w.board.dropConnections();
  await wait();
  failure(await w.gladys.fake.action('test_connection', {}), /no connection/);

  await w.gladys.fake.configUpdated({});
  failure(await w.gladys.fake.action('test_connection', {}), /Enter the address/);
});

test('commands in parallel on one board are all confirmed (a scene, "everything on")', async (t) => {
  const w = await world(t);
  const relays = [1, 2, 3, 4, 5, 6].map((n) => w.device(`relay:board1-${n}`));
  const acks = await Promise.all(
    relays.map((device) => w.gladys.fake.setValue(device, stateFeature(device), 1)),
  );
  assert.deepEqual(
    acks.map((ack) => ack.success),
    [true, true, true, true, true, true],
  );
  for (const n of [1, 2, 3, 4, 5, 6]) assert.equal(w.state(`relay:board1-${n}`, 'state'), 1);
});
