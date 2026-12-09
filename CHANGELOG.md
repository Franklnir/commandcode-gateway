# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [1.0.0] — 2026-12-09

### Added
- Install as a global npm package: `npm i -g cmd-gateway` → `cmdgw` / `cgw` on Linux, macOS and Windows.
- WhatsApp self-chat mode (scan QR, message yourself) and bot mode with owner approval.
- Telegram bot mode with long polling.
- Live progress message that is edited during a run instead of spamming the chat.
- Outgoing media: `/send <path> [caption]` for images, video, audio and documents.
- Per-chat state (model, effort, plan, yolo, trust, `--config` overrides) persisted to disk.
- WhatsApp group support (`whatsapp.groups`), mention-only by default.
- `/models`, `/config <key>=<value>`, `/trust on|off`, `/plan <task>`.
- Windows autostart through Task Scheduler (`cmdgw install`), no admin and no pm2.
- Per-workdir session files so chat context never leaks between projects.
- English and Indonesian bot replies (`config.language`).
- Test suite across Linux and Windows in CI.

### Fixed
- Spawning `cmd`/`cmdc` failed on Windows because npm installs `.cmd` wrappers; now uses `cross-spawn`.
- `/yolo on` had no effect — the runner only read the global config.
- `/stop` deleted the conversation context; it now only cancels the running process.
- POSIX shim used top-level `await`, which is a syntax error on Node 20.

[1.0.0]: https://github.com/Franklnir/commandcode-gateway/releases/tag/v1.0.0
