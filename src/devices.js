// -----------------------------------------------------------------------------
// The Gladys devices of a KinCony board, and their states.
//
// - One device per relay: its switch (switch/binary, writable; the board
//   echoes the new state of every command, and pushes the changes made
//   elsewhere on KCS firmware).
// - One device per digital input: its state (input/binary, read-only,
//   1 = triggered, i.e. the contact closed to ground).
// - One device per analog input: its voltage (energy-sensor/voltage, V,
//   0 to 5 V: the 0-4095 reading of the board, scaled as KinCony documents).
//
// External ids (forever): `kincony-relay:board<slot>-<n>`,
// `kincony-input:board<slot>-<n>`, `kincony-analog:board<slot>-<n>`. The
// text protocol gives no serial number on the A series and the IP address
// may change: the slot of the configuration (1 to 3) names the board. Keep
// each board in its slot. Feature keys (forever): FEATURES below.
//
// Published with should_poll: false: the container reads the boards on its
// own timer (src/app.js), at the interval chosen in the configuration.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { DEVICE_NAMES, FEATURE_NAMES, pick } from './i18n.js';
import { ADC_VOLTS, volts } from './kincony/protocol.js';

export const KINDS = Object.freeze({ relay: 'relay', input: 'input', analog: 'analog' });
const TYPES = { relay: 'kincony-relay', input: 'kincony-input', analog: 'kincony-analog' };

export const FEATURES = Object.freeze({ state: 'state', input: 'input', voltage: 'voltage' });

export const channelIds = (gladys, kind, slot, channel) =>
  gladys.externalIds(TYPES[kind], `board${slot}-${channel}`);

/** What a device external id names: `{ kind, slot, channel }`; null when not ours. */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') return null;
  for (const kind of Object.values(KINDS)) {
    const prefix = gladys.externalIds(TYPES[kind], '').device;
    if (externalId.startsWith(prefix)) {
      const match = externalId.slice(prefix.length).match(/^board([1-3])-(\d{1,3})$/);
      return match ? { kind, slot: Number(match[1]), channel: Number(match[2]) } : null;
    }
  }
  return null;
}

/** The name of a board in device names and messages: "KinCony", "KinCony 2"... */
export const boardName = (slot) => (slot === 1 ? 'KinCony' : `KinCony ${slot}`);

export const channelName = (kind, slot, channel, language) =>
  pick(DEVICE_NAMES[kind](boardName(slot), channel), language);

const MODELS = {
  relay: 'KinCony relay',
  input: 'KinCony digital input',
  analog: 'KinCony analog input',
};

function feature(kind, ids, language) {
  if (kind === KINDS.relay) {
    return {
      name: pick(FEATURE_NAMES.state, language),
      external_id: ids.feature(FEATURES.state),
      category: C.SWITCH,
      type: T.SWITCH.BINARY,
      min: 0,
      max: 1,
      read_only: false,
      has_feedback: true,
      keep_history: true,
    };
  }
  if (kind === KINDS.input) {
    return {
      name: pick(FEATURE_NAMES.input, language),
      external_id: ids.feature(FEATURES.input),
      category: C.INPUT,
      type: T.SENSOR.BINARY,
      min: 0,
      max: 1,
      read_only: true,
      has_feedback: false,
      keep_history: true,
    };
  }
  return {
    name: pick(FEATURE_NAMES.voltage, language),
    external_id: ids.feature(FEATURES.voltage),
    category: C.ENERGY_SENSOR,
    type: T.ENERGY_SENSOR.VOLTAGE,
    unit: U.VOLT,
    min: 0,
    max: ADC_VOLTS,
    read_only: true,
    has_feedback: false,
    keep_history: true,
  };
}

/** The channels of a status, by kind: `[kind, entries]`. */
const groups = (status) => [
  [KINDS.relay, status.relays],
  [KINDS.input, status.inputs],
  [KINDS.analog, status.analog],
];

/**
 * The devices of a board, ready for publishDiscoveredDevices.
 * @param {object} gladys
 * @param {object} board the normalized configuration of the board
 * @param {object} status read by src/kincony/client.js
 * @param {string} language names language
 */
export function buildDevices(gladys, board, status, language) {
  const devices = [];
  for (const [kind, entries] of groups(status)) {
    for (const entry of entries) {
      const ids = channelIds(gladys, kind, board.slot, entry.id);
      devices.push({
        name: channelName(kind, board.slot, entry.id, language).slice(0, 255),
        external_id: ids.device,
        model: MODELS[kind],
        should_poll: false,
        params: [{ name: 'Channel', value: String(entry.id) }],
        features: [feature(kind, ids, language)],
      });
    }
  }
  return devices;
}

/**
 * The states of a board, as `{ device_feature_external_id, state, measure }`:
 * `measure` marks the analog readings (src/app.js publishes them at most
 * once a minute), relays and inputs go out at once.
 */
export function buildStates(gladys, board, status) {
  const states = [];
  for (const relay of status.relays) {
    states.push({
      device_feature_external_id: channelIds(gladys, KINDS.relay, board.slot, relay.id).feature(
        FEATURES.state,
      ),
      state: relay.on ? 1 : 0,
      measure: false,
    });
  }
  for (const input of status.inputs) {
    states.push({
      device_feature_external_id: channelIds(gladys, KINDS.input, board.slot, input.id).feature(
        FEATURES.input,
      ),
      state: input.active ? 1 : 0,
      measure: false,
    });
  }
  for (const channel of status.analog) {
    states.push({
      device_feature_external_id: channelIds(gladys, KINDS.analog, board.slot, channel.id).feature(
        FEATURES.voltage,
      ),
      state: volts(channel.raw),
      measure: true,
    });
  }
  return states;
}
