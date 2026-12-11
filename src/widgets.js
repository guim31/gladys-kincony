// -----------------------------------------------------------------------------
// The "KinCony board" dashboard widget: one board (chosen in its settings
// through any of its devices, the first board otherwise), its relays on or
// off, its digital inputs, the voltage of its analog inputs, and a button
// that opens a form to switch a relay on, off, or on for a few seconds
// (Gladys 5.2+).
//
// A widget never costs a request to the board: the content is built from the
// last cycle. Budget of the core: 8 components, one status list; this
// content uses at most 4 tiles, 1 status list and 1 button. The analog tiles, the inputs and the
// button can be hidden (widget settings).
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { FEATURES, KINDS, channelIds } from './devices.js';
import { PULSE_RANGE_S } from './config.js';
import { volts } from './kincony/protocol.js';
import {
  COMMAND_TEXT,
  STATE_TEXT,
  WIDGET_MESSAGES,
  WIDGET_TEXT,
  formatNumber,
  localize,
  pick,
} from './i18n.js';

export const WIDGET_KEY = 'board';
export const CONTROL_ACTION = 'control';
export const WIDGET_TTL_SECONDS = 30;
export const WIDGET_SETTINGS_DEFAULTS = {
  show_analog: true,
  show_inputs: true,
  show_control: true,
};
const MAX_ROWS = 10;
const MAX_TILES = 4;

const setting = (settings, key) =>
  typeof settings?.[key] === 'boolean' ? settings[key] : WIDGET_SETTINGS_DEFAULTS[key];

const message = (text, language) => ({
  ttl_seconds: WIDGET_TTL_SECONDS,
  components: [{ type: 'text', variant: 'body', text: pick(text, language) }],
});

/**
 * @param {object} input
 * @param {object} input.gladys
 * @param {object|null} input.record the board shown (src/app.js)
 * @param {boolean} input.configured
 * @param {{ features: Set<string> }} input.created
 * @param {(kind: string, channel: number) => string} input.name name in Gladys, else the proposed one
 * @param {string} input.boardName
 * @param {object} [input.settings]
 * @param {string} input.language
 */
export function buildWidgetContent({
  gladys,
  record,
  configured,
  created,
  name,
  boardName,
  settings,
  language,
}) {
  if (!configured || !record) {
    return message(WIDGET_MESSAGES.notConfigured, language);
  }
  if (!record.status) {
    return message(WIDGET_MESSAGES.noData, language);
  }
  const { status, board } = record;
  const live = !record.error;
  const components = [];

  if (setting(settings, 'show_analog') && live) {
    for (const channel of status.analog.slice(0, MAX_TILES)) {
      const featureId = channelIds(gladys, KINDS.analog, board.slot, channel.id).feature(
        FEATURES.voltage,
      );
      const label = name(KINDS.analog, channel.id).slice(0, 24);
      components.push(
        created.features.has(featureId)
          ? { type: 'value', label, icon: 'activity', device_feature: featureId }
          : {
              type: 'value',
              label,
              icon: 'activity',
              value: formatNumber(volts(channel.raw), 2, language),
              unit: 'V',
            },
      );
    }
  }

  // One status list (the core keeps one per widget): the relays, then the
  // inputs, ten rows at most, the inputs taking half of them when both are
  // many.
  const items = [];
  if (record.error) {
    items.push({
      label: boardName.slice(0, 40),
      value: pick(WIDGET_TEXT.unreachable, language),
      icon: 'alert-triangle',
      color: WIDGET_COLORS.DANGER,
    });
  }
  const inputs = setting(settings, 'show_inputs') && live ? status.inputs : [];
  const free = MAX_ROWS - items.length;
  const inputRows = Math.min(inputs.length, Math.max(free - status.relays.length, free / 2));
  for (const relay of status.relays.slice(0, free - inputRows)) {
    items.push({
      label: name(KINDS.relay, relay.id).slice(0, 40),
      value: pick(relay.on ? STATE_TEXT.on : STATE_TEXT.off, language),
      icon: 'power',
      color: live && relay.on ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    });
  }
  for (const input of inputs.slice(0, inputRows)) {
    items.push({
      label: name(KINDS.input, input.id).slice(0, 40),
      value: pick(input.active ? STATE_TEXT.active : STATE_TEXT.idle, language),
      icon: 'arrow-right',
      color: input.active ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
    });
  }
  components.push({ type: 'status', items });

  if (setting(settings, 'show_control') && live && status.relays.length > 0) {
    components.push({
      type: 'button',
      label: pick(WIDGET_TEXT.control, language),
      icon: 'power',
      action: {
        key: CONTROL_ACTION,
        params: { board: board.slot },
        fields: [
          {
            key: 'relay',
            type: 'select',
            required: true,
            label: WIDGET_TEXT.relay,
            default: String(status.relays[0].id),
            options: status.relays.map((relay) => ({
              value: String(relay.id),
              label: localize(() => name(KINDS.relay, relay.id).slice(0, 60)),
            })),
          },
          {
            key: 'command',
            type: 'select',
            required: true,
            label: WIDGET_TEXT.command,
            default: 'on',
            options: ['on', 'off', 'pulse'].map((command) => ({
              value: command,
              label: COMMAND_TEXT[command],
            })),
          },
          {
            key: 'duration',
            type: 'number',
            required: false,
            label: WIDGET_TEXT.duration,
            min: PULSE_RANGE_S.min,
            max: PULSE_RANGE_S.max,
            default: PULSE_RANGE_S.default,
          },
        ],
      },
    });
  }
  return { ttl_seconds: WIDGET_TTL_SECONDS, components };
}
