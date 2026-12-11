# KinCony for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for the
[KinCony](https://www.kincony.com) KC868 relay boards (KC868-H series, KC868-A
series with the KinCony firmware, KCS firmware), over the TCP text protocol
built into the boards (TCP server mode, port 4196: `RELAY-STATE`,
`RELAY-SET`, `RELAY-GET_INPUT`, `RELAY-GET_ADC`).

> **Developed without the hardware: feedback welcome.** Written from the
> KinCony protocol documents, and tested against a fake board that follows
> them.

## What it does

- One device per relay, with its switch; the board echoes every command.
- One device per digital input (triggered or not) and per analog input
  (voltage, 0 to 5 V).
- What the board reports by itself is applied at once: a relay switched
  elsewhere (KCS `RELAY-NOTIFY`), an input alarm (H series `RELAY-ALARM`).
- A **pulse** scene action: a relay on for 1 to 3600 seconds, then off again
  (gate, door strike, bell).
- A dashboard widget (relays, inputs, voltages, a button opening a form to
  switch or pulse a relay), and scene triggers when a board stops answering and
  answers again.
- Local only: no cloud, no account.

## Requirements

- Gladys Assistant 5.2 or later.
- A KinCony KC868 board in TCP server mode, at a fixed IP address. Boards
  flashed with ESPHome or Tasmota are not concerned (use the ESPHome or MQTT
  integrations).

## Installation

In Gladys, open **Integrations → Install from GitHub** and enter
`https://github.com/guim31/gladys-kincony`. Then fill in the address and the
number of relays, digital and analog inputs of each board (up to three) in the
configuration. The user documentation is in [`docs/`](docs/en.md) (English,
French, German, Spanish).

## Limits

- Developed without the hardware: the behaviour of real boards may differ in
  details (say so on the Gladys forum).
- Up to three boards, TCP text protocol only (not HTTP, MQTT, Modbus, nor the
  RS485, IR, RF and DAC functions). Analog inputs on the A series and KCS only.
- The protocol cannot tell the number of channels nor a serial number: the
  user gives the numbers, and the configuration slot (1 to 3) names the
  devices of a board in Gladys.
- The end of a pulse is sent by the integration.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
node dev/fake-kincony-server.js   # a fake board over TCP, for tests in Docker
```

See [`CLAUDE.md`](CLAUDE.md) for the architecture and the project rules.

## Credits

- The protocol is documented by KinCony ("KC868 Series Device H8/H16/H32
  Communication Protocol", "KC868-A series board protocol - String command",
  "KinCony KCSv3 protocol - Ansi String"); their examples are the test
  fixtures.
- The community integrations that use it were read for its behaviour, no code
  copied: the [KinCony Domoticz plugin](https://github.com/hzkincony/KC868-Relay-Module-Domoticz-Plugin)
  and the Home Assistant custom component
  [`hass-components-sha`](https://github.com/shamruk/hass-components-sha).
- Built on [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js)
  and the official JavaScript template.
- The cover uses the KinCony logo, from [kincony.com](https://www.kincony.com);
  it belongs to KinCony (Hangzhou KinCony Electronics Co., Ltd).

Not affiliated with, endorsed by or sponsored by KinCony. "KinCony" is a
trademark of its owner.

## License

[Apache-2.0](LICENSE)
