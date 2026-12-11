// -----------------------------------------------------------------------------
// The "KinCony board" widget: valid for the core (vocabulary and budget),
// tiles bound to features that exist, the names given in Gladys, the
// optional blocks that can be hidden, the messages without configuration or
// reading.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { HOST_1, HOST_2, boardA8, boardH32, createWorld, slot1, wait } from './helpers/world.js';

async function content(world, settings = {}, language = 'en') {
  const ack = await world.gladys.fake.widgetGet('board', { settings, language });
  assert.equal(ack.success, true);
  const value = ack.data.content;
  assert.deepEqual(validateWidgetContent(value), [], 'rendered exactly as sent');
  assert.ok(value.components.length <= 8, 'budget of the core');
  return value;
}

test('A8: voltages bound to their features, relays, inputs, and the form', async (t) => {
  const w = await createWorld();
  t.after(() => w.app.stop());
  w.board.inputs[2] = true;
  await w.app.cycle();
  await w.gladys.fake.deviceUpdated({ ...w.device('relay:board1-7'), name: 'Pump' });
  const widget = await content(w);
  const tiles = widget.components.filter((c) => c.type === 'value');
  assert.equal(tiles.length, 4);
  assert.equal(tiles[1].device_feature, `${w.device('analog:board1-2').external_id}:voltage`);
  const [status] = widget.components.filter((c) => c.type === 'status');
  // 8 relays and 8 inputs: 5 rows each, 10 in all.
  assert.equal(status.items.length, 10);
  assert.equal(status.items[4].label, 'KinCony relais 5');
  assert.equal(status.items[5].label, 'KinCony entrée 1');
  assert.equal(status.items[5].value, 'Idle');
  assert.equal(status.items[7].value, 'Triggered');
  assert.equal(status.items[7].color, 'warning');
  const relaysOnly = await content(w, { show_inputs: false });
  assert.deepEqual(relaysOnly.components.find((c) => c.type === 'status').items[6], {
    label: 'Pump',
    value: 'Off',
    icon: 'power',
    color: 'neutral',
  });
  const button = widget.components.find((c) => c.type === 'button');
  assert.deepEqual(button.action.params, { board: 1 });
  assert.deepEqual(
    button.action.fields.map((f) => f.key),
    ['relay', 'command', 'duration'],
  );
  assert.equal(button.action.fields[0].options[6].label.en, 'Pump');
});

test('devices not added: the voltage shown from the last reading, French decimals', async (t) => {
  const w = await createWorld({ create: false });
  t.after(() => w.app.stop());
  const widget = await content(w, {}, 'fr');
  const tiles = widget.components.filter((c) => c.type === 'value');
  assert.deepEqual(tiles[1], {
    type: 'value',
    label: 'KinCony entrée analogiqu',
    icon: 'activity',
    value: '2,00',
    unit: 'V',
  });
});

test('a board chosen by a device, blocks hidden on demand, 32 relays cut to 10 rows', async (t) => {
  const w = await createWorld({
    boards: { [HOST_1]: boardA8(), [HOST_2]: boardH32() },
    config: slot1({ board_2_host: HOST_2, board_2_relays: 32, board_2_inputs: 6 }),
  });
  t.after(() => w.app.stop());
  const device = w.device('relay:board2-1').external_id;
  const widget = await content(w, { device });
  assert.equal(widget.components.filter((c) => c.type === 'value').length, 0, 'no analog');
  const [status] = widget.components.filter((c) => c.type === 'status');
  assert.equal(status.items.length, 10, '5 relays, 5 of the 6 inputs');
  assert.equal(status.items[0].label, 'KinCony 2 relais 1');
  assert.equal(status.items[5].label, 'KinCony 2 entrée 1');
  const button = widget.components.find((c) => c.type === 'button');
  assert.equal(button.action.fields[0].options.length, 32, 'every relay in the form');

  const bare = await content(w, { show_analog: false, show_inputs: false, show_control: false });
  assert.deepEqual(
    bare.components.map((c) => c.type),
    ['status'],
  );
});

test('a board that does not answer: said in red, no button', async (t) => {
  const w = await createWorld();
  t.after(() => w.app.stop());
  w.board.down = true;
  w.board.dropConnections();
  await wait();
  await w.app.cycle();
  const widget = await content(w);
  assert.deepEqual(
    widget.components.map((c) => c.type),
    ['status'],
  );
  assert.equal(widget.components[0].items[0].color, 'danger');
});

test('no board configured, or no reading yet: one message', async (t) => {
  const w = await createWorld({ config: {} });
  t.after(() => w.app.stop());
  const empty = await content(w, {}, 'de');
  assert.match(empty.components[0].text, /Gib die Adresse/);
  w.board.silent = true;
  await w.gladys.fake.configUpdated(slot1());
  const waiting = await content(w, {}, 'es');
  assert.match(waiting.components[0].text, /Todavía no hay lecturas/);
});
