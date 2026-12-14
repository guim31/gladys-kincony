# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-14

### Added

- KinCony KC868 relay boards (H series, A series with the KinCony firmware,
  KCS firmware) over the local network, through their TCP text protocol: one
  switch per relay, echoed by the board, up to three boards.
- The digital inputs (triggered or not) and the analog inputs (voltage, 0 to
  5 V) of each board.
- What the board reports by itself applied at once: a relay switched
  elsewhere, an input alarm.
- "Pulse a KinCony relay" scene action: a relay on for 1 to 3600 seconds, then
  off again; a pulse still running when the integration stops is ended.
- "KinCony board" dashboard widget: relays, inputs, voltages, and a button to
  switch or pulse a relay.
- Scene triggers when a board stops answering and answers again.
- Texts and documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-kincony/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-kincony/releases/tag/v1.0.0
