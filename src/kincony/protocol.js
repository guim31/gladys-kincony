// -----------------------------------------------------------------------------
// The KinCony text protocol (TCP server mode, port 4196), as documented by
// KinCony for the KC868-H series ("KC868 H2/H8/H16/H32 Communication
// Protocol") and the KC868-A series and KCS firmware ("KC868-A series board
// protocol - String command", "KCSv3 protocol - Ansi String"):
//
//   RELAY-STATE-255                -> RELAY-STATE-255,D3,D2,D1,D0,OK
//   RELAY-GET_INPUT-255            -> RELAY-GET_INPUT-255,D1,D0,OK
//   RELAY-GET_ADC-255,<n>          -> RELAY-GET_ADC-255,<n>,<0-4095>,OK
//   RELAY-SET-255,<n>,<0|1>        -> RELAY-SET-255,<n>,<0|1>,OK
//   RELAY-SCAN_DEVICE-NOW          -> RELAY-SCAN_DEVICE-CHANNEL_32,OK (H series)
//   RELAY-TEST-NOW                 -> RELAY-TEST-START (H series)
//   pushed by the board: RELAY-NOTIFY-255,<n>,<0|1> (an output changed, KCS),
//                        RELAY-ALARM-<n> (an input triggered, H series)
//
// The bytes are decimal, the most significant group first: the last byte is
// channels 1-8, its bit 0 channel 1. A relay bit is 1 when on; an input bit
// is 0 when triggered (contact closed). A failed command ends with ",ERROR".
// The "pack number" is 255 everywhere, as KinCony advises and its own
// Domoticz plugin does on the H series too.
//
// Replies are not documented as line-terminated: the stream is cut before
// each "RELAY-" / "HOST-", and a message is complete once it ends with OK,
// ERROR or START (or is a full NOTIFY, or a one-digit ALARM of the H series),
// or when another one follows.
// -----------------------------------------------------------------------------

export const PACK = 255;

/** The 0-4095 range of an analog input, for 0-5 V. */
export const ADC_MAX = 4095;
export const ADC_VOLTS = 5;

export const commands = Object.freeze({
  state: () => `RELAY-STATE-${PACK}`,
  inputs: () => `RELAY-GET_INPUT-${PACK}`,
  adc: (channel) => `RELAY-GET_ADC-${PACK},${channel}`,
  set: (relay, on) => `RELAY-SET-${PACK},${relay},${on ? 1 : 0}`,
  scan: () => 'RELAY-SCAN_DEVICE-NOW',
  test: () => 'RELAY-TEST-NOW',
});

/** The prefix a reply to a command starts with (the command name and its pack). */
export function replyPrefix(command) {
  const match = /^(RELAY-[A-Z_]+-(?:\d+|NOW))/.exec(command);
  if (!match) return command;
  // "RELAY-SCAN_DEVICE-NOW" is answered "RELAY-SCAN_DEVICE-CHANNEL_..",
  // "RELAY-TEST-NOW" is answered "RELAY-TEST-START".
  return match[1].endsWith('-NOW') ? match[1].slice(0, -3) : match[1];
}

const COMPLETE = /(,OK|,ERROR|-START)$|^RELAY-NOTIFY-\d+,\d+,[01]$|^RELAY-ALARM-\d$/i;

/**
 * Cut a received buffer into messages.
 * @param {string} buffer what was received and not consumed yet
 * @returns {{ messages: string[], rest: string }}
 */
export function splitMessages(buffer) {
  const parts = buffer
    .replace(/\0/g, '\n')
    .split(/[\r\n]+|(?=RELAY-)|(?=HOST-)/)
    .map((part) => part.trim())
    .filter(Boolean);
  const endsWithBreak = /[\r\n\0]\s*$/.test(buffer);
  if (parts.length === 0) return { messages: [], rest: '' };
  const last = parts.at(-1);
  if (endsWithBreak || COMPLETE.test(last)) return { messages: parts, rest: '' };
  return { messages: parts.slice(0, -1), rest: last };
}

/** Whether a reply reports a failure. */
export const isError = (message) => /,ERROR$/i.test(message) || /-ERROR$/i.test(message);

/** The decimal bytes of a group reply ("RELAY-STATE-255,0,5,128,OK"), or null. */
export function parseBytes(message, prefix) {
  if (!message.startsWith(`${prefix},`) || !/,OK$/i.test(message)) return null;
  const fields = message.slice(prefix.length + 1, -3).split(',');
  if (fields.length === 0) return null;
  const bytes = [];
  for (const field of fields) {
    const text = field.trim();
    if (!/^\d{1,3}$/.test(text) || Number(text) > 255) return null;
    bytes.push(Number(text));
  }
  return bytes;
}

/**
 * The bits of channels 1..count, from bytes listed most significant first.
 * @returns {boolean[]|null} null when the reply carries too few channels
 */
export function bitsOf(bytes, count) {
  if (bytes.length * 8 < count) return null;
  const bits = [];
  for (let channel = 1; channel <= count; channel += 1) {
    const byte = bytes[bytes.length - 1 - Math.floor((channel - 1) / 8)];
    bits.push(((byte >> ((channel - 1) % 8)) & 1) === 1);
  }
  return bits;
}

/** The raw value of "RELAY-GET_ADC-255,<n>,<value>,OK", or null. */
export function parseAdc(message, channel) {
  const match = new RegExp(`^RELAY-GET_ADC-${PACK},${channel},(\\d{1,5}),OK$`, 'i').exec(message);
  if (!match) return null;
  const value = Number(match[1]);
  return value <= ADC_MAX ? value : null;
}

/** The state echoed by "RELAY-SET-255,<n>,<0|1>,OK", or null. */
export function parseSet(message, relay) {
  const match = new RegExp(`^RELAY-SET-${PACK},${relay},([01]),OK$`, 'i').exec(message);
  return match ? match[1] === '1' : null;
}

/** The channel count of "RELAY-SCAN_DEVICE-CHANNEL_32,OK", or null. */
export function parseScan(message) {
  const match = /^RELAY-SCAN_DEVICE-CHANNEL_(\d+),OK$/i.exec(message);
  return match ? Number(match[1]) : null;
}

/**
 * A message the board sends on its own: `{ kind: 'relay', relay, on }`
 * (RELAY-NOTIFY) or `{ kind: 'input', input }` (RELAY-ALARM); null otherwise.
 */
export function parsePush(message) {
  const notify = /^RELAY-NOTIFY-\d+,(\d+),([01])$/i.exec(message);
  if (notify) return { kind: 'relay', relay: Number(notify[1]), on: notify[2] === '1' };
  const alarm = /^RELAY-ALARM-(\d+)(?:,OK)?$/i.exec(message);
  if (alarm) return { kind: 'input', input: Number(alarm[1]) };
  return null;
}

/** Volts of a raw analog value, two decimals. */
export const volts = (raw) => Math.round((raw / ADC_MAX) * ADC_VOLTS * 100) / 100;
