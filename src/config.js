// -----------------------------------------------------------------------------
// Configuration of the integration, as filled in by the user from the
// manifest `config_schema`. DEFAULT_CONFIG mirrors the manifest defaults
// (test/manifest.test.js keeps them equal); normalizeConfig() turns whatever
// the form sends into checked values, so the rest of the code never deals
// with an empty or malformed field.
//
// Up to three KinCony boards, each in its own slot: an address (port 4196 by
// default) and how many relays, digital inputs and analog inputs it has. The
// text protocol cannot tell these numbers (a reply carries whole bytes of
// eight channels), so the user gives them; docs/ lists the common models.
// -----------------------------------------------------------------------------

export const LANGUAGE_OPTIONS = ['fr', 'en', 'de', 'es'];
export const SLOTS = [1, 2, 3];

/** The TCP server port of a KinCony board (factory setting). */
export const DEFAULT_PORT = 4196;

/** Bounds of the channel counts, as in the manifest number fields. */
export const COUNT_RANGES = Object.freeze({
  relays: { min: 1, max: 128, default: 8 },
  inputs: { min: 0, max: 128, default: 0 },
  analog: { min: 0, max: 8, default: 0 },
});

// Refresh intervals offered in the form, in seconds.
export const POLL_INTERVALS_S = [2, 5, 10, 30, 60];

// Bounds of a pulse, in seconds (scene action, widget form).
export const PULSE_RANGE_S = Object.freeze({ min: 1, max: 3600, default: 1 });

export const DEFAULT_CONFIG = {
  board_1_host: '',
  board_1_relays: 8,
  board_1_inputs: 0,
  board_1_analog: 0,
  board_2_host: '',
  board_2_relays: 8,
  board_2_inputs: 0,
  board_2_analog: 0,
  board_3_host: '',
  board_3_relays: 8,
  board_3_inputs: 0,
  board_3_analog: 0,
  poll_interval: '5',
  language: 'fr',
};

/**
 * Turn what the user typed into the address of a board.
 * "192.0.2.10", "192.0.2.10:4196", "kc868.lan", "tcp://192.0.2.10:8888/"
 * are accepted; the port is 4196 when none is given.
 * @returns {{ host: string, port: number, valid: boolean }} host '' when empty or invalid
 */
export function parseHost(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') {
    return { host: '', port: DEFAULT_PORT, valid: true };
  }
  if (/\s/.test(text)) {
    return { host: '', port: DEFAULT_PORT, valid: false };
  }
  // Parsed as a URL to understand IPv6 brackets and ports alike.
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `tcp://${text}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return { host: '', port: DEFAULT_PORT, valid: false };
  }
  if (url.protocol !== 'tcp:' || url.hostname === '' || url.username || url.password) {
    return { host: '', port: DEFAULT_PORT, valid: false };
  }
  const port = url.port === '' ? DEFAULT_PORT : Number(url.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { host: '', port: DEFAULT_PORT, valid: false };
  }
  return { host: url.hostname.replace(/^\[|\]$/g, ''), port, valid: true };
}

/** A whole number within its range; the default when empty or not a number. */
export function parseCount(raw, range) {
  const value = typeof raw === 'string' ? Number(raw.trim() || NaN) : Number(raw);
  if (raw === null || raw === undefined || !Number.isFinite(value)) return range.default;
  return Math.min(range.max, Math.max(range.min, Math.trunc(value)));
}

/**
 * @param {Record<string, unknown>} [raw] the config from the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const boards = [];
  const invalidSlots = [];
  for (const slot of SLOTS) {
    const { host, port, valid } = parseHost(source[`board_${slot}_host`]);
    if (!valid) {
      invalidSlots.push(slot);
      continue;
    }
    if (!host) {
      continue;
    }
    boards.push({
      slot,
      host,
      port,
      relays: parseCount(source[`board_${slot}_relays`], COUNT_RANGES.relays),
      inputs: parseCount(source[`board_${slot}_inputs`], COUNT_RANGES.inputs),
      analog: parseCount(source[`board_${slot}_analog`], COUNT_RANGES.analog),
    });
  }
  const interval = Number(source.poll_interval ?? DEFAULT_CONFIG.poll_interval);
  return {
    boards,
    invalidSlots,
    pollIntervalMs:
      (POLL_INTERVALS_S.includes(interval) ? interval : Number(DEFAULT_CONFIG.poll_interval)) *
      1000,
    language: LANGUAGE_OPTIONS.includes(source.language)
      ? source.language
      : DEFAULT_CONFIG.language,
  };
}
