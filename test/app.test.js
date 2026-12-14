// -----------------------------------------------------------------------------
// The integration against the SDK's fake Gladys and fake KinCony boards:
// discovery, states (the devices added only, relays and inputs at once,
// analog readings once a minute, everything when a device is added), what
// the board pushes, the scene events when a board is lost and back, the
// transport badges, the connection status, the container's own timer,
// quiet logs.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOST_1, HOST_2, boardA8, boardH32, createWorld, slot1, wait } from './helpers/world.js';

const id = (device) => device.external_id.split(':').slice(2).join(':');

test('discovery: one device per relay, input and analog input, should_poll false', async (t) => {
  const world = await createWorld({
    boards: { [HOST_1]: boardA8(), [`${HOST_2}:8888`]: boardH32() },
    config: slot1({
      board_1_relays: 2,
      board_1_inputs: 1,
      board_1_analog: 2,
      board_2_host: `${HOST_2}:8888`,
      board_2_relays: 32,
      board_2_inputs: 6,
    }),
  });
  t.after(() => world.app.stop());
  const devices = world.gladys.fake.discoveredDevices;
  assert.deepEqual(
    devices.slice(0, 5).map((device) => [id(device), device.name]),
    [
      ['kincony-relay:board1-1', 'KinCony relais 1'],
      ['kincony-relay:board1-2', 'KinCony relais 2'],
      ['kincony-input:board1-1', 'KinCony entrée 1'],
      ['kincony-analog:board1-1', 'KinCony entrée analogique 1'],
      ['kincony-analog:board1-2', 'KinCony entrée analogique 2'],
    ],
  );
  assert.equal(devices.length, 5 + 32 + 6);
  assert.equal(world.device('kincony-relay:board2-32').name, 'KinCony 2 relais 32');
  assert.ok(devices.every((device) => device.should_poll === false));
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  assert.equal(world.state('analog:board1-2', 'voltage'), 2);
  assert.equal(world.state('input:board1-1', 'input'), 0);
});

test('states: nothing before a device is added, everything when it is', async (t) => {
  const world = await createWorld({ create: false });
  t.after(() => world.app.stop());
  assert.equal(world.gladys.fake.states.length, 0, 'no device added yet');
  await world.gladys.fake.deviceCreated(world.device('analog:board1-3'));
  assert.equal(world.state('analog:board1-3', 'voltage'), 5);
  assert.equal(world.gladys.fake.states.length, 1, 'only the device added');
  assert.ok(world.gladys.fake.widgetRefreshes.length > 0, 'the widget is refreshed');
});

test('cycle: relays and inputs at once, the analog readings once a minute', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const count = () => world.gladys.fake.states.length;
  const before = count();
  world.clock.advance(5_000);
  await world.app.cycle();
  assert.equal(count(), before, 'nothing changed');

  world.board.relays[1] = true; // switched by its own button, no push
  world.board.inputs[4] = true; // contact closed
  world.board.adc[0] = 4095;
  world.clock.advance(5_000);
  await world.app.cycle();
  assert.equal(world.state('relay:board1-2', 'state'), 1, 'the relay at once');
  assert.equal(world.state('input:board1-5', 'input'), 1, 'the input at once');
  assert.equal(world.state('analog:board1-1', 'voltage'), 0, 'the voltage waits');

  world.clock.advance(60_000);
  await world.app.cycle();
  assert.equal(world.state('analog:board1-1', 'voltage'), 5);
});

test('pushes: a relay switched elsewhere (KCS), an input alarm (H series)', async (t) => {
  const world = await createWorld({ timings: { pushReadMs: 1 } });
  t.after(() => world.app.stop());
  world.board.switchFromElsewhere(6, true);
  await wait(10);
  assert.equal(world.state('relay:board1-6', 'state'), 1, 'without waiting for a cycle');

  const h = await createWorld({
    boards: { [HOST_1]: boardH32() },
    config: slot1({ board_1_relays: 32, board_1_inputs: 6, board_1_analog: 0 }),
    timings: { pushReadMs: 1 },
  });
  t.after(() => h.app.stop());
  h.board.setInput(3, true);
  await wait(30);
  assert.equal(h.state('input:board1-3', 'input'), 1, 'read at once on the alarm');
});

test('pushes received during a cycle are not lost', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const handle = world.board.handle;
  let pushed = false;
  world.board.handle = (command) => {
    const reply = handle(command);
    if (!pushed && command === 'RELAY-GET_ADC-255,2') {
      pushed = true;
      world.board.switchFromElsewhere(3, true);
    }
    return reply;
  };
  world.clock.advance(60000);
  await world.app.cycle();
  await wait(20);
  assert.ok(pushed);
  assert.equal(world.state('relay:board1-3', 'state'), 1, 'a NOTIFY during the read wins');

  const slow = boardA8();
  slow.silent = true;
  const h = await createWorld({
    boards: { [HOST_1]: boardH32(), [HOST_2]: slow },
    config: slot1({
      board_1_relays: 32,
      board_1_inputs: 6,
      board_1_analog: 0,
      board_2_host: HOST_2,
    }),
    timings: { pushReadMs: 10 },
  });
  t.after(() => h.app.stop());
  h.clock.advance(60000);
  const cycle = h.app.cycle();
  await wait(30);
  h.board.setInput(2, true);
  await cycle;
  await wait(200);
  assert.equal(
    h.state('input:board1-2', 'input'),
    1,
    'an ALARM during a cycle: read again after it',
  );
});

test('states carry a heartbeat (12 h at most), for values that do not change', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const options = [];
  const publish = world.gladys.publishChangedStates.bind(world.gladys);
  world.gladys.publishChangedStates = (states, opts) => {
    options.push(opts);
    return publish(states, opts);
  };
  world.board.switchFromElsewhere(2, true);
  await wait(10);
  assert.ok(options.length > 0);
  for (const opts of options) assert.ok(opts.heartbeat > 0 && opts.heartbeat <= 12 * 3600 * 1000);
});

test('a board lost and back: one event each, badges, status, one log line each', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const events = () => world.gladys.fake.sceneEvents.map((event) => event.key);
  world.board.down = true;
  world.board.dropConnections();
  await wait();
  await world.app.cycle();
  await world.app.cycle();
  assert.deepEqual(events(), ['kincony_unreachable']);
  assert.deepEqual(world.gladys.fake.sceneEvents[0].data, { board: 'KinCony' });
  assert.equal(world.gladys.fake.connectionStatus.connected, false);
  assert.match(world.gladys.fake.connectionStatus.message.fr, /^KinCony : pas de connexion/);
  assert.ok(world.gladys.fake.transports.some((entry) => entry.transport === 'unreachable'));
  assert.equal(world.logs.at('warn').length, 1, 'one warning, not one per cycle');

  world.board.down = false;
  await world.app.cycle();
  assert.deepEqual(events(), ['kincony_unreachable', 'kincony_reachable_again']);
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  assert.equal(world.gladys.fake.transports.at(-1).transport, 'local');
  assert.match(world.logs.at('info').at(-1).text, /answers again/);
});

test('more relays configured than the board has: said in the status', async (t) => {
  const world = await createWorld({ config: slot1({ board_1_relays: 16 }) });
  t.after(() => world.app.stop());
  assert.equal(world.gladys.fake.discoveredDevices.length, 0);
  assert.equal(world.gladys.fake.connectionStatus.connected, false);
  assert.equal(typeof world.gladys.fake.connectionStatus.message, 'object', 'the object');
  assert.match(world.gladys.fake.connectionStatus.message.en, /fewer channels than configured/);
});

test('analog inputs on an H-series board (no answer): said in the status', async (t) => {
  const world = await createWorld({
    boards: { [HOST_1]: boardH32() },
    config: slot1({ board_1_relays: 32, board_1_inputs: 6, board_1_analog: 2 }),
  });
  t.after(() => world.app.stop());
  assert.match(world.gladys.fake.connectionStatus.message.en, /connected but no answer/);
});

test('configuration: nothing, an invalid address, then a board', async (t) => {
  const world = await createWorld({ config: {} });
  t.after(() => world.app.stop());
  assert.equal(world.gladys.fake.connectionStatus.connected, false);
  assert.match(world.gladys.fake.connectionStatus.message.en, /Enter the address/);
  await world.gladys.fake.configUpdated({ board_1_host: 'bad host' });
  assert.match(world.gladys.fake.connectionStatus.message.en, /not valid/);
  assert.equal(world.network.connections, 0);
  await world.gladys.fake.configUpdated(slot1({ language: 'en' }));
  assert.equal(world.gladys.fake.connectionStatus.connected, true);
  assert.equal(world.device('relay:board1-3').name, 'KinCony relay 3');
});

test('a changed configuration closes the old connection', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  assert.equal(world.board.sockets.size, 1);
  await world.gladys.fake.configUpdated(slot1({ board_1_inputs: 4 }));
  await wait();
  assert.equal(world.board.sockets.size, 1, 'the old one closed, a new one open');
  assert.equal(world.network.connections, 2);
});

test('the container reads the boards on its own timer, without onPoll', async (t) => {
  const world = await createWorld({ config: slot1({ poll_interval: '2' }), timers: true });
  t.after(() => world.app.stop());
  world.board.relays[2] = true;
  await wait(2400);
  assert.equal(world.state('relay:board1-3', 'state'), 1);
});

test('a normal cycle writes nothing at the info level', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const before = world.logs.at('info').length;
  for (let i = 0; i < 3; i += 1) {
    world.clock.advance(70_000);
    world.board.adc[1] = 1000 + i;
    world.board.inputs[0] = i % 2 === 0;
    await world.app.cycle();
  }
  assert.equal(world.logs.at('info').length, before);
  assert.equal(world.logs.at('warn').length, 0);
});

test('a reconnection of Gladys publishes everything again', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const before = world.gladys.fake.states.length;
  await world.gladys.disconnect();
  await world.gladys.connect();
  assert.ok(world.gladys.fake.states.length > before, 'states sent again');
});
