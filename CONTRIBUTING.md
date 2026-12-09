# Contributing

Thanks for taking a look. This is a small Node.js project; the rules are short.

## Setup

```bash
git clone https://github.com/Franklnir/commandcode-gateway.git
cd commandcode-gateway
npm install
npm test            # no Command Code login needed
npm run test:smoke  # calls the real `cmd` CLI, needs a login
```

## Layout

- `src/adapters/` — one file per platform. Implement `start()`, `stop()` and, when a message arrives, `bot.handle({...})` with a `reply` object.
- `src/bot.js` — queue per chat, session handling, progress, shell, `/send`.
- `src/commands.js` — chat slash commands. Add new ones to the `switch` and to `helpText()`.
- `src/runner.js` — spawns `cmd -p --output-format json` and parses NDJSON.
- `src/i18n.js` — bot reply strings. Add a key to **every** language catalog.

## Adding a platform

1. Create `src/adapters/<name>.js` exporting a class with `constructor({ config, bot, log })`, `start()`, `stop()`.
2. On each incoming message call `username`, `reply` object:
   ```js
   const reply = async (content) => { /* send text, content can be string[] */ }
   reply.typing = () => () => {}
   reply.progress = (initial) => ({ update(text) {}, finish(text) {} })
   reply.file = async (resolved, caption) => {}
   ```
3. Call `bot.handle({ provider, chatKey, userId, userName, text, reply, context })`.
4. Add config defaults in `src/config.js` and wire it in `src/index.js` (`runGateway`).
5. Add tests to `test/`; they must pass on Linux and Windows without network access.

## Guidelines

- No new dependency unless it solves a real cross-platform problem (see `cross-spawn`).
- Keep the suffix `.js` on every import — Windows and Linux both rely on it.
- Never spawn binaries with `node:child_process.spawn` when the binary may be an npm shim; use `cross-spawn`.
- Tests are plain Node scripts with `check(name, condition)`. No test framework.
- Run `npm test` before opening a pull request.

## Reporting issues

Include your OS, `node -v`, the `cmdgw status` output and the relevant log lines (`cmdgw logs`).
