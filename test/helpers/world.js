// -----------------------------------------------------------------------------
// A whole integration under test: the app wired to the SDK's fake Gladys and
// to fake KinCony boards, a clock the test moves, pulse timers the test
// fires by hand, and a logger that records every line.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../../src/app.js';
import { createFakeBoard, createNetwork } from './fakeKincony.js';

export const HOST_1 = '192.0.2.10';
export const HOST_2 = '192.0.2.11';
export const START = Date.parse('2026-12-01T12:00:00Z');

// Short timeouts: a fake board that does not answer is noticed at once.
export const CLIENT_OPTIONS = { timeoutMs: 150, wakeTimeoutMs: 20 };

/** A logger recording its lines: `{ level, text }`. */
export function createRecordingLogger() {
  const lines = [];
  const write =
    (level) =>
    (...args) =>
      lines.push({
        level,
        text: args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(' '),
      });
  const logger = {
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
    child: () => logger,
  };
  return { logger, lines, at: (level) => lines.filter((line) => line.level === level) };
}

export function createClock(start = START) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

/** Pulse timers fired by the test: `pending` lists `{ fn, ms }`. */
export function createManualTimers() {
  const timers = {
    pending: new Map(),
    next: 1,
    set(fn, ms) {
      const handle = timers.next++;
      timers.pending.set(handle, { fn, ms });
      return handle;
    },
    clear(handle) {
      timers.pending.delete(handle);
    },
    /** Fire every pending timer, and wait for their work. */
    async fire() {
      const due = [...timers.pending.values()];
      timers.pending.clear();
      await Promise.all(due.map(({ fn }) => fn()));
    },
  };
  return timers;
}

/** The configuration of one KC868-A board: 8 relays, 8 inputs, 4 analog inputs. */
export const slot1 = (overrides = {}) => ({
  board_1_host: HOST_1,
  board_1_relays: 8,
  board_1_inputs: 8,
  board_1_analog: 4,
  ...overrides,
});

/** A KC868-A8-like board: 8 relays, 8 inputs, 4 analog inputs. */
export const boardA8 = (options = {}) =>
  createFakeBoard({ family: 'a', relays: 8, inputs: 8, adc: [0, 1638, 4095, 820], ...options });

/** A KC868-H32-like board: 32 relays, 6 inputs, no analog input. */
export const boardH32 = (options = {}) =>
  createFakeBoard({ family: 'h', relays: 32, inputs: 6, ...options });

export const wait = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} [options]
 * @param {object} [options.config] config values (one board by default)
 * @param {object} [options.boards] fakes by host (an A8 at HOST_1 by default)
 * @param {boolean} [options.create] the user adds every discovered device
 * @param {object} [options.clock]
 */
export async function createWorld({
  config = slot1(),
  boards,
  create = true,
  clock = createClock(),
  timers = false,
  timings,
} = {}) {
  const fakes = boards ?? { [HOST_1]: boardA8() };
  const logs = createRecordingLogger();
  const pulseTimer = createManualTimers();
  const gladys = createFakeGladys({ config });
  const network = createNetwork(fakes);
  const app = createApp({
    gladys,
    connect: network,
    logger: logs.logger,
    now: clock.now,
    timers,
    pulseTimer,
    clientOptions: CLIENT_OPTIONS,
    timings,
  });
  app.register();
  await gladys.connect();
  if (create) {
    for (const device of gladys.fake.discoveredDevices) {
      await gladys.fake.deviceCreated(device);
    }
  }
  return {
    gladys,
    app,
    fakes,
    network,
    board: fakes[HOST_1],
    logs,
    clock,
    pulseTimer,
    /** The published device whose external id ends with `suffix`. */
    device(suffix) {
      return gladys.fake.discoveredDevices.find((device) => device.external_id.endsWith(suffix));
    },
    /** The last state of a feature: `<device suffix>`, `<feature key>`. */
    state(suffix, key) {
      return gladys.fake.lastState(`${this.device(suffix).external_id}:${key}`);
    },
  };
}
