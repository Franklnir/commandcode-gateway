# cmdgw

**Chat with [Command Code](https://commandcode.ai) from WhatsApp or Telegram.**

Send a message, get a real coding agent run: tools, file edits, shell commands, long context — all inside the chat app you already have open.

[![test](https://github.com/Franklnir/commandcode-gateway/actions/workflows/test.yml/badge.svg)](https://github.com/Franklnir/commandcode-gateway/actions/workflows/test.yml)
[![npm](https://img.shields.io/npm/v/cmd-gateway.svg)](https://www.npmjs.com/package/cmd-gateway)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **Name note:** the repository is `commandcode-gateway`, the npm package is **`cmd-gateway`** — the `commandcode-gateway` name on npm belonged to another project. Install the package, use the `cmdgw` command.

---

## Install

One command. Linux, macOS and Windows are all supported.

```bash
npm i -g command-code   # the agent itself, once
cmd login               # Windows: cmdc login | or export COMMAND_CODE_API_KEY

npm i -g cmd-gateway    # the gateway
cmdgw                   # scan the QR code, start chatting
```

| OS | Command | Service backend |
| --- | --- | --- |
| Linux / macOS | `cmdgw`, `cgw` | systemd user unit |
| Windows | `cmdgw`, `cgw` | Task Scheduler (`schtasks`) |

Requires **Node.js 20.11+**. No config file, no phone-number allowlist, no pairing code in the default mode.

### Prefer to run from source?

```bash
git clone https://github.com/Franklnir/commandcode-gateway.git
cd commandcode-gateway
npm install
node src/index.js            # Linux: ./start.sh | Windows: start.bat
node src/index.js install-shim   # optional: puts cmdgw/cgw on PATH
```

---

## First run

Scan the QR code. That is the whole setup.

```
1. cmdgw
      │
      ├─► QR appears in the terminal
      │   WhatsApp → Linked devices → Link a device
      │
      ├─► WhatsApp: connected as 628xxxx
      │
      └─► Ready. No pairing code needed.

2. Open the chat "Message yourself" and send anything
      │
      └─► The agent replies
```

**Why no pairing code?** In self-chat mode the only sender accepted is the number that just scanned the QR code — you. Scanning the QR already proves device ownership, so asking for a code would add a step without adding security.

Using a separate bot number (`mode: "bot"`) keeps pairing: a stranger sends `/access`, you run `/approve <code>`.

For Telegram, one line is enough:

```bash
TELEGRAM_BOT_TOKEN="123:ABC..." cmdgw
```

Get the token from [@BotFather](https://t.me/BotFather).

---

## What it can and cannot do

| Capability | Status | Notes |
| --- | --- | --- |
| Chat with the agent, context continues per chat | Yes | Headless `cmd -p --output-format json`, `--resume` per chat |
| Live progress while tools run | Yes | A single status message is edited, never spammed |
| Receive images, video, audio, documents | Yes | Saved to `wa-media/`, the path is passed to the agent |
| Send files back to the chat | Yes | `/send <path> [caption]` |
| Model, effort, plan, yolo per chat | Yes | Persisted to disk, survives restarts |
| WhatsApp groups | Optional | `whatsapp.groups: true`, mention-only by default |
| Telegram | Yes | Long polling, typing indicator, media |
| Interactive TUI inside the chat | No | Slash commands only exist in the real TUI; see below |
| Multiple WhatsApp numbers per gateway | No | One linked device per process |
| Voice-note transcription | No | The agent can transcribe if you give it a tool |

### Why some slash commands are missing

Command Code's own slash commands (`/compact`, `/share`, `/tree`, `/theme`, …) live **inside the TUI only**. In headless mode (`cmd -p`) the string `/session-file` is treated as a normal prompt — verified. Everything listed below maps to real CLI flags and subcommands, so nothing "looks available but silently does nothing".

---

## Commands in chat

**Everyone**

| Command | What it does |
| --- | --- |
| plain message | Runs the agent, context continues per chat |
| `!<command>` | Runs a shell command in the workdir (truncated output) |
| `/help` | Command list |
| `/new` | Reset this chat's context |
| `/status` | Model, effort, plan, yolo, workdir, session |
| `/context` | Chats with saved sessions |
| `/stop` | Cancel the running job (context is kept) |

**Model & mode**

| Command | What it does |
| --- | --- |
| `/model` | Show the active model |
| `/model <id>` | Switch the model for this chat |
| `/model reset` | Back to the config default |
| `/models` | `cmd --list-models` |
| `/effort low\|medium\|high\|max` | Reasoning effort |
| `/plan` / `/plan off` | Plan mode for the next message |
| `/plan <task>` | Plan this task right now |
| `/yolo on\|off` | Allow file writes and shell (owner) |
| `/trust on\|off` | Pass `--trust` for this chat |
| `/config` | `cmd config list` |
| `/config <key>=<value>` | Per-chat setting (repeatable) |
| `/config reset` | Clear per-chat settings |

**Info & integration**

| Command | What it does |
| --- | --- |
| `/cmd <args>` | Run any CLI `cmd` command (owner) |
| `/mcp` `/skills` `/mods` `/taste` | Lists |
| `/whoami` `/usage` | Account, version, system |
| `/send <path> [caption]` | Send a file from the workdir |

**Bot mode (separate number):** `/access`, `/approve <code>`, `/pending`, `/revoke <id>`, `/users`, `/pair`.

---

## Two WhatsApp modes

| Mode | How you chat | Good for |
| --- | --- | --- |
| `self-chat` *(default)* | Message **your own number** ("Message yourself") | One number, no second phone |
| `bot` | Other people message the linked number | A dedicated bot number |

```json
{ "whatsapp": { "mode": "bot" } }
```

In `self-chat` mode, DMs from others and groups are ignored entirely, so the bot can never reply to a stranger. The bot's own replies are recognised by message id, so it never loops.

### Groups

```json
{ "whatsapp": { "groups": true, "mentionOnly": true } }
```

With `mentionOnly: true` the bot answers only when mentioned (`@number`) or when the message starts with `/` or `!`. Unknown senders are ignored silently to avoid spam.

---

## Configuration

Everything has a sensible default. `~/.cmd-gateway/config.json` (or `./config.json` when developing) only overrides what you want:

```json
{
  "workdir": "/home/me/project",
  "model": "deepseek/deepseek-v4-pro",
  "effort": "high",
  "yolo": false,
  "language": "en",
  "maxTurns": 60,
  "timeoutMs": 900000,
  "replyChunkSize": 3500,
  "telegram": { "enabled": false, "token": "" },
  "whatsapp": {
    "enabled": true,
    "mode": "self-chat",
    "groups": false,
    "mentionOnly": true,
    "mediaDir": null
  }
}
```

Defaults worth knowing:

1. **WhatsApp is on automatically** — no token, just a QR code.
2. **Telegram turns on** when `TELEGRAM_BOT_TOKEN` is set.
3. **Self-chat needs no pairing** — scanning the QR is enough.
4. **Workdir** = the folder you started `cmdgw` from (a global install stores state in `~/.cmd-gateway`).
5. **Read-only by default** (`yolo: false`).

Sessions are stored per workdir (`data/sessions/<hash>.json`), so chat context never leaks between projects.

---

## CLI

```
cmdgw                     start in the foreground (scan QR here)
cmdgw run                 same
cmdgw install             install autostart
cmdgw start | stop | restart | status | logs -f | uninstall
cmdgw approve <code>      approve a user
cmdgw pending | users | revoke <platform:id>
cmdgw setup               save the Telegram token
cmdgw install-shim        put cmdgw/cgw on PATH (source installs)
cmdgw --version

  --config <file>   use another config
  --workdir <dir>   agent workdir
  --yolo            allow file writes and shell
  --only telegram|whatsapp
```

### Install once, forget it

```bash
cmdgw                 # first run: scan the QR
cmdgw install         # register autostart
cmdgw start           # run in the background
cmdgw logs -f         # follow the log
```

**Linux:** writes `~/.config/systemd/user/cmd-gateway.service`, keeps secrets in `data/env` (mode `0600`), `Restart=always` and `RestartPreventExitStatus=78` so a bad config does not restart-loop. Run `sudo loginctl enable-linger $USER` once to survive logout.

**Windows:** writes `data/run.cmd` and a `ONLOGON` scheduled task named `cmd-gateway` via `schtasks`. No admin rights, no pm2. Logs go to `data/gateway.log`; `cmdgw logs -f` follows the file without needing `tail.exe`. Secrets are written to `data/env.cmd` (mode `0600`).

---

## How it works

```
WhatsApp / Telegram
        │  text, media
        ▼
  adapter  ──► pairing (who is allowed?) ──► bot
                                                 │
                                      queue per chat
                                                 │
                                            runner.js
                                        cmd -p --output-format json
                                           [--resume <id>]
                                                 │
                                           NDJSON stream
                                                 │
                                    ◄── replies (chunked), progress edits
```

`chatKey` = `tg:<chatId>` or `wa:<jid>` (or `wa:<group-jid>@g.us`), mapped to a `sessionId` in `data/sessions/<workdir-hash>.json`.

`cmd` is spawned through **`cross-spawn`**, not plain `child_process.spawn`. On Windows npm installs the CLI as `cmdc.cmd` (not `.exe`), and a native spawn without a shell only searches `.exe`/`.com` — which ends in `ENOENT`. `cross-spawn` resolves PATH plus the `.cmd`/`.bat` extension on both OSes, so a single code path works everywhere.

---

## Security

1. **The owner is claimed once** with a 6-character code from the terminal. The code is hashed, expires in 1 hour, and locks for 1 hour after 5 failed attempts.
2. **New users must be approved by the owner.** `/access` is limited to one request per 10 minutes, at most 5 pending.
3. **`data/pairing.json` is mode `0600`** — only the system owner can read it.
4. **`yolo: false` by default.** The agent only reads. With `yolo: true`, anyone with access can make the agent write files and run shell commands — only enable it if you trust every approved user.
5. **Point `workdir` at a project folder**, not `$HOME`.
6. **WhatsApp tokens and sessions are full credentials.** `data/wa-auth/` equals a WhatsApp login; never share it.
7. **`/send` only sends files inside the workdir.** `../` and absolute paths outside it are rejected.
8. **File modes are POSIX-only.** `data/pairing.json` and `data/env` are written with mode `0600` on Linux/macOS. Windows has no POSIX modes — restrict the folder with NTFS permissions if the machine is shared.

---

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `spawn cmd ENOENT` | `cmd` not on PATH | `npm i -g command-code@latest`, or set `cmdBin` |
| `spawn cmdc ENOENT` (Windows) | npm installs `cmdc.cmd`, native spawn only searches `.exe`/`.com` | Already handled by `cross-spawn`; make sure `npm install` finished |
| `cmd gagal (exit 3)` | Not logged in | `cmd status`, then `cmd login` or set `COMMAND_CODE_API_KEY` |
| `Access not granted` | User not approved | Send `/access`, owner runs `/approve <code>` |
| Pairing code rejected (bot mode) | Code expired or already used | Send `/access` again for a new code |
| No QR code | WhatsApp disabled in config | Remove `whatsapp.enabled: false` |
| `connection closed (515)` | Normal: WhatsApp restarts after pairing | Leave it, it reconnects |
| Message to yourself not answered | `mode: "bot"`, or not the "Message yourself" chat | Make sure `mode: "self-chat"` |
| Bot replies to itself | Echo guard failed | Restart the gateway |
| `WhatsApp: session logged out` | Session revoked from the phone | Delete `data/wa-auth/`, run again |
| Bot silent on Telegram | Wrong token | `cmdgw status`, check `telegram: aktif` |
| `timeout after ...ms` | Task took too long | Raise `timeoutMs` |
| Reply `(empty)` | Model finished without text | Raise `maxTurns` |
| Service restarts every 5 seconds | Old unit without `RestartPreventExitStatus=78` | Re-run `cmdgw install` |
| `install` then the service dies instantly | No platform active (exit 78) | Provide a Telegram token, or keep WhatsApp on |
| `service not installed` | `install` not run yet | `cmdgw install` |
| Service dies after logout (Linux) | Linger not enabled | `sudo loginctl enable-linger $USER` |
| `cmdgw: command not found` | npm global bin not on PATH | `npm config get prefix`, add `<prefix>/bin` to PATH |

Activity logs go to stdout (`spawn ...`, `tool: ...`, `access request: ...`) and, in service mode, to the backend log (`journalctl --user -u cmd-gateway` on Linux, `data/gateway.log` on Windows).

---

## Structure

```
commandcode-gateway/
├── bin/cmdgw.js            # npm launcher (cmdgw / cgw)
├── start.sh / start.bat
├── config.example.json
├── src/
│   ├── index.js            # CLI: run, install, start, stop, status, logs, approve…
│   ├── service.js          # systemd / schtasks lifecycle
│   ├── config.js           # defaults + env, config optional
│   ├── i18n.js             # English / Indonesian bot replies
│   ├── media.js            # classify files, keep them inside the workdir
│   ├── pairing.js          # owner trust, codes, rate limits
│   ├── sessions.js         # chat → sessionId + per-chat state
│   ├── bot.js              # queue, sessions, shell, progress, /send
│   ├── commands.js         # chat commands
│   ├── cli.js              # non-interactive cmd runner
│   ├── terminal.js         # pairing prompt + REPL
│   ├── runner.js           # spawn cmd, parse NDJSON
│   └── adapters/
│       ├── telegram.js     # long polling
│       └── whatsapp.js     # Baileys + QR, self-chat/bot, media, groups
└── test/
    ├── unit.js             # pairing, commands, sessions
    ├── whatsapp.js         # self-chat, echo guard, media, groups, progress
    ├── state.js            # persistence, yolo bug, /stop, per-workdir sessions
    ├── media.js            # path containment
    ├── service.js          # systemd unit, exit 78, uninstall
    ├── service-win.js      # schtasks plan
    └── shim.js             # cmdgw/cgw, cmd untouched
```

```bash
npm test              # ~190 assertions, fast, no cmd needed
npm run test:smoke    # calls the real cmd
```

---

## Incoming media

Images, video, audio and documents sent to the chat are downloaded into `wa-media/` inside the workdir, and the agent is told the path:

```
[Lampiran diterima: gambar → /path/project/wa-media/gambar_1733570000.png]

explain what is in this image
```

That way the agent can `read_file` it directly. Change the location with `whatsapp.mediaDir`. File names from WhatsApp are sanitised (`../../etc/passwd` → `.._.._etc_passwd`) so nothing is written outside the folder.

WhatsApp limits outgoing media (images ~16 MB, video ~64 MB, documents ~100 MB). Compress large files before `/send`.

---

## Compared to hermes gateway

An honest comparison, not a claim.

| | cmd-gateway | hermes gateway |
| --- | --- | --- |
| Platforms | WhatsApp, Telegram | 12: Telegram, Discord, WhatsApp, Slack, Signal, Teams, Google Chat, Home Assistant, QQ, Yuanbao, WeChat, webhook |
| Interactive wizard | None (QR + code) | `hermes whatsapp` / `gateway setup` |
| Service lifecycle | `install/start/stop/restart/status/logs/uninstall` on systemd **and** Task Scheduler | Same, plus `--system` scope |
| Incoming media | Image, video, audio, document → saved, path passed to agent | Same, plus per-type cache |
| Outgoing media | `/send <path>` for image/video/audio/document | `POST /send-media` |
| Pairing | None in self-chat; 6-char code in bot mode | Pairing code + CLI, allowlist env |
| Slash commands | ~25 | 42 |
| Multi-profile | No | Yes (`hermes profile`) |
| Built-in TUI/CLI | No (gateway only) | Yes (full agent + gateway) |
| Code size | ~2.5k lines | ~26k lines for the gateway alone |

**Easier here:** no wizard, no phone allowlist. Run, scan the QR, chat.

**Still missing:** multi-profile, outgoing media is limited to WhatsApp limits, no interactive TUI in the chat.

**Both must do this:** only one WhatsApp client per number. If hermes gateway uses the same number, stop it first:

```bash
systemctl --user stop hermes-gateway
```

---

## Requirements

- Node.js >= 20.11
- Command Code installed and logged in (`cmd status`)

## License

[MIT](LICENSE)
