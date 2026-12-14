// -----------------------------------------------------------------------------
// TCP client of a KinCony board in "TCP server" mode (protocol.js).
//
// One connection per board, kept open: the board pushes on it what changes
// by itself (RELAY-NOTIFY, RELAY-ALARM), and its small network stack does
// not like a new connection every few seconds. Requests go one at a time:
// each waits for the reply that starts like its command (another message
// meanwhile is a push, or a late reply, and is passed to `onPush` or
// dropped). No reply in time: the connection is closed and opened again on
// the next request, a half-open socket would otherwise stay silent forever.
//
// On every new connection the H-series wake-up is sent first
// (RELAY-SCAN_DEVICE-NOW, then RELAY-TEST-NOW, as its protocol requires
// after power-on); a board that does not know it (A series, KCS) just does
// not answer, and the client goes on after a short wait.
// -----------------------------------------------------------------------------

import net from 'node:net';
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
} from './protocol.js';

export const ERROR_KINDS = Object.freeze({
  UNREACHABLE: 'unreachable',
  NO_ANSWER: 'no_answer',
  REFUSED: 'refused',
  CHANNELS: 'channels',
});

export class KinconyError extends Error {
  /**
   * @param {string} message
   * @param {{ kind: string }} details
   */
  constructor(message, { kind }) {
    super(message);
    this.name = 'KinconyError';
    this.kind = kind;
  }
}

const MAX_BUFFER = 4096;

/**
 * Open a TCP connection: a net.Socket, or a stream with the same events in
 * the tests (the fake board answers without any real socket).
 * @param {{ host: string, port: number }} target
 */
export const tcpConnect = ({ host, port }) => net.connect({ host, port });

/**
 * @param {object} options
 * @param {string} options.host
 * @param {number} options.port
 * @param {typeof tcpConnect} [options.connect]
 * @param {number} [options.timeoutMs] reply timeout
 * @param {number} [options.connectTimeoutMs] connection timeout (short: the core waits 5 s for a command)
 * @param {number} [options.wakeTimeoutMs] wait for the H-series wake-up reply
 * @param {(push: object) => void} [options.onPush] RELAY-NOTIFY / RELAY-ALARM
 * @param {(line: string) => void} [options.debug]
 */
export function createClient({
  host,
  port,
  connect = tcpConnect,
  timeoutMs = 3000,
  connectTimeoutMs = 2000,
  wakeTimeoutMs = 1000,
  onPush = () => {},
  debug = () => {},
}) {
  let socket = null;
  let opening = null;
  let buffer = '';
  /** The request waiting for its reply: `{ prefix, resolve, reject, timer }`. */
  let waiting = null;
  let queue = Promise.resolve();
  let closed = false;

  function dropSocket(reason) {
    if (socket) {
      socket.removeAllListeners('data');
      socket.destroy();
    }
    socket = null;
    opening = null;
    buffer = '';
    if (waiting) {
      clearTimeout(waiting.timer);
      waiting.reject(new KinconyError(reason, { kind: ERROR_KINDS.UNREACHABLE }));
      waiting = null;
    }
  }

  function receive(chunk) {
    buffer += chunk.toString('latin1');
    if (buffer.length > MAX_BUFFER) buffer = buffer.slice(-MAX_BUFFER);
    const { messages, rest } = splitMessages(buffer);
    buffer = rest;
    for (const message of messages) {
      // Some documents write the H series' replies "HOST-..." (HOST-TEST-START).
      const asRelay = message.replace(/^HOST-/i, 'RELAY-');
      if (waiting && asRelay.startsWith(waiting.prefix)) {
        const { resolve, timer } = waiting;
        clearTimeout(timer);
        waiting = null;
        resolve(message);
        continue;
      }
      const push = parsePush(message);
      if (push) {
        onPush(push);
      } else {
        debug(`Unexpected message dropped: ${message.slice(0, 80)}`);
      }
    }
  }

  /** Send one command, wait for its reply. */
  function exchange(command, { timeout = timeoutMs, keepOnTimeout = false } = {}) {
    return new Promise((resolve, reject) => {
      if (!socket) {
        reject(new KinconyError('connection closed', { kind: ERROR_KINDS.UNREACHABLE }));
        return;
      }
      const timer = setTimeout(() => {
        waiting = null;
        if (!keepOnTimeout) dropSocket('no answer');
        reject(
          new KinconyError(`no answer to ${command} within ${timeout} ms`, {
            kind: ERROR_KINDS.NO_ANSWER,
          }),
        );
      }, timeout);
      waiting = { prefix: replyPrefix(command), resolve, reject, timer };
      socket.write(command);
    });
  }

  async function wake() {
    try {
      const reply = await exchange(commands.scan(), {
        timeout: wakeTimeoutMs,
        keepOnTimeout: true,
      });
      const channels = parseScan(reply);
      if (channels !== null) {
        debug(`H-series board, ${channels} channels`);
        await exchange(commands.test(), { timeout: wakeTimeoutMs, keepOnTimeout: true });
      }
    } catch (err) {
      if (err.kind !== ERROR_KINDS.NO_ANSWER) throw err;
      debug('No answer to the H-series wake-up (A series or KCS firmware)');
    }
  }

  function open() {
    if (socket) return Promise.resolve();
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const candidate = connect({ host, port });
      const fail = (err) => {
        clearTimeout(timer);
        candidate.destroy?.();
        if (socket === candidate) dropSocket(err.message);
        opening = null;
        reject(
          err instanceof KinconyError
            ? err
            : new KinconyError(err.code || err.message, { kind: ERROR_KINDS.UNREACHABLE }),
        );
      };
      const timer = setTimeout(
        () =>
          fail(
            new KinconyError(`no connection within ${connectTimeoutMs} ms`, {
              kind: ERROR_KINDS.UNREACHABLE,
            }),
          ),
        connectTimeoutMs,
      );
      candidate.once('error', fail);
      candidate.once('connect', () => {
        clearTimeout(timer);
        candidate.removeListener('error', fail);
        if (closed) {
          candidate.destroy?.();
          reject(new KinconyError('client closed', { kind: ERROR_KINDS.UNREACHABLE }));
          return;
        }
        socket = candidate;
        buffer = '';
        candidate.setKeepAlive?.(true, 30000);
        candidate.on('data', receive);
        candidate.on('error', (err) => {
          if (socket === candidate) dropSocket(err.code || err.message);
        });
        candidate.on('close', () => {
          if (socket === candidate) dropSocket('connection closed');
        });
        wake().then(
          () => {
            opening = null;
            resolve();
          },
          (err) => {
            opening = null;
            reject(err);
          },
        );
      });
    });
    return opening;
  }

  /** Run one request after the previous ones. */
  function serialized(task) {
    const run = queue.then(async () => {
      if (closed) throw new KinconyError('client closed', { kind: ERROR_KINDS.UNREACHABLE });
      await open();
      return task();
    });
    queue = run.catch(() => {});
    return run;
  }

  async function ask(command) {
    const reply = await exchange(command);
    if (isError(reply)) {
      throw new KinconyError(`${command}: the board answered ERROR`, {
        kind: ERROR_KINDS.REFUSED,
      });
    }
    return reply;
  }

  async function readGroup(command, count, what) {
    const prefix = replyPrefix(command);
    const reply = await ask(command);
    const bytes = parseBytes(reply, prefix);
    const bits = bytes && bitsOf(bytes, count);
    if (!bits) {
      throw new KinconyError(
        `${what}: ${count} configured, the board reports ${bytes ? bytes.length * 8 : 'none'}`,
        { kind: ERROR_KINDS.CHANNELS },
      );
    }
    return bits;
  }

  return {
    /**
     * Read the whole board.
     * @param {{ relays: number, inputs: number, analog: number }} counts
     * @returns {Promise<{ relays: object[], inputs: object[], analog: object[] }>}
     */
    read: (counts) =>
      serialized(async () => {
        const relayBits = await readGroup(commands.state(), counts.relays, 'relays');
        const inputBits =
          counts.inputs > 0 ? await readGroup(commands.inputs(), counts.inputs, 'inputs') : [];
        const analog = [];
        for (let channel = 1; channel <= counts.analog; channel += 1) {
          const raw = parseAdc(await ask(commands.adc(channel)), channel);
          if (raw === null) {
            throw new KinconyError(`analog input ${channel}: unexpected reply`, {
              kind: ERROR_KINDS.CHANNELS,
            });
          }
          analog.push({ id: channel, raw });
        }
        return {
          relays: relayBits.map((on, index) => ({ id: index + 1, on })),
          // Bit 0 means triggered: an input is active when its bit is clear.
          inputs: inputBits.map((bit, index) => ({ id: index + 1, active: !bit })),
          analog,
        };
      }),

    /**
     * Switch a relay; resolves with the state the board echoes.
     * @param {number} relay 1 to 128
     * @param {boolean} on
     */
    setRelay: (relay, on) => {
      if (!Number.isInteger(relay) || relay < 1 || relay > 128) {
        return Promise.reject(new RangeError(`relay ${relay} out of range`));
      }
      return serialized(async () => {
        const reply = await ask(commands.set(relay, on));
        const echoed = parseSet(reply, relay);
        if (echoed === null) {
          throw new KinconyError(`relay ${relay}: unexpected reply`, {
            kind: ERROR_KINDS.REFUSED,
          });
        }
        return echoed;
      });
    },

    /** Close the connection for good. */
    close() {
      closed = true;
      dropSocket('client closed');
    },
  };
}
