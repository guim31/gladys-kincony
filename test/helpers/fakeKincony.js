// -----------------------------------------------------------------------------
// A fake KinCony board in TCP server mode, faithful to the KinCony text
// protocol documents (src/kincony/protocol.js):
//
// - "h" family (KC868-H2...H32): answers the wake-up (RELAY-SCAN_DEVICE-NOW,
//   RELAY-TEST-NOW), RELAY-STATE / RELAY-SET / RELAY-READ / RELAY-GET_INPUT,
//   no analog inputs (no answer to RELAY-GET_ADC), and pushes RELAY-ALARM-<n>
//   when an input is triggered.
// - "a" family (KC868-A series, KCS firmware): no answer to the H-series
//   wake-up, analog inputs (RELAY-GET_ADC, 0-4095), and RELAY-NOTIFY of
//   every output change, as KCS documents ("any digital output changed
//   state by any way").
//
// Replies carry no line ending by default (none is documented); `eol` adds
// one. `chunked` cuts every reply in two writes, as TCP may.
//
// No hardware was available: the replies follow the examples of the KinCony
// documents (test/fixtures/kincony/protocol-examples.json).
//
// Used by the tests through `connect` (a fake socket, no network), and
// served for real by dev/fake-kincony-server.js in a `gladys-test-*`
// container.
// -----------------------------------------------------------------------------

import { EventEmitter } from 'node:events';

const bytesOf = (bits) => {
  const bytes = new Array(Math.max(1, Math.ceil(bits.length / 8))).fill(0);
  bits.forEach((bit, index) => {
    if (bit) bytes[bytes.length - 1 - Math.floor(index / 8)] |= 1 << (index % 8);
  });
  return bytes;
};

/**
 * @param {object} [options]
 * @param {'h'|'a'} [options.family]
 * @param {number} [options.relays]
 * @param {number} [options.inputs]
 * @param {number[]} [options.adc] raw values 0-4095, one per analog input
 * @param {string} [options.eol]
 */
export function createFakeBoard({ family = 'a', relays = 8, inputs = 8, adc = [], eol = '' } = {}) {
  const fake = {
    family,
    relays: new Array(relays).fill(false),
    // true: triggered (its bit reads 0)
    inputs: new Array(inputs).fill(false),
    adc: [...adc],
    eol,
    chunked: false,
    down: false,
    /** Connected, but answers nothing. */
    silent: false,
    /** Answers ERROR to every RELAY-SET. */
    refuseCommands: false,
    /** Answers OK to RELAY-SET without switching (a misbehaving board). */
    ignoreCommands: false,
    commands: [],
    sockets: new Set(),

    /** The reply to one command, or null (no answer). */
    handle(command) {
      fake.commands.push(command);
      if (fake.silent) return null;
      let match;
      if (command === 'RELAY-SCAN_DEVICE-NOW') {
        return fake.family === 'h' ? `RELAY-SCAN_DEVICE-CHANNEL_${fake.relays.length},OK` : null;
      }
      if (command === 'RELAY-TEST-NOW') {
        return fake.family === 'h' ? 'RELAY-TEST-START' : null;
      }
      if ((match = /^RELAY-STATE-(\d+)$/.exec(command))) {
        return `RELAY-STATE-${match[1]},${bytesOf(fake.relays).join(',')},OK`;
      }
      if ((match = /^RELAY-GET_INPUT-(\d+)$/.exec(command))) {
        if (fake.inputs.length === 0) return `RELAY-GET_INPUT-${match[1]},ERROR`;
        const bytes = bytesOf(fake.inputs.map((active) => !active));
        // Unused bits of the last byte read 1 (not triggered).
        const unused = bytes.length * 8 - fake.inputs.length;
        if (unused > 0) bytes[0] |= (0xff << (8 - unused)) & 0xff;
        return `RELAY-GET_INPUT-${match[1]},${bytes.join(',')},OK`;
      }
      if ((match = /^RELAY-GET_ADC-(\d+),(\d+)$/.exec(command))) {
        if (fake.family === 'h') return null;
        const value = fake.adc[Number(match[2]) - 1];
        return value === undefined
          ? `RELAY-GET_ADC-${match[1]},${match[2]},ERROR`
          : `RELAY-GET_ADC-${match[1]},${match[2]},${value},OK`;
      }
      if ((match = /^RELAY-READ-(\d+),(\d+)$/.exec(command))) {
        const index = Number(match[2]) - 1;
        if (!(index in fake.relays)) return `RELAY-READ-${match[1]},${match[2]},ERROR`;
        return `RELAY-READ-${match[1]},${match[2]},${fake.relays[index] ? 1 : 0},OK`;
      }
      if ((match = /^RELAY-SET-(\d+),(\d+),([01])$/.exec(command))) {
        const index = Number(match[2]) - 1;
        if (!(index in fake.relays) || fake.refuseCommands) {
          return `RELAY-SET-${match[1]},${match[2]},${match[3]},ERROR`;
        }
        const on = match[3] === '1';
        const changed = fake.relays[index] !== on;
        if (!fake.ignoreCommands) fake.relays[index] = on;
        const reply = `RELAY-SET-${match[1]},${match[2]},${fake.relays[index] ? 1 : 0},OK`;
        if (changed && !fake.ignoreCommands && fake.family === 'a') {
          return [reply, `RELAY-NOTIFY-255,${match[2]},${on ? 1 : 0}`];
        }
        return reply;
      }
      return 'RELAY-ERROR';
    },

    /** Send a message to every connected client (a push). */
    push(message) {
      for (const socket of fake.sockets) socket.deliver(message);
    },

    /** A relay switched from elsewhere (its web page, a button). */
    switchFromElsewhere(relay, on) {
      fake.relays[relay - 1] = on;
      if (fake.family === 'a') fake.push(`RELAY-NOTIFY-255,${relay},${on ? 1 : 0}`);
    },

    /** An input triggered or released. */
    setInput(input, active) {
      fake.inputs[input - 1] = active;
      if (active && fake.family === 'h') fake.push(`RELAY-ALARM-${input}`);
    },

    /** Close every connection (the board rebooted). */
    dropConnections() {
      for (const socket of fake.sockets) socket.remoteClose();
    },
  };
  return fake;
}

/** A socket of the fake board: the events and methods of a net.Socket the client uses. */
function createFakeSocket(fake) {
  const socket = new EventEmitter();
  let open = false;
  socket.deliver = (message) => {
    if (!open) return;
    const text = `${message}${fake.eol}`;
    const parts = fake.chunked
      ? [text.slice(0, Math.ceil(text.length / 2)), text.slice(Math.ceil(text.length / 2))]
      : [text];
    for (const part of parts) {
      setImmediate(() => open && socket.emit('data', Buffer.from(part, 'latin1')));
    }
  };
  socket.write = (data) => {
    const reply = fake.handle(String(data));
    for (const message of [reply].flat()) {
      if (message !== null) socket.deliver(message);
    }
    return true;
  };
  socket.setKeepAlive = () => socket;
  socket.destroy = () => {
    if (!open) return;
    open = false;
    fake.sockets.delete(socket);
    setImmediate(() => socket.emit('close'));
  };
  socket.remoteClose = () => socket.destroy();
  setImmediate(() => {
    if (fake.down) {
      socket.emit(
        'error',
        Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }),
      );
      return;
    }
    open = true;
    fake.sockets.add(socket);
    socket.emit('connect');
  });
  return socket;
}

/** One `connect` for several fakes, by "host:port". */
export function createNetwork(fakes) {
  const network = ({ host, port }) => {
    network.connections += 1;
    const fake = fakes[`${host}:${port}`] ?? fakes[host];
    if (!fake) {
      const socket = new EventEmitter();
      socket.destroy = () => {};
      setImmediate(() =>
        socket.emit(
          'error',
          Object.assign(new Error('connect EHOSTUNREACH'), { code: 'EHOSTUNREACH' }),
        ),
      );
      return socket;
    }
    return createFakeSocket(fake);
  };
  network.connections = 0;
  return network;
}
