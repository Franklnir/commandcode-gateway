# cmdgw

**Chat dengan [Command Code](https://commandcode.ai) dari WhatsApp atau Telegram.**

Kirim pesan, dapatkan agent coding sungguhan: tool, edit file, shell, konteks panjang — semua di aplikasi chat yang sudah kamu buka.

[![test](https://github.com/Franklnir/commandcode-gateway/actions/workflows/test.yml/badge.svg)](https://github.com/Franklnir/commandcode-gateway/actions/workflows/test.yml)
[![npm](https://img.shields.io/npm/v/cmd-gateway.svg)](https://www.npmjs.com/package/cmd-gateway)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **Catatan nama:** repo ini `commandcode-gateway`, paket npm-nya **`cmd-gateway`** — nama `commandcode-gateway` di npm sudah dipakai proyek lain. Pasang paketnya, pakai perintah `cmdgw`.

---

## Pasang

Satu perintah. Linux, macOS, dan Windows didukung.

```bash
npm i -g command-code   # agent-nya, sekali
cmd login               # Windows: cmdc login | atau export COMMAND_CODE_API_KEY

npm i -g cmd-gateway    # gateway-nya
cmdgw                   # scan QR, langsung chat
```

| OS | Perintah | Backend service |
| --- | --- | --- |
| Linux / macOS | `cmdgw`, `cgw` | systemd user unit |
| Windows | `cmdgw`, `cgw` | Task Scheduler (`schtasks`) |

Butuh **Node.js 20.11+**. Tanpa config, tanpa daftar nomor, tanpa kode pairing di mode default.

### Mau jalan dari source?

```bash
git clone https://github.com/Franklnir/commandcode-gateway.git
cd commandcode-gateway
npm install
node src/index.js                # Linux: ./start.sh | Windows: start.bat
node src/index.js install-shim   # opsional: pasang cmdgw/cgw di PATH
```

---

## Pertama kali

Cukup scan QR. Tidak ada kode, tidak ada langkah tambahan.

```
1. cmdgw
      │
      ├─► QR muncul di terminal
      │   WhatsApp → Perangkat tertaut → Tautkan perangkat
      │
      ├─► WhatsApp: tersambung sebagai 628xxxx
      │
      └─► Siap. Tidak perlu kode pairing.

2. Buka chat "Pesan ke diri sendiri", kirim pesan apa saja
      │
      └─► Dijawab agent
```

**Kenapa tanpa kode?** Di mode self-chat, satu-satunya pengirim yang diterima adalah nomor yang barusan scan QR — yaitu kamu. Scan QR sudah membuktikan kepemilikan perangkat, jadi minta kode hanya menambah langkah tanpa menambah keamanan.

Kalau memakai mode `bot` (nomor terpisah), pairing tetap berlaku: orang mengirim `/access`, kamu jalankan `/approve <kode>`.

Untuk **Telegram**, cukup satu baris:

```bash
TELEGRAM_BOT_TOKEN="123:ABC..." cmdgw
```

Token dari [@BotFather](https://t.me/BotFather).

---

## Bisa vs tidak bisa

| Kemampuan | Status | Catatan |
| --- | --- | --- |
| Chat dengan agent, konteks nyambung per chat | Bisa | `cmd -p --output-format json`, `--resume` per chat |
| Progress live saat tool berjalan | Bisa | Satu pesan status yang diedit, bukan spam |
| Menerima gambar, video, audio, dokumen | Bisa | Disimpan di `wa-media/`, path dikirim ke agent |
| Mengirim file balik ke chat | Bisa | `/send <path> [caption]` |
| Model, effort, plan, yolo per chat | Bisa | Disimpan ke disk, bertahan setelah restart |
| Grup WhatsApp | Opsional | `whatsapp.groups: true`, default hanya saat di-mention |
| Telegram | Bisa | Long polling, typing indicator, media |
| TUI interaktif di dalam chat | Tidak | Slash command hanya hidup di TUI asli |
| Beberapa nomor WhatsApp dalam satu proses | Tidak | Satu linked device per proses |
| Transkripsi voice note otomatis | Tidak | Agent bisa melakukannya kalau diberi tool |

### Kenapa tidak semua slash command ada?

Slash command Command Code (`/compact`, `/share`, `/tree`, `/theme`, …) **hanya hidup di dalam TUI**. Di mode headless (`cmd -p`), teks seperti `/session-file` diperlakukan sebagai prompt biasa — sudah diuji. Yang ada di daftar bawah memetakan ke flag dan subcommand CLI nyata, jadi tidak ada perintah yang "terlihat ada tapi diam saja".

---

## Perintah di chat

**Semua orang**

| Perintah | Fungsi |
| --- | --- |
| pesan biasa | Jalankan agent, konteks nyambung per chat |
| `!<perintah>` | Jalankan shell di folder kerja (output dipotong) |
| `/help` | Daftar perintah |
| `/new` | Reset konteks chat ini |
| `/status` | Model, effort, plan, yolo, folder kerja, sesi |
| `/context` | Chat yang punya sesi tersimpan |
| `/stop` | Batalkan proses yang berjalan (konteks tetap) |

**Model & mode**

| Perintah | Fungsi |
| --- | --- |
| `/model` | Lihat model aktif |
| `/model <id>` | Ganti model untuk chat ini |
| `/model reset` | Kembali ke default config |
| `/models` | `cmd --list-models` |
| `/effort low\|medium\|high\|max` | Reasoning effort |
| `/plan` / `/plan off` | Mode rencana untuk pesan berikutnya |
| `/plan <tugas>` | Rencanakan tugas ini sekarang |
| `/yolo on\|off` | Izinkan tulis file & shell (owner) |
| `/trust on\|off` | Teruskan `--trust` untuk chat ini |
| `/config` | `cmd config list` |
| `/config <key>=<value>` | Pengaturan per chat (bisa berulang) |
| `/config reset` | Kosongkan pengaturan per chat |

**Info & integrasi**

| Perintah | Fungsi |
| --- | --- |
| `/cmd <args>` | Jalankan CLI `cmd` apa saja (owner) |
| `/mcp` `/skills` `/mods` `/taste` | Daftar |
| `/whoami` `/usage` | Akun, versi, sistem |
| `/send <path> [caption]` | Kirim file dari folder kerja |

**Mode bot (nomor terpisah):** `/access`, `/approve <kode>`, `/pending`, `/revoke <id>`, `/users`, `/pair`.

---

## Dua mode WhatsApp

| Mode | Cara chat | Untuk |
| --- | --- | --- |
| `self-chat` *(default)* | Chat ke **nomor sendiri** ("Pesan ke diri sendiri") | Satu nomor, tanpa nomor kedua |
| `bot` | Orang lain chat ke nomor yang ditautkan | Nomor khusus bot |

```json
{ "whatsapp": { "mode": "bot" } }
```

Di mode `self-chat`, DM orang lain dan grup diabaikan total, jadi tidak ada risiko bot membalas pesan asing. Balasan bot sendiri dikenali lewat ID pesan sehingga tidak terjadi loop.

### Grup

```json
{ "whatsapp": { "groups": true, "mentionOnly": true } }
```

Dengan `mentionOnly: true`, bot hanya menjawab bila di-mention (`@nomor`) atau pesannya diawali `/` atau `!`. Pengirim tak dikenal diabaikan tanpa balasan agar tidak spam.

---

## Konfigurasi

Semua punya default masuk akal. `~/.cmd-gateway/config.json` (atau `./config.json` saat development) hanya menimpa yang perlu:

```json
{
  "workdir": "/home/me/proyek",
  "model": "deepseek/deepseek-v4-pro",
  "effort": "high",
  "yolo": false,
  "language": "id",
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

Default penting:

1. **WhatsApp aktif otomatis** — tanpa token, cukup QR.
2. **Telegram aktif** kalau `TELEGRAM_BOT_TOKEN` ada.
3. **Self-chat tanpa pairing** — scan QR langsung bisa dipakai.
4. **Folder kerja** = folder tempat `cmdgw` dijalankan (pemasangan global menyimpan state di `~/.cmd-gateway`).
5. **Read-only** secara default (`yolo: false`).

Sesi disimpan per folder kerja (`data/sessions/<hash>.json`), jadi konteks chat tidak bocor antar proyek.

---

## Opsi CLI

```
cmdgw                     mulai di foreground (scan QR di sini)
cmdgw run                 sama
cmdgw install             pasang autostart
cmdgw start | stop | restart | status | logs -f | uninstall
cmdgw approve <kode>      setujui user
cmdgw pending | users | revoke <platform:id>
cmdgw setup               simpan token Telegram
cmdgw install-shim        pasang cmdgw/cgw di PATH (instalasi source)
cmdgw --version

  --config <file>   config lain
  --workdir <dir>   folder kerja agent
  --yolo            izinkan tulis file & shell
  --only telegram|whatsapp
```

### Sekali pasang, lalu lupakan

```bash
cmdgw                 # pertama: scan QR
cmdgw install         # daftarkan autostart
cmdgw start           # nyalakan di background
cmdgw logs -f         # pantau
```

**Linux:** menulis `~/.config/systemd/user/cmd-gateway.service`, menyimpan secret di `data/env` (mode `0600`), `Restart=always` dan `RestartPreventExitStatus=78` agar config salah tidak restart-loop. Jalankan `sudo loginctl enable-linger $USER` sekali supaya tetap jalan setelah logout.

**Windows:** menulis `data/run.cmd` dan task `ONLOGON` bernama `cmd-gateway` lewat `schtasks`. Tanpa admin, tanpa pm2. Log ke `data/gateway.log`; `cmdgw logs -f` mengikuti file itu tanpa perlu `tail.exe`. Secret ditulis ke `data/env.cmd` (mode `0600`).

---

## Cara kerja

```
WhatsApp / Telegram
        │  teks, media
        ▼
  adapter  ──► pairing (siapa yang boleh?) ──► bot
                                                  │
                                       antrean per chat
                                                  │
                                             runner.js
                                         cmd -p --output-format json
                                            [--resume <id>]
                                                  │
                                            NDJSON stream
                                                  │
                                     ◄── balasan (dipecah), edit progress
```

`chatKey` = `tg:<chatId>` atau `wa:<jid>` (atau `wa:<jid-grup>@g.us`), dipetakan ke `sessionId` di `data/sessions/<hash-workdir>.json`.

`cmd` dijalankan lewat **`cross-spawn`**, bukan `child_process.spawn` biasa. Di Windows npm memasang CLI sebagai `cmdc.cmd` (bukan `.exe`), sedangkan spawn native tanpa shell hanya mencari `.exe`/`.com` — hasilnya `ENOENT`. `cross-spawn` menyelesaikan PATH + ekstensi `.cmd`/`.bat` di kedua OS, jadi satu jalur kode berlaku di Linux dan Windows.

---

## Keamanan

1. **Owner diklaim sekali** dengan kode 6 karakter dari terminal. Kode di-hash, kedaluwarsa 1 jam, terkunci 1 jam setelah 5 percobaan gagal.
2. **User baru harus disetujui owner.** `/access` dibatasi 1 permintaan per 10 menit, maksimal 5 pending.
3. **`data/pairing.json` bermode `0600`** — hanya owner sistem yang bisa baca.
4. **`yolo: false` default.** Agent hanya membaca. Dengan `yolo: true`, siapa pun yang punya akses bisa menyuruh agent menulis file dan menjalankan shell — aktifkan hanya kalau kamu percaya semua user yang di-approve.
5. **Arahkan `workdir`** ke folder proyek, bukan `$HOME`.
6. **Token dan sesi WhatsApp = kredensial penuh.** `data/wa-auth/` setara login WhatsApp; jangan dibagikan.
7. **`/send` hanya mengirim file di dalam folder kerja.** `../` dan path absolut di luarnya ditolak.
8. **Mode file hanya berlaku di POSIX.** `data/pairing.json` dan `data/env` ditulis dengan mode `0600` di Linux/macOS. Windows tidak punya mode POSIX — batasi folder lewat permission NTFS kalau mesin dipakai bersama.

---

## Troubleshooting

| Gejala | Penyebab | Tindakan |
| --- | --- | --- |
| `spawn cmd ENOENT` | `cmd` tidak di PATH | `npm i -g command-code@latest`, atau isi `cmdBin` |
| `spawn cmdc ENOENT` (Windows) | npm memasang `cmdc.cmd`, spawn native hanya mencari `.exe`/`.com` | Sudah ditangani `cross-spawn`; pastikan `npm install` selesai |
| `cmd gagal (exit 3)` | Belum login | `cmd status`, lalu `cmd login` atau set `COMMAND_CODE_API_KEY` |
| `Akses belum diberikan` | User belum di-approve | Kirim `/access`, owner jalankan `/approve <kode>` |
| Kode pairing ditolak (mode bot) | Kode kedaluwarsa atau sudah dipakai | Kirim `/access` lagi untuk kode baru |
| QR tidak muncul | WhatsApp dinonaktifkan di config | Hapus `whatsapp.enabled: false` |
| `koneksi terputus (515)` | Normal: WhatsApp restart setelah pairing | Biarkan, otomatis tersambung lagi |
| Chat ke diri sendiri tidak dijawab | Mode `bot`, atau bukan chat "Pesan ke diri sendiri" | Pastikan `mode: "self-chat"` |
| Bot balas pesannya sendiri | Echo guard gagal | Restart gateway |
| `WhatsApp: sesi logout` | Sesi dicabut dari HP | Hapus `data/wa-auth/`, jalankan lagi |
| Bot diam di Telegram | Token salah | `cmdgw status`, cek `telegram: aktif` |
| `timeout setelah ...ms` | Tugas terlalu lama | Naikkan `timeoutMs` |
| Jawab `(kosong)` | Model selesai tanpa teks | Naikkan `maxTurns` |
| Service restart berulang tiap 5 detik | Unit lama tanpa `RestartPreventExitStatus=78` | `node src/index.js install` ulang |
| `install` lalu service langsung mati | Platform tidak aktif (exit 78) | Isi token Telegram, atau biarkan WhatsApp aktif |
| `service belum dipasang` | Belum `install` | `cmdgw install` |
| Service mati setelah logout (Linux) | Linger belum aktif | `sudo loginctl enable-linger $USER` |
| `cmdgw: command not found` | bin global npm tidak di PATH | `npm config get prefix`, tambahkan `<prefix>/bin` ke PATH |

Log aktivitas ditulis ke stdout (`spawn ...`, `tool: ...`, `permintaan akses: ...`) dan, di mode service, ke log backend (`journalctl --user -u cmd-gateway` di Linux, `data/gateway.log` di Windows).

---

## Struktur

```
commandcode-gateway/
├── bin/cmdgw.js            # launcher npm (cmdgw / cgw)
├── start.sh / start.bat
├── config.example.json
├── src/
│   ├── index.js            # CLI: run, install, start, stop, status, logs, approve…
│   ├── service.js          # lifecycle systemd / schtasks
│   ├── config.js           # default + env, config opsional
│   ├── i18n.js             # balasan bot Inggris / Indonesia
│   ├── media.js            # klasifikasi file, tetap di dalam folder kerja
│   ├── pairing.js          # owner trust (self-chat), kode, rate limit
│   ├── sessions.js         # chat → sessionId + state per chat
│   ├── bot.js              # antrean, sesi, shell, progress, /send
│   ├── commands.js         # perintah chat
│   ├── cli.js              # jalankan CLI cmd non-interaktif
│   ├── terminal.js         # prompt kode (mode bot) + REPL
│   ├── runner.js           # spawn cmd, parse NDJSON
│   └── adapters/
│       ├── telegram.js     # long polling
│       └── whatsapp.js     # Baileys + QR, self-chat/bot, media, grup
└── test/
    ├── unit.js             # pairing, perintah, sesi
    ├── whatsapp.js         # self-chat, echo guard, media, grup, progress
    ├── state.js            # persistensi, bug yolo, /stop, sesi per workdir
    ├── media.js            # path tetap di dalam folder kerja
    ├── service.js          # unit systemd, exit 78, uninstall
    ├── service-win.js      # rencana schtasks
    └── shim.js             # cmdgw/cgw, cmd tidak tersentuh
```

```bash
npm test              # ~190 asersi, cepat, tanpa cmd
npm run test:smoke    # panggil cmd asli
```

---

## Media masuk

Gambar, video, audio, dan dokumen yang dikirim ke chat otomatis diunduh ke `wa-media/` di folder kerja agent, lalu agent diberi tahu path-nya:

```
[Lampiran diterima: gambar → /path/proyek/wa-media/gambar_1733570000.png]

jelaskan isi gambar ini
```

Artinya agent bisa langsung `read_file` file tersebut. Ubah lokasi lewat `whatsapp.mediaDir`. Nama file dari WhatsApp dibersihkan (`../../etc/passwd` → `.._.._etc_passwd`) agar tidak menulis di luar folder.

WhatsApp membatasi media keluar (gambar ~16 MB, video ~64 MB, dokumen ~100 MB). Kompres file besar sebelum `/send`.

---

## Dibandingkan dengan hermes gateway

Perbandingan jujur, bukan klaim.

| | cmd-gateway | hermes gateway |
| --- | --- | --- |
| Platform | WhatsApp, Telegram | 12: Telegram, Discord, WhatsApp, Slack, Signal, Teams, Google Chat, Home Assistant, QQ, Yuanbao, WeChat, webhook |
| Wizard interaktif | Tidak ada (QR + kode) | `hermes whatsapp` / `gateway setup` |
| Lifecycle service | `install/start/stop/restart/status/logs/uninstall` di systemd **dan** Task Scheduler | Sama, plus `--system` scope |
| Media masuk | Gambar, video, audio, dokumen → disimpan, path dikirim ke agent | Sama, plus cache per tipe |
| Media keluar | `/send <path>` untuk gambar/video/audio/dokumen | `POST /send-media` |
| Pairing | Tanpa kode di self-chat; kode 6 karakter di mode bot | Pairing code + CLI, allowlist env |
| Slash command | ~25 | 42 |
| Multi-profil | Tidak | Ya (`hermes profile`) |
| TUI/CLI bawaan | Tidak (ini hanya gateway) | Ya (agent penuh + gateway) |
| Ukuran kode | ~2.500 baris | ~26.000 baris untuk gateway saja |

**Yang lebih mudah di cmd-gateway:** tidak perlu wizard, tidak perlu allowlist nomor. Jalankan, scan QR, chat.

**Yang masih kurang:** multi-profil, media keluar terbatas batas WhatsApp, tidak ada TUI interaktif di chat.

**Yang sama-sama harus dilakukan:** hanya satu klien per nomor WhatsApp. Kalau hermes gateway memakai nomor yang sama, matikan dulu:

```bash
systemctl --user stop hermes-gateway
```

---

## Prasyarat

- Node.js >= 20.11
- Command Code terpasang dan login (`cmd status`)

## Lisensi

[MIT](LICENSE)
