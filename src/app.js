// -----------------------------------------------------------------------------
// The integration, wired to a Gladys client (the SDK's GladysIntegration, or
// its fake Gladys in the tests).
//
// Life of the integration:
// 1. On connection and on every configuration change, each configured board
//    is read (relays, digital inputs, analog inputs, over its TCP
//    connection) and its devices are published to the Discovery tab.
// 2. Every refresh interval (2 to 60 s), the container's own timer reads
//    every board again: the relays and inputs that changed are published at
//    once, the analog readings at most once a minute, only for the devices
//    the user added. Gladys never polls these devices (should_poll: false);
//    onPoll is only a fallback. What the board pushes (RELAY-NOTIFY of a
//    relay switched elsewhere, RELAY-ALARM of an input) is applied at once.
// 3. A board that stops answering, or answers again, fires a scene event.
// 4. Commands (the switch, the "pulse" scene action, the widget): the relay
//    is switched (RELAY-SET) and the board echoes its new state: a command
//    the board did not apply is reported as failed. A pulse switches the
//    relay on, and off again after its length; another command on the same
//    relay cancels the pending "off". A pulse still running when the
//    integration stops is ended at once.
//
// Logs: info for the life cycle only (start, board found, lost and back, one
// line per user command); a normal cycle writes debug lines only.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { DEFAULT_CONFIG, PULSE_RANGE_S, normalizeConfig } from './config.js';
import { createClient, tcpConnect } from './kincony/client.js';
import {
  FEATURES,
  KINDS,
  boardName,
  buildDevices,
  buildStates,
  channelIds,
  channelName,
  parseDeviceId,
} from './devices.js';
import { createIssueLog } from './issues.js';
import { MESSAGES, errorOf, localize, pick } from './i18n.js';
import { WIDGET_KEY, buildWidgetContent, CONTROL_ACTION } from './widgets.js';

export const ACTIONS = { testConnection: 'test_connection' };
export const SCENE_ACTIONS = { pulseRelay: 'pulse_relay' };
export const SCENE_TRIGGERS = {
  unreachable: 'kincony_unreachable',
  reachable: 'kincony_reachable_again',
};
export const WIDGETS = [WIDGET_KEY];

// Command keys (widget form): permanent once published.
export const COMMANDS = Object.freeze({ ON: 'on', OFF: 'off', PULSE: 'pulse' });

export const TIMINGS = {
  // The analog readings go out at most this often.
  measuresEveryMs: 60 * 1000,
  // An unchanged value is published again after this long (Gladys shows
  // "no recent value" past 48 hours).
  heartbeatMs: 6 * 60 * 60 * 1000,
  // The end of a pulse that failed (board unreachable) is tried again,
  // 5 s later, then twice as late each time, every minute at most, until
  // it works or another command on the relay replaces it.
  pulseRetryMs: 5000,
  pulseRetryMaxMs: 60 * 1000,
  // An input alarm pushed by the board is read back after this short delay.
  pushReadMs: 200,
};

/**
 * A failed action: Gladys shows the thrown message in red, the returned one
 * in green. The message is the multi-language object.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

const signature = (board) =>
  JSON.stringify([board.host, board.port, board.relays, board.inputs, board.analog]);

/** A whole number of seconds within the pulse bounds, else null. */
export function pulseSeconds(value) {
  const seconds = typeof value === 'string' ? Number(value.trim()) : value;
  return Number.isInteger(seconds) && seconds >= PULSE_RANGE_S.min && seconds <= PULSE_RANGE_S.max
    ? seconds
    : null;
}

/**
 * @param {object} options
 * @param {object} options.gladys GladysIntegration or the SDK's fake Gladys
 * @param {Function} [options.connect] opens a TCP connection (node:net by default)
 * @param {object} [options.logger]
 * @param {() => number} [options.now]
 * @param {boolean} [options.timers] run the refresh timer (tests drive cycles by hand)
 * @param {{ set: Function, clear: Function }} [options.pulseTimer] timers of the pulses
 * @param {object} [options.clientOptions] timeouts of the TCP client
 * @param {object} [options.timings] TIMINGS overrides
 */
export function createApp({
  gladys,
  connect = tcpConnect,
  logger = createLogger({ name: 'kincony' }),
  now = () => Date.now(),
  timers = true,
  pulseTimer = { set: setTimeout, clear: clearTimeout },
  clientOptions = {},
  timings: timingOverrides,
}) {
  const timings = { ...TIMINGS, ...timingOverrides };
  const issues = createIssueLog(logger);
  let config = normalizeConfig(DEFAULT_CONFIG);
  /** @type {Map<number, object>} by slot */
  const records = new Map();
  let timer = null;
  let pushTimer = null;
  let rerunAfterCycle = false;
  let stopped = false;
  let running = null;
  let lastCycleAt = -Infinity;
  let discoveredKey = null;
  let connectionKey = null;
  const transports = new Map();
  /** Pending pulse ends, by relay device external id. */
  const pulses = new Map();
  /** Commands under way (stop() waits for them). */
  const inflight = new Set();

  // --- Records ---------------------------------------------------------------------

  function newRecord(board) {
    const record = {
      board,
      signature: signature(board),
      client: null,
      status: null,
      error: null,
      reachable: null, // null: not known yet
      measuresAt: -Infinity,
      // Bumped around every command: a read sent before a command and
      // answered after it carries the old state, and is dropped.
      commandSeq: 0,
      // Relay pushes received while a read is under way, replayed on its result.
      pushedDuringRead: null,
      dropped: false,
    };
    record.client = createClient({
      host: board.host,
      port: board.port,
      connect,
      ...clientOptions,
      onPush: (push) => onPush(record, push),
      debug: (line) => logger.debug(`${label(record)}: ${line}`),
    });
    return record;
  }

  function dropRecord(record) {
    record.dropped = true;
    record.client.close();
  }

  const sortedRecords = () => [...records.values()].sort((a, b) => a.board.slot - b.board.slot);

  /** A board in the logs. */
  const label = (record) =>
    `Board ${record.board.slot} (${record.board.host}:${record.board.port})`;

  const nameOf = (record) => boardName(record.board.slot);

  /** Our devices the user added to Gladys, and their feature ids. */
  function created() {
    const devices = new Map();
    const features = new Set();
    for (const device of gladys.devices ?? []) {
      if (parseDeviceId(gladys, device.external_id)) {
        devices.set(device.external_id, device);
        for (const feature of device.features ?? []) {
          features.add(feature.external_id);
        }
      }
    }
    return { devices, features };
  }

  const gladysName = (externalId) =>
    (gladys.devices ?? []).find((device) => device.external_id === externalId)?.name || null;

  /** The name of a channel: given in Gladys, else the one it was proposed with. */
  const displayName = (kind, slot, channel, language = config.language) =>
    gladysName(channelIds(gladys, kind, slot, channel).device) ||
    channelName(kind, slot, channel, language);

  /** The board of a device, by its slot. */
  function recordOfDevice(externalId) {
    const target = parseDeviceId(gladys, externalId);
    return target ? (records.get(target.slot) ?? null) : null;
  }

  // --- Reading ----------------------------------------------------------------------

  async function fire(key, data) {
    try {
      await gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.warn(`Scene event ${key} refused by Gladys (${err.message})`);
    }
  }

  async function applyStatus(record, status) {
    const firstRead = record.status === null;
    record.status = status;
    record.error = null;
    issues.ok(`board ${record.board.slot}`, `${label(record)} answers again`);
    if (firstRead) {
      logger.info(
        `${label(record)}: ${status.relays.length} relay(s), ${status.inputs.length} input(s), ` +
          `${status.analog.length} analog input(s)`,
      );
    }
    if (record.reachable === false) {
      await fire(SCENE_TRIGGERS.reachable, { board: nameOf(record) });
    }
    record.reachable = true;
  }

  async function markFailed(record, err) {
    record.error = { kind: err.kind, message: err.message };
    issues.fail(`board ${record.board.slot}`, `${label(record)}: ${err.message}`);
    if (record.reachable === true) {
      await fire(SCENE_TRIGGERS.unreachable, { board: nameOf(record) });
    }
    record.reachable = false;
  }

  /** Read one board. @returns {Promise<boolean>} whether it answered */
  async function read(record) {
    const seq = record.commandSeq;
    record.pushedDuringRead = [];
    try {
      const status = await record.client.read(record.board);
      const pushed = record.pushedDuringRead;
      record.pushedDuringRead = null;
      if (record.dropped) return false;
      // A RELAY-NOTIFY received during the read is newer than what it returned.
      for (const push of pushed) {
        const relay = status.relays.find((entry) => entry.id === push.relay);
        if (relay) relay.on = push.on;
      }
      if (record.commandSeq !== seq) {
        logger.debug(`${label(record)}: reading older than a command, dropped`);
        return record.error === null;
      }
      await applyStatus(record, status);
      return true;
    } catch (err) {
      record.pushedDuringRead = null;
      if (record.dropped) return false;
      if (!err.kind) throw err;
      await markFailed(record, err);
      return false;
    }
  }

  // --- Publishing -------------------------------------------------------------------

  async function publishDevices({ force = false } = {}) {
    const devices = sortedRecords()
      .filter((record) => record.status)
      .flatMap((record) => buildDevices(gladys, record.board, record.status, config.language));
    const key = JSON.stringify(devices);
    if (!force && key === discoveredKey) return;
    try {
      await gladys.publishDiscoveredDevices(devices);
      discoveredKey = key;
      issues.ok('publish', 'Devices accepted by Gladys again');
    } catch (err) {
      issues.fail('publish', `Gladys refused the devices (${err.message})`);
    }
  }

  /** The states of a board, for the devices the user added. */
  async function publishStates(record, { force = false, stale = false } = {}) {
    // `stale`: the last known states even when the last read failed (the
    // dashboard toggle must go back to the real position).
    if (!record.status || (record.error && !stale)) return;
    const { features } = created();
    const measuresDue = force || now() - record.measuresAt >= timings.measuresEveryMs;
    const states = buildStates(gladys, record.board, record.status)
      .filter((state) => features.has(state.device_feature_external_id))
      .filter((state) => measuresDue || !state.measure)
      .map(({ device_feature_external_id, state }) => ({ device_feature_external_id, state }));
    if (states.length === 0) return;
    try {
      const { count } = await gladys.publishChangedStates(states, {
        heartbeat: timings.heartbeatMs,
      });
      if (measuresDue) record.measuresAt = now();
      issues.ok('states', 'States accepted by Gladys again');
      logger.debug(`${label(record)}: ${count} state(s) published out of ${states.length}`);
    } catch (err) {
      issues.fail('states', `States not published (${err.message})`);
    }
  }

  /** The badge of the added devices: local, or unreachable with their board. */
  async function publishTransports() {
    const { devices } = created();
    const entries = [];
    for (const externalId of devices.keys()) {
      const record = recordOfDevice(externalId);
      if (!record || record.reachable === null) continue;
      const transport = record.error ? DEVICE_TRANSPORTS.UNREACHABLE : DEVICE_TRANSPORTS.LOCAL;
      if (transports.get(externalId) !== transport) {
        entries.push({ external_id: externalId, transport });
      }
    }
    if (entries.length === 0) return;
    try {
      await gladys.publishTransports(entries);
      for (const entry of entries) transports.set(entry.external_id, entry.transport);
    } catch (err) {
      logger.debug(`Transport badges not sent (${err.message})`);
    }
  }

  /** The status under the integration name: connected while one board answers. */
  function connectionStatus() {
    const { boards, invalidSlots } = config;
    const configErrors = invalidSlots.length ? [MESSAGES.invalidHost] : [];
    if (boards.length === 0) {
      return { connected: false, message: configErrors[0] ?? MESSAGES.notConfigured };
    }
    const failing = sortedRecords().filter((record) => record.error);
    if (failing.length === 0 && configErrors.length === 0) {
      return { connected: true };
    }
    const message = localize((language) =>
      [
        ...failing.map((record) => pick(errorOf(nameOf(record), record.error.kind), language)),
        ...configErrors.map((text) => pick(text, language)),
      ]
        .join(' · ')
        .slice(0, 300),
    );
    return { connected: failing.length < records.size, message };
  }

  async function publishConnectionStatus() {
    const status = connectionStatus();
    const key = JSON.stringify(status);
    if (key === connectionKey) return;
    try {
      await gladys.setConnectionStatus(status.connected, status.message);
      connectionKey = key;
    } catch (err) {
      logger.debug(`Connection status not sent (${err.message})`);
    }
  }

  function nudgeWidget() {
    try {
      gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget nudge not sent (${err.message})`);
    }
  }

  /** Signature of what the widget shows: relays, inputs and reachability. */
  const widgetKey = () =>
    JSON.stringify(
      sortedRecords().map((record) => [
        record.error?.kind ?? null,
        record.status?.relays.map((relay) => relay.on) ?? null,
        record.status?.inputs.map((input) => input.active) ?? null,
      ]),
    );

  // --- The cycle --------------------------------------------------------------------

  async function runCycle({ forceDevices = false } = {}) {
    const before = widgetKey();
    await Promise.all(sortedRecords().map((record) => read(record)));
    lastCycleAt = now();
    await publishDevices({ force: forceDevices });
    for (const record of sortedRecords()) {
      await publishStates(record);
    }
    await publishTransports();
    await publishConnectionStatus();
    if (widgetKey() !== before) nudgeWidget();
  }

  function cycle(options) {
    if (!running) {
      running = runCycle(options)
        .catch((err) => logger.error(`Refresh cycle failed (${err.message})`))
        .finally(() => {
          running = null;
          if (rerunAfterCycle && !stopped) {
            rerunAfterCycle = false;
            cycle();
          }
        });
    }
    return running;
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (!timers || stopped || records.size === 0) return;
    timer = setTimeout(async () => {
      timer = null;
      await cycle();
      schedule();
    }, config.pollIntervalMs);
  }

  // --- What the board pushes --------------------------------------------------------

  /** RELAY-NOTIFY: a relay switched elsewhere. RELAY-ALARM: an input, read it now. */
  function onPush(record, push) {
    if (record.dropped || stopped || !record.status) return;
    if (push.kind === 'relay') {
      record.pushedDuringRead?.push(push);
      const relay = record.status.relays.find((entry) => entry.id === push.relay);
      if (!relay || relay.on === push.on) return;
      logger.debug(`${label(record)}: relay ${push.relay} pushed ${push.on ? 'on' : 'off'}`);
      relay.on = push.on;
      publishStates(record, { stale: true }).then(nudgeWidget);
      return;
    }
    if (push.kind === 'input' && record.status.inputs.length > 0 && !pushTimer) {
      pushTimer = setTimeout(() => {
        pushTimer = null;
        if (stopped) return;
        // A cycle under way may have read the inputs before the alarm: read again after it.
        if (running) rerunAfterCycle = true;
        else cycle();
      }, timings.pushReadMs);
    }
  }

  // --- Configuration ----------------------------------------------------------------

  async function applyConfig(raw) {
    // The cycle in progress finishes on the records it started with.
    await running;
    const previous = config;
    config = normalizeConfig(raw ?? {});
    const wanted = new Map(config.boards.map((board) => [board.slot, board]));
    for (const [slot, record] of records) {
      const board = wanted.get(slot);
      if (!board || record.signature !== signature(board)) {
        dropRecord(record);
        records.delete(slot);
      }
    }
    for (const board of config.boards) {
      if (!records.has(board.slot)) records.set(board.slot, newRecord(board));
    }
    if (config.boards.length === 0) {
      logger.info(
        config.invalidSlots.length ? 'Invalid board configuration' : 'Waiting for a board address',
      );
    }
    if (previous.language !== config.language) nudgeWidget();
    // The device names follow the language: publish the list again.
    await running;
    await cycle({ forceDevices: true });
    schedule();
  }

  // --- Commands ---------------------------------------------------------------------

  /**
   * The record and relay of a relay device external id, or the reason why
   * there is none (a multi-language text).
   */
  function lookupRelay(externalId) {
    const target = parseDeviceId(gladys, externalId);
    const unknown = config.boards.length ? MESSAGES.unknownRelay : MESSAGES.notConfigured;
    if (!target || target.kind !== KINDS.relay) return { failure: unknown };
    if (config.invalidSlots.includes(target.slot)) return { failure: MESSAGES.invalidHost };
    const record = records.get(target.slot);
    if (!record) return { failure: unknown };
    if (!record.status) {
      return { failure: errorOf(nameOf(record), record.error?.kind ?? 'unreachable') };
    }
    const relay = record.status.relays.find((entry) => entry.id === target.channel);
    return relay ? { record, relay } : { failure: MESSAGES.unknownRelay };
  }

  function cancelPulse(externalId) {
    const pulse = pulses.get(externalId);
    if (pulse) {
      if (pulse.handle !== null) pulseTimer.clear(pulse.handle);
      pulses.delete(externalId);
    }
  }

  /**
   * Switch a relay on or off; the board echoes the state it applied.
   * Throws an ActionFailure; `sent` tells whether the board may have taken
   * the command.
   */
  async function switchRelay(record, relayId, on, name, { quiet = false } = {}) {
    const warn = quiet ? logger.debug : logger.warn;
    record.commandSeq += 1;
    let echoed;
    try {
      echoed = await record.client.setRelay(relayId, on);
    } catch (err) {
      record.commandSeq += 1;
      warn(`${label(record)}: relay ${relayId} not switched (${err.message})`);
      if (err.kind === 'unreachable' || err.kind === 'no_answer') await markFailed(record, err);
      // No answer after the command went out: the board may have taken it.
      throw Object.assign(new ActionFailure(MESSAGES.commandFailed(name, err.kind ?? 'refused')), {
        sent: err.kind === 'no_answer' ? 'maybe' : false,
      });
    }
    record.commandSeq += 1;
    if (record.dropped) return;
    const relay = record.status?.relays.find((entry) => entry.id === relayId);
    if (relay) relay.on = echoed;
    if (record.status) {
      await applyStatus(record, record.status);
    } else {
      record.error = null;
      issues.ok(`board ${record.board.slot}`, `${label(record)} answers again`);
    }
    await publishStates(record, { stale: true });
    nudgeWidget();
    if (echoed !== on) {
      warn(`${label(record)}: relay ${relayId} did not confirm the command`);
      throw Object.assign(new ActionFailure(MESSAGES.notConfirmed(name)), { sent: true });
    }
  }

  function schedulePulseEnd(externalId, pulse, delayMs) {
    pulse.dueAt ??= now() + delayMs;
    pulse.handle = pulseTimer.set(() => endPulse(externalId, pulse), delayMs);
  }

  /**
   * The end of a pulse: switch the relay off. While the board does not
   * answer, tried again, less and less often, until it works or another
   * command on the relay replaces it. The pulse stays in `pulses` during an
   * attempt, so that a newer command cancels the retry.
   */
  async function endPulse(externalId, pulse) {
    if (pulses.get(externalId) !== pulse) return;
    pulse.handle = null;
    // The board of today in that slot (its address may have been corrected).
    const record = records.get(pulse.slot) ?? pulse.record;
    const key = `pulse ${externalId}`;
    try {
      await switchRelay(record, pulse.relayId, false, pulse.name, { quiet: true });
      if (pulses.get(externalId) === pulse) pulses.delete(externalId);
      issues.ok(key, `Pulse: ${pulse.name} finally off`);
      logger.info(`Pulse: ${pulse.name} off`);
    } catch {
      if (pulses.get(externalId) !== pulse || stopped) return;
      if (!records.has(pulse.slot) && pulse.attempt >= 3) {
        // The board left the configuration and its old address stays silent.
        pulses.delete(externalId);
        logger.error(`Pulse: ${pulse.name} could not be switched off (board removed)`);
        return;
      }
      issues.fail(key, `Pulse: ${pulse.name} not switched off yet, trying again`);
      const delay = Math.min(timings.pulseRetryMs * 2 ** pulse.attempt, timings.pulseRetryMaxMs);
      pulse.attempt += 1;
      schedulePulseEnd(externalId, pulse, delay);
    }
  }

  /**
   * Send a command to a relay. Throws an ActionFailure.
   * @returns {Promise<object>} the success message
   */
  async function command(externalId, commandKey, origin, duration) {
    if (stopped) throw new ActionFailure(MESSAGES.stopping);
    if (!Object.values(COMMANDS).includes(commandKey)) {
      throw new ActionFailure(MESSAGES.unknownCommand);
    }
    const seconds = commandKey === COMMANDS.PULSE ? pulseSeconds(duration) : null;
    if (commandKey === COMMANDS.PULSE && seconds === null) {
      throw new ActionFailure(MESSAGES.invalidDuration);
    }
    const found = lookupRelay(externalId);
    if (found.failure) throw new ActionFailure(found.failure);
    const { record, relay } = found;
    const name = displayName(KINDS.relay, record.board.slot, relay.id).slice(0, 60);
    const on = commandKey !== COMMANDS.OFF;
    logger.info(`${origin}: ${commandKey}${seconds ? ` ${seconds} s` : ''} ${name}`);
    // Taken out now, so that its end does not fire during the command; put
    // back if the command fails (see below).
    const previous = pulses.get(externalId);
    cancelPulse(externalId);
    const job = (async () => {
      let unconfirmed = null;
      try {
        await switchRelay(record, relay.id, on, name);
      } catch (err) {
        // A pulse under way must still end when the command did not reach the
        // board, or when that command was an "off" that may not have applied.
        if (previous && !stopped && !pulses.has(externalId) && (!err.sent || !on)) {
          previous.attempt = 0;
          pulses.set(externalId, previous);
          // An "off" is retried soon; otherwise the pulse ends when it was due.
          const delay = on ? Math.max(previous.dueAt - now(), 0) : timings.pulseRetryMs;
          schedulePulseEnd(externalId, previous, delay);
        }
        // Taken by the board but not confirmed, or no answer at all: the
        // end of the pulse is still due, the relay may be on.
        if (commandKey !== COMMANDS.PULSE || !err.sent) throw err;
        unconfirmed = err;
      }
      if (commandKey === COMMANDS.PULSE) {
        const pulse = { slot: record.board.slot, record, relayId: relay.id, name, attempt: 0 };
        pulse.handle = null;
        pulses.set(externalId, pulse);
        schedulePulseEnd(externalId, pulse, seconds * 1000);
      }
      if (unconfirmed) throw unconfirmed;
    })();
    inflight.add(job);
    try {
      await job;
    } finally {
      inflight.delete(job);
    }
    return MESSAGES.done(name, commandKey, seconds);
  }

  // --- Handlers ---------------------------------------------------------------------

  const handlers = {
    async scanRequest() {
      await cycle({ forceDevices: true });
    },

    /** The core's onPoll: a fallback, skipped while the timer is on time. */
    async poll() {
      if (now() - lastCycleAt >= config.pollIntervalMs * 0.5) await cycle();
    },

    async setValue(device, feature, value) {
      if (!feature?.external_id?.endsWith(`:${FEATURES.state}`)) {
        throw new Error(pick(MESSAGES.unknownRelay, config.language));
      }
      const wanted = Number(value);
      if (wanted !== 0 && wanted !== 1) {
        throw new Error(pick(MESSAGES.unknownCommand, config.language));
      }
      try {
        await command(device.external_id, wanted === 1 ? COMMANDS.ON : COMMANDS.OFF, 'Switch');
      } catch (err) {
        // The dashboard flipped its toggle already: send the real state again.
        const { record } = lookupRelay(device.external_id);
        if (record) {
          gladys.forgetPublishedStates?.(feature.external_id);
          await publishStates(record, { force: true, stale: true });
        }
        throw err instanceof ActionFailure ? new Error(pick(err.message, config.language)) : err;
      }
    },

    /** A device was just added or updated: Gladys needs all its states now. */
    async deviceChanged(device) {
      const record = recordOfDevice(device?.external_id);
      if (!record) return;
      transports.delete(device.external_id);
      await publishStates(record, { force: true });
      await publishTransports();
      nudgeWidget();
    },

    deviceDeleted(device) {
      transports.delete(device?.external_id);
      nudgeWidget();
    },

    async testConnection() {
      logger.info('Action: test the connection');
      if (config.boards.length === 0) {
        throw new ActionFailure(connectionStatus().message);
      }
      await cycle({ forceDevices: true });
      const failed =
        sortedRecords().some((record) => record.error || !record.status) ||
        config.invalidSlots.length > 0;
      const message = localize((language) => {
        const lines = sortedRecords().map((record) =>
          record.error || !record.status
            ? pick(errorOf(nameOf(record), record.error?.kind ?? 'unreachable'), language)
            : pick(
                MESSAGES.found({
                  name: nameOf(record),
                  relays: record.status.relays.length,
                  inputs: record.status.inputs.length,
                  analog: record.status.analog.length,
                }),
                language,
              ),
        );
        if (config.invalidSlots.length) lines.push(pick(MESSAGES.invalidHost, language));
        return lines.join('\n').slice(0, 1000);
      });
      if (failed) throw new ActionFailure(message);
      return message;
    },

    async pulseRelayScene(fields) {
      await command(fields?.relay, COMMANDS.PULSE, 'Scene', fields?.duration);
    },

    async widgetGet({ settings, language } = {}) {
      const lang = ['en', 'fr', 'de', 'es'].includes(language) ? language : config.language;
      const record =
        recordOfDevice(settings?.device) ??
        sortedRecords().find((entry) => entry.status) ??
        sortedRecords()[0] ??
        null;
      return buildWidgetContent({
        gladys,
        record,
        configured: config.boards.length > 0,
        created: created(),
        name: (kind, channel) => displayName(kind, record.board.slot, channel, lang),
        boardName: record ? nameOf(record) : '',
        settings,
        language: lang,
      });
    },

    async widgetAction(actionKey, params, { values } = {}) {
      if (actionKey !== CONTROL_ACTION) {
        throw new ActionFailure(MESSAGES.unknownCommand);
      }
      const slot = Number(params?.board);
      const relay = Number(values?.relay);
      const externalId =
        records.has(slot) && Number.isInteger(relay)
          ? channelIds(gladys, KINDS.relay, slot, relay).device
          : null;
      return command(
        externalId,
        values?.command,
        'Widget',
        values?.duration ?? PULSE_RANGE_S.default,
      );
    },
  };

  return {
    handlers,
    records,
    pulses,
    get config() {
      return config;
    },
    cycle,
    connectionStatus,

    /** Register every handler on the Gladys client (before connect()). */
    register() {
      gladys.onScanRequest(() => handlers.scanRequest());
      gladys.onPoll(() => handlers.poll());
      gladys.onSetValue((device, feature, value) => handlers.setValue(device, feature, value));
      gladys.onDeviceCreated((device) => handlers.deviceChanged(device));
      gladys.onDeviceUpdated((device) => handlers.deviceChanged(device));
      gladys.onDeviceDeleted((device) => handlers.deviceDeleted(device));
      gladys.onAction(ACTIONS.testConnection, () => handlers.testConnection());
      gladys.onSceneAction(SCENE_ACTIONS.pulseRelay, (fields) => handlers.pulseRelayScene(fields));
      gladys.onWidgetGet(WIDGET_KEY, (context) => handlers.widgetGet(context));
      gladys.onWidgetAction(WIDGET_KEY, (actionKey, params, context) =>
        handlers.widgetAction(actionKey, params, context),
      );
      gladys.onConfigUpdated(async (raw) => {
        logger.info('Configuration updated');
        await applyConfig(raw);
      });
      gladys.on('connected', async () => {
        try {
          // A reconnection (Gladys restarted): send everything again.
          discoveredKey = null;
          connectionKey = null;
          transports.clear();
          gladys.forgetPublishedStates?.();
          await applyConfig(await gladys.getConfig());
        } catch (err) {
          logger.error(`Initialization failed (${err.message})`);
        }
      });
    },

    async stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(pushTimer);
      timer = null;
      pushTimer = null;
      await running;
      // A command under way may still start a pulse: wait for it.
      await Promise.allSettled([...inflight]);
      // A pulse still running is ended now: its relay must not stay on.
      const pending = [...pulses.values()];
      pulses.clear();
      await Promise.all(
        pending.map(async (pulse) => {
          if (pulse.handle !== null) pulseTimer.clear(pulse.handle);
          const record = records.get(pulse.slot) ?? pulse.record;
          try {
            await record.client.setRelay(pulse.relayId, false);
            logger.info(`Pulse: ${pulse.name} off (stopping)`);
          } catch (err) {
            logger.error(`Pulse: ${pulse.name} could not be switched off (${err.message})`);
          }
        }),
      );
      for (const record of records.values()) record.client.close();
    },
  };
}
