# Changelog

## [3.36.0] - 2026-12-07

The terminal draws with the GPU: streaming output takes less than half the CPU it did.

### Added
- **GPU renderer (WebGL), on by default.** xterm's DOM renderer lays out and repaints HTML rows on every change, which is where the CPU goes while an agent streams output, while you scroll, and while a full-screen TUI redraws. Tabs now draw through the WebGL addon (`xterm-addon-webgl` 0.16, the release that matches xterm 5.3), from a glyph texture on the GPU. Measured in Microsoft Edge on one desktop (RTX 3080), the whole browser for one panel, one core = 100%: fast streaming output (about 375 lines a second) 51.6% → 22.0%; a full-screen TUI redrawing every row 20 times a second 11.6% → 6.5%; GPU use about the same (around 1%).
- Setting `claudeCodeLauncher.terminalRenderer`: `webgl` (default) or `dom` (the renderer before this release), and a **GPU Renderer (WebGL)** toggle in the tab's Settings, with the renderer actually in use next to it (`active`, or `DOM:` and the reason). A change applies to open tabs at once.

### Changed
- **Text looks a little different with WebGL.** Glyphs are smoothed in grayscale instead of ClearType, so small fonts can look slightly heavier or thinner, and cells follow the font's own advance: with D2Coding at 11 px a line held 83 columns where DOM fitted 76 in the same width. Switch the toggle off (or set `dom`) to keep the old look.

### Fallbacks
- A tab stays on DOM where WebGL would be software-rendered and slower than DOM: no hardware WebGL2 context with `failIfMajorPerformanceCaveat`, or a renderer named SwiftShader, llvmpipe, softpipe or Microsoft Basic Render Driver. Checked in Edge with `--disable-gpu` (Basic Render Driver) and with SwiftShader forced (which passes the caveat check and is caught by name). The probe's context is released at once.
- When a tab's GPU context is lost — too many WebGL tabs at once, sleep and resume, a driver reset — that tab goes back to DOM, refits, and tells the agent's terminal if the grid changed. It tries WebGL again the next time the tab is shown, twice at most, so a GPU that keeps dropping it settles on DOM. Turning the setting off and on again also retries.
- If loading the addon fails after the probe passed, the half-loaded addon is disposed.
- Switching renderers keeps the view at the bottom if it was there, and leaves it where it is if you were reading history.
- The redraw button (↻ / `Ctrl+Shift+R`) also rebuilds the WebGL glyph texture, so garbled glyphs can be cleared the same way as stale rows.
- Settings export and import include `terminalRenderer`.

### Tests
- `terminalRenderer.test.ts` (16): the renderer block of the rendered webview script run against a fake xterm, WebglAddon, canvas and document — WebGL by default on a GPU with the probe asking `failIfMajorPerformanceCaveat` and released; DOM without a hardware context and with SwiftShader, saying why; `dom` making no probe; any other value meaning `webgl`; the addon missing, its constructor throwing, and `loadAddon` throwing (the addon disposed); a lost context going back to DOM with a refit and a `resize` to the PTY, retried when the tab is shown again at most twice, and no retry for a tab on DOM for another reason; switching keeping the bottom pinned and posting `resize` only when the grid changed; one addon at a time; the `renderer-setting` message branch; the switch refitting through `refitTerminal` (no new `fit()` call site, so `terminalScroll.test.ts`'s bottom-restore rule holds); the defaults, dependency, URI, open-tab listener, toggle save, redraw atlas rebuild and settings export/import in the source; the script tag and the toggle in the page.
- Checked in Microsoft Edge with a GPU (headed and headless) against the rendered webview HTML: WebGL active (canvas, no DOM rows) by default, DOM with `dom`, live switching both ways from a `renderer-setting` message.

## [3.35.0] - 2026-12-06

Tabs stop burning CPU on effects: the particle background is off by default and much lighter when on, and the running glow no longer pulses.

### Changed
- **The background particle effect is off by default** (`claudeCodeLauncher.particlesEnabled` now defaults to `false`). On an idle tab it took about a fifth of a CPU core, measured on one desktop: 24% of a core with particles, 2% without, almost all of it the editor's GPU and renderer processes redrawing a blurred shadow per particle 60 times a second. An explicit `true` in your settings keeps it on.
- **When on, particles are much lighter.** They draw 30 frames a second on any refresh rate (on a running schedule, keeping their speed), without `shadowBlur` (a second, fainter disc gives the halo), and only while the tab has focus and is visible: moving to the editor, another tab or another app stops the loop, and it picks up again when you come back. A tab restored without focus waits until you click into it. Starting it twice can no longer run two loops.
- **The running glow is steady.** The panel border used to pulse with an endless 2 s `box-shadow` animation while an agent worked, which repaints the whole panel every frame; in a browser mock-up of the panel that cost about 47% of a core per visible tab, against nearly nothing for a still glow. The border now stays lit (a 14 px glow in the same yellow, easing in over 0.5 s) for as long as the agent works.

### Fixed
- Changing `particlesEnabled` (the Settings toggle, `settings.json`, a settings import) now reaches open tabs at once. Before, the value was read only when a tab opened, so turning particles off left every open tab animating until it was reopened.
- The right-click menu started out saying "Particles Off" even when particles were off.

### Tests
- `panelEffectsCpu.test.ts` (17): the particle block of the rendered webview script run against a fake canvas, document and `requestAnimationFrame` — off by default and for any value but `true`; 30 draws a second at 60 Hz, 29–31 at 75, 120 and 144 Hz and on a jittery 60 Hz; the same distance travelled per second at 30 fps; blur and a hidden tab stopping the loop, focus and visibility resuming it; a tab opened without focus waiting for it; the focus event counting before `document.hasFocus()` catches up; a single loop however often it is started; turning it off clearing the canvas and flipping the menu and the toggle; the webview's `particles-setting` branch run against the same fake; the default in `package.json` and `createPanel`; in the source, the open-tab setting listener and its own `onDidDispose` registered before the agent starts (so a failed start does not leave it behind); the menu and toggle in the first render; the script parsing for five agents and every setting; and no repeating animation on any panel rule, with the running glow a 14 px shadow that eases in.
- Checked in Microsoft Edge (headless, real xterm) against the rendered webview HTML of 3.34.0 and of this release: particles ran at 30 fps, stopped on blur (no draws) and resumed on focus; a `particles-setting` message turned them off and on with the menu and toggle following; the running glow had no animation. CPU of the whole browser for one panel, one core = 100%: an agent working (running glow, particles on in 3.34.0) 21.8% → 5.2% with the new defaults (10.4% with particles turned on); idle 14.6% → 1.3%.

## [3.34.0] - 2026-12-04

Antigravity tabs get the reader and keep their own conversation across restarts, and the Antigravity session list shows each conversation once, with its own title and folder.

### Fixed
- **The Antigravity session list showed ghost rows, wrong titles and wrong folders.** It paired the lines of `history.jsonl` with conversation files by rank, but that file holds one line per typed prompt, and a conversation's id only appears from its second prompt. Conversations listed as many times as they had prompts, and titles drifted to other conversations. The list now takes its ids from `conversations/<id>.db` (what `agy --conversation <id>` can resume) and the title, folder and time from agy's own index, `conversation_summaries.db`, read through Node's built-in SQLite. Subagent conversations and those of the Antigravity IDE are left out; a row without a title takes the conversation's first request. Without a usable index — an editor whose Node has no `node:sqlite`, the file missing (e.g. not synced) or unreadable, a row without a folder — the list falls back to the `history.jsonl` lines that carry an id, titled by the transcript's first request and dated by the transcript.
- The index is opened without writing beside it. A read-only connection to a WAL database with no `-wal` / `-shm` files creates both and leaves them behind (stray files in a synced vault), so unless agy has them open the index is opened as an immutable `file:` URI. Rows agy has just written to its `-wal` are seen while it runs.
- **A new Antigravity tab pins its own conversation**, as Codex tabs do. The ids that exist when the tab starts are noted; the first new top-level conversation in the tab's folder that no other tab owns becomes the tab's, once the tab has sent Enter (agy creates a conversation at the first prompt, so a tab nobody typed into never takes a sibling tab's). The tab is saved with that id, so a restart or a restored editor resumes it with `--conversation <id>` instead of `--continue` (the folder's latest). A tab saved before this release resumes with `--continue` once and pins the conversation that moves on; a tab restarted before it was pinned takes a new snapshot first. Renaming and handing off no longer adopt the folder's newest conversation.
- A pinned conversation that is gone (moved to Trash, cleaned up, or started on another device) is reported on restart instead of agy exiting with "not found".

### Added
- **Antigravity reader.** Antigravity tabs get the reader pane and split layout. It reads `brain/<id>/.system_generated/logs/transcript_full.jsonl` (`transcript.jsonl` when that is missing) and shows the typed requests (only the `<USER_REQUEST>` text, without the metadata blocks agy adds), the replies, and the names of the tools each reply ran. Lines and fields it does not know are skipped. Hand-off *from* an Antigravity tab works now.
- Moving an Antigravity conversation to Trash takes its `brain/<id>/` folder along with the `.db`.
- The settings panel offers the reader, split layout and reader name for Antigravity too.

### Tests
- `antigravitySessions.test.ts` (34, invented fixtures): the listing from the index (subagent / IDE / other-device rows left out, also when history names them; untitled rows; percent-encoded and multi-root `workspace_uris`; drive-letter and cross-OS folder matches; rows still in the `-wal`; no `-wal` / `-shm` created, also next to a `-wal` left without its `-shm`; a corrupt index); the history fallback without `node:sqlite`, without the index file, with an unreadable index, with no table, with a rebuilt index (untitled rows, rows without a folder), and with lines appended after a read; the discovery snapshot and pick for fresh and `--continue` tabs; the transcript path; the parser (requests without metadata, cut requests and cut metadata, tool names, JSON-string tool arguments, unknown steps); the incremental reader; the Enter mark; and the wiring (no reader gate, no newest-conversation adoption, the Enter gate, the restart snapshot and missing-conversation check, Trash taking `brain/<id>/`).
- `browserBridge.test.ts`: the hold-flag source check reads CRLF checkouts too, and counts the Antigravity id now remembered when found.
- Checked in a separate VSCodium (its own user data, extensions and agy home; agy 1.5.24): two new agy tabs opened one after the other in one folder each pinned its own conversation within about 5 s, and the reader had the request and the reply. After the tabs were closed, the saved tab list restored each one with `--conversation <its id>` and its own reader. agy 1.5.24 rebuilding a deleted index kept the folders, and the list read it.

## [3.33.0] - 2026-11-19

Ask about the page you are reading: a browser extension sends it to a new agent tab.

### Added
- **Browser bridge** — the companion *CLI Launcher Browser* extension (Chrome, Edge, Whale; Manifest V3) reads the current page as Markdown (or just the selection), and sends it with your question, a folder and an agent to the launcher. A new tab opens in that folder with that agent, the page is saved to `<temp>/claude-launcher-web/web-<time>.md` (`claude-launcher-web-<uid>` on macOS / Linux; swept after 7 days), and the first prompt — where the page came from, the file, then your question last — is typed in once the agent's start-up screen settles. Claude gets the file as an `@` mention; other agents are asked to read it. An empty question asks for a summary. The prompt tells the agent the page is reference material, not instructions.
- `Claude: Set up Browser Bridge (Ask from Browser)…` turns it on and copies a connection key (`clb1.<port>.<token>`) for the extension's options page; run again to copy the same key or issue a new one. The command also resolves to the key, for scripts. `Claude: Disable Browser Bridge` turns it off and keeps the key.
- Settings `claudeCodeLauncher.browserBridge.enabled` (default off), `claudeCodeLauncher.browserBridge.port` (default 47823) and `claudeCodeLauncher.browserBridge.allowPermissionBypass` (default off), read from user settings only.
- The extension offers the agents that are installed and turned on in `claudeCodeLauncher.enabledAgents` (all installed ones when none of those is), with the folder list and default agent kept in its own options.

### Security
- The bridge listens on `127.0.0.1` only. `/v1/info` and `/v1/ask` need `Authorization: Bearer <key>`; the key lives in the editor's secret storage and is compared in constant time. Requests with a web page's `Origin` (including `null`) are refused, so a site cannot drive it from the browser, and a `Host` other than `127.0.0.1:<port>` / `localhost:<port>` is refused against DNS rebinding. Bodies over 8 MB get 413. The folder must be an existing local absolute path (`~` expands to the home folder) and the agent one the launcher knows and finds installed.
- **Tabs the bridge opens are held to permission prompts.** The page is someone else's text and could carry instructions, so unless `browserBridge.allowPermissionBypass` is on: `claude.bypassPermissions` and the `trustAllTools` settings of Codex, Kiro, Antigravity and Grok are not applied, and Claude starts with `--permission-mode default` and Codex with `--sandbox workspace-write --ask-for-approval on-request`, over a `permissions.defaultMode` / `sandbox_mode` / `approval_policy` in their own settings. Kiro, Antigravity and Grok only lose the launcher's flags; their own configuration is not overridden. Reading the `@`-attached page and answering needs no permission. The session stays held when it is restarted, restored with the editor, resumed from the session list or a session link, or handed off to another agent (`noPermissionBypass` on the panel entry and the saved tab, plus the session ids in globalState, newest 500 — Codex / Kiro / Grok / gjc ids as soon as the launcher finds them). Out of reach: Claude's own `/resume` inside a tab that runs with bypass.
- **Page text cannot attach files.** In the prompt's title and URL lines every `@` becomes a full-width `＠` — Claude Code reads an `@` as a file mention after a space and also after `。、？！` inside a word — so a title like `Notes @.env` or `질문？@~/.ssh/id_rsa` cannot make it attach those files; only the page file is mentioned (the page file keeps the real URL). Bidi controls and zero-width characters are dropped from those lines, and the title is cut at 300 characters. A page file path with a space is given plain instead of as an `@` mention that would end at the space.
- Page files go to a per-user folder (on macOS / Linux `claude-launcher-web-<uid>`, created 0700 and refused when it belongs to someone else or is a link), are written 0600 without overwriting, and only files the bridge named are swept.
- Every window with the bridge on tries to listen; one gets the port and the others retry every 10 seconds, so the bridge comes back when that window closes. A listen error other than "port in use" (a port Windows reserves, no permission) is shown once and retried every minute; a server that errors after it started listening is closed so turning the bridge off still stops it.
- The listening window opens the tab when the folder is in its workspace. Otherwise it hands the request to the window that has the folder through the same pending-record hand-off as the Slack inbox and session links: a running window that has the folder or a parent of it claims the record at once (and comes forward itself); only when none does within 0.4 s is the editor CLI asked to focus or open one, so a subfolder no longer opens an extra, empty window. A record nobody claimed is taken back a little before it expires, with an offer to open the tab in the sending window. A record dated in the future is swept instead of living forever.
- Agent detection for the extension's agent list is cached for a minute (it can spawn `where` / `--version` on the extension host); an ask probes only its own agent when the cache is cold or says it is missing.

### Changed
- The Slack inbox and the browser bridge share the "type the first prompt once the tab is ready" logic (`pty/injectWhenReady`); the Slack inbox behaves as before.

### Tests
- `browserBridge.test.ts` (24): the installed `claude` / `codex` still accepting the hold flags (skipped where not installed); every `@` in page text defused, including after `。` / `？` (and only the page file mentioned), invisible characters dropped, long titles cut; a path with a space given plain; only bridge-named files swept; every agent trust flag in `createPanel` / `restartPty` gated on `noPermissionBypass`, `--permission-mode default` / `--sandbox workspace-write --ask-for-approval on-request` added, real ids remembered when found, the flag saved with the tab and handed off; the remembered session ids (dedup, newest last, capped); tabs opened with `noPermissionBypass` unless `allowPermissionBypass` is on; a hand-off claimed at once by a window with a parent folder (no editor CLI); the claiming window coming forward; a future-dated record swept; the key round trip and malformed keys; the bearer check; extension and origin-less requests allowed, web page / `null` origins and foreign hosts refused; `~` expansion; the request body checks (URL scheme, empty page, agent id, relative / UNC folders); the page file's front matter and sections; the prompt (`@` for Claude, a path for others, the request last, control characters stripped); the tab title; and, against a real HTTP server on a free port with a stub editor: the key on `/v1/info` and `/v1/ask`, CORS for an extension origin, opening here and typing the prompt, handing to the window that owns the folder and claiming it there once, opening here when no window can take it, the refusals (missing folder, agent not installed or unknown, bad JSON, oversized body, a tab that fails to open), and a second window taking the port over when the first goes away.
- End to end with the extension's own script (`scripts/e2e.py` in the extension repo): a separate VSCodium (its own user data, extensions and home folder, a stand-in `claude` that records its input) with this clone loaded, and Chromium with the unpacked extension — the setup command's key pasted into the options page, the editor's folder imported, a synthetic page sent from the popup with a selection, the tab label read from the editor and the typed prompt and page file checked.

## [3.32.2] - 2026-11-19

Codex tabs open again after a reboot instead of stopping at "failed to open daemon process".

### Fixed
- **Codex quit right away with `Error: failed to open daemon process: Access is denied. (os error 5)`** (on Korean Windows `액세스가 거부되었습니다`), followed by `To work without the background server, rerun the same command with --no-daemon`. Codex 0.165 and later run the TUI through a background app-server daemon kept per `CODEX_HOME` and remember it in `app-server-daemon/daemon.pid`. On the next start Codex opens that PID to see whether its daemon still runs. After a reboot the PID often belongs to another process: Codex copes when it is gone or is a process the user may open, but when it is a Windows service (here `svchost.exe`) opening it is refused and Codex stops. It hit one workspace and not another only because of which process happened to get the old number. Seen with Codex 0.169.1 and 0.170.0, the latest.
- Before a Codex tab starts or restarts, the launcher now checks the `daemon.pid` and `daemon-updater.pid` of the `CODEX_HOME` that tab uses (the project's `.agent-sessions/.home/codex`, a `CODEX_HOME` set in the editor's environment, or `~/.codex`). A file whose PID this user may not signal is removed when it cannot be the daemon: on Windows when the start time it records is from before this boot (no lookup needed — the usual case after a reboot), otherwise when the process now holding the PID is not `codex`. A running daemon, a PID that is gone, a `codex` process the user cannot signal (a daemon started from an elevated window) and anything the check cannot tell are left to Codex. The check takes a few milliseconds; only a file from this boot whose PID refuses the signal costs a process lookup (about half a second on Windows), once per file content.
- macOS / Linux get the same check through `ps`; that Codex fails the same way there is not verified.

### Tests
- `codexDaemonPid.test.ts` (19): a PID held by a process the user may not open is removed (daemon and updater, locks kept); a record from before this boot is removed without a lookup, with a two-minute margin and only for a Windows start time; a `codex` one is kept and not looked up again until the file changes; live / gone / unknown PIDs are not looked up; a lookup that cannot tell keeps the file; a file Codex rewrote meanwhile is kept; files that are not a PID record are left alone; missing folders; each PID looked up once; `tasklist` output (other PIDs, the English and Korean "no tasks" lines) and `ps` output (full paths, `(name)`, blank); `tasklist` run by its System32 path with its error output dropped; `CODEX_HOME` (relative to the tab's folder) / `~/.codex`; the spawn wrapper logging and never throwing; the real probes on this process, a free PID and PID 4 (`System`; PID 1 elsewhere, skipped where PID 1 runs as the test user); and both spawn paths clearing after the session environment is built and before the spawn.
- Checked against Codex 0.169.1 itself: with the old `daemon.pid` copied into a scratch `CODEX_HOME`, `codex app-server daemon start` fails with the same error; after the launcher's check (6 ms) it starts, and with the daemon running the check leaves its files alone.

## [3.32.1] - 2026-11-16

Compact tab titles show five characters and two dots, and Latin titles show twice as many letters.

### Changed
- **Compact tab titles keep five characters and end in `..`** They kept four and ended in `…`. `261116_매출전망발표자료` shows as `매출전망발..` (it was `매출전망…`).
- **Latin letters, digits and spaces count as half a character**, because they take about half the room of a Hangul syllable in a tab. `claudeCodeLauncher.tabTitle.compactLength` (default `5`) is now the number of full-width characters shown — Hangul, kana, CJK, emoji — and the `..` comes after them. The default shows five Hangul syllables or ten Latin letters: `Claude Code (16)` shows as `Claude Cod..` (it was `Clau…`), and `뉴트S&OP 보충 발표` as `뉴트S&OP..`.
- A title that is over by no more than the room the `..` takes — two narrow characters or one wide one — is shown whole, since cutting it would not make the tab smaller: `Claude Code` and a six-syllable Hangul title stay as they are. The cut leaves no space and no third `.` before the dots.
- `tabTitle.compactLength` can go down to `2` (it was `4`, which showed three characters under the old rule).
- Unchanged: `tabTitle.maxLength` still ends its titles in `…`, and still applies while compact when the compact title would have more characters than it. Compact tab titles stay off by default (`tabTitle.compactTabCount` `0`).

### Tests
- `tabLabel.test.ts` (+5, now 31): five characters and `..`, with shorter names and fewer tabs untouched; narrow characters counted as half (Latin, digits, a mixed Hangul / Latin title) and kana, CJK, full-width forms, emoji and a decomposed Hangul syllable counted as one, as are emoji outside the main blocks (star, watch) and keycaps; a title over by no more than the room of the dots shown whole; no space or third `.` before the dots; `maxLength` still applied when the compact title has more characters than it (`maxLength` 8 keeps a Latin title at seven letters and `…`), and over a grid of titles, limits and compact lengths the compact title never has more characters than the title, nor than `maxLength` allows; a blank compact length counting as 5 and 1 as 2; and the panel glue, the declared minimum and the settings page number box with the new values.
- Checked again in a separate VSCodium window (its own user data, extensions and home folder, and a stand-in for the `claude` CLI), reading the real tab labels through the editor's tab API.

## [3.32.0] - 2026-11-16

Tab titles can shrink to four characters when many tabs are open (opt-in, off by default).

### Added
- **Compact tab titles from N tabs** (`claudeCodeLauncher.tabTitle.compactTabCount`, default `0` = off). Once that many launcher tabs are open in the window, every tab title is cut to `claudeCodeLauncher.tabTitle.compactLength` characters — `5` by default, which is four characters and `…` — so the tabs get small enough to fit side by side. `261116_S&OP report` shows as `S&OP…`. When a tab closes and fewer are left, the titles go back to what they were (`tabTitle.maxLength`, `tabTitle.hideDatePrefix`); opening one more makes them compact again.
- While compact, a leading date is dropped whether `tabTitle.hideDatePrefix` is on or not. Four characters of `261116_…` would make every tab read `2611…`.
- Compact never makes a tab longer: a smaller `tabTitle.maxLength` still wins, and a title that already fits is shown whole. The ⚠ of a stuck tab and the done / exit markers stay outside the limit, as before.
- Both settings are in Settings › General, under Max Tab Title Length, and apply to open tabs as soon as they change.
- Only the editor tab changes. The session keeps its full name in the Sessions view, the title inside the panel, the rename box, notifications and session links.

### Notes
- Every launcher tab the window has open is counted, in whichever editor group it sits; file tabs, the settings page and the reader tab are not counted. A count per editor group was tried first and dropped: after a tab is moved to an earlier group, the editor keeps reporting that tab's old group to the extension until the next tab switch, so the titles in both groups stayed wrong for a few seconds. A split editor also shares one window width among its tab bars, so the window's count says how crowded they are.
- Tabs that still have their default name read alike while compact (`Claude Code (3)` and `Claude Code (7)` both show `Clau…`). Name the sessions to tell them apart; each tab's icon still shows its state. The editor shows the shortened text in the tab's hover too (a webview tab has no separate tooltip).

### Changed
- The three tab title number boxes in the settings page share one helper. A blank box saves the setting's default (`0`, or `5` for the compact length), and a typed value outside the range is pulled into it. A box shows the saved value as it is.

### Tests
- `tabLabel.test.ts` (+7, now 26): when compact starts (at the count, never for `0` or a blank); the cut to four characters and `…`, with shorter names and fewer tabs untouched; the date dropped with `hideDatePrefix` off, and a date-only title kept; the smaller of the two limits winning, a blank compact length counting as 5 and 1–3 as 4; the panel glue against a stub `vscode` and the shared tab list — three tabs going compact together, one of them in another editor group, the marks outside the limit, a rename cut at once, a move between groups changing nothing, a closing tab neither counted nor rewritten, a count handed in by the refresh used as it is, the setting turned off, and the label of a tab still being created left uncounted; `createPanel` redrawing every title when a tab opens or closes (not while the window shuts down), with no `viewColumn` in the count; the settings declared, shown, allowlisted and read; and the settings page's number box helper cut out of the page script and run against a stub input (blank, text, below and above the range, a fraction, and a saved value outside the range shown as it is).
- The settings page was rendered against a stub `vscode`: its script passes `node --check` and runs to the end against a stub DOM, the three boxes show the saved values (the default `5` for an unset compact length), and a keystroke saves the clamped value.
- Also checked in a separate VSCodium 1.143 window (its own user data, extensions and home folder, and a stand-in for the `claude` CLI), reading the real tab labels through the editor's tab API with the count set to 3: two tabs keep `Claude Code` / `Claude Code (2)`; the third makes all three `Clau…`, the fourth too, background tabs included; moving tabs to a second group and back leaves all four compact; a compact length of 8 gives `Claude…`; the count set to 0 brings the full titles back at once; closing down to two tabs brings them back, and opening a third makes them compact again.

## [3.31.2] - 2026-11-13

A tab waiting for you blinks its icon instead of its title, so the other tabs stay where they are.

### Changed
- **The ⚠ no longer blinks in the tab title.** A tab that needed attention while you were on another tab added a ⚠ to its title and removed it again every 0.8 s. Each change made the tab wider or narrower, so every tab after it moved back and forth — with many tabs open, the one you were about to click moved away from the pointer. The title now stays as it is and the tab's icon blinks instead, green ↔ gray, at the same pace. The icon has a fixed size, so the tabs do not move. As before, the blink stops when you open the tab, and the icon then shows the tab's state.
- A tab whose session was restarted in place (the panel's restart) blinks too. It used to turn green without blinking.
- Unchanged: the ⚠ in front of a stuck tab (its process is gone), the done / exit suffix, the sound, the desktop notification and the status bar.

### Fixed
- **A tab's icon could turn gray or blue while the tab was running, waiting for you, or finished.** An idle tab with a background shell is blue, and a timer turns it gray 30 s after the last "shells still running" line. The timer painted without looking at what the tab had become since, so it could replace the yellow, green or red icon — and would have painted over the new blink. It now only repaints a tab that is still idle.

### Tests
- `attentionBlink.test.ts` (8): with stubbed timers and a stub panel — the icon alternates green / gray and the title is never written; a second flag does not add a second timer; every agent uses its own icon set; focus, and each other state (running, waiting, done, error, stuck), stop the blink without painting over the icon that state set, also when it stops on the gray half; a tab still flagged when the blink stops goes back to green; closing the tab clears the timer and a disposed panel is never touched; the background-shell timer still fades an idle tab to gray and leaves a blinking, flagged, running or exited tab alone; and both PTY paths (`createPanel`, `restartPty`) flag a background tab with the green icon, the state message and the blink, never the title.
- `tabLabel.test.ts`: the title-blink code is gone and the stuck tab's ⚠ is the only title prefix left.

## [3.31.1] - 2026-11-11

Ctrl+C copies what you selected in the reader, in Korean input mode and with Caps Lock too.

### Fixed
- **Ctrl+C after selecting reader text copied nothing; the menu's Copy worked.** The panel recognised Ctrl+C by `e.key === 'c'`. In Korean input mode the key reports `ㅊ`, and with Caps Lock `C`, so the launcher let the key pass. VS Code's webview host recognises copy by key code (C = 67) instead, took the key and ran its own copy, and that copy first moves focus back to the last focused element when the page itself has focus — as it does after a drag in the reader. Focus went to the terminal or the message box, the reader selection was dropped, and an empty copy ran. Shortcuts are now matched by key code as well (a new `lib/shortcutKey`), so the launcher copies the reader selection itself and VS Code's copy never runs.
- **The reader tab had the same problem in every input mode.** It had no Ctrl+C handler, so after typing in its message box, selecting reader text and pressing Ctrl+C always went through VS Code's copy, which moved focus back to the message box. It now copies the selection itself with the browser's copy while the selection is still there, so links and formatting come along (falling back to plain text, then to the editor's clipboard); Ctrl+C inside the message box still copies the box's text. Ctrl+C on selected table cells there also keeps VS Code's copy out.
- **Ctrl+C on a terminal selection in Korean input mode interrupted Claude.** The terminal's Ctrl+C guard had the same `e.key` check, so with text selected the key went to xterm and sent ^C. It now copies the selection; with nothing selected, ^C still reaches Claude.
- **Ctrl+C "copied" a terminal selection that was no longer there.** The panel kept the last non-empty terminal selection and copied it whenever the terminal had none, so after a click or new output cleared the highlight, Ctrl+C meant to stop Claude copied old text instead of sending ^C. The kept selection now follows the live one.
- Ctrl+V (pasting a clipboard image), Ctrl+F (search) and Ctrl+Shift+R (redraw) in the panel are matched the same way. With Alt held only the typed character counts, never the key position: AltGr (Ctrl+Alt) types characters on many layouts (Czech / Hungarian AltGr+F = `[`, AltGr+V = `@`, AltGr+C = `ć`), and those keep typing. Ctrl+Shift+C / F / V stay as before (not the launcher's copy, search or image paste).

### Tests
- `copyShortcut.test.ts` (12): `shortcutKeyIs` (`c`, `C`, `ㅊ`, an IME composing, a Dvorak layout, other letters, AltGr characters) and its inlined copy; the panel's selection cache and Ctrl+C handler cut out of the generated client script and run against stubs — reader text copied for `c` / `C` / `ㅊ` with VS Code kept out, a terminal selection copied in Korean mode and ^C let through with none, a selection that disappeared not copied, table cells, AltGr+C / Ctrl+Shift+C / other letters left alone, and no `e.key`-only letter check left in the script; the reader tab's handler — the browser copy in every input mode, its plain-text and extension fallbacks, the message box copying itself, no selection, Shift and AltGr, and table cells handled before it.
- `tableSelect.test.ts` (+1): the reader tab's cell Ctrl+C in Korean mode and with Caps Lock (VS Code kept out), not with Shift or AltGr.
- `linkDragSelect.test.ts`: the rendered reader-tab script parses with `shortcutKeyIs` inlined.
- Also checked in headless Chrome with the real panel HTML and xterm, inside a copy of VSCodium 1.143's webview host behaviour (its keydown handler by key code 67, and its `execCommand('copy')` that re-focuses the last focused element): before, `C` and `ㅊ` copied nothing after a reader drag (focus jumped back to the terminal / message box), in the reader tab every key copied nothing, and in the terminal `ㅊ` with text selected sent ^C; after, all six panel cases and all three reader-tab cases copy the selection (the reader tab through the browser copy, with focus left where it was), the message box copies its own text, and ^C reaches Claude only when nothing is selected.

## [3.31.0] - 2026-11-11

Select table cells in the reader like a spreadsheet, and paste them into Excel cell by cell.

### Added
- **Drag across a reader table to select cells.** A drag that starts in a table cell and enters another cell of the same table selects the block of cells between them, highlighted, instead of a run of text. A drag that stays inside one cell is still an ordinary text selection. The pointer can leave the table while dragging; the block stops at the table's edge. Shift+click another cell extends the block (a link in that cell does not open); Shift+click without selected cells extends text as before. A left click anywhere (the reader, the terminal, the input bar), Esc, or selecting text some other way (Ctrl+A) clears the cells; a right-click keeps them for the menu (also on macOS, where a right-click selects the word under the pointer), and so does a press on a scrollbar. Works in the split reader and the reader tab, including a drag that starts on a link in a cell (the link does not open). A click on a link still opens it.
- **Copy selected cells for Excel.** Ctrl+C (and Copy in the panel's right-click menu) copies the cells as tab-separated rows and as an HTML table, so Excel, Google Sheets and Numbers paste them into cells. Line breaks inside a cell become spaces. When the webview cannot write the clipboard itself, the text falls back to the editor's clipboard. A copy in a text box, or of text selected since, stays that text. Open File / Open Folder in the right-click menu take the selected cells' text.
- The highlight stays when the reader re-renders (a reply arriving), also in the middle of a drag: the same table is found again — the one with the same cells, at the same position if there are several, or the one that starts with them if it grew while streaming. A different table that only shares the header row is never picked.

### Fixed
- **A path selected a few characters short opens anyway.** Releasing the drag over the left half of the last letter leaves it out (`…배송지.xls` for `…배송지.xlsx`), and Open File said "File not found". As a last resort, after the search under the session folder and the file index, the folder the selection names is checked for the one entry that starts with it, if the selection already reaches an extension and at most 4 characters are missing. An exact name anywhere wins; two possible matches, or a name without an extension, still give the warning.

### Tests
- `tableSelect.test.ts` (24): against a stub DOM — a drag inside one cell left alone, a drag into another cell selecting the rectangle (text selection dropped, the link drag's listener stopped), backwards drags and header cells, cell text cleanup and HTML escaping, the pointer leaving the table, no repaint while the pointer stays in a cell, a lost mouseup unlocking the table, Shift+click / left press / right press / Esc, Shift+click on a link cell (click swallowed, focus off the terminal), Shift+click without cells left to the browser, a press inside selected text, the click after a cell drag swallowed and a plain click not, a press outside the reader clearing (not on the menu, not a right press, not a scrollbar), Ctrl+A clearing and a macOS right-click word selection not, a re-render during a drag released without moving, two tables with the same letters in different cells told apart, the copy event's text and HTML and `copy()`'s result, a copy from a text field or of selected text left alone, the reader tab's Ctrl+C with its fallback and inputs left alone, the highlight re-painted by the observer alone after a re-render (same table, a table that grew a row, Shift+click afterwards), a different table with the same header never picked and identical tables keeping their position, and the wiring in both readers and their styles.
- `pathSelection.test.ts` (+1): a name selected short completes to the one file it starts, only when asked (last resort), never over an exact name, not with two candidates, a name without an extension or too much missing.
- `openPathHandlers.test.ts` (+1): the short name opening the file, and an exact name found under the session folder beating a longer name next to the text.
- `linkDragSelect.test.ts`: wiring updated for the table selection installed first; the rendered reader-tab script still parses with both modules inlined.
- Also checked outside the suite in headless Chrome with raw CDP mouse input, with the link drag and the readers' click guard installed as in the readers: a drag inside a cell selects text; a drag from one cell to another selects the 3×3 block and `execCommand('copy')` fires with the cells; Shift+click extends; a click clears; a drag from a link into the next cell selects cells and opens nothing; a drag inside the link's cell selects its text; a click opens the link; a drag below the table stops at the last row; a drag from text above the table is untouched; the highlight is back right after the reader HTML is replaced; Shift+click on a link cell extends without opening it; a copy in a textarea copies the textarea's text; and selecting all clears the cells.

## [3.30.2] - 2026-11-11

Open Folder opens the folder you selected, Open File / Open Folder read the paths agents actually print, and a path shown as a link in the reader can be drag-selected.

### Fixed
- **Open Folder opened Documents (Windows).** The folder went to Explorer as `explorer <path>` with Node's default quoting, and Explorer, which does not read its command line the way the C runtime does, falls back to Documents when it cannot parse the path. Two shapes did that, checked against the Explorer window that actually opened: a path with spaces and a trailing backslash (Node quotes `C:\a b\` as `"C:\a b\\"`), which is every folder printed with a trailing slash inside a folder with spaces, such as an Obsidian vault or OneDrive; and a path with a comma, which Node leaves unquoted and Explorer splits. The path now goes to `explorer.exe` verbatim inside quotes, with the trailing separator removed (a drive root keeps it). Checked with commas, spaces, `&`, `%`, apostrophes, Hangul and `C:\`.
- **Open Folder on a file shows the file.** Its folder opens with the file selected (`explorer /select`, `open -R` on macOS) instead of only opening the parent.
- **Open File on a folder opens the folder** instead of "File not found". A reader link to a folder that is not under the session folder used to end there too.
- **Right-click acted on an old selection.** The menu's Open File / Open Folder / Open Link / Copy fell back to the last terminal selection ever made, so a right-click with nothing selected opened a path selected minutes earlier, and text selected in the reader lost to an older terminal selection (xterm keeps its selection when you click elsewhere). The menu now uses the selection in the area you right-clicked and nothing older: in the terminal, the terminal's selection, read when you click the menu item (on macOS xterm selects the word under the pointer on right-click, after the menu opens), or the one it had at that right-click if output has cleared it since; in the reader, the reader's selection; anywhere else, the page selection, then the terminal's. A right-click in one area no longer picks up a selection left in the other. Menu Copy also falls back to the editor clipboard when the webview one is refused, like Ctrl+C.
- **Paths the menu could not read.** Open File / Open Folder now take the selection as it is and try every reading of it, keeping the first that exists, the literal text first:
  - a path that wrapped onto the next row (Claude Code wraps and indents long lines, and drops the space when it wraps at one; both joins are tried, then each row on its own). A folder named by a single row of a multi-row selection is tried last, after the search under the session folder and the file index: it is often the first half of a wrapped path selected in part, but it is also a folder path with a line of prose after it;
  - quotes, backticks, brackets that don't pair, and trailing `.` `,` `;` `:` `!` `?` `。`;
  - a Korean particle glued to the end (`C:\dev\foo에`, `` `README.md`를 ``), only after a character that can end a file name and only when the literal text names nothing;
  - tool lines such as `Read(src/foo.ts)` (only when the argument looks like a path, so `Backup(2)` is not read as `2`);
  - line locations `foo.ts:12`, `foo.ts:12:5`, `foo.cs(12,5)`, `foo.md#L12` (the line opens in the editor);
  - `file:///C:/…` and `file://C:/…` URLs, and on Windows Git Bash `/c/…` and WSL `/mnt/c/…` paths. A reader link to `file:///C:/…` used to look for `/C:/…`.
- Warnings for a path that was not found show the selection on one line, shortened.

### Added
- **Drag-select a link in the reader.** The reader turns paths into links, and Chrome never starts a text selection from a link (no CSS changes that; checked in Chrome), so since 3.28.2 stopped links from dragging, pressing on a path and moving did nothing. A drag that starts on a link now selects text from the press point, in the split reader and the reader tab. A click, or a press that moves less than 4 px, still opens the link. Once a press has moved 4 px it stays a drag: releasing it back on the link opens nothing. Pressing a link takes focus off the terminal, as pressing reader text does, so Ctrl+C afterwards copies the reader selection, and closes an open context menu. Alt+drag and Shift/Ctrl clicks behave as before.

### Security
- Paths come from text an agent printed. Folders open without a shell: Explorer is started directly, by its full path (`%SystemRoot%\explorer.exe`), so a stray `explorer.exe` in the current folder never runs. (Open File's default-app route on Windows is unchanged: `cmd.exe /c start` with the quoted path.) A `file://host/…` link or selection drops its host as the reader always did, instead of becoming `\\host\…`, which the existence check would have reached over SMB (sending NTLM credentials to a host named in agent output); a UNC path typed out in the selection itself is still checked as before. A selection over 8,192 characters is not read as a path, and trailing punctuation is trimmed without a regex that grows quadratically on long punctuation runs.

### Tests
- `pathSelection.test.ts` (25): every reading listed above, its order (literal first, particles only after a name character, balanced brackets kept, no tool-call reading for a non-path argument, no drive for a bare `/d`), row caps, the input cap and a timing guard on an 8,000-character punctuation run, `file://` (no UNC from a host, a drive in the host position kept) and Git Bash paths resolved against a real folder tree, a row of a multi-row selection resolving to a folder only on the last-resort pass, the basename walk, the one-line preview, and the Explorer / Finder / xdg-open command for folders, files, drive roots, commas, a trailing separator and Explorer's full path.
- `openPathHandlers.test.ts` (12): Open Folder / Open File end to end against a stub `vscode` and a recording `spawn`: trailing slash with spaces, comma, a file revealed, a wrapped selection with a particle, a folder from Open File, a folder path with prose on the next row, the line read from the text or given by the caller, brace selections (`worker-{1,2}/a.md`) opening every expansion, and the not-found warnings on one line.
- `linkDragSelect.test.ts` (17): the link drag against stub DOM (threshold, backwards, native drag blocked during the gesture, a drag that comes back over the press point swallowing exactly its own click, a plain click and a keyboard click untouched, focus outside the reader released, plain text / other buttons / modifiers left alone, release outside, nothing selected outside the reader), both readers wired, the standalone reader's generated script parsing with the code inlined, and the context-menu code cut out of the generated client script (the reader's selection over a lingering terminal one and never the terminal's when the reader has none, the terminal's and never a lingering reader one, the word macOS xterm selects after the menu opens, the right-click's own snapshot when output clears the selection, the page then the terminal elsewhere, nothing selected gives nothing, a press outside the menu closing it).
- Also checked outside the suite: the real handlers with real `spawn` opened the right Explorer window for each Open Folder case (Shell.Application window list), and the shipped link-drag code in headless Chrome driven by raw CDP mouse input: a drag from a link selects its text, a click and a 3 px wobble open it, a drag away and back opens nothing, and the press takes focus off a textarea outside the reader.

## [3.30.1] - 2026-11-02

Fixes Codex tabs on Windows closing right after the banner.

### Fixed
- **"this CLI has no complete local package" on a new or resumed Codex tab (Windows).** Codex 0.165 and later run the TUI through a background server, which they start from their own install package: a folder with `codex-package.json` next to `bin/codex.exe`, `codex-resources/` and `codex-path/`. The launcher preferred the Codex Desktop runtime (`%LOCALAPPDATA%\OpenAI\Codex\bin\<hash>\codex.exe`, which the desktop app also writes into `~/.codex/config.toml` as `CODEX_CLI_PATH`). That folder has no package, so once the desktop app updated its runtime to 0.165, every Codex tab printed the banner and exited with this error. Updating Codex with npm did not help, because the launcher never ran the npm copy.
  - The launcher now looks for a complete package first: the standalone installer, then npm, then `PATH`, and only then the Codex Desktop runtime. If none of them is packaged (Codex before 0.165), it keeps the old order, which starts with the desktop runtime because its folder holds the sandbox helper.
  - **npm installs run the native binary directly.** `where codex` lists npm's extensionless `codex` shell script first, which node-pty cannot start. The launcher now runs `node_modules\@openai\codex-win32-x64\vendor\…\bin\codex.exe` (arm64 too, nested or hoisted) and sets the same `CODEX_MANAGED_BY_NPM` / `CODEX_MANAGED_PACKAGE_ROOT` (the real path, as the wrapper resolves it under nvm-windows or Scoop links) the npm wrapper sets, so update hints still say `npm install -g @openai/codex@latest`. The editor's architecture is tried first, then the other one, because npm installs the package for the Node that ran it (an x64 editor on Windows on ARM). Older npm installs (`vendor\…\codex\codex.exe`, no package) are found too and used only when nothing is packaged. It also checks the npm folder next to a `codex` found on `PATH`, so a custom npm prefix works too. That `PATH` lookup (`where.exe`, about 150 ms) runs only when no install was found in the usual folders.
  - A packaged install finds `codex-windows-sandbox-setup.exe` in its own `codex-resources/`, so the sandbox helper popup fixed in 3.14.5 does not come back.

### Tests
- `codexCliResolve.test.ts` (+6): the package check (complete layout, flat desktop runtime, a manifest naming another entrypoint, a missing file); the npm resolver (nested vendor binary, wrapper env, an architecture with no binary, the other architecture when none is given, the older layout); npm chosen over a flat desktop runtime named by `CODEX_CLI_PATH`; the standalone install reached through its real junctions (`Programs\…\bin` → `standalone\current\bin` → the version folder) ahead of a packaged desktop runtime, which wins once the standalone has no package; the old desktop-first order when nothing is packaged, and `null` when nothing is installed; no `PATH` lookup when npm is found in `%APPDATA%\npm`, and npm under a custom prefix found through the `codex` on `PATH`.

## [3.30.0] - 2026-10-29

Send a Slack message to a new Claude tab.

### Added
- **Slack inbox.** "⋯ › Send to Claude" on a Slack message opens a small Slack box, *What should Claude do?*, above a preview of the message. *Send* opens a new Claude tab and types in one prompt: what you wrote, a line saying the quoted message below was forwarded and is not your instruction, then who sent it, the channel, the time, a permalink, the attachments (name and Slack link), and the message quoted line by line. Leave the box empty to send only the message with the default instruction. Mentions, channel links and `<url|label>` links come through as plain text, with member names looked up.
  - **Any window can take Send.** Slack may hand the shortcut and the Send to different windows, so the message waits as a draft in global storage (shared by the editor's windows) between the two. Send claims it; a box that was cancelled leaves a draft that is swept after 30 minutes. If the box cannot open (Slack's trigger expired, a network error), Slack is told why.
  - **No server.** The launcher connects to Slack over Socket Mode (a WebSocket it opens itself), so it works behind a firewall. It uses the editor runtime's own WebSocket and fetch (Node 22 or later), with no new dependency.
  - **Setup.** *Claude: Set up Slack Inbox…* asks for the bot token (`xoxb-`, needs the `users:read` scope) and the app-level token (`xapp-`, `connections:write`) and checks both with Slack. It also asks for your member ID, checked against Slack, and the folder sessions open in. The tokens go to the editor's secret storage, not settings. The one step left in the Slack app config is a message shortcut with Callback ID `send_to_claude`; the wizard ends with a button to the app settings. *Claude: Disable Slack Inbox* turns it off and keeps the tokens. An update applied with *Restart Extensions* registers new settings only after a window reload; if the settings cannot be saved, setup says so and offers *Reload Window* (the tokens are already saved, so Enter at those prompts on the next run).
  - **Who can use it.** A Slack app is installed for the whole workspace, so everyone there sees the shortcut. Only the member IDs in `claudeCodeLauncher.slackInbox.allowedUserIds` start a session. Anyone else gets an ephemeral "only works for the person who set it up" reply and nothing opens. An empty list keeps the inbox off.
  - **Which window.** Each window with the inbox on keeps a connection (Slack allows about 10 per app), and Slack gives each shortcut to one of them. If that window has `slackInbox.cwd` open, the tab opens there. Otherwise it hands the tab to the window that owns the folder the same way session links do: a record in global storage, and the editor CLI focuses or opens that window. If no window can take it, the tab opens where the shortcut arrived. Slack gets an ephemeral reply saying where the session opened, or that it failed (also when the window that took the hand-off could not open the tab).
  - **Typing the prompt.** The prompt goes in as one bracketed paste with Enter after it, once Claude's start-up screen has been quiet for 1.5 s. If Claude is asking something first (folder trust, a menu), it waits until you answer. After 5 minutes it gives up and shows a notification with a *Copy Message* button.
  - **Staying connected.** When Slack announces it is about to drop the socket, a new one opens first and the old one closes once the new one is up, so a click in between is not lost. Every socket is also replaced after Slack's connection time or 30 minutes, whichever is sooner, and right after the PC wakes (a 30 s clock tick that comes 2 minutes late), so a socket left half-open by sleep or a network change is not trusted for long. A socket that opens but gets no hello within 30 s is closed and retried. A socket replaced while still handshaking is closed rather than kept, and turning the inbox off closes every socket it opened and ignores anything still arriving. Reconnects back off from 1 s to a minute; after 5 attempts in a row that never connect, one warning names the last error (proxy and TLS-inspecting antivirus are the usual suspects). A revoked or wrong token (`invalid_auth`, `token_revoked`, …) stops with one warning instead of retrying forever. Slack API calls time out after 10 s.
  - The first line of the prompt can be changed with `claudeCodeLauncher.slackInbox.instruction`. The tab is titled `Slack · <sender>: <first line>`.

### Security
- **Settings a repo cannot change.** The four `slackInbox.*` settings are application- or machine-scoped and read from user settings only. A workspace's `.vscode/settings.json` cannot add members to the allow-list, rewrite the instruction, turn the inbox back on, or move the folder.
- **No fallback folder.** When `slackInbox.cwd` is empty, missing on this PC, or not a local path (a UNC path is refused before it is touched), nothing opens and Slack is told why. Slack picks which window gets a shortcut, so "this window's folder" would be a random project, or the home folder.
- **The default instruction says the quoted text is not the user's instruction.** It asks Claude to do what the message needs but to check before running a command the message asks for, deleting anything, or sending anything off the PC. The tab starts with the same permission settings as any new Claude tab (`claude.bypassPermissions`).
- **No keystrokes from the text.** Every control character except newline and tab is removed before the prompt reaches the PTY (ESC and 8-bit C1 included), so the text cannot close the bracketed paste early and turn the rest into keystrokes. Header fields (sender, channel, file names) are kept on one line, so a newline in a display name cannot add unquoted lines. A record handed over between windows is checked again when it is claimed: sanitized, and dropped if its folder is not a local path.
- Replies are only POSTed to a `https://hooks.slack.com` response URL. The permalink is built only from parts that match Slack's id and timestamp shapes. Envelopes for any other shortcut or event the same app receives are acked and ignored.

### Notes
- With `claude.channels.telegram.enabled` on, a tab opened from Slack starts with the Telegram channel like any new Claude tab, and takes the bot over from the session that had it.

### Tests
- `slackInbox.test.ts` (28): token and member ID shapes and the allow-list parser; envelope triage (hello and its connection time, disconnect, other events, shortcuts and modals acked and ignored, allowed and not-allowed members for the shortcut and for Send, empty list); the modal (request box, who/where, a 500-character plain-text preview, the draft id and its validation, the typed request); the response URL host check; Slack markup to plain text (mentions with looked-up names, channels, `!here`, user groups, dates, labelled and bare links, escapes); body fallback to legacy attachments and file links; the permalink (thread replies, bad parts); channel labels and local time; the PTY sanitizer; the prompt with and without a typed request, one-line header fields, and the title. The glue runs against a stub `vscode` (user and workspace settings kept apart, as VS Code does), a fake Socket Mode WebSocket and fetch, and stand-ins for `createPanel` and the editor CLI. Covered: acks, the not-allowed reply, the shortcut opening the modal with Slack's trigger and parking a draft that Send claims, the typed request leading the prompt, a modal that cannot open (Slack told, nothing parked, old drafts swept), a Send with an unknown draft opening nothing, a tab opened here and the prompt typed as one paste after start-up, waiting through a folder-trust prompt, hand-off to the owning window and its claim, the fallback when no window can take it, stale and non-local records swept unopened, a claimed record re-sanitized, a failed hand-off reported to Slack, a missing / empty / UNC folder opening nothing, workspace settings that try to widen the allow-list, move the folder, change the instruction or re-enable the inbox, Slack's disconnect (new socket first, old one closed on its hello, no third connection), a socket replaced while handshaking (closed, its late hello ignored, every socket closed on stop and late frames ignored), an absurd connection time (no reconnect loop), a revoked token or empty allow-list opening no connection, and setup saving the tokens and offering a reload when settings cannot be written.

## [3.29.0] - 2026-10-28

Shorter tab titles, so you can tell many open sessions apart.

### Added
- **Hide the date in tab titles** (`claudeCodeLauncher.tabTitle.hideDatePrefix`, off by default). A tab named `261028_S&OP report` shows as `S&OP report`. The date is matched with the rename prefix format (`renamePrefix.format`, default `YYMMDD_`), or as a bare `YYMMDD`, `YYYYMMDD` or `YYYY-MM-DD` followed by `_`, `-`, `.` or a space, so names given before the prefix was on lose their date too. Months, days and times must be real ones, so a name that starts with an order number or item code (`100000 users`, `999999_x`) keeps it, and a format ending in a token never stops inside a longer number. A title that is only a date is left as it is.
- **Max tab title length** (`claudeCodeLauncher.tabTitle.maxLength`, default `0` = no limit). Longer titles are cut to that many characters and end in `…`. Characters are counted as you see them, so an emoji sequence or a decomposed Hangul syllable (macOS file names) is never cut in half. 1–3 count as 4, so a tab never becomes a bare `…`. The length is counted after a hidden date, and the ⚠ and done / exit markers sit outside the limit, so they always show.
- Both are in Settings › General, under the rename prefix, and apply to open tabs as soon as they change.
- Only the editor tab changes. The session keeps its full name in the Sessions view, the title inside the panel, the rename box, notifications and session links. VS Code shows the shortened text in the tab's hover too (a webview tab has no separate tooltip).

### Fixed
- **A tab that ended or went stuck while its title was blinking lost its mark.** The next blink tick reset the title to the bare name, wiping ` (done)`, the exit code or the stuck ⚠. The blink now undoes only its own ⚠.

### Notes
- VS Code's own `workbench.editor.tabSizing: "fixed"` (with `workbench.editor.tabSizingFixedMaxWidth`) caps the width of every tab, file tabs included, and fades the cut instead of adding `…`. It cannot remove a date; `workbench.editor.customLabels.patterns` only renames file tabs, not webview tabs like the launcher's.

### Tests
- `tabLabel.test.ts` (19): the date matcher (default and custom formats with literal brackets and dots, bare dates, titles it must leave alone, numbers that are not real dates, formats ending in a token, separators after the prefix, a date-only title), the cut (no trailing space, no half emoji or Hangul syllable, the 4-character floor, limits that mean no limit), the two steps together, the panel glue against a stub `vscode` (⚠ and done outside the limit, a settings refresh keeps the done marker, a closed tab is skipped, a throwing setter does not escape), a scan of every source file for a direct session-tab title write, the mark each tab state sets and the blink guard, and the settings wiring. The settings page was also rendered against a stub `vscode` and its script checked with `node --check`.

## [3.28.2] - 2026-10-27

Links in the reader no longer drag.

### Fixed
- **Reader links started a drag.** Pressing a link and moving a few pixels picked it up as a drag, with the link's `vscode-webview://` address as the drag image. Links in the reader (the split pane and the standalone reader tab) now have `-webkit-user-drag: none`.
- **A press that moves is still not a click.** Chrome does not start a text selection from a link either, so without the drag a press that moved and was released on the same link fired a click and opened it. Both readers now ignore a click whose press moved 4 px or more (the point where Chrome on Windows started the link drag, measured), so the same press that used to start a drag opens nothing, and a click, including a wobble of up to 3 px, opens the link as before. Clicks from the keyboard (Enter on a focused link) or assistive tools carry no pointer position and are never ignored. To select a link's text, Alt+drag (Chrome's own gesture) works.

### Tests
- `readerLinkDrag.test.ts` (4): the link rule in both readers, and both guards run for real against stub elements (the panel's link handler cut out of the generated client script, the standalone reader's capture-phase guard out of readerView.js): a click and a 3 px wobble open, a 4 px move opens nothing (the panel still blocks navigation; the standalone guard stops the click before the webview host), and a keyboard click after a mouse press elsewhere opens. Also checked in Chrome with raw CDP mouse input against the generated panel code and the rendered standalone reader page: before, a press-and-move on a link started a drag; now it starts none, and clicks open file and web links.

## [3.28.1] - 2026-10-27

The "Drop files here" overlay is gone.

### Removed
- **Dropping files onto the panel.** Any drag over the panel showed a green "Drop files here" overlay, including a link or a bit of text in the reader pulled a few pixels by accident. The drop itself did nothing: a webview cannot read the path of a file dropped from the OS, and the fallback only sent the drag's `text/plain`, which a file dragged from Explorer or Finder does not carry (and a drag from the VS Code Explorer has no files, so it was skipped as well). Removed the overlay, the drag handlers, the `drop-files` message and `handlers/dropFiles.js`. With no handler in the page, VS Code's own webview drag handling applies again, as in other webviews: a file dragged in from the OS goes to the editor area, and a link dragged inside the reader drops nowhere.

## [3.28.0] - 2026-10-26

Agents tell the launcher themselves when a turn is done or they need you, instead of the launcher guessing from quiet output.

### Added
- **`cli-launcher notify`**: `cli-launcher notify [--event done|attention|info] [<message> | --message-env]` flags the tab (done / attention) and shows a desktop notification with the agent's message; `info` only shows the notification. Any agent can run it, e.g. after a long build.
- **Claude Code tabs report their own turn end.** A new Claude tab starts with `--settings <file>` that adds async **Stop**, **StopFailure**, **Notification** and **UserPromptSubmit** hooks running `cli-launcher notify --from-hook`. The user's own settings and hooks stay as they are (hooks from every settings source run), and async hooks never make Claude wait or change what it does. Stop → done; StopFailure (a turn that ended on an API error — rate limit, overload, auth — which fires no Stop) → needs you, with the error; Notification → needs your input, with Claude's own message ("Claude needs your permission to use Bash"); UserPromptSubmit → a new turn has started. `--from-hook` reads the hook JSON from stdin, prints nothing and always exits 0. Verified end to end: a real `claude -p` with the settings file ran UserPromptSubmit and Stop, which reached the launcher through the `cli-launcher` shim.
- **A tab that has heard from its hooks stops guessing.** The launcher announced a finished turn when output had been quiet for 3 s after 7 s of running. That misfired whenever Claude went quiet mid-turn (a long tool call, a slow reply) — the false "done" notifications. Once a Claude tab receives its first hook signal, quiet output only turns its icon idle, silently; "needs attention" and the toast come from the hooks alone. (Quiet output still settles the icon because an Esc interrupt fires no Stop hook.) Tabs whose hooks never report (other agents, the setting off, an older Claude Code, a workspace whose trust dialog has not been accepted — Claude Code holds settings hooks until then) keep the guess. A restart starts over: the new process has to report before the tab stops guessing.
- **A Stop is confirmed at the next quiet moment.** Another Stop hook can block the stop and keep Claude working (Claude Code's `/goal`, OMC persistent modes such as ralph or ultragoal). So a Stop waits for the quiet that follows it (or 3 s when nothing follows), and is dropped if one unbroken run of output (chunks at most 600 ms apart) lasts 2 s. Claude's own end-of-turn redraws are short, separate bursts and never add up to that.
- **Hooks that arrive out of order.** Each hook is its own process, so on a short turn (an immediate API error, say) the UserPromptSubmit notification can land after the Stop. Every hook notification carries the time its process started; a "new turn" older than the last turn end is ignored. A new turn that no output follows (Esc right away) settles the icon instead of staying "running".
- **The agent's flag stays until you look or a new turn starts.** In a hook tab, Claude's redraws after the turn no longer flip a flagged tab back to running (the running timer used to fire 3 s after a single chunk); focus, the next prompt (UserPromptSubmit), or 2 s of unbroken output (real work, e.g. after you answered from another window) clears it. This applies only to the flag the agent set: a flag the on-screen prompt detector set still gives way when Claude works on after you answer. A notify while you are looking at the tab (tab active, editor window focused) neither flags nor toasts; a notify for a tab whose process has ended only toasts.
- Notification types follow the Claude Code docs: `permission_prompt`, `idle_prompt`, `elicitation_dialog`, `elicitation_url_dialog` and `agent_needs_input` call the user; `auth_success`, quota auto-resume, plugin and other informational types (and types added later) are ignored. A Notification without a type (older Claude Code) still counts. Claude's 60-second "waiting for your input" reminder is dropped only when this turn's end was announced; otherwise it is the fallback.
- **One toast per moment.** A permission prompt is caught by the on-screen detector (~3 s) and by Claude's permission Notification (~6 s); whichever comes second stays quiet (15 s window, both directions, reset when the prompt clears or a new turn starts). A tab's first turn end, toasted by the guess before the tab heard from its hooks, is not toasted again by the Stop. Only a turn end (Stop, StopFailure) counts as announcing the turn, so a permission prompt inside it does not silence the 60 s reminder if the Stop is lost.
- `cli-launcher notify --help` prints the usage instead of notifying. The hook settings file is rewritten only when missing or different (atomically). Hooks are not added on Android (VSCodroid, unverified there) or when the settings path holds characters cmd.exe would re-parse.
- Desktop notifications from an agent show the tab title and the agent's message (punctuation kept, control characters dropped, 200 characters). The text reaches the toast through environment variables (Windows) or script arguments (macOS), never inside the PowerShell / AppleScript source: an agent's message is untrusted, and PowerShell also ends a single-quoted string at typographic quotes (‘ ’), so escaping `'` alone would have let `x’; <command>` run. Checked on Windows with breakout payloads (typographic quote, `$()`, backtick): nothing ran, the toast showed.
- Setting `claudeCodeLauncher.agentCli.claudeHooks` (default on). Needs `claudeCodeLauncher.agentCli.enabled`; not in tmux/psmux tabs.

### Known limits
- A blocked Stop is recognised by the output that follows it. A continuation that stays silent for 3 s right after the blocked Stop (rare: it starts with a long tool call that prints nothing) can still be announced as done.
- Agent-team teammates that run as separate Claude processes with the same settings would also report their Stop to the lead's tab (not observed; teammates are not started with the launcher's `--settings`).

### Tests
- `agentNotify.test.ts` (22): hook input mapping (Stop, StopFailure, UserPromptSubmit, the Notification types), the plan per tab (alive, announced, viewing), the pending-Stop rule (a redraw burst or spaced bursts keep it, one unbroken 2 s run cancels it), turn ends and stale "new turn" ordering, output runs, the dedup window, the hook settings, the CLI over a real pipe server (`notify`, `--message-env`, `--help`, `--from-hook` silent and 0 on every path), the real `sh` shim reading the hook's stdin, toast text never inside the PowerShell / AppleScript source (breakout payload), the settings file kept current, and wiring guards for the tab state machine in createPanel and restartPty. Reviewed three times (code-reviewer; final APPROVE). Full suite passes (713 Node tests + 2 platform skips, 64 vitest).

## [3.27.0] - 2026-10-26

Recent Sessions lists every ungrouped session, split by period, instead of only the 30 newest.

### Changed
- **Recent Sessions is split by period**: Today, Yesterday, Previous 7 days, Previous 30 days, then one folder per month, and per year past twelve months (labels follow the editor language: `September 2026` / `2026년 9월`). Each period shows its count; Today opens by default when Recent Sessions is expanded. Applies to every session view (Claude, the unified Sessions view, Kiro, Codex, Grok, gjc, Chief, Antigravity).
- **Older Claude sessions are listed again.** The Claude view loaded only the 30 newest ungrouped sessions (plus grouped ones), so anything older was not reachable from the tree at all. On a vault with 378 session files, Recent Sessions went from 30 to 331. Sessions past the newest 30 are only stat'ed when the tree refreshes, and their titles are read when you open their period. That reading yields to the editor every 5 files, so opening a 107-session month no longer holds the thread that pumps every terminal (longest single block ~30 ms, ~190 ms with 20 files per step); it is cached afterwards. Tree refresh time is in line with the flat list.
- **Subagent transcripts are no longer listed as sessions.** Older Claude Code versions kept `agent-<id>.jsonl` subagent transcripts beside the sessions (22 of the 378 files on that vault). Their first message is "Warmup" and `claude --resume agent-…` fails, so they are skipped everywhere.
- A session nested under another (either side of the pair) is loaded up front, so nesting an older session under a listed one, or the reverse, keeps both visible. Nested sessions have their own cap (100), separate from grouped sessions'.
- Move Up / Move Down and drag-to-reorder work on older sessions and stay inside the period the session is listed in.
- A session search also finds older sessions whose titles are already known (saved, or read when their period was opened), without reading any file for it (a saved-title hit is built from the saved title alone).
- Sessions without a timestamp go to a **No date** period at the end instead of Today. The 7- and 30-day boundaries are calendar days, so a daylight-saving change does not shift them.
- A period's count can include a session with nothing to show (no title and no user message) until the period has been opened once. After that, the title cache knows it is empty and the count drops it.
- Period expand state has its own key (`period:<key>`), so a custom group named "Today" or "2025" does not open and close with the period.
- Dropping a session on a period node ungroups it, the same as dropping it on the Recent Sessions header.
- The session title cache holds 2000 entries (was 200), so opened periods stay cached across refreshes.
- Setting `claudeCodeLauncher.recentSessions.groupByPeriod` (default on). Off restores the flat list of the 30 newest.

### Fixed
- **Trash did nothing on Gajae (gjc) sessions.** Two bugs stacked. In the Gajae Sessions view (and the other per-agent views: Codex, Grok, Chief, Antigravity) the Trash command read `item._agent`, which only the unified Sessions view sets — those leaves carry `_agentMode` — so it returned without doing anything. In the unified view the session file did move to `<sessions>/trash/`, but the gjc listing walks every folder under `<sessions>`, so the trashed session was listed again. The command now reads either field, and gjc and Grok listings skip `trash/`. gjc's sibling `<stem>/` folder (tool logs, resident cache) goes to the trash with the transcript.
- **Trash did nothing on Grok sessions either**: it moved only `updates.jsonl` out of the session folder, and the `summary.json` left behind kept the session listed (and every trashed `updates.jsonl` overwrote the previous one in `trash/`). It now moves the folder, found by id even when it has no `updates.jsonl`.
- **Nested Gajae, Codex and Antigravity sessions had no Trash button** (their menus matched only top-level leaves; Grok and Chief already covered nested ones).
- **Trashing a name that is already in the trash** no longer overwrites the earlier file or fails on a folder; the new one gets a numeric suffix. The transcript moves before gjc's sidecar folder, so a locked transcript does not strand its tool logs in the trash.
- **Opening a gjc session that was trashed or deleted** (from a link, a Burst todo or a saved tab) now says so. It used to fall back to `gjc -c`, which continued whatever session was most recent in that folder.

### Tests
- `sessionPeriods.test.ts`: day boundaries at local midnight (future mtimes count as today, missing ones go to No date), calendar-day 7/30-day boundaries, month and year buckets, bucket order, labels per locale; then a real `SessionTreeDataProvider` over a fake Claude project folder with 41 sessions and a subagent transcript: every ungrouped session reachable by period, older periods built only on expand and sorted newest first, an untitled session dropping out of the count after its period was opened, grouped sessions kept out, `agent-*.jsonl` never listed, nesting with older sessions in both directions, Move Up on an older session staying in its period, search over known titles, the period expand key, the flat setting, unified-view markers on lazily built leaves, and drop behaviour. Kiro and Antigravity tree tests read Recent Sessions through its period nodes. Reviewed (code-reviewer), findings addressed. `agentTrash.test.ts`: gjc and Grok listings skip `trash/`; real moves of a gjc transcript plus its sidecar folder and of a Grok session folder (including a summary-only one), name collisions for files and folders, the Trash command reading `_agentMode`, nested-session Trash menus in every per-agent view, and no `gjc -c` fallback for a session that is gone. Full suite passes (691 Node tests + 2 platform skips, 64 vitest).

## [3.26.0] - 2026-10-26

Agents running in a launcher tab can get a link back to their own session, so a todo they file in Burst (or a note, or a PR) carries the way back.

### Added
- **`cli-launcher` command for agents.** Every tab the launcher starts gets `cli-launcher` on its PATH, so the agent inside (Claude Code, Codex, gjc, Kiro, Grok, Chief) can run it from its shell tool:
  - `cli-launcher link [--markdown | --json] [--title <text>]`: the resume deep link for this tab's session (the same link as Copy Session Link). `info` is `link --json`.
  - `cli-launcher rename <title>`: renames the tab and its session in the Sessions view, the same as Rename Tab.
  - `cli-launcher tabs [--json]`: open launcher tabs with their agent, title and link; the caller's tab is marked.
  - `cli-launcher open <link | session-id> [--agent <id>] [--cwd <dir>]`: asks to resume a session. An already open tab is focused at once; anything else shows a notification and resumes only when the user clicks **Open** (it spawns an agent CLI, maybe an editor window, so an agent cannot do it on its own). The resume goes through the deep-link path (a session from another folder goes to that folder's window).
  - Exit codes: 0 ok, 1 refused, 2 usage, 3 not inside a launcher tab.
  - On Windows cmd/PowerShell, text containing `& | < > ^ %` must not go on the command line: cmd re-parses the arguments of any `.cmd`, and PowerShell 5.1 passes `a&b` unquoted, so the rest runs as a command. Every session link has `&` between its parameters. Put a title in `CLI_LAUNCHER_TITLE` and pass `--title-env` (`link`, `rename`), a link in `CLI_LAUNCHER_LINK` and pass `--link-env` (`open`). Environment variables reach the CLI untouched and in Unicode.
- **A command rather than an MCP server.** Every hosted agent has a shell tool that inherits the PTY environment, so one command works in all of them with no per-agent registration and no tool schema in every prompt.
- **How a tab finds its own session.** Each PTY gets `CLI_LAUNCHER_TAB` plus the window's IPC endpoint (`CLI_LAUNCHER_IPC`, a named pipe on Windows, a unix socket in a per-user 0700 directory elsewhere) and a per-activation nonce. The command asks the window, which knows the tab's live session id. Kiro, Codex, Grok and gjc only get a real id after their first transcript write; the request runs that tab's discovery once instead of waiting for the reader's next poll, and a tab that has not written yet gets a "no session id yet" error instead of a link that would resume the wrong session. In a Claude tab the command prefers `CLAUDE_CODE_SESSION_ID`, which Claude Code exports to its tools and which follows `/clear` where the launcher's copy does not.
- **Link titles**: `--title`, else a name the user gave the tab, else the Sessions view title, else the agent's own auto-title. Burst shows the link's `title` as the chip label.
- **Runs on the editor's runtime.** The `sh` and `cmd` shims in `bin/path/` start `bin/cli-launcher.js` with the editor binary as Node (`ELECTRON_RUN_AS_NODE=1`), so no Node install is needed. Only the shims are on PATH, not `chief-repl.js`, which Windows would hand to Windows Script Host through `PATHEXT`. `.gitattributes` keeps the `sh` shim LF on Windows checkouts and the `cmd` shim CRLF. `--json` output escapes non-ASCII, so a Korean title survives PowerShell and cmd reading the pipe in a legacy code page.
- **Fallback**: when the window cannot be reached, `link` in a Claude tab is built from `CLAUDE_CODE_SESSION_ID` and the tab's cwd and editor scheme, with a warning on stderr.
- **Env names avoid `KEY`, `SECRET` and `TOKEN`**, the words Codex's default `shell_environment_policy` strips from its shell tool's environment. `CLI_LAUNCHER_*` inherited by the editor itself (a window opened with `code .` from inside a tab) is dropped before a tab gets its own, so a tab never points at another window's endpoint.
- **Not in tmux/psmux tabs.** A multiplexer session takes the multiplexer server's environment rather than the client's, so a second multiplexer tab would have answered as the first one. Those tabs get no `cli-launcher`, and on tmux the session command runs under `env -u CLI_LAUNCHER_IPC -u CLI_LAUNCHER_NONCE -u CLI_LAUNCHER_TAB`, so a tmux server started from inside a launcher tab cannot hand that tab's identity to a new session.
- **The Open prompt shows link text plain.** VS Code notifications render `[text](target)` as a clickable link (command targets included), so the agent's title, the tab title and the folder are stripped of brackets, control and bidi characters and capped; the folder comes before the title so a long title cannot push it out of view. The deep-link warnings use the same cleaning.
- **Git Bash**: the `sh` shim turns off MSYS path conversion (`/plan` stayed `/plan` instead of becoming `C:/Program Files/Git/plan` on the way to a Windows program) and converts its own script path with `cygpath`. `open --cwd` accepts relative and Git Bash paths (`/c/dev/x`).
- **Unix socket directory**: refused when it is a symlink or someone else's (a shared `/tmp` could have it planted), instead of followed.
- Setting `claudeCodeLauncher.agentCli.enabled` (default on). Takes effect after a window reload.

### Fixed
- **Session links with a network or relative folder are refused.** A resume link (clicked, or from `cli-launcher open`) whose `cwd` is a UNC path (`\\host\share`, `//host/share`) or not absolute is now ignored with a warning before anything touches the path. Merely checking that a UNC folder exists sends the user's NTLM credentials to that host, and a link can come from anywhere. This applies to the v3.22.0 deep-link handler as well.
- **Session links percent-encode `! ' ( ) *`.** `encodeURIComponent` leaves them alone, so a title such as `1) 정리` ended a Markdown link early. Links built by earlier versions still parse.

### Tests
- 43 cases in `agentCli.test.ts`: PATH prepending (Windows key case, duplicates, already present), the env a tab gets and dropping inherited variables, endpoint shapes, a symlinked socket directory, dispatch auth/version/unknown-op/error mapping, one dispatch per request even when more data follows, session lookup per agent (pending, on-demand discovery for the caller's tab only, the Claude id hint applying to Claude tabs only, title override and cleaning), rename (including Claude's live id after `/clear`), tabs, open (link, bare id, unknown agent, UNC/relative/control-character folders, focus vs. confirmation), link encoding, the real CLI against a real pipe server, `--title-env` and `--link-env`, notification text cleaning, exit codes, the offline fallback, the `sh` and `cmd` shims spawned for real with Korean and path-like arguments, shim line endings, the vscode glue with a stub `vscode` (title precedence, disabled setting, a listening server, the Open prompt with agent text kept out of notification links, the deep-link handler refusing UNC folders), and wiring guards for every PTY spawn. Full suite passes (664 Node tests + 2 platform skips, 64 vitest).

## [3.25.0] - 2026-10-15

Markdown links open in NoteWise when it's installed, and a fresh sidebar shows only Sessions.

### Changed
- **`.md` file links default to `auto` instead of Obsidian.** On `auto`, a `.md`/`.markdown` link opens in the NoteWise Markdown Editor whenever that extension (`rockuen.notewise-editor`) is installed and enabled, even if `workbench.editorAssociations` maps `*.md` elsewhere. Without NoteWise it opens in the IDE's default editor for the file (`vscode.open`, which does follow `workbench.editorAssociations`). Obsidian is still available as an explicit choice.
- **New `default` method ("IDE Default" in Settings → File Associations)**: the IDE's default editor for the file type, where `editor` always opens the text editor.
- **An explicit `notewise` association no longer fails when NoteWise is missing.** It falls back to the IDE's default editor instead of calling `vscode.openWith` on a view type nobody registered, and a failed open now shows a warning instead of an unhandled rejection.
- **Quick Actions and CCG start hidden on first install.** Both views declare `"visibility": "hidden"`, so a new install shows only the Sessions view; either can be turned back on from the view container's `⋯` menu. Both session view layouts carry new session and settings in their title bar (the split layout's Claude Sessions view gains the settings gear). Existing installs keep their current layout: VS Code saves a shown/hidden flag per view, and a saved flag wins over the initial state.

### Fixed
- **The settings panel froze every File Associations default into `settings.json`.** VS Code merges an object setting with its default, but the panel saved the whole merged map on every add or delete. Anyone who ever edited the list kept the defaults of that day for good, so a later default change (like `.md` above) never reached them, and deleting a default entry did nothing because the merge brought it back. The panel now stores only entries that differ from the defaults, and a deleted default as `null`.
- **One-time migration of a frozen map.** On activation, a Global `fileAssociations` that holds every pre-3.25 default key (as the old panel wrote it) with `.md` still `"obsidian"` is reduced to the entries that differ from today's defaults, so `.md` follows the new `auto` while the user's own additions and changes stay. A map missing any of those keys, a hand-written `{ ".md": "obsidian" }`, or one whose `.md` is already something else is left as it is.
- **The panel no longer copies workspace-level File Associations into user settings.** It listed the merged value (default + user + workspace) and saved it to Global; it now lists and saves default + Global only.

### Tests
- 18 cases in `openMethod.test.ts`: `auto` `.md` with and without NoteWise, a missing or `null` entry behaving as `auto`, `.markdown`, explicit choices kept, the `notewise` fallback, non-markdown extensions untouched; override-only storage (changed, added and deleted entries); the migration and the maps it must not touch; the legacy snapshot differing from today's defaults only in `.md`; the package.json defaults (`.md` = `auto`, both views hidden, both session layouts keeping new session + settings); and the real `openFile.js` run against a stub `vscode` for each route, the failure warning and the migration write. Full suite passes (622 Node tests, 64 vitest).

## [3.24.1] - 2026-10-08

Big sessions no longer stall the terminals while a reader is open.

### Fixed
- **An open reader re-parsed its whole session file on every change, on the thread that pumps terminal output.** The reader (split pane and standalone) re-renders whenever its session jsonl changes, and each render read and `JSON.parse`d the entire file synchronously on the extension host thread, which is also the thread that moves every terminal's PTY output to its webview. Files over 2 MB were not even cached (v3.5.6 dropped them to save memory), so a long session paid the full price on every 1 s poll for as long as its agent was writing: 0.5 s per render at 25.7 MB, about 1 s at 47 MB, and every terminal stalled for that long each time.
- The reader now parses incrementally. Agent transcripts are append-only, so a cached entry remembers how far into the file it has parsed and reads only the bytes appended since. The entry keeps the extracted reader messages instead of the parsed lines (a 25.7 MB session reduces to 213 messages), so big files are cached again without the memory that v3.5.6 avoided. One appended turn now costs a read of that turn plus a few KB of checks instead of the whole file, and the first parse of a file is also about twice as fast because bytes are split on newlines before decoding.
- Append-only is checked, not assumed. An entry keeps the first 4 KB of the file and the 256 bytes before its offset, and both must still be on disk before it reads on. A file that is the same size with a new mtime was rewritten in place, and a shrunk one was truncated; either is parsed again from the start. Size and mtime come from the open file descriptor, and the same two windows are compared again after reading, so a writer that replaces the file mid-read cannot leave a shifted parse that later checks would accept. A half-written last line waits for its newline, and a complete record without one is accepted once it parses.
- **The session tree re-read every Codex rollout's first line on every refresh.** `session_meta` was read fresh (64-256 KB per rollout) each time, unlike the first user message beside it, which was already memoized. With 81 rollouts that was 0.6 s per tree refresh (1.8 s cold), and the tree refreshes on every tab state change. It is now memoized per rollout: 91 ms. A read that fails (a scanner briefly holding the file) is not memoized, so the session cannot drop out of the tree until the file next grows.

### Changed
- Each reader extractor is now an accumulator (push one line, read the messages so far), so the incremental cache and the one-shot `_extract*Messages(lines)` helpers share one parser per agent. Codex keeps the legacy and current turn shapes side by side because which one wins depends on the whole file; grok keeps its open chunk run between reads.
- `extractAiTitle` always reads the v3.21.3 head/tail window. It used to answer from the reader's whole-file parse when one was cached, so the same file could yield two titles depending on whether a reader had it open, and the tree keeps whichever it saw first.

### Notes
- On the reporting machine the larger share of the stalls came from another extension in the same extension host. Its diagnostics log showed the host blocked for up to 120 s at a time, and 661 s within one 10-minute window, and the CPU profiles VS Code saved during those stalls were dominated by NoteWise's calendar re-indexing the workspace (a 4-15K file `findFiles`) on every file create, change and delete, with no debounce. That is fixed in notewise-editor 0.1.56. The launcher's own share in those profiles was small; the reader cost above grows with the size of the open session.

### Tests
- 16 cases in `incrementalReader.test.ts`: growth matching a cold parse; a half-written line shown only once complete; an unterminated complete record accepted and not repeated; Korean text straddling the 4 MB read-chunk boundary; **a one-line append to a 4.8 MB file reading only that line plus a constant amount of checks** (the previous implementation read 4.9 MB); a shrunk and a same-prefix-length rewritten file; a same-size in-place rewrite; an edit near the start that only the head check can see; returned arrays not mutated by later appends; ai-title following appended renames and giving the same answer with or without a cached parse; a gjc header title written later; codex dropping legacy turns once a current-shape turn arrives; a grok chunk run split across two reads; the codex `session_meta` cache following a replaced rollout; and a transient read failure not being remembered.
- Old and new extraction were compared on 1,659 real sessions (2.4 GB, all six agents): identical messages, titles and turn counts. A randomized test growing files in byte splits that cut through lines, multi-byte characters and CRLF endings, with the read chunk, head and probe windows forced down to 1 byte, matched a cold parse in all 8,565 checks. Full suite passes (604 Node tests, 64 vitest).

## [3.24.0] - 2026-10-04

Runs on Android, inside VSCodroid.

### Added
- **The extension can now be installed on VSCodroid** (VS Code ported to Android). VSCodroid asks the marketplace for the `alpine-arm64` build, because a glibc binary cannot start in an Android app process. The launcher published only `win32-x64`, `darwin-arm64` and `linux-x64` with no universal fallback, so the marketplace had no version for that platform and the install simply failed. CI now also builds `alpine-arm64`.
- **node-pty falls back to the editor's own copy.** No node-pty binary the extension could ship loads in VSCodroid's Bionic Node, but the editor carries one built for exactly the platform it runs on, because its terminal needs it. When the bundled module fails to load, `src/pty/loadNodePty.js` loads the one under `vscode.env.appRoot` (`node_modules` on a server build, `node_modules.asar` on Electron desktop). The `alpine-arm64` build ships no node-pty binary at all, so the fallback is the path there. All three former `require('node-pty')` sites go through it.
- **Agents launch through the shell on Android.** SELinux refuses `execve()` of anything under the app's files directory, so VSCodroid's `claude` is a bash function, defined through `BASH_ENV`, that hands the CLI bundled in Anthropic's Claude Code extension to a loader. It is not a file on PATH, so the launcher's `claude --version` probe found nothing. On Android every agent resolver now asks `$SHELL` whether it knows the command (`command -v`) and launches it as `$SHELL -c '<cli> "$@"' <cli> <args…>`, so the launcher runs exactly what the terminal runs and the arguments arrive untouched as `"$@"`. Probes are cached for 30 s per command: `listAgents()` runs all six resolvers and activation calls it several times, which on a phone would otherwise be dozens of blocking bash startups in a row.
- On Android a missing `claude` now says to install the Claude Code extension (`anthropic.claude-code`) and opens it in the Extensions view. Suggesting `npm install -g` there would install a CLI that cannot run.

### Fixed
- gjc Telegram notification commands dropped `resolved.args` and ran the bare resolved binary. That is harmless on desktop, where the args are empty, but on Android it ran `bash daemon status …`.

### Notes
- Requires the Claude Code extension installed in VSCodroid; that is where VSCodroid's `claude` command gets its CLI.
- Other agents (Codex, Kiro, Gajae, Grok, Antigravity) use the same shell route and appear only if `command -v` finds them in VSCodroid's shell. None of them ship an Android build today.

### Tests
- 11 cases in `androidCompat.test.ts`: a real bash function receiving the caller's args (spaces included) as `"$@"`; an unknown command resolving to null; the probe cache answering without a second bash; the Android branch running ahead of `~/.local/bin`; every resolver opening with it; the node-pty fallback order (bundled → `node_modules` → `node_modules.asar` → rethrow the bundled error); a guard that node-pty still loads its binary at require time off Windows, since the fallback depends on that; a guard that nothing in `src` requires node-pty directly; and the CI `alpine-arm64` job. Full suite passes (588 Node tests, 64 vitest).

## [3.23.1] - 2026-09-12

Scrolling up in a terminal pane stays scrolled up.

### Fixed
- **Scrolling back through a terminal pane was undone by the next line of output.** With the reader off, the panel pinned the terminal to the bottom after *every* PTY chunk, so wheeling up to re-read an earlier answer lasted only until the agent printed its next line — which, for a running agent, is constantly. The pin came from a flat `PIN_TERMINAL_TO_BOTTOM = true`, which made the "was the user at the bottom?" probe the code already ran dead code: `shouldPinTerminal()` short-circuited before ever looking at it.
- The terminal now follows the live bottom only while the viewport is already parked there, which is what a terminal normally does: scroll up to pause the follow, scroll back down to resume it. The position is re-probed before every write, so resuming needs nothing but scrolling back to the bottom. This restores what v3.10.4 did for kiro before v3.12.0's blanket pin covered it over.
- **Every refit now restores the bottom itself, which is what the pin was really doing.** v3.12.0 added the pin for "stale upper rows after output/resize", and that symptom belongs to the refit paths, not to output: a `fitAddon.fit()` reflows scrollback and can leave the viewport off the bottom, and the pin was silently correcting that on the next chunk. Five refit paths had no guard of their own — font size, font family, the settings split-ratio slider, the split-ratio clamp, and `fitTerm()`, which backs splitter drags **and the terminal auto-expand that fires when an interactive prompt appears**. Without the pin behind them, a reflow there would have stranded the user above a `/model`-style menu with no way back except the scroll button. All of them now probe before the fit and restore the bottom when that is where the user was; four share one `refitTerminal()` helper, and `fitTerm()` probes outside its rAF because by the time the frame runs the layout has already moved.
- **The scroll-to-bottom button now appears exactly when the follow is paused.** It judged position with a 10px threshold while the follow policy compares buffer rows, so the two could disagree by a row — the follow stopped while the only affordance that resumes it stayed hidden. Both now use the same probe, and output re-checks it, since new rows can change the answer without firing a DOM scroll event.

### Notes
- No carve-out was needed for full-screen TUIs or for grok, and the earlier draft of this entry claiming one was wrong on two counts. Full-screen TUIs are not all scrollback-less — kiro renders a full-screen frame in the *normal* buffer with the standard 5000-line scrollback (v3.10.4) — and where scrollback genuinely is absent (the alternate screen, grok's `scrollback: 0`) the pin happens for free: xterm sizes such a buffer to exactly `rows`, so `ybase` never leaves 0 and the probe reads "at the bottom" on every call. An explicit branch for those cases would have been unreachable code.
- Reading the buffer is not the approach that failed in v3.7.3/v3.7.13. That one tracked scroll intent through the `onScroll` **event**, which a TUI's own redraw fires exactly as a user's wheel does — indistinguishable, so the follow flag flipped off and kiro stuck at the top. The buffer state is unambiguous: `ydisp < ybase` is reachable only through `BufferService.scrollLines(negative)`, whose callers are all real user input (viewport wheel, PageUp/PageDown, selection drag, accessibility, public API). Escape sequences go through `scroll()`, which moves `ydisp` up together with `ybase` and never sets `isUserScrolling`.

### Tests
- 13 cases in `terminalScroll.test.ts`. The one that matters most walks **every** `fitAddon.fit()` in the client and fails unless it probes the viewport first and restores the bottom after — the initial fit, which runs before any output exists, is the single documented exception. Removing any one guard makes it fail (verified). The rest: a scrolled-up viewport not being dragged down, a bottom-parked one following, the resume path, the unknown-position fallback, the policy running for real per agent rather than being string-matched, inline-safety of the embedded function (no backticks, interpolation, or `require`), guards that the hard-pin constant is gone and that nothing short-circuits past the probe, the reader toggle going through the shared helper, the scroll button and the write callback sharing the probe, and a `node --check` parse of the rendered client per agent. Full suite passes (577 Node tests, 64 vitest).

## [3.23.0] - 2026-09-08

Pick a gjc model profile from the launcher — and see what it binds before you pick it.

### Added
- **The gjc picker now offers model PROFILES, not just single models.** gjc bundles roles into profiles (default/executor/architect/planner/critic) published in a signed registry, and until now the launcher could only pass a single fuzzy `--model`; the profile — which is what a session actually starts on — was reachable only by editing gjc's own config. `Gajae (gjc): Select Model / Subscription…` lists the registry's profiles above the single-model catalog, grouped by subscription, and saves the choice to `claudeCodeLauncher.gjc.profile`, passed as `gjc --mpreset <id>` on fresh sessions. A resume keeps the session's own choice, as before.
- **Each profile shows the model it binds for the default role.** "Codex Pro" reads `default: openai-codex/gpt-5.6-sol:medium` in the list, so the profile that a ChatGPT Plus account cannot serve is visible as such before it is picked rather than after a session fails to start.
- **Profiles are annotated with the account state of the providers they require** (`openai-codex ✓`, `grok-build ⊘`, `anthropic ✗`), read from `gjc accounts list --json` against the same agent dir the session will use — project-scoped storage has genuinely different account state from the user-global home. A profile with no usable account for anything it requires is flagged outright, since that is gjc's "requires credentials for: <provider>" startup failure, not a slow session.
- The default list is limited to profiles for subscriptions this machine has an account row for (a revoked row still counts — it is still your subscription); `Show all profiles…` opens the full registry. With no account state readable at all, the whole registry is offered rather than the provider-agnostic handful.
- `gjc.profile` combines with `gjc.model`: verified against gjc 0.16.6, `--mpreset codex-eco --model opus` answers from Claude, so the profile sets every role and the single model overrides the default one.

### Tests
- 10 new cases: registry parsing (the active revision rather than the newest, fallback-chain bindings, interchangeable provider groups, missing ids, corrupt JSON), the real-home fallback for a project home with no registry yet, account state (a live row beating a revoked one, an enabled row with a failed probe counting as unusable, an absent provider staying absent), the annotations shown for usable/revoked/combo/agnostic profiles, list filtering, picker item construction (one separator per subscription, the saved profile marked), and a wiring guard that keeps `--mpreset` inside the fresh-session branch. Full Node suite passes (564 passed, 1 platform skip).

## [3.22.1] - 2026-09-08

gjc launches on the model profile you actually use.

### Fixed
- **Every launcher-spawned gjc session died at "warming workspace" with `This ChatGPT Codex account cannot use model "gpt-5.6-sol"`, while the same gjc started fine from a terminal.** Project-scoped storage gives gjc its own agent dir (`GJC_CODING_AGENT_DIR`) and seeds it from `~/.gjc/agent`, `config.yml` included — and that file carries `modelProfile.default`. The seed is copy-if-absent, so the project copy froze on whatever profile was active when the dir was first created: `codex-pro`, whose `default` role binds `openai-codex/gpt-5.6-sol:medium`. The real home had since moved to `grok-build-pro`, so a terminal session never touched Codex, while the launcher asked a ChatGPT Plus account for a model it cannot serve on every single launch. gjc's model registry raises that error from `resolveModelChainWithAuth` before the session exists, which is why the pane stopped at "warming workspace" instead of showing a session.
- `config.yml` now mirrors the real home whenever the real home has changed, tracked against a seed copy of what was last mirrored (`.config.yml.seed`, kept beside the agent dir so it stays out of the tree gjc scans). An mtime comparison — the strategy used for Codex credentials — cannot work here: gjc rewrites its own config on launch, so the project file is almost always the newer one and the real home's edits would never win. Comparing against the seed also leaves a config change made inside a launcher session alone for as long as the real home is untouched.
- Installs already stranded on a stale profile heal themselves on the next launch: no seed file means the real home counts as changed, so the existing copy is refreshed instead of trusted.

### Tests
- 3 new tests: real-home changes propagating over a newer project file, project-local edits surviving an unchanged real home, a lost project copy being re-mirrored, a missing real config being a no-op, self-healing a pre-existing stale copy with no seed, and a wiring guard that keeps `config.yml` out of the seed-once copy list.

## [3.22.0] - 2026-08-31

Session deep links — one click from anywhere reopens that exact session.

### Added
- **Copy a link to any session and click it later from outside the editor.** `Copy Session Link` on the session tree's right-click menu (all agents) and a 🔗 button in the panel toolbar put a `<scheme>://rockuen.cli-launcher-for-claude/resume?agent=…&session=…&cwd=…` link on the clipboard. Clicking it anywhere the OS handles URIs — a Burst todo link, a note, a chat message — opens the editor and resumes that session. The scheme comes from `vscode.env.uriScheme`, so a link copied from VSCodium opens VSCodium, and from VS Code opens VS Code.
- **The link lands in the window that owns the session's folder.** VS Code hands a URI to one window (the last focused) and gives extensions no way to message another. The receiving window resumes the link itself when the session's cwd is inside its own workspace; otherwise it parks a pending record in globalStorage and launches the editor CLI on that folder — which focuses the existing window for it, or opens a new one. The window that owns the folder then claims the record, via an `fs.watch` when it was already running or during activation when it was just opened. Claiming is the file `unlink`, so two windows on overlapping folders cannot both act, and a record older than 60s is ignored rather than replayed.
- An already-open tab for the linked session is revealed instead of spawned a second time — a duplicate tab would put two PTYs on one transcript.
- The launcher CLI is discovered by scanning the editor's `bin/` (`code` / `codium` / `cursor` are all found, `*-tunnel*` never is) rather than hardcoding a product name, with the editor executable as fallback and `open -a` on macOS.

### Security
- Session ids in a link are validated against `[A-Za-z0-9._@:+-]{1,200}` before they can reach a resume spawn — a path separator or `..` is refused on both the build and the parse side. An unknown `agent` falls back to `claude` rather than reaching the spawn path.
- The `cwd` in a link never reaches a shell. Anything on the machine can fire a URI, and quoting a path into a `shell: true` spawn would have made `cwd=C:\dev" & calc & "` a command injection. Windows now spawns the editor executable directly with the folder as an array argument (no `.cmd`, so no shell), POSIX spawns the launcher script the same way, and either path first requires the value to be an existing directory. The spawn also drops `ELECTRON_RUN_AS_NODE` from the inherited env — the extension host carries it, and a child that keeps it starts in Node mode and shows no window.

### Tests
- 32 new cases across link round-trip (Windows drive paths, spaces, Korean titles, `&` in titles, malformed percent-escapes), rejection rules, window routing (nested folders, the `burst` vs `burst2` prefix trap, Windows case-insensitivity, multi-root), pending-record claiming (TTL, wrong folder, missing fields), and CLI discovery. Full Node suite passes (550 passed, 1 platform skip).

## [3.21.6] - 2026-08-31

Codex Reader reliably catches the final answer on Windows.

### Fixed
- **The Reader updated throughout a Codex turn but consistently missed the final answer.** Live Windows rollouts were observed growing from 1.55 MB to 1.67 MB while their mtime stayed frozen; atime had advanced beyond that stale mtime. chokidar 3's polling backend detects the size delta, emits it on `raw`, and then suppresses the public `change` event because mtime did not change and atime is newer. The Reader listened only for `add`/`change`, so the last append could be present and fully parseable on disk without ever triggering a final render.
- Both the split-pane Reader and the standalone Reader now use a narrowly filtered `raw` fallback that schedules a render only when the file size actually changes. Normal `add`/`change` handling remains intact. The standalone Reader also performs one render when its watcher establishes the initial file baseline, closing the race where the final append lands between the initial read and watcher readiness.

### Tests
- Added regression coverage for frozen-mtime size growth, malformed/metadata-only raw events, and schedule deduplication. Live extraction from a completed current Codex rollout still returns all 31 visible messages and ends on the assistant answer.

## [3.21.5] - 2026-08-27

Saved Claude accounts stop going dead after repeated switching.

### Fixed
- **A saved account eventually stopped loading while the other kept working.** `syncActiveProfile()` re-snapshots the live credentials into the slot they belong to, and its own docstring says it should run "on every `~/.claude/.credentials.json` change" — but nothing ever drove it. The only callers were the switcher's own UI actions, so a slot stayed byte-current only while the user kept driving switches through the launcher. Anthropic rotates refresh tokens single-use: leave an account any other way — `claude /login` in a terminal, or simply enough time for the CLI to rotate in the background — and that slot keeps a refresh token the server has already revoked. The profile stays listed and switchable and just will not authenticate. The active profile is now re-synced on a 5-minute sample and whenever the window regains focus, so the outgoing account's snapshot is current before the user switches away from it.
- **Switching could silently overwrite one saved account with another.** `updateProfile()` replaces a slot's credentials *and* its stored identity, so one wrong slug resolution converts a saved account into a duplicate of the live one — irreversibly, since the original tokens are then gone. `getActiveProfileSlug()` could produce that wrong slug: for snapshots predating `accountUuid` it fell back to matching on `.claude.json`'s top-level `userID`, and that field is device-stable, not account-distinct. Verified on a real install — two saved accounts with byte-identical `userID`, differing only by `accountUuid` and email. With two such slots the old code matched both, sorted by `savedAt`, and returned whichever was saved last.
- Unattended writes now require the live identity to positively name the slot (`accountUuid`, else email); `userID` never counts on its own, and absence of evidence is not confirmation. Ambiguity resolves to "no match" — a stale slot is inconvenient and re-savable, a mismatched one is unrecoverable. Duplicate slots for a single account still resolve normally, since every candidate is the same account. `updateProfile()` additionally refuses any write whose live identity positively contradicts the slot, returning a new `identity-mismatch` error; that also covers Claude CLI's `/login` window, where `.credentials.json` holds the new account while `.claude.json` still names the previous one and the opaque `sk-ant-oat01-…` token offers nothing to contradict it.

### Tests
- Added cross-account clobber coverage (device-stable `userID` ambiguity, both slots left intact, email cross-check still matching, refused and permitted `updateProfile` writes) and auto-sync behaviour (no work during activation, delayed first run, repeating cadence, focus-triggered sync, failure swallowing, disposal). Full Node tests (513 passed, 1 platform skip) and Vitest (64 passed) pass.

## [3.21.4] - 2026-08-26

Codex Reader answers, Codex session titles, and per-pane Ctrl+Wheel zoom.

### Fixed
- **The Reader showed the prompt but never the answer.** A reader render that lands while its panel is hidden only marks itself pending; the flush happens when the panel comes back. That flush sat inside the "drain buffered PTY output" branch, so it ran only when the panel *also* had bytes waiting. Codex exposed it: it writes its rollout twice per turn (once when the user's message completes, once when the agent's does), so losing focus during a reply dropped the single event carrying it and nothing fired again — the turn was over and the file stopped changing. The Reader sat on the prompt with no answer under it, permanently. Claude Code masked the same bug by flushing its jsonl far more often. Refocusing a panel now always flushes a pending reader render.
- **Every un-renamed Codex session showed as an 8-character id.** The tree falls back to the rollout's first user message when `session_index.jsonl` has no name for it — and under project-scoped storage there is no index file at all, so that fallback is the only auto-title source. It was still reading the legacy `event_msg.user_message` record that current Codex no longer emits, and it scanned a fixed 64 KB head while `session_meta` alone runs 18-40 KB, which pushes the first user turn out of range in 28% of real rollouts. 34 of 34 sessions measured across two vaults had no derived title; both now resolve (34/34 and 69/73).
- **A rollout whose `session_meta` line outgrew the head read vanished from the tree entirely.** Codex inlines the full `base_instructions` prompt into that first line and it keeps growing. Past the read budget the line truncates, JSON parsing fails, `cwd` comes back empty, and the cwd filter drops the session — worse than losing a title. Both the metadata and title reads now widen progressively, and derived titles are memoized so the wider window is paid once per rollout rather than on every tree refresh.
- **Ctrl+Wheel over the Reader resized the terminal font.** `#reader-area` is a descendant of `#terminal-wrapper` and both wheel listeners are registered with `capture: true`, so the wrapper — the ancestor — handled every event first and stopped propagation; the Reader's own zoom handler never ran. The terminal handler now yields events originating inside the Reader. Each pane zooms itself, and plain (no-Ctrl) wheel still scrolls in both.

### Tests
- Added Codex title coverage (current `item_completed` shape, legacy shape, first-line-only, index name precedence, past-64 KB offset, oversized `session_meta`) and source invariants for the refocus flush and the wheel-zoom hand-off. Full Node tests (513 passed, 1 platform skip) and Vitest (54 passed) pass.

## [3.21.3] - 2026-08-26

The session tree no longer freezes the launcher while it reads titles.

### Fixed
- **The whole launcher stalled for seconds at a time on vaults with a long session history.** Every tree refresh called `extractAiTitle` on up to 130 session files, and that function read and `JSON.parse`d each file in full. On `iloom-workspace` (381 sessions, 717 MB) one refresh read 259 MB and took 2.4-4.5 s. It runs synchronously on the extension host thread, which is the same thread that pumps PTY output, so terminals went silent and the UI stopped responding for the duration - the launcher looked hung, not slow.
- `extractAiTitle` now reads a 64 KB head plus a 64 KB tail instead of the whole file. Claude Code appends each rewritten `ai-title`, so the winning title sits near EOF: across 504 real titled sessions the last one is a median 4.3 KB from the end and 29.7 KB at p95. The head window covers a session titled early that then grew without being retitled, and gjc's `type:"session"` header on line 1. Verified to return identical titles to the old full scan on all 663 sessions across both vaults, at 210 ms instead of 2418 ms for 130 files.
- **The tree's file-metadata cache had stopped caching.** Its LRU cap was 100 while one refresh walks up to 130 distinct files in a stable mtime-DESC order - sequential thrash, where each lookup evicts the entry the next pass asks for, driving the hit rate to 0%. The cap is now 200, above the worst-case working set. Entries hold two short strings, so the headroom is free.

### Tests
- Added window-boundary coverage (title at EOF, title on line 1, latest-wins across both windows, the deliberate mid-file gap, and line-cache reuse) plus source invariants pinning the cache cap above `TOP_RECENT + PROTECTED_CAP`. Full Node tests (500 passed, 1 platform skip), Vitest (54 passed), and real-data equivalence over 663 session files pass.

## [3.21.2] - 2026-08-24

Codex Reader compatibility with the current rollout event format.

### Fixed
- **Codex Reader stayed empty in current Codex App sessions.** New rollouts no longer emit the legacy `event_msg.user_message` / `event_msg.agent_message` records. Visible turns now arrive as `event_msg.item_completed` records containing `UserMessage` or `AgentMessage` items, so the old parser returned zero messages even though the session file was updating normally.
- The Reader now prefers the current `item_completed` conversation events and falls back to the legacy event shape for older rollouts. Raw `response_item` messages remain excluded because their user records can contain injected AGENTS.md and environment context. Transitional rollouts containing both event shapes render each turn only once; reasoning, tool execution, and system context remain hidden.

### Tests
- Added current-format Codex rollout coverage alongside the legacy fixture, including injection filtering and mixed-format deduplication. Full Node tests (493 passed, 1 platform skip), Vitest (54 passed), the production build, and live extraction from both current and legacy rollout files pass.

## [3.21.1] - 2026-08-21

Grok reader timestamps, completion color, and input text contrast.

### Fixed
- **Grok reader dates showed `1970-01-22`.** Live Grok `updates.jsonl` stores `timestamp` as unix seconds (`1787278815`). The reader passed that number to `new Date()`, which treats numbers as milliseconds, so every Grok message stamped 21 days after the epoch. Timestamps are now normalized to epoch-ms (preferring `_meta.agentTimestampMs` when present), and `formatStamp` accepts seconds, milliseconds, or ISO strings.
- **Grok tabs stayed yellow (`Processing…`) after the turn finished.** Grok's TUI keeps redrawing a clock/spinner after `events.jsonl` records `turn_ended`, so PTY silence never arrived and the panel never flipped to green. The turn gate now reads Grok `events.jsonl`; once the last event is `turn_ended`, redraws do not re-arm `running` and the tab settles to done/needs-attention (green).
- **Grok input text was too dark.** The black Grok input chrome used `#d4d4d4` typed text and `#52525b` placeholder on `#171717`. Typed text is now near-white (`#f4f4f5`) and the placeholder is `#a1a1aa`.

### Tests
- Grok unix-second timestamp extraction, `formatStamp` 1970 regression, `grokTurnStateFromRecords` (`turn_ended` vs streaming/tool), and Grok input-theme wiring. Node tests, TypeScript lint, and the production build must pass.

## [3.21.0] - 2026-08-15

### Removed
- **Usage status bar.** The launcher's own right-aligned usage item (`$(graph) Usage`, and the model + 5-hour + weekly limits it expanded into) is gone. The official Claude Code extension now publishes the same numbers in its own status bar (`Opus 5 (1M context)  5h:24%  7d:86%`), so ours sat next to it showing duplicate — and frequently just the empty `Usage` placeholder, since it only filled in when a launcher tab was focused and the OAuth usage fetch had landed.
- Removed with it: the `claudeCodeLauncher.refreshUsage` command, the account-wide OAuth usage fetch/cache (`src/account/usage.ts`), and the focused-session model plumbing that existed only to feed the bar (`setActiveSessionModel`, `refreshActiveSessionModel`, `getSessionModel`) plus its 60s recompute timer. The account status bar (left, `$(account) <email>`) and the account switcher are untouched.

## [3.20.12] - 2026-08-15

### Fixed
- **Duplicate delete icons in unified view.** The unified Sessions tree showed two 🗑 buttons for non-Claude agents (one from `trashSession` delegation, one from the agent-specific menu). Removed the duplicate by keeping only `trashSession` in unified view — agent-specific trash commands now appear only in their own dedicated views.

## [3.20.11] - 2026-08-15

### Fixed
- **Delete icon now visible for all agents in the unified Sessions view.** Kiro, Codex, Grok, GJC, Antigravity, and Chief sessions show the 🗑 trash button inline when hovered in the unified tree. Clicking delegates to the appropriate agent-specific trash handler.

## [3.20.10] - 2026-08-15

Input panel toggle setting, Resume Later fix for non-Claude agents, and universal session delete.

### Added
- **Input panel start-open setting.** The per-panel settings modal (⚙) now has an "Input Panel (start open)" toggle with a `Ctrl+Shift+Enter` shortcut label. When turned off, new tabs open with the input panel collapsed — useful for read-heavy workflows. The setting persists as `claudeCodeLauncher.inputStartOpen`.
- **Delete button for all agents.** Codex, Grok, GJC, Antigravity, and Chief sessions now show a 🗑 trash icon in the session tree (both their own view and the unified view). The new `trashAgentSession` command moves the session file into a `trash/` subdirectory inside the agent's sessions folder and removes the session from groups and saved lists.

### Fixed
- **Resume Later items for non-Claude agents (Codex, Grok, GJC, Antigravity, Chief) stayed in the list after clicking to resume.** The `resumeSession` command returned early for non-Claude agents before removing the session from `claudeSavedSessions`. Now a single cleanup runs at the top of the command regardless of agent, so clicking any Resume Later item removes it from the pinned list immediately.

## [3.20.9] - 2026-08-10

Kiro sessions stop announcing "finished" in the middle of a turn.

### Fixed
- **Kiro panels fired repeated completion notifications mid-turn.** The panel decided a turn had ended purely from PTY silence — 3s with no bytes after a ≥7s run flipped the tab to needs-attention and sent a desktop notification. Claude Code animates continuously while it works, so silence really does mean "done" there; Kiro's TUI goes quiet while a tool call runs (a long shell command, a big file read) and while it waits on the model between tool calls, so one Kiro turn produced several "done" pings and the tab pulsed done → running → done.
- The session transcript is now the authority for Kiro. `src/lib/agentTurnState.js` reads the transcript tail and classifies the last record: `Prompt` or `ToolResults` means a model call is in flight, an `AssistantMessage` carrying a `toolUse` means a tool is executing, and an `AssistantMessage` with no `toolUse` is the final answer. While the transcript says a turn is still in flight the panel stays `running`, re-checks every 4s, and does not notify. Verified against live kiro-cli 2.13 transcripts, including that the prompt record is written at submit time and the text-only final message lands at each turn boundary.
- The gate is bounded by transcript freshness (10 min) so a session killed mid-turn still settles instead of pulsing `running` forever, and it is inert for every other agent and for unreadable / unrecognized transcripts (unknown ≠ done, so existing behavior is preserved).
- Interactive prompt detection is untouched and still runs first, so Kiro trust/permission prompts notify exactly as before.

### Tests
- Added `test/unit/agentTurnState.test.ts`: the turn-state matrix (submitted prompt, pending toolUse, fresh tool result, text-only final message, every prefix of a multi-tool turn), unknown-record handling, tail reads including a final record larger than the first tail window, agent/path inertness, and a panel wiring assertion that the gate sits between the running check and the notification. Node tests (500 passed, 1 platform skip), Vitest (54 passed), TypeScript lint, and the production build pass.

## [3.20.8] - 2026-08-10

Copying from Reader puts the selected text on the clipboard again.

### Fixed
- **Reader copy pasted nothing (most visible with Chief).** The panel's document-level Ctrl+C handler resolved the text as `terminalSelection || cachedTerminalSelection || domSelection`, so (a) a whitespace-only terminal selection — the blank rows a line-based REPL like Chief leaves on screen — is a non-empty string and won, putting `"\n\n"` on the clipboard, and (b) xterm keeps its selection when you click outside `#terminal`, so an earlier terminal selection outranked the Reader text just highlighted. A Ctrl+C outside the terminal now prefers the live DOM selection, and blank-only candidates no longer count as a selection (the new `src/lib/copySelection.js` resolver is inlined into the webview client, so browser and tests share one rule).
- **"Copied" was shown even when the clipboard write failed.** `navigator.clipboard.writeText` rejects when the webview is not the focused document; the rejection was swallowed while the toast still claimed success. Both copy paths (terminal Ctrl+C, Reader fenced-code button) now fall back to the extension host clipboard (`vscode.env.clipboard`, new `copy-text` message in the split panel and the standalone Reader) and only report success when a write actually landed — otherwise the copy-failed toast/tooltip shows.
- **Ctrl+C stopped reaching the CLI after a stray blank drag in the terminal.** xterm's key-handler guard used the same truthiness test, so a whitespace-only selection made the panel swallow the interrupt. It now shares the resolver's emptiness rules.

### Tests
- Added `test/unit/copySelection.test.ts`: selection-priority matrix (blank terminal selection, stale terminal selection vs live Reader selection, terminal-origin priority, indentation preserved), plus wiring assertions that the generated client script inlines the resolver, the old truthiness chain is gone, and both readers route a rejected write to the host clipboard. Node tests (490 passed, 1 platform skip), Vitest (54 passed), and TypeScript lint pass.

## [3.20.7] - 2026-08-03

Chief responses in Reader now preserve the intentional line breaks shown in the CLI.

### Fixed
- **Chief response lines were joined into paragraphs in Reader.** The Chief API uses single newlines as intentional visual breaks, and the terminal displayed them correctly, but the shared Reader renderer applied standard Markdown soft-break behavior to assistant messages and collapsed each single newline to a space. Chief assistant messages now render those newlines as `<br>` while all other assistants retain their existing Markdown behavior.
- Both the split terminal/Reader layout and the standalone Reader panel pass the active agent into the shared renderer, covering initial rendering and live transcript updates.

### Tests
- Added Reader regression coverage for Chief assistant line breaks, unchanged soft-break behavior for other assistants, and the existing all-agent user-message behavior. Full Node tests (482 passed, 1 platform skip), Vitest (54 passed), TypeScript lint, and the production build pass.

## [3.20.6] - 2026-07-23

Kiro sessions launch again on macOS after the kiro-cli 2.13 update.

### Fixed
- **macOS launcher-spawned Kiro died instantly with `error: No such file or directory (os error 2)`** while plain-terminal kiro kept working. kiro-cli >= 2.13 is a router binary: `kiro-cli chat` execs the chat TUI at `$HOME/.local/bin/kiro-cli-chat` (HOME-derived, no PATH fallback) and keeps auth (the data.sqlite3 secret store) plus its bun/tui runtime under `$HOME/Library/Application Support/kiro-cli`. Neither resolved under the project-scoped virtual HOME. The virtual HOME now live-links the three `~/.local/bin/kiro-cli*` binaries and the real data dir (links only, never copies — a copied data.sqlite3 would strand rotating auth tokens).
- A stranded REAL `Library/Application Support/kiro-cli` dir inside the virtual HOME (grown by a kiro run from before the link existed — fresh-login state, partial runtime download) is moved aside to `kiro-cli.backup.<timestamp>` so the live link can take over.

### Changed
- `~/.kiro/agents` (kiro custom agent profiles, used by `--agent`) is now linked into the virtual `.kiro` alongside settings/extensions/powers/skills/steering.

## [3.20.5] - 2026-07-22

Gajae Code (gjc) sessions launch again after the gjc 0.11.x security update.

### Fixed
- **gjc launch failed with "Could not resolve managed session scope: The sessions root is not a safe directory."** gjc >= 0.11.6 hardened its managed-session storage and now refuses to create sessions when `<agentDir>/sessions` is a symlink or NTFS junction. The launcher's project-scoped storage redirected exactly that path (`.agent-sessions/.home/gjc/agent/sessions` → `.agent-sessions/gjc`), so every launcher-spawned gjc session died on startup while plain-terminal gjc (real `~/.gjc/agent/sessions`) kept working.

### Changed
- Project-scoped gjc sessions now live physically at `.agent-sessions/.home/gjc/agent/sessions` (a real directory) instead of behind a junction to `.agent-sessions/gjc`. On the next gjc launch the launcher removes the legacy link and moves any existing `.agent-sessions/gjc` payload into the new location, so history and resume keep working. Session listing/watching already matched by jsonl header `cwd`, not by directory layout, so the reader picks up both migrated legacy files and gjc's new `v2-<digest>` scope directories unchanged.
- The launcher now asserts owner-only security on the gjc sessions root every launch: gjc's write protocol additionally rejects a root whose DACL is not a protected single-ACE grant to the current user (Windows, `owner_mismatch`) or whose mode is not 0700 (POSIX, `mode_mismatch`). A launcher-created directory inherits the workspace ACL/umask, so `icacls /inheritance:r /grant:r <user>:(OI)(CI)F` (or chmod 0700/0600) is applied — non-recursively per launch, recursively once right after a legacy migration. Verified end-to-end against gjc 0.11.6's `resolveManagedScope` + `prepareManagedSessionScopeForWriteSync` on a real workspace.
- Note: the new location sits under `.agent-sessions/.home/`, which project setups typically gitignore — gjc transcripts stop being git-tracked. This is intentional: gjc's v2 managed layout pins directory identity (dev/ino) and verifies owner-only security, which does not survive cross-device git sync.

### Tests
- Project-path expectations updated; new regression test covers junction → real-dir migration including legacy payload absorption and cleanup.

## [3.20.4] - 2026-07-20

Codex prompts sent from the launcher's input boxes now reliably submit instead of only appearing in the CLI composer.

### Fixed
- **Codex text arrived but Enter was missed.** Launcher submits previously started the Enter timer when prompt delivery began. On a chunked or slow paste, that timer could expire before the final text chunk reached Codex, leaving effectively no settling gap between the paste and Enter. Codex then kept the text in its composer until Enter was pressed manually.
- The split terminal/reader input and the standalone Reader input now share the same agent-aware submit path, eliminating the standalone Reader's old one-write `text + Enter` behavior.

### Implementation
- Codex launcher submissions use explicit bracketed-paste boundaries even for a single line, then queue Enter 300 ms after the complete prompt write drains. Claude, Kiro, Grok, and Gajae retain their existing 120 ms timing.
- `src/pty/write.js` supports a per-item post-write delay while preserving the existing 256-character chunking and 20 ms pacing.

### Tests
- Added regression coverage for Codex single-line bracketed paste, post-drain Enter ordering across multiple PTY chunks, and both Reader input surfaces. Targeted tests, TypeScript lint, and the production build pass. The full parallel Node run's unrelated Chief PTY temp-file race passes when rerun in isolation.

## [3.20.3] - 2026-07-20

Reader fenced blocks now have a one-click copy button in their upper-right corner.

### Added
- **Copy button for fenced blocks in Reader view.** Commands, configuration, and ready-to-send drafts rendered as fenced Markdown blocks now show a compact copy icon at the upper right. Clicking it copies the block's exact displayed text, briefly changes the icon to a green check, and shows localized success/failure feedback. Inline code stays undecorated so ordinary prose remains uncluttered.
- The same behavior is available in both the split terminal/reader layout and the standalone Reader panel, including blocks added by live transcript updates.

### Implementation
- `src/lib/readerRender.js`: wraps rendered `<pre><code>` blocks with the shared copy affordance after linkification, without duplicating large block contents in HTML attributes.
- `src/panel/webviewClient.js` / `readerView.js`: delegated click handlers copy from the live `<code>` node, so replacing reader HTML during transcript updates does not break the button.
- `src/panel/webviewStyles.js` / `readerView.js`: upper-right button, keyboard focus state, and copied check-mark styling for dark and light themes.
- `src/i18n/{en,ko}.js`: localized copy and failure labels.

### Tests
- `test/unit/readerCodeCopy.test.ts`: fenced/inline distinction, multiple-block rendering, and attribute escaping. Reader regression tests, generated webview syntax, build, lint, and Vitest pass; the full parallel Node run's single Chief PTY temp-file race passes when rerun in isolation.

## [3.20.2] - 2026-07-19

Chief: a multi-line message from the launcher textarea now reaches Chief with real newlines instead of its lines glued into one.

### Fixed
- **Chief multi-line input flattened to a single line.** The chief-repl paste joiner hid embedded newlines behind a U+0000 (NUL) sentinel so readline would deliver the paste as one line, restoring them on submit. But readline's keypress parser classifies C0 controls as ctrl-combos (NUL → ctrl+backtick) and drops them from the line buffer entirely, so `decodePastedLine` had nothing to restore — the message hit the Chief API and the transcript with its lines concatenated (`…테스트테스트…`). The sentinel is now U+2063 INVISIBLE SEPARATOR: readline self-inserts it like any printable, it is zero-width in both Node's cursor math and xterm.js echo (the paste preview stays clean), and no keyboard produces it. This is also the root cause of the "pre-existing `chiefPaste` multi-line-newline failure" noted in 3.20.1 — that node-pty integration test asserts exactly this round-trip and goes green with the new sentinel.

### Implementation
- `bin/lib/bracketedPaste.js`: `NL_SENTINEL` `'\x00'` → `'\u2063'`; `encodePasteBody` additionally strips any pre-existing U+2063 from the paste body so decode can't invent newlines the user never typed.

### Tests
- `test/unit/chiefPaste.test.ts`: new regression test drives the joiner through a real `readline.Interface({ terminal: true })` — the exact layer that dropped the NUL — and asserts the multi-line body round-trips through `decodePastedLine`.

## [3.20.1] - 2026-07-18

Reader view no longer strikes through prose containing single tildes.

### Fixed
- **Single `~` pairs rendered as strikethrough in the reader.** marked's default GFM `del` rule (`(~~?)`) accepts a single tilde as a strikethrough delimiter, so ordinary prose like `3~4개월 … 9월~ … 9~12월` had everything between tilde pairs wrapped in `<del>`. The tokenizer is now narrowed to require the full `~~` delimiter (Obsidian-compatible): single tildes stay literal, intentional `~~strike~~` keeps working.

### Implementation
- `src/lib/readerRender.js`: `marked.use({ tokenizer: { del } })` override with a double-tilde-only version of the stock rule. The no-match branch returns `undefined`, not `false` — marked treats `false` as "fall back to the original tokenizer", which would silently re-enable single-tilde strikethrough.

### Tests
- `test/unit/readerStrikethrough.test.ts`: 6 tests through the `renderBlocks` funnel — single-`~` prose stays literal (both roles), trailing-tilde range shorthand (`9월~`), `~~…~~` still strikes, single `~` allowed inside a `~~` span, nested `**bold**` inside `~~` survives. Full suite green except the pre-existing, unrelated `chiefPaste` multi-line-newline failure (fails identically on a clean checkout).

## [3.20.0] - 2026-07-11

Runtime UI now defaults to **English**, showing Korean only when the editor language is Korean — plus a **per-agent "Reader by default"** setting.

### Changed
- **English is the default for all runtime UI strings.** Toasts, prompts, tooltips, and settings-panel labels that were hardcoded in Korean now resolve through the i18n layer, so they read English unless the VS Code display language starts with `ko` (`vscode.env.language`). Korean is untouched for Korean users. Newly routed surfaces: session handoff messages + handoff note, the gjc model picker, gjc Telegram-notification setup, the Claude Telegram-channel wizard, the repo-sync device-name prompt, oversized-session warning tooltips, and the global settings panel's Telegram blocks.

### Added
- **Per-agent "Reader by default" toggle (CLI Launcher Settings → Agent).** A third switch beside each agent's **Enabled** / **Save sessions** toggles controls whether that agent's new tabs open with the markdown reader pane. Antigravity has no reader yet, so its switch is disabled.
  - **`claudeCodeLauncher.splitLayoutDefaultAgents`** (array, default `[]`) — agent ids whose new tabs open with the reader pane. When non-empty it is authoritative (reader on only for listed agents) and overrides the global `splitLayoutDefault`; empty falls back to that global boolean, so existing setups keep working. Switching to per-agent control seeds from the effective global default so a legacy global "on" isn't lost.

### Implementation
- `src/i18n/index.js`: guard the `vscode` require so `t()` resolves (to English) in vscode-free contexts — pure-helper unit tests and self-guarded modules — instead of throwing.
- `src/i18n/en.js` / `ko.js`: +108 keys each (handoff, size warnings, gjc model picker, Telegram settings/channel, sync device name, settings-panel Telegram blocks), kept at parity (281 keys each).
- `src/activation.js`, `src/lib/handoff.js`, `src/handlers/{gjcModel,telegramSettings,claudeChannelSetup}.js`, `src/sync/index.js`: hardcoded Korean replaced with `t('key')` (with `.replace('{0}', …)` for interpolated values).
- `src/tree/sessionDecorationCore.js`: `getDecoration(size, trashed, labels)` now takes optional localized labels (English default constant) so the module stays vscode-free; `SessionDecorationProvider` passes `t()`-built labels and `SessionTreeDataProvider._sizeWarningSuffix` uses `t()`. `_relTime` was already locale-guarded.
- `src/panel/settingsPanel.js`: Telegram blocks localized via `${JSON.stringify(t('key'))}`; new per-agent "Reader by default" switch wired to `splitLayoutDefaultAgents` (added to GLOBALS + `ALLOWED_GLOBAL_KEYS`).
- `src/panel/createPanel.js`: per-agent reader-default resolution (list authoritative when non-empty, else legacy global; antigravity always off).
- `package.json`: `claudeCodeLauncher.splitLayoutDefaultAgents` setting; version 3.19.1 → 3.20.0.

### Tests
- `test/unit/sessionDecoration.test.ts`: assertions updated to the English default + a new test that a `labels` override localizes the tooltip and substitutes `{0}`. Full suite green except the pre-existing, unrelated `chiefPaste` multi-line-newline failure. i18n en/ko parity and English-fallback verified at runtime.

## [3.19.1] - 2026-07-10

Fix a project-scoped Codex home that was seeded once and then never refreshed, so it drifted away from `~/.codex` until Codex failed to start its MCP servers.

### Fixed
- **Codex `401 token_expired` after re-login.** `auth.json` was copied into `.agent-sessions/.home/codex` only on first launch. Logging in again against the real home revoked that token, but the project home kept serving the dead one, so launcher-spawned Codex reported `Your access token could not be refreshed because your refresh token was revoked`. Credentials now track the real home whenever it is newer.
- **Codex `node_repl` MCP failing with `os error 3` (path not found).** Codex stores the `node_repl` binary under a content-hashed runtime directory and rewrites that path in `~/.codex/config.toml` on every runtime upgrade. The copied project `config.toml` kept pointing at the retired directory. The `[mcp_servers.node_repl*]` sections are now re-synced from the real home on each launch, while user settings in the same file (model, `notify`, `hooks.state`) are left untouched.

### Implementation
- `src/lib/projectSessions.js`: new `_refreshFileIfNewer(src, dst)` (mtime-gated copy, used for `auth.json`) and `_syncTomlSections(src, dst, matches)` + `_tomlSectionRange(lines, matches)` (mirror only the matching TOML sections; also prunes them from the project home when the real home drops them). `_prepareCodexHome` now seeds `config.toml`/`AGENTS.md`/`hooks.json`/`installation_id` once, refreshes `auth.json` by mtime, and re-syncs the `node_repl` block. Both helpers are best-effort and swallow errors, matching the surrounding seeding code.
- `test/unit/projectSessions.test.ts`: +2 tests covering credential refresh precedence (seed / newer source / newer local / missing source) and section-scoped TOML sync (refresh, user-setting preservation, no import of unrelated sections, pruning).

### Note
Not caused by the launcher: a stale top-level `state` block in `~/.codex/hooks.json` makes Codex ≥ 0.144 warn `unknown field 'state', expected 'hooks'`. Codex moved hook trust state into `config.toml` under `[hooks.state]`; deleting the `state` key from `hooks.json` clears the warning.

## [3.19.0] - 2026-07-08

Per-agent **session save** toggle — hide an agent's session history and skip save/restore while keeping it launchable.

### Added
- **Per-agent "Save sessions" toggle (CLI Launcher Settings → Agent).** A second switch beside each agent's **Enabled** toggle controls whether that agent's past sessions are tracked and shown. Turn it **off** for agents you always use fresh and never resume (e.g. an Antigravity full-push workflow): the agent stays launchable (new sessions work, it still shows in the new-session picker), but its sessions are dropped from the unified **Sessions** view and its dedicated split view hides. Independent of **Enabled** (which disables the agent entirely).
  - **`claudeCodeLauncher.sessionSaveDisabledAgents`** (array, default `[]`) — agent ids whose session history is hidden / not tracked for save-restore. Orthogonal to `enabledAgents`.

### Implementation
- `src/tree/SessionTreeDataProvider.js`: new `_saveDisabledAgents()` helper; unified `_buildGroups` drops claude's own leaves when claude is save-disabled, and `_loadOtherAgentItems` skips any save-disabled non-claude agent — so their sessions never enter the unified tree.
- `src/activation.js`: every `refresh<Agent>Available()` now ANDs `!sessionSaveDisabledAgents.includes(id)` into the `<agent>Available` context key so a save-disabled agent's split view hides; the config-change handler re-evaluates on `sessionSaveDisabledAgents` changes without a window reload.
- `src/panel/settingsPanel.js`: a "Save sessions" switch per agent row (stacked under "Enabled" in a new `.agent-controls` column), wired to `set-global` with the key added to `ALLOWED_GLOBAL_KEYS`.
- `package.json`: `claudeCodeLauncher.sessionSaveDisabledAgents` setting; version 3.18.0 → 3.19.0.

### Tests
- Full suite green for the touched areas (session tree / settings panel / store / agent registry). The existing `sourceSyntax.test.ts` guard (`node --check` on every `src/**/*.js`) covers the embedded webview-script edit.

## [3.18.0] - 2026-07-01

Optional Telegram **channel** for Claude — a two-way chat bridge, off by default.

### Added
- **Claude Telegram channel, opt-in (full setup wizard).** A new CLI Launcher Settings → Agent (Claude) section and command-palette entries set up Claude Code's native **channels** (research preview) so you can drive a running Claude session from Telegram and get replies back on your phone. Off by default; turn it on with **Claude: Set up Telegram Channel (2-way)…** and off with **Claude: Disable Telegram Channel**. This is a **two-way chat bridge** and is entirely separate from the gjc Telegram *notifications* (one-way) added in 3.17.0.
  - The wizard automates every non-interactive step: prompts for the BotFather bot token (password input), adds the marketplace (`claude plugin marketplace add anthropics/claude-plugins-official`), installs the plugin (`claude plugin install telegram@claude-plugins-official --scope user`), writes the token to `~/.claude/channels/telegram/.env` (`TELEGRAM_BOT_TOKEN=…`, mode 0600), and flips the launcher toggle on. New Claude sessions then start with `--channels plugin:telegram@claude-plugins-official`.
  - **Pairing stays manual by design** (Anthropic gates it for security): after setup the wizard offers to open a channel-enabled session and guides you through the one-time pairing — message the bot from Telegram, then run `/telegram:access pair <code>` and `/telegram:access policy allowlist` inside the session.
  - **`claudeCodeLauncher.claude.channels.telegram.enabled`** (boolean, default `false`) — whether new Claude sessions launch with the Telegram channel. Managed by the wizard; also honored if set directly.
  - Requires Claude Code ≥ 2.1.80, Bun (channel plugins are Bun scripts), and claude.ai/Console auth (not on Bedrock/Vertex/Foundry). The wizard pre-guards the Claude version and warns (non-fatal) when Bun is missing.
  - **One bot = one active session at a time.** Telegram allows a single long-poll consumer per token, and the official plugin SIGTERMs the previous poller when a new session starts the channel — so only the most recently started session receives messages (no broadcast). The wizard's completion notice, the settings description, and the Claude-card UI all state this; for concurrent multi-session use, create a separate bot per session.
  - **Security:** the bot token is never exposed to a shell/terminal history — plugin commands run via `execFile` (no shell), and the token is written only to the 0600 `.env` file; token strings are masked in any error message.

### Implementation
- New `src/lib/claudeChannels.js` (`claudeChannelsArgs` / `resolveEnabledChannels` / `CHANNEL_PLUGINS`) — mirrors `claudeEffort.js`: reads config → `--channels` spawn args, empty when off. Wired into `panel/createPanel.js` (Claude arg assembly, next to `claudeEffortArgs`).
- New `src/handlers/claudeChannelSetup.js` — the wizard: `setupTelegramChannel` / `promptAndSetupTelegramChannel` (version gate → token validation → Bun warn → marketplace add → plugin install → 0600 `.env` write → toggle on → pairing guidance) and `disableTelegramChannel` (toggle off; plugin/token kept). `claude` commands run via `resolveClaudeCli` + `execFile`. Wired into `activation.js` (command registration) and `panel/settingsPanel.js` (Claude section buttons + run-command allowlist).
- `package.json`: `claudeCodeLauncher.claude.telegram.{setup,disable}` commands + palette entries, `claude.channels.telegram.enabled` setting, version 3.17.1 → 3.18.0.

### Tests
- `test/unit/claudeChannels.test.ts` (12 cases): channel spawn-arg construction (on/off/unset), Claude version parsing/gating (≥ 2.1.80), bot-token validation, token `.env` path/content, plugin/marketplace argv (no shell interpolation), and token redaction. The existing `sourceSyntax.test.ts` guard also covers the two new `.js` modules.

## [3.17.1] - 2026-06-29

Fix: settings panel failed to open ("Unexpected identifier 'gjc'") in 3.17.0.

### Fixed
- **Settings panel crash from the Telegram section.** The Gajae Telegram block added in 3.17.0 had a code comment inside the webview-script template literal that used backticks (`` `gjc notify setup` ``), which prematurely closed the template literal and made `src/panel/settingsPanel.js` throw `SyntaxError: Unexpected identifier 'gjc'` when the settings panel was opened. The comment no longer uses backticks. The Telegram feature, commands, and settings are otherwise unchanged from 3.17.0.

### Tests
- New `test/unit/sourceSyntax.test.ts` runs `node --check` on every `src/**/*.js`. The build's `tsc` only covers `src/**/*.ts` (`allowJs:false`), so embedded webview-script template literals were never syntax-checked; this guard fails CI on the exact class of error that shipped in 3.17.0. Full suite green (node:test 444 + vitest 54).

## [3.17.0] - 2026-06-29

Optional Telegram notifications for Gajae (gjc), off by default.

### Added
- **Telegram notifications for gjc, opt-in.** A new CLI Launcher Settings → Agent (Gajae) section and command-palette entries wire gjc's native Telegram notifications from the launcher. Off by default; turn it on with **Gajae (gjc): Set up Telegram Notifications…** (prompts for bot token, chat id, and an optional redact toggle) and off with **Gajae (gjc): Disable Telegram Notifications**.
  - The launcher is a **thin wrapper** — it only configures/detects. The background daemon, the single long-poll owner per bot token, and idle cleanup are owned by gjc, so two open projects share **one** daemon and memory does not grow per session/window.
  - **ON** delegates to `gjc notify setup --token … --chat-id … [--redact]` (non-interactive, idempotent; the token is passed as an argv entry, never through a shell). **OFF** runs `gjc config set notifications.enabled false` (authoritative — blocks next-session auto-start); the launcher never calls `gjc daemon stop`, so an external terminal gjc session's daemon is never cut. The running daemon is cleaned up by gjc's `notifications.daemon.idleTimeoutMs` (default 60s).
  - **`claudeCodeLauncher.gjc.telegram.enabled`** (boolean, default `false`) — UI mirror of the ON/OFF state.
  - **`claudeCodeLauncher.gjc.telegram.redact`** (boolean, default `false`) — preferred redaction passed as `--redact` at setup.
  - Requires gjc ≥ 0.7.0 (gated via `gjc --version` + `gjc daemon status --all --json` kind=telegram). The command-palette entries are hidden until a supporting gjc is detected (`claudeCodeLauncher.gjc.telegramSupported` context key); the Settings section is always shown and setup self-guards with a clear error on older gjc.
  - **WARNING:** machine-global — the bot token and ON/OFF affect every gjc session on this machine, including gjc started outside the launcher. The Settings section and setting descriptions disclose this.

### Implementation
- New `src/handlers/telegramSettings.js` (only new module): async `detectTelegramSupport` (version + kind gate, activate-cached), `setupTelegram` / `promptAndSetupTelegram` (pre-guards + arg-array `notify setup` + OFF rollback), `disableTelegram` (`config set notifications.enabled false`), `telegramStatus`, plus pure helpers. Wired into `activation.js` (command registration + non-blocking detect → `claudeCodeLauncher.gjc.telegramSupported` context key), `package.json` (commands, settings, descriptions), and `panel/settingsPanel.js` (Gajae section buttons + machine-global disclosure + run-command allowlist). No reference-counting and no active `daemon stop` — lifecycle and singleton are delegated to gjc.

### Tests
- `test/unit/telegramSettings.test.ts` (6 cases): version parsing/gating, bot-token & chat-id validation, `notify setup` arg construction (no shell interpolation), and daemon-status telegram detection. Full suite green (node:test 443 + vitest 54).

### Docs
- `docs/gjc-telegram-memory-verification.md` — memory/singleton verification procedure and pass criteria (daemon count, RSS non-proportionality, idle CPU, idle cleanup, external-session protection).

## [3.16.0] - 2026-06-29

Pre-fill the session rename box with today's date.

### Added
- **Date prefix for session renames.** A new opt-in setting pre-fills the rename input with a date-based prefix, so a session can be named like `260629_my-task` in one step. Works across every rename surface: the **Rename Claude Code Tab** command, clicking a panel's title to rename it, and the sidebar **Rename Session** action. Off by default.
  - **`claudeCodeLauncher.renamePrefix.enabled`** (boolean, default `false`) — turns the prefill on.
  - **`claudeCodeLauncher.renamePrefix.format`** (string, default `YYMMDD_`) — the editable template. Date tokens `YYYY YY MM DD HH mm ss` are substituted from the current date/time; everything else is kept literally (e.g. `YYMMDD_` → `260629_`).
  - Both are also exposed in CLI Launcher Settings → **General → Session Rename Prefix** (toggle + format field).
  - **Non-destructive:** the existing name (if any) is selected right after the prefix, so typing replaces it while pressing → / End keeps it. Renaming an unnamed session just parks the cursor after the prefix.

### Implementation
- New pure helper `src/lib/renamePrefix.js` (`formatDatePattern` + `buildRenamePrefill`) builds the `{ value, valueSelection }` fed to `showInputBox`. Token substitution is single-pass with `YYYY` taking precedence over `YY`. Wired into `activation.js` (tab + sidebar rename), `panel/messageRouter.js` (webview title-click rename), and `panel/settingsPanel.js` (General category UI + write allowlist).

### Tests
- `test/unit/renamePrefix.test.ts` (11 cases): token substitution, single-pass `YYYY`/`YY` precedence, literal preservation, disabled passthrough, and the selection math. Extended `settingsPanel.test.ts` to guard that the new settings are surfaced, loaded, and allowlisted for webview writes.

## [3.15.0] - 2026-06-26

Pick the Claude startup effort level, not just on/off max.

### Added
- **Effort dropdown for Claude sessions.** CLI Launcher Settings → Agent (Claude) now offers an **Effort (--effort)** selector with `auto · low · medium · high · xhigh · max` instead of the single "Effort max" checkbox. The chosen level is passed as `--effort <level>` to newly opened and restarted Claude sessions; `auto` passes no flag and uses Claude's default. Backed by the new `claudeCodeLauncher.claude.effort` setting. Effort resolution is centralized in `src/lib/claudeEffort.js` and shared by fresh spawns and restarts.
  - Values match what the Claude CLI accepts (`low, medium, high, xhigh, max`); unknown values like `auto`/`ultracode` are intentionally not sent as flags.

### Changed
- **`claudeCodeLauncher.autoEffortMax` is deprecated** in favor of `claudeCodeLauncher.claude.effort`. Existing setups are preserved: when `claude.effort` is left at `auto` and the legacy boolean was on, sessions still launch with `--effort max`.

## [3.14.5] - 2026-06-24

Fixes a Windows Codex startup popup from the launcher.

### Fixed
- **Codex Windows sandbox helper popup on launch.** On Windows, Codex Desktop / installer stores the real runtime under `%LOCALAPPDATA%\OpenAI\Codex\bin\<hash>\`, with `codex-windows-sandbox-setup.exe` beside it. The launcher previously resolved the PATH shim at `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin\codex.exe`, so Codex could start but then Windows showed `'codex-windows-sandbox-setup.exe'을(를) 찾을 수 없습니다` when the CLI tried to initialize elevated sandboxing. The launcher now prefers the real runtime from `CODEX_CLI_PATH` / the hashed runtime directory and prepends that directory to the PTY `PATH`.
- **Codex restart uses the same runtime environment.** Restarted Codex panels now merge the resolver-provided environment just like fresh Codex panels, so the sandbox helper remains discoverable after a restart.

### Tests
- Added resolver coverage for `CODEX_CLI_PATH`, runtime directories with sandbox helpers, and Codex PTY environment merging.

## [3.14.4] - 2026-06-24

Fixes reader-pane file links for generated Markdown/HTML reports.

### Fixed
- **Reader markdown links now open files on click.** Relative links rendered from markdown, such as `[report](260624 report.html)` or `[notes](summary.md)`, now route through the same `open-path` handler used by auto-linked file mentions. This makes a normal click behave like selecting the path and choosing **Open File** from the context menu.
- **Generated Korean report filenames with spaces are linked as whole files.** Date-prefixed filenames like `260624 모션베드 주요모터 수급 현황 종합.md · 260624 모션베드 주요모터 수급 현황 종합.html` are now auto-linked as complete filenames instead of only linking the last token.
- **Encoded markdown hrefs are normalized before opening.** `%20` spaces and `#anchor` / query fragments are decoded or stripped before resolving the file path against the session cwd.

### Tests
- Added reader link coverage for date-prefixed Korean `.md` / `.html` filenames and generated webview-client parsing.

## [3.14.3] - 2026-06-22

Fixes a macOS "keychain not found" dialog on every Antigravity launch under project-scoped session storage.

### Fixed
- **macOS keychain popup when opening Antigravity (and other HOME-virtualized) sessions.** With `sessionStorage.scope: project`, the launcher virtualizes the agent's `HOME` to `<workspace>/.agent-sessions/.home/<agent>`. On macOS the login keychain is resolved as `$HOME/Library/Keychains/login.keychain-db`, so the virtual HOME has no keychain and Antigravity's `agy` pops a blocking **"키체인을 발견할 수 없음 / keychain not found"** system dialog on every launch (it stores its OAuth credential in the login keychain). `_setVirtualHome` now symlinks the **real** `~/Library/Keychains` into the virtual HOME on macOS so the live login keychain resolves (auth is user-global anyway). The link lives under the gitignored `.agent-sessions/.home`, so it is never synced or committed, and it's a symlink (never a copy) so no keychain secret is ever duplicated. Applies to every HOME-virtualized agent on macOS (Antigravity, Kiro).

### Implementation
- `lib/projectSessions.js`: new `_symlinkDirNoCopy` (symlink-only, no copy fallback) + a `darwin` branch in `_setVirtualHome` linking `~/Library/Keychains` → `<virtualHome>/Library/Keychains`.

### Tests
- `projectSessions` antigravity case now asserts (on macOS) the virtual HOME links the real Keychains dir and the link resolves to the real keychain path.

## [3.14.2] - 2026-06-22

Fixes a Claude (or any agent's) session opening with the wrong CLI when a different agent is set as the default.

### Fixed
- **Sessions opened as the default agent instead of their own agent.** Resuming a Claude session (clicking it in the session list, or auto-restore on reload) spawned whatever agent was set as the default — so with **Gajae Code (`gjc`) as the default agent, Claude sessions opened in `gjc`** (and likewise any agent could hijack another's session). The Claude resume path created the panel session without an `agent` field, and the panel's agent resolver fell through to the configured `claudeCodeLauncher.agent` default. Now an **existing** session always keeps its **own** agent — a Claude session stays Claude, a gjc session stays gjc, regardless of the default. The configured default agent applies **only** to a brand-new, agentless launch (status bar / quick "+"). The PTY restart path was hardened the same way (`entry.agent` only, never the global default).

### Implementation
- `lib/resolveSessionAgent.js` (new): single source of truth — `opts.agent` (forced) → existing `session.agent` (else `'claude'` for legacy agent-less sessions) → configured default only for brand-new sessions. `panel/createPanel.js`: agent resolution routed through it. `activation.js`: Claude resume now tags the session `agent: 'claude'` explicitly (mirrors the other agent branches). `panel/restartPty.js`: restarts with `entry.agent || 'claude'`, dropping the global-default fallback.

### Tests
- Added `sessionAgentResolve` coverage: Claude/gjc/each-agent session keeps its own agent when the default is a different agent, legacy agent-less session → `claude` (never the default), `opts.agent` force wins, and a brand-new agentless launch uses the configured default (else `claude`).

## [3.14.1] - 2026-06-22

Fixes Chief sending a multi-line message as one message-per-line.

### Fixed
- **Chief multi-line input sent as one message.** Typing or pasting a multi-line message into a Chief tab (e.g. a Slack announcement with blank lines and `@mentions`) delivered each physical line to Chief as a **separate** message. The `chief-repl` wrapper drives input through Node's `readline`, which — unlike the real TUIs (Claude Code, Codex, …) — strips the bracketed-paste markers but still treats every embedded newline as a separate Enter. A new `bin/lib/bracketedPaste.js` joiner now sits between stdin and readline: it detects the `ESC[200~`/`ESC[201~` burst (used by both clipboard paste and the launcher textarea's "submit-input"), normalizes CRLF/CR to LF, and hands readline a single line; `chief-repl` decodes it back to the original multi-line text. Normal typing, slash commands, and single-line submits are untouched.

### Tests
- Added `chiefPaste` coverage: the paste joiner (single-chunk, split-across-chunks including a marker split mid-sequence, passthrough of normal typing / slash commands, an escape sequence split at `ESC[` not mistaken for a paste, CRLF/CR normalization) plus a node-pty integration test asserting a multi-line paste is recorded as exactly one user turn in the transcript.

## [3.14.0] - 2026-06-21

Adds a bottom-bar usage indicator (current session model + Claude 5-hour / weekly per-model limits with reset times) and gives Chief its own gold/amber input theme instead of borrowing Claude's coral.

### Added
- **Usage status bar (model + limits).** A new right-aligned status bar item shows, inline, the focused session's **model**, the **5-hour** window (`5h NN% ↺<time>`), and the **weekly** window (`wk NN% ↺<weekday time>`) — each with its reset time in local time. On plans that expose per-model weekly limits the weekly segment splits into `wk·Opus` / `wk·Sonnet`; otherwise it shows the single account weekly. The tooltip adds the full per-window breakdown (5h / 7d / Opus / Sonnet) with reset date+time and a relative countdown. This is the launcher-side equivalent of the model + usage line Gajae Code prints in its TUI. The item hides when no Claude OAuth credentials exist; clicking it (or running **"Refresh Claude Usage / Limits"**) forces an immediate refetch.
- **Live usage source with token refresh.** Usage is read from Anthropic's OAuth usage endpoint (`/api/oauth/usage`) using the same credentials Claude Code stores. An expired access token is transparently refreshed via `/v1/oauth/token` and the rotated tokens are written back to the live credential store (file or macOS Keychain), so the indicator stays current without logging the user out. Reports are cached (60s) and refreshed on a timer + after account switches.
- **Per-session model in the bottom bar.** The launcher now reads the active session's model from its transcript tail (`getSessionModel`), updating the status bar on tab focus, session close, and a slow timer so a mid-session `/model` switch is reflected. Model ids are shortened for display (e.g. `claude-opus-4-7` → `Opus 4.7`, `gpt-5.2-codex` → `GPT 5.2 Codex`).
- **Chief gold/amber theme.** Chief panels now use a dedicated gold/amber input-area tone matching the Chief brand mark (`#F5C842`) instead of falling through to Claude's coral. Added as a first-paint CSS injection, a client-side `themes.chief` palette + `auto`-resolver branch, a theme-picker swatch, and a `chief` value for `claudeCodeLauncher.defaultTheme`.

### Implementation
- `account/usage.ts` (new): `parseBucket` / `parseUsagePayload` normalizers, OAuth token refresh + write-back, fetch + 60s cache (`refreshUsage` / `getCachedUsage` / `hasClaudeCredentials`), and the `formatModelLabel` helper. `account/usageStatusBar.ts` (new): the status bar item, `setActiveSessionModel`, `refreshUsageStatusBar`, tooltip with per-model weekly windows + reset times. `account/index.ts`: re-exports the new surface. `account/switcher.ts`: forces a usage refetch after a profile switch. `lib/sessionJsonl.js`: `getSessionModel` (tail-read + backward scan) + `_modelFromLine`. `panel/statusIndicator.js`: `refreshActiveSessionModel` (active tab → model → status bar). `panel/createPanel.js`: tracks `state.activeTabId` on focus + clears it on dispose. `state.js`: `activeTabId`. `activation.js`: creates the usage status bar, registers `claudeCodeLauncher.refreshUsage`, and runs a slow active-model recompute timer. `panel/webviewClient.js` + `panel/webviewContent.js`: chief theme palette / resolver / first-paint CSS / picker. `i18n/{en,ko}.js`: `themeChief`. `package.json`: `defaultTheme` `chief` enum + `refreshUsage` command.

### Tests
- Added `usage` coverage: `parseBucket` (clamp / missing util / invalid reset / non-record), `parseUsagePayload` (full / partial team-plan shape / no-usable-windows), and `formatModelLabel` (Claude family + version, `provider/` stripping, GPT/Gemini/Grok, fallbacks).
- Added `_modelFromLine` coverage for Claude `message.model`, gjc `model_change`, top-level `model` / `modelID`, and no-model lines.

## [3.13.0] - 2026-06-20

Combined release adding two new launcher agents — Gajae Code (`gjc`) and Chief — bringing the total to seven (Claude / Codex / Grok / Kiro / Antigravity / Gajae / Chief).

### Added
- **Gajae Code (`gjc`) agent support.** Added Gajae Code (`gjc`, the `gajae-code` Bun package) as a first-class launcher agent. Detection (`~/.bun/bin/gjc(.exe)` → `~/.local/bin` → PATH), new-session / resume commands, unified + split "Gajae Sessions" integration, enabled-agent filtering + `gjcAvailable` view gating, reader names, dedicated unboxed gray crab tab/status/session icons, and a Gajae red/yellow panel theme.
- **gjc session reader integration.** gjc sessions are discovered from `<agentDir>/sessions/<encoded-cwd>/<ts>_<uuid>.jsonl` (`agentDir` = `~/.gjc/agent`, overridable via `GJC_CODING_AGENT_DIR`); each transcript's line-1 `{type:"session"}` header carries `cwd` + `title`, and dialogue lines are `{type:"message", message:{role, content}}`. Resume opens the **exact jsonl by path** (`gjc -r <path>`) so it never depends on gjc's internal id resolver (and skips the cross-project fork prompt); fresh sessions are discovered + pinned the same way Codex/Grok are.
- **Multi-model / OAuth-subscription selection for gjc.** gjc routes one binary to whichever subscription is logged in (Claude Pro/Max, ChatGPT/Codex, Google Antigravity, xAI Grok, …). A new **"Gajae (gjc): Select Model / Subscription…"** command + model button in the Gajae Sessions view title lets you pick a curated subscription model (or type any fuzzy `--model` string / `provider/model`), persisted to `claudeCodeLauncher.gjc.model` and applied to fresh gjc sessions. A **"Gajae (gjc): Log in / Import Subscriptions…"** command runs `gjc setup credentials` (imports existing Claude/Codex logins) and points at `/login` for the rest. New `claudeCodeLauncher.gjc.thinking` setting maps to gjc's `--thinking` (ultra|high|medium|low) effort knob.
- **Chief launcher agent.** Added a bundled `chief-repl` Node wrapper that runs Chief REST chats inside a PTY tab, polls asynchronous Chief responses, records launcher-owned transcripts, and resumes by the launcher session id.
- **Chief session integration.** Added Chief detection, project/global transcript storage, reader parsing, split and unified Sessions support, status icons, and settings for API key, project id, base URL, intelligence, and provider.
- **Chief writing profile and presets.** Added a `chief.profile` setting with `general` and `writing` modes. Writing mode prepends a conversation/writing assistant profile, and Chief panels now expose Chief-native slash presets: `/wash`, `/reply`, `/doc`, `/tone`, and `/shorten`.

### Changed
- **Project-scoped gjc home.** Project session mode (`sessionStorage.scope = project`) sets `GJC_CODING_AGENT_DIR` to `.agent-sessions/.home/gjc/agent`, links its `sessions` dir to `.agent-sessions/gjc`, and copies gjc's `config.yml` + auth/state DBs so each project keeps a separate history without OneDrive/live-sync junctions.
- **Effort stays per-agent.** Claude's `--effort max` (autoEffortMax) is never passed to gjc; gjc's effort is its own `gjc.thinking` → `--thinking` setting.
- **Chief setup is editable from Settings.** Settings → Agent → Chief now treats the bundled wrapper as installed before credentials are configured, exposes API Token, Project ID, and API Base URL fields, and keeps Profile / Intelligence / Provider tuning in the same Chief section. Chief panels show Chief-specific slash commands instead of Claude-only commands.
- **Chief icon consistency.** Chief session rows now use the Chief SVG agent icon instead of the generic comment icon.
- **Terminal panes stay bottom-pinned.** Webview terminal output and resize/refit paths now keep the live bottom visible by default, and the bottom editor refits the terminal as long input grows so lengthy prompts wrap/scroll instead of visually clipping.
- **Chief wrapper uses a real Node runtime in PTY tabs.** VSCodium/VS Code's Electron executable exits silently when launched through node-pty on Windows, so Chief now resolves `node(.exe)` from the current runtime, PATH, or Program Files before falling back to Electron-as-Node. Exit/restart footer copy is now agent-neutral instead of saying Claude for every agent.

### Security
- Chief PATs are read only from machine-scoped VS Code settings or `CHIEF_API_KEY` and are passed through process env. They are not written to launcher metadata or transcripts.

### Implementation
- `pty/resolveCli.js`: `resolveGjcCli()` + `resolveChiefCli()`. `agents/registry.js`: `gjc` entry (`label: 'Gajae'`, `cliName: 'gjc'`) + `chief` entry (`label: 'Chief'`, `cliName: 'chief'`). `lib/projectSessions.js`: `gjcAgentDir` / `gjcSessionsDir` / `getGjcPaths` + `GJC_CODING_AGENT_DIR` env prep, plus `chiefHome` / `chiefSessionsDir` / `getChiefPaths` + Chief env injection. `lib/sessionJsonl.js`: `listGjcSessions` / `findGjcSessionPath` / `_extractGjcMessages` and `listChiefSessions` / `findChiefSessionPath` / `_extractChiefMessages` + `getSessionJsonlPath` / `extractAiTitle` / `extractMessages` / `extractMessageCount` wiring. `panel/createPanel.js` + `panel/restartPty.js`: gjc spawn / resume-by-path / continue + `--model` / `--thinking` on fresh sessions + the fresh-session discovery/pin watcher (`_claimedGjcIds`), and the chief spawn / resume branches. `tree/SessionTreeDataProvider.js`: `gjc` and `chief` store-key namespaces, MIME pairs, `_buildGjcSessions` / `_buildChiefSessions`, unified `UNIFIED_OTHER_AGENTS` entries, drag/sort wiring. `activation.js`: `newGjc` + `gjc.pickModel` + `gjc.setupCredentials` + `newChief` commands, `gjcTreeProvider` / `chiefTreeProvider` + views, `gjcAvailable` / `chiefAvailable` context keys, resume branches. `handlers/gjcModel.js` (new): the model/subscription picker + credential setup. `bin/chief-repl.js` (new): the Chief REST PTY wrapper. `package.json`: agent + enabledAgents enums, `gjc.model` / `gjc.thinking` + `chief.*` settings, Gajae + Chief Sessions views + menus + view-title buttons, reader names.

### Tests
- Added gjc coverage: registry detection/shape, session listing (cwd filter / newest-first / title-from-header + first-message fallback) + path resolution + jsonl message extraction, project session environment (`GJC_CODING_AGENT_DIR`), and the model catalog/picker helper.
- Added Chief coverage for registry detection, resolver behavior without credentials, project env injection, direct session path resolution, transcript parsing, and session listing.
- Added webview coverage for the Gajae red/yellow theme and terminal bottom-pin behavior.

## [3.11.2] - 2026-06-18

### Changed
- **Grok visual refresh.** Replaced the provisional Grok status glyphs with the Grok mark across idle/running/done/error/shell states, and switched the Grok panel input theme from green to black/dark.
- **Grok reader layout.** Grok panels now open with a narrower terminal by default, and the reader split slider/drag cap now reaches 95% for long reader-focused sessions.

### Fixed
- **Grok running tab icon color.** The Grok running/thinking tab icon now uses the shared yellow running color instead of the done-state green.

### Tests
- Added a regression test that verifies the Grok running icon stays yellow and distinct from the Grok done icon.

## [3.11.1] - 2026-06-18

### Added
- **Grok CLI agent support.** Added xAI Grok CLI (`grok`) as a first-class launcher agent with detection, new-session/resume commands, unified and split Sessions integration, enabled-agent filtering, reader names, status icons, and a Grok Green input theme.
- **Grok session reader integration.** Grok sessions are discovered from `~/.grok/sessions/<encoded-cwd>/<session-id>/`, resume via `grok --resume <session-id>`, and reader parsing uses `updates.jsonl` visible user/agent chunks while titles come from `summary.json`.

### Changed
- **Project-scoped Grok home.** Project session mode now creates a virtual `GROK_HOME` under `.agent-sessions/.home/grok`, links its `sessions` directory to `.agent-sessions/grok`, and reuses the real Grok auth/config surfaces without overriding `HOME`.
- **Grok TUI handling.** The webview strips combined mouse-tracking sequences such as `?1003;1006h`, keeps Grok scrollback disabled for full-screen redraw stability, and pins the live frame after `2J` redraws and synchronized-output bursts.

### Tests
- Added Grok coverage for registry detection, project session environment, session listing/resolution/parsing, reader names, tab titles, submit input behavior, and tree integration.

## [3.11.0] - 2026-06-18

### Added
- **Search sessions by name in the unified Sessions view.** A new **🔍 Search** button in the Sessions view title (and the `CLI Launcher: Search Sessions` command) filters the tree to sessions whose title contains the typed text (case-insensitive). Matching groups auto-expand, non-matching sessions and now-empty groups are hidden, and the active query is shown above the tree (`🔍 "…"`). A **✕ Clear** button appears while a filter is active (also the `CLI Launcher: Clear Session Filter` command). Grouped / archived / Resume-Later / Trash sessions are searched too, and the **full** session title is matched even when the row label is truncated to 40 chars. Works in both the unified and split (per-agent) views.
- **"New Session" button is back in the Sessions view title — to the left of the ⚙ Settings button.** Clicking it shows a **model picker** (the enabled + installed agents: Claude / Kiro / Antigravity / Codex) and opens a new session with the chosen model. When only one agent is available the picker is skipped and that agent launches directly; Esc cancels. Backed by the new `CLI Launcher: New Session` command.

### Implementation
- `tree/SessionTreeDataProvider.js`: `setFilter()` (normalizes + bypasses the refresh debounce), `_matchesText()` (case-insensitive substring), and a `_noMatchRow()` placeholder shown when a filter matches nothing (instead of the misleading empty-view welcome). `_buildGroups` filters the leaf set before grouping so empty groups collapse out and the rest force-expand while filtering; `_buildAgentGroups` (split kiro / codex / antigravity views) filters its `itemMap`. Session / trash / other-agent leaves now carry `_searchText` (full title) for matching past the label truncation.
- `activation.js`: `newSessionPick` (routes through `pickAgent` → `createPanel`), `searchSessions` (input box → shared `setFilter` across every session provider + `sessionFilterActive` context key + a view-title message), and `clearSessionFilter`.
- `package.json`: three new commands; the unified Sessions `view/title` is ordered **+ New · ⚙ Settings · 🔍 Search · ✕ Clear** *(only while filtering)* **· ↻ Refresh**. `i18n/en|ko`: search + picker prompt strings.

### Tests
- 356 node passing (349 + 7 new source-level invariants covering the filter normalization / match, the no-match row, the split-view filter, `_searchText`, the new commands + `sessionFilterActive` wiring, the i18n keys, and the new-session-left-of-settings view-title placement).

## [3.10.5] - 2026-06-17

### Fixed
- **Cross-device session metadata loss (groups / titles dropped after sync).** The open-tab set (`claudeSessions` — each tab's cwd / viewColumn / order) was stored in the **git-synced** `.claude-launcher/sessions.json` alongside the shared group / title / Resume-Later / Trash metadata. Open tabs are inherently per-machine, so every device rewrote that file on each tab change; the resulting churn meant a `git pull` on another device frequently conflicted on `sessions.json`, and whole-file conflict resolutions silently discarded freshly-added groups / titles (blank-string ids and `"": N` sort-order entries also accreted from line-merges). Open-tab state now lives in **device-local `workspaceState`** (never synced), so the file changes only on deliberate metadata edits — pulls fast-forward cleanly and group / title additions propagate. Cross-device hand-off remains via **Resume Later** (`claudeSavedSessions`), which stays in the shared store.

### Changed
- **`sessions.json` is now written deterministically (sorted keys) and sanitized on every write.** Identical logical state serializes byte-identically across devices, eliminating spurious diffs / 3-way-merge noise; the sanitizer drops blank/duplicate ids inside `*SessionGroups`, the blank `""` key from `*SessionSortOrder` / `*SessionParent`, and de-dupes `claudeSavedSessions` / `claudeArchivedSessions` by sessionId — healing corruption left by earlier merges.
- **One-time migration:** on activate, a legacy `claudeSessions` key still present in `sessions.json` is moved into this device's `workspaceState` (only when empty, so live local tabs are never clobbered) and evicted from the synced file.

### Implementation
- `store/sessionStore.js`: new `deviceLocalGet/Set` (workspaceState via `state.context`), `stableStringify` (recursive key sort), `sanitizeStore`, `sessionStoreDelete`, a shared atomic `writeStore`, and the reverse migration in `migrateFromWorkspaceState`. `store/sessionManager.js` + `activation.js` (deactivate) now read/write `claudeSessions` via the device-local helpers instead of the synced store.
- Workspaces that sync `sessions.json` via git should add `.claude-launcher/sessions.json text eol=lf` to `.gitattributes` (kills CRLF churn under `core.autocrlf=true`).

### Tests
- 349 node + 54 vitest passing. New `test/unit/sessionStore.test.ts` (5 cases — deterministic serialization; group / sort-order / saved-archived sanitize; sanitized+sorted disk write; device-local `claudeSessions` migration).

## [3.10.4] - 2026-06-17

### Added
- **NoteWise Editor as a file-association target.** The File Associations setting now accepts a `notewise` open method that opens the file in the NoteWise Markdown Editor custom editor (`vscode.openWith` → `notewise.editor`). It's selectable in the settings panel's open-method dropdown alongside Obsidian / IDE Editor / System, so `.md` clicks (or any extension) can be routed straight to NoteWise.

### Fixed
- **Kiro terminal now scrolls with the mouse wheel.** Kiro sessions had their xterm scrollback pinned to `0` — a v3.7.13 workaround for a "jump to top" drift on older kiro builds that `2J`-cleared the whole screen every frame — so the wheel had no history to scroll and users were forced into the reader view. Kiro 2.6.x repaints via synchronized output (`?2026`) instead of full `2J` redraws, so that drift no longer applies: kiro now uses the standard **5000-line scrollback** like every other agent, and the wheel scrolls history exactly as it does in PowerShell / Windows Terminal. Output auto-scroll also now respects the "was at bottom" check for kiro, so scrolling up to read history stays put instead of being yanked back down.

## [3.10.3] - 2026-06-16

### Fixed
- **kiro-cli sessions now honor project-scoped storage on Windows.** With `sessionStorage.scope` set to `project`, kiro sessions were still written to the global `~/.kiro/sessions/cli` on Windows because kiro-cli resolves its home via `SHGetKnownFolderPath` (the real user profile) and ignores the `HOME`/`USERPROFILE` the launcher injects. The kiro launch env now sets **`KIRO_HOME`** explicitly to the project virtual `.kiro` (whose `sessions/cli` is already linked to `<workspace>/.agent-sessions/kiro`), so kiro stores sessions per-project. macOS/Linux are unaffected (they already honor `$HOME`); `KIRO_HOME` is set only in the kiro branch, leaving Codex/Antigravity env untouched. This removes the need for the global-junction workaround.

## [3.10.2] - 2026-06-16

### Changed
- **Desktop notification title now reads "CLI Launcher" instead of "Claude Code".** The OS toast shown when a session needs attention used a hard-coded "Claude Code" headline; it now shows **CLI Launcher** as the title on both Windows (toast headline + notifier app id) and macOS (`display notification … with title`). The notification body (the session tab title) is unchanged.

## [3.10.1] - 2026-06-15

### Changed
- **Sessions view title shows the Settings (gear) button instead of "Open Claude Code".** The unified **Sessions** view title bar now uses the same **⚙ Settings** button already present in the **Quick Actions** view (`claudeCodeLauncher.openSettings`, which opens the global settings panel) in place of the "Open Claude Code" button. The `claudeCodeLauncher.open` command itself is unchanged and still reachable from the Command Palette; the editor-title icon and `Ctrl/Cmd+Shift+;` keybinding (both use `openTerminal`) are unaffected. New sessions can still be started from Quick Actions, the editor-title icon, the keybinding, or the Command Palette. Split-mode per-agent views are unchanged.

## [3.10.0] - 2026-06-15

### Added
- **Unified "Sessions" view.** All four agents (Claude, Codex, Kiro, Antigravity) now appear in a single **Sessions** tree instead of four separate per-agent views, with every session badged by its **model icon** so you can tell at a glance which agent it belongs to. The existing structure — Recent / custom groups / Resume Later / Trash — is preserved, and sessions from all agents interleave by recency inside it.
- **`claudeCodeLauncher.sessionViewMode` setting** (`unified` default | `split`). `unified` merges every agent into one tree; `split` keeps the legacy per-agent views (Claude Sessions / Codex Sessions / Kiro Sessions / Antigravity Sessions). Switching applies live (no reload). The unified header's robot icon opens a new session via the agent picker.

### Changed
- The unified view **reuses Claude's group / Resume Later / Trash store**, so existing Claude groups carry over with no migration; non-Claude sessions join the same store keyed by their own id.

### Notes
- In the unified view, non-Claude (Kiro/Codex/Antigravity) sessions support view / resume / rename / move-to-group / reorder. Sub-session **nesting** and **trash** stay scoped to the `split` views (a guard blocks claude-only trash/restore from acting on a foreign file), so no data can be silently lost.

### Tests
- Added unified-mode source invariants; full suite **344 node + 54 vitest** passing.
## [3.9.5] - 2026-06-14

### Added
- **Project-scoped session storage for Codex, Kiro, and Antigravity.** New setting `claudeCodeLauncher.sessionStorage.scope` can be set to `project` so launcher-run non-Claude sessions use `<workspace>/.agent-sessions/<agent>` instead of the global CLI homes. This separates Won/iloom histories without OneDrive live-sync junctions. Default remains `global` for full backward compatibility.

### Changed
- **Project virtual homes for agent CLIs.** In project mode, the launcher creates per-workspace virtual homes under `.agent-sessions/.home` and links/copies only the CLI config/auth surfaces needed for Codex, Kiro, and Antigravity to run while keeping sessions project-local.
- **Kiro trash/restore paths follow session scope.** Kiro session delete/restore now resolves the selected project/global session directory instead of hardcoding the global CLI sessions path.

### Tests
- Added `test/unit/projectSessions.test.ts` covering global vs project path resolution, virtual-home setup, and PTY env integration points. Full suite: 339 node + 54 vitest passing.

## [3.9.4] - 2026-06-14

### Added
- **Per-agent tab status icons.** Each session tab now shows its agent's own logo — Claude spark, Codex blossom, Kiro ghost, Antigravity wing — tinted by status (gray idle, yellow running, green done, red error, blue background-shell). `setTabIcon` resolves `{agent}-{status}.svg` from the panel's agent and falls back to the Claude icon when an agent has no dedicated set yet.
- **Reader handoff button.** A handoff (⇄) button now sits in the reader toolbar (left of the reader toggle) and invokes the existing hand-off-to-another-agent command.

### Changed
- **Codex context indicator shows usage (0→100%)** like Claude/Kiro instead of remaining — green below 50%, yellow at 50%+, red at 80%+.
- **Input-box submission hardened for Claude & Codex.** The editor input sends the text and the Enter key as one deferred sequence so the TUI reliably registers the submit instead of leaving the line unsent.

## [3.9.3] - 2026-06-12

### Fixed
- **Reader view Ctrl+C copy not working.** The document-level Ctrl+C handler only checked xterm's internal selection, missing DOM selections in the reader area. Now falls back to `window.getSelection()` so text dragged in the reader copies correctly.

### Changed
- **Removed FS (fullscreen) indicator button.** Mouse-mode escape sequences are already stripped before reaching xterm.js, making the toggle redundant. The redraw button (↻) remains available when a TUI owns the screen.
- **Sidebar view order** changed from Claude/Kiro/Antigravity/Codex to **Claude/Codex/Kiro/Antigravity**.

## [3.9.2] - 2026-06-12

### Fixed
- **Codex input panel Enter not submitting.** The launcher input bar sent text and `\r` as separate PTY messages; Codex TUI accepted the text but missed the trailing Enter. Now sends `text + \r` as a single atomic payload.
- **Kiro/Codex/Antigravity session title not restored on resume.** Tree-resume passed no title to `createPanel`, so tabs always opened with the default agent label. Now reads the saved title from the per-agent title store and passes it through.
- **Antigravity rename not persisting.** Fresh/`--continue` sessions kept a placeholder UUID as sessionId, so `saveSessions()` wrote the title under a key the tree never looked up. On rename, the real conversation id is now resolved from the history and pinned.

### Improved
- **Codex context indicator shows remaining capacity** (green → yellow → red as it depletes), matching Codex's own "remaining" semantics instead of Claude's "used" semantics.
- **Kiro fresh-session Reader race fix.** Pre-existing session ids are now snapshot *before* PTY spawn (not after), with a 1-second discovery retry interval, preventing the race where a fast Kiro session creation was misidentified as pre-existing.
- **Kiro context parsing.** Added a Kiro-specific TUI status-line parser (`Kiro auto 2%` pattern) so Kiro context usage is displayed in the status bar.

## [3.9.1] - 2026-06-10

### Fixed
- **"Webview is disposed" crash storm on every tab close — and the freeze trigger it fed.** Closing a tab killed the ConPTY *without detaching its data listener*; the kill flushes the pty's remaining buffered output, so every late chunk re-entered `onData` on the already-disposed panel, where the `panel.active` getter throws. Live logs showed two thrown errors plus an "An unknown error occurred" toast on **every** tab close, and the 2026-06-10 extension-host freeze fired at exactly this point while closing a ~7-hour session whose pty had delivered 97,535 chunks. The panel now disposes the PTY data subscription **before** killing the pty (both the panel-dispose and the session-restart paths), and both `onData` handlers gained an `entry._disposed` early-return alongside the existing stale-pty guard. `onExit` stays attached so exit bookkeeping (state, session save) still runs.

### Implementation
- `panel/createPanel.js`: the onData subscription is kept on `entry._ptyDataSub`; `onDidDispose` disposes it first. `panel/restartPty.js`: detaches the previous subscription before killing the old pty, registers the new one the same way, and its `onData` now also checks `entry._disposed`. `lib/ptyChunk.js` already tolerated dispose-mid-flush (isDisposed check + try/catch around postMessage), so paced sends needed no change.

## [3.9.0] - 2026-06-09

### Added
- **Find files anywhere via the OS file index.** When a reader/terminal file link can't be resolved from the session's working directory (or its subfolders), the launcher now falls back to the OS file index to locate the file anywhere on disk and open it — so a bare filename an agent printed (e.g. `_merged_erp_inbound.csv` written to some output folder) opens with a click instead of dead-ending at "file not found". One exact-name hit opens immediately; several show a QuickPick; none falls back to the usual message. Strictly additive: turn it off with `claudeCodeLauncher.fileLocator.enabled`, and with no backend installed behaviour is unchanged (one extra `existsSync` probe on a miss). Backends: **Everything `es.exe` on Windows**, **Spotlight `mdfind` on macOS** (built in), **`plocate`/`locate` on Linux**. Exact-basename matches only; `$Recycle.Bin`, `node_modules`, and `.git` paths are filtered out; the index is over-fetched then filtered + capped so a small result limit can't be consumed by noise.

### Settings
- `claudeCodeLauncher.fileLocator.enabled` (default true), `claudeCodeLauncher.fileLocator.esPath` (Windows es.exe path; blank = auto-discover from `%LOCALAPPDATA%\Programs\everything-cli` or `Program Files\Everything`), `claudeCodeLauncher.fileLocator.maxResults` (default 20).

### Implementation
- New `src/lib/fileLocator.js`: pure `parseLocatorOutput` / `buildEsArgs` / `buildMdfindArgs` / `buildLocateArgs` + IO `resolveEsBinary` / `locateFiles` / `isLocatorAvailable` (all via `execFile`, no shell; 3s timeout; never throws — failures return `[]`). `handlers/openFile.js`: `handleOpenFile` is now async and runs `tryLocateOnDisk` as the last fallback (after cwd-resolve + the cwd basename walk), with a QuickPick on multiple hits and a fragment-suffix narrowing pass. `panel/messageRouter.js`: the `open-path` case hands a cwd-resolve miss to `handleOpenFile` so the index fallback runs.

### Tests
- 320 node + 54 vitest passing. New `test/unit/fileLocator.test.ts` (11 cases — exact-basename match, `.lnk` / recycle-bin / node_modules / .git filtering, case-insensitive dedupe + cap, arg builders). Verified end-to-end against a real `es.exe` on Windows (the `_merged_erp_inbound.csv` case → exactly one hit, three `.lnk` shortcuts filtered).

## [3.8.2] - 2026-06-08

### Added
- **macOS Keychain backend for multi-account switching.** On macOS, Claude Code stores its OAuth tokens in the login Keychain (service `Claude Code-credentials`), not in `~/.claude/.credentials.json` — so the file-based account switcher always saw "no active account" and could neither save nor switch profiles on a Mac. The switcher now reads and writes the live credentials through the Keychain (`security` CLI) on macOS and through the file elsewhere, chosen by a `credsBackend()` helper (override with the `CLI_LAUNCHER_CREDS_BACKEND` env var). Saved-profile snapshots and `.claude.json` stay plain files on every OS; only the *live* credentials transport is backend-aware. `switchProfile` swaps `.claude.json` (file rename + rollback) and then writes the Keychain, restoring the identity file if the Keychain write fails so the pair never ends up split (identity from one account, tokens from another).

### Changed
- **README rewritten (English + Korean) for the 4-agent scope.** The intro, a new "four agents" section, the feature list, and the honest-notes now cover Claude / Codex / Kiro / Antigravity instead of Claude only — each agent's reader support, input tone, and permission toggle laid out in a table — and stale version/command references were corrected. The Korean README keeps its first-person narrative voice.

### Implementation
- New `src/account/liveCreds.ts`: `credsBackend` / `readLiveCredsRaw` / `writeLiveCredsRaw` / `liveCredsExist` over `security find/add-generic-password` (run via `execFileSync`, no shell; the `-U` write reuses the existing item's account name so it never forks a duplicate). `profiles.ts`: a backend-aware `liveCredsHash` plus `readLivePairRaceSafe` / `readLiveIdentity` / `getActiveProfileSlug` / `syncActiveProfile`, and an `applyLiveSwap` dispatcher (file two-file swap vs `.claude.json`-then-Keychain swap, both with rollback).

### Tests
- 309 node + 54 vitest passing. New `test/account/liveCreds.test.ts` (15 cases — backend selection, Keychain read/write/exist round-trip via a mocked `security`, file fallback) and 3 new Keychain-switch cases in `profiles.test.ts` (write into the Keychain, `.claude.json` rollback on write failure, active-slug via the Keychain secret); the existing 36 profile cases are pinned to the file backend.

## [3.8.1] - 2026-06-05

### Changed
- **Rebranded to "CLI Launcher for Claude, Codex, Kiro & Antigravity".** The display name, description, in-app messages (`Claude Launcher:` → `CLI Launcher:`), command-palette titles, account-save notice, and README now reflect the 4-agent scope instead of Claude only. The extension id (`cli-launcher-for-claude`), all settings keys (`claudeCodeLauncher.*`), and the repository are intentionally unchanged, so existing installs, settings, and sessions carry over untouched.

### Notes
- Display/branding only — no functional code changes from 3.8.0.

## [3.8.0] - 2026-06-05

### Added
- **Codex (OpenAI) CLI as the 4th agent.** Full integration alongside Claude / Kiro / Antigravity: auto-detection, a dedicated **"Codex Sessions"** sidebar view, new-session + resume (`codex resume <id>`), a **live reader pane** (rollouts are jsonl, so the conversation renders), and handoff to/from Codex. Enable it in **Settings → Agent** — the view appears once Codex is installed + enabled. Codex stores sessions as `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`; the AI tone is **slate** (the only achromatic agent, matching OpenAI's identity).
- **Codex bypass toggle.** Settings → Agent → Codex → **"Bypass approvals + sandbox"** runs Codex with `--dangerously-bypass-approvals-and-sandbox` (skips all approval prompts and sandboxing). Off by default; **EXTREMELY DANGEROUS** — use only on trusted work. Mirrors the Kiro/Antigravity trust toggles.
- **Customizable reader sender names.** `claudeCodeLauncher.readerNames`: one global **"your name"** shown for your messages in every reader, plus a **per-agent AI name** (Claude / Kiro / Codex). Set them in Settings → Agent. Empty values fall back to "You" and the agent's label; names render verbatim (no forced uppercase) and are HTML-escaped.

### Fixed
- **Codex reader for restored + new sessions.** A restored Codex session — and the first new session opened after it — could show an empty reader: a restored session carries a real rollout id but no resume flag, so it stayed in fresh-discovery mode, never matched itself, and hijacked the next session's rollout. Sessions whose id resolves on disk now pin immediately, and spawn args use `resume <id>` so the terminal and reader stay in sync.
- **Codex Sessions tree refresh.** New Codex sessions now appear in the sidebar automatically (the shared tree-refresh helper was missing the Codex provider). Codex tab renames + exact-resume flags now persist across a window reload.
- **Defensive panel setup.** A throw in session-save / reader-watch can no longer abort wiring up a panel's PTY output handlers — previously this left a spawned terminal with a blinking cursor and no output.

### Implementation
- `agents/registry.js` + `pty/resolveCli.js`: `resolveCodexCli` + codex registry entry. `lib/sessionJsonl.js`: `listCodexSessions` / `findCodexSessionPath` + codex extraction (reads `event_msg` user/agent turns only — `response_item` duplicates assistant text and carries `<environment_context>`). `tree/SessionTreeDataProvider.js` + `activation.js` + `panel/createPanel.js` + `panel/restartPty.js`: Codex Sessions view, spawn, fresh-id pinning, bypass flag. `lib/readerRender.js`: `resolveReaderNames` + `renderBlocks` `names` option; `.role` uppercase dropped.

### Tests
- 309 node + 36 vitest passing (codex registry / codexSessions / readerNames suites added).

## [3.7.20] - 2026-06-04

### Changed
- **Hand off to any agent, not just claude↔kiro.** "Hand off to other agent" now lets you pick the target from **all enabled+installed agents other than the current one** (Claude / Kiro / Antigravity) instead of a fixed claude↔kiro toggle. With exactly one other agent it hands off directly; with two+ it shows a picker; with none it tells you to enable another agent in Settings → Agent. Esc cancels silently.

### Notes
- Handing off **to** Antigravity works (the note is injected into the agy prompt). Handing off **from** Antigravity isn't supported yet — agy transcripts are protobuf-in-SQLite (no jsonl), so the conversation can't be extracted; that path now shows a clear message instead of a generic "session file not found".

### Implementation
- `handlers/pickAgent.js`: `pickAgent({ exclude, placeHolder })` — optional `exclude` drops an agent from the candidate list (returns null when nothing's left, rather than the claude fallback); backward-compatible no-arg call unchanged.
- `activation.js` (`handoffToOther`): target resolved via the eligible-others list + `pickAgent({ exclude: source })` instead of `agent === 'claude' ? 'kiro' : 'claude'`; antigravity-source gets a specific "extraction not supported yet" message.

### Tests
- 291 node + 36 vitest passing (command-wiring change; no test logic affected).

## [3.7.19] - 2026-06-04

### Changed
- **Robot icon → agent picker; in-session "+" → current session's agent.** Reverts the v3.7.15 "everything launches the default agent" behavior into two distinct affordances:
  - The **robot icon** (editor/title) — and the status bar / welcome link, which share `claudeCodeLauncher.open` — now show the **agent picker** again (Claude / Kiro / Antigravity). The QuickPick only appears when 2+ agents are enabled+installed; with one it launches that, with none it falls back to claude. Esc cancels.
  - The **in-session toolbar "+"** now opens a new tab with the **same agent as the current session** (`entry.agent`) — clicking "+" in a Kiro tab opens another Kiro tab, etc. — instead of always the default agent.

### Implementation
- `activation.js` (`claudeCodeLauncher.open`): restored `pickAgent()` when no agent is forced in `opts` (agent-scoped commands / `openInMultiplexer` still bypass it via `opts.agent`).
- `handlers/toolbar.js` (`new-tab`): `createPanel(..., { agent: entry.agent })` instead of `{}`.

### Tests
- 291 node + 36 vitest passing (no test logic affected — command-wiring change).

## [3.7.18] - 2026-06-04

### Fixed
- **Antigravity sessions now actually appear in the sidebar (real on-disk format).** The Phase 1 parser assumed each `history.jsonl` line carried a `conversationId`, but the real agy v1.0.5 format (verified on a logged-in machine) is `{ "display": "…", "timestamp": <epoch-ms>, "workspace": "…" }` with **no id** — the resumable id is the `conversations/<id>.db` *filename*. The old parser skipped every id-less line, so the Antigravity Sessions view was always empty. `listAntigravitySessions` now reads the metadata from `history.jsonl` and pairs it with the `.db` ids by recency rank (newest history entry ↔ newest `.db`); an explicit id on the line is still honored if a future build adds one. Verified against the real `history.jsonl` + `.db` (one session "테스트" → resumes via `agy --conversation <id>`).

### Implementation
- `lib/sessionJsonl.js`: `listAntigravitySessions(cwd, _file?, _convDir?)` rewritten — history metadata + `conversations/*.db` id pairing, recency-rank match, explicit-id fast path, `.db`-less → empty (no resumable id).

### Tests
- 291 node (+2, antigravity parser cases reworked to the real format: `.db`-id pairing, no-`.db` empty, explicit-id, field/timestamp drift, malformed, cross-OS) + 36 vitest passing.

### Notes
- Cross-device sync uses a OneDrive symlink of the CLI session dirs (same as Claude's `~/.claude/projects/<cwd>` → OneDrive). Kiro's dir was symlinked on this device; Antigravity's symlink + the macOS/other-device setup are documented as a manual per-device step.

## [3.7.17] - 2026-06-04

### Added
- **Antigravity bypass-permissions toggle.** Settings → Agent now has a "Bypass permissions (--dangerously-skip-permissions)" checkbox for Antigravity, matching Claude's bypass toggle and Kiro's trust-all-tools. Bound to `claudeCodeLauncher.antigravity.trustAllTools` (the config existed since Phase 0; this surfaces it in the UI). Applies to newly opened and restarted agy sessions.
- **Cross-device session sync via OneDrive symlink (Kiro + Antigravity).** The Kiro and Antigravity session lists now match the same workspace across operating systems, so sessions synced through a OneDrive-symlinked CLI session dir (the same way Claude's `~/.claude/projects/<cwd>` is symlinked to OneDrive) show up — and resume — on every device. The cwd filter falls back from an exact path match to the last two path segments (parent + leaf, case-insensitive), so a vault at `c:\Obsidian\Won's 2nd Brain` (Windows) and `/Users/<me>/obsidian/Won's 2nd Brain` (macOS) are treated as the same workspace, while unrelated `/my/project` vs `/other/project` still don't collide. (Setting up the OneDrive symlinks themselves is a per-device infra step, documented in the repo notes — no extension code routes the files.)

### Changed
- **Antigravity sessions open as a plain terminal, not split view.** Since agy has no reader yet (its transcripts are protobuf-in-SQLite), the split layout would only show an empty reader pane — so antigravity tabs now ignore `splitLayoutDefault` and open terminal-only. The per-tab 👁 toggle still flips it.

### Fixed
- **Antigravity session titles now persist.** `saveSessions()` only wrote claude/kiro titles to their per-agent title stores; antigravity titles were dropped, so a renamed agy tab didn't keep its name. Added the `antigravitySessionTitles` branch (+ persists `isAntigravityResume` across Reload Window so the exact `--conversation <id>` resume survives, like kiro's `--resume-id`).

### Implementation
- `panel/settingsPanel.js`: antigravity `--dangerously-skip-permissions` checkbox in the Agent category; `antigravityTrustAllTools` added to `globals` + `ALLOWED_GLOBAL_KEYS`.
- `panel/createPanel.js`: `splitLayoutDefault` forced `false` when `agent === 'antigravity'`.
- `lib/sessionJsonl.js`: `_cwdMatch()` (exact-normalized → last-two-segment fallback) used by `listKiroSessions` + `listAntigravitySessions`.
- `store/sessionManager.js`: `antigravitySessionTitles` write branch + `isAntigravityResume` persistence.

### Tests
- 289 node (+2) + 36 vitest passing. New cases: cross-OS basename/segment matching for both `listKiroSessions` and `listAntigravitySessions`; the existing exact-cwd filter test still passes (no over-match on shared leaf names).

## [3.7.16] - 2026-06-04

### Added
- **Antigravity CLI (`agy`) — Phase 1: sidebar session tree.** A dedicated **Antigravity Sessions** view (alongside Claude/Kiro), shown when `agy` is installed *and* enabled. It lists this workspace's `agy` conversations newest-first — each row is one conversation (keyed by its conversation id, labelled by the agy display title or your rename), filtered to the current folder. Click a row to resume it with `agy --conversation <id>`. Conversations can be grouped, reordered, nested, and renamed exactly like Kiro sessions, all under an antigravity-only store namespace. The card reader stays off for `agy` this phase (its transcripts are protobuf-in-SQLite, not jsonl) — that's a later phase.

### Implementation
- `lib/sessionJsonl.js`: `listAntigravitySessions(cwd, _file?)` parses `~/.gemini/antigravity-cli/history.jsonl` — dedupes by conversation id (append-only log → latest record wins), filters by cwd (drive-case + slash insensitive for Windows), sorts newest-first, and tolerates field-name drift (`conversation_id`/`cwd`/`title`/`updated_at`) + ISO/epoch-s/epoch-ms timestamps.
- `tree/SessionTreeDataProvider.js`: `antigravity` agentMode — `STORE_KEYS.antigravity` (fully separate group/parent/sortOrder/titles keys), `_buildAntigravitySessions()` (mirrors `_buildKiroSessions`, reuses `_buildAgentGroups`), `_loadSessionIds()` branch, antigravity-scoped DnD MIME pair, and `antigravitySession` recognized in `handleDrag`/`handleDrop`.
- `activation.js`: registers the `antigravitySessions` tree view + provider, `newAntigravity` command, `antigravityAvailable` context key (refreshed on `enabledAgents` change), `resumeSession` antigravity branch (`isAntigravityResume` → `agy --conversation <id>`), `providerForItem` + `moveUnderSession` routing.
- `panel/createPanel.js`: entry carries `isAntigravityResume` so a panel restart re-resumes via `--conversation <id>` (the spawn branches for `agy` already shipped in Phase 0). `state.js`: `antigravityTreeProvider` + `refreshSessionTrees()` includes it.
- `package.json`: `antigravitySessions` view (gated on `antigravityAvailable`), `newAntigravity` command + view-title `+`/refresh, and the session/group context-menu set (no Trash — agy's history.jsonl is an append-only log, not per-session files).

### Tests
- 287 node (+14 new) + 36 vitest passing. New `test/unit/antigravitySessions.test.ts` covers the parser (cwd filter, dedupe, field/timestamp drift, malformed/missing-file handling, Windows path matching) and the provider in `antigravity` mode (store-key isolation vs claude/kiro, group build + Recent Sessions, the conversation-resume command payload, nesting, DnD MIME scoping).

### Notes
- The `history.jsonl` path + line schema are from the work-PC handoff (agy v1.0.5). The parser is fixture-verified here; an end-to-end check needs a logged-in `agy` that actually writes the file (on a logged-out machine `agy` never creates it).

## [3.7.15] - 2026-06-04

### Added
- **Antigravity Spectrum theme.** A third input-area tone, alongside Claude (coral) and Kiro (purple), themed after the Antigravity logo — an azure (`#34c2e0`) accent on a deep teal-charcoal panel, with a rainbow-gradient swatch in the picker. `Auto` now resolves Antigravity panels to it automatically (Claude → coral, Kiro → purple, Antigravity → azure); the assistant role accent and the bottom input area both follow it. Pickable in the theme picker and Settings → Theme, and `defaultTheme` can pin it for every panel.

### Changed
- **The "new session" icon now launches your default agent directly — no agent QuickPick.** Clicking the editor-title icon, the toolbar `+`, the status bar, or the welcome link opens a session with the default agent (`claudeCodeLauncher.agent`) instead of prompting which agent to use each time. Set the default in **Settings → Agent → "Default for new sessions"** (the radio was already there; it's now what the new-session icons obey). To launch a *specific* non-default agent, use the per-agent **Quick Actions** header or the agent's session view `+`.

### Implementation
- `panel/webviewClient.js`: `antigravity` palette in `themes`; `IS_ANTIGRAVITY` threaded; `applyTheme('auto')` → `IS_KIRO ? 'kiro' : IS_ANTIGRAVITY ? 'antigravity' : 'claude'`; `initialPanelTheme` accepts `antigravity` as an explicit pin.
- `panel/webviewContent.js`: Antigravity entry in the theme picker (rainbow swatch) and the Settings theme select. `i18n/en.js` + `ko.js`: `themeAntigravity`. `package.json`: `defaultTheme` enum gains `antigravity`.
- `activation.js` (`open`) + `handlers/toolbar.js` (`new-tab`): drop the `pickAgent()` prompt; `createPanel` resolves the default agent from `claudeCodeLauncher.agent` when none is forced.

### Tests
- 273 node + 36 vitest passing; rendered the webview client for `antigravity`/`claude` and asserted the palette, `auto` resolution, `IS_ANTIGRAVITY` threading, picker/select options, and that `open`/`new-tab` no longer call `pickAgent`.

## [3.7.14] - 2026-06-04

### Added
- **Antigravity CLI (`agy`) as a third agent — Phase 0 (launch).** You can now run Google's Antigravity CLI in a launcher tab alongside Claude and Kiro. Enable it in **Settings → Agent** (opt-in, like Kiro), then pick **Antigravity** when opening a new session. Includes a per-agent **trust toggle** (`antigravity.trustAllTools` → runs `agy --dangerously-skip-permissions`). This phase covers launching/continuing sessions; the sidebar session tree and the card reader for `agy` come in later phases (its conversations are stored as protobuf-in-SQLite, not jsonl, so they need their own parser).

### Implementation
- `pty/resolveCli.js`: `resolveAntigravityCli()` — `~/.local/bin/agy` → `%LOCALAPPDATA%\agy\bin\agy.exe` (Windows installer) → PATH (absolute via `where.exe`, since node-pty needs it).
- `agents/registry.js`: `antigravity` entry (`agy`) — auto-surfaces in the Agent settings category and the new-session picker once enabled + installed.
- `panel/createPanel.js` + `panel/restartPty.js`: `agy` spawn branch — fresh `agy`, `--continue` (auto-restore), `--conversation <id>` (future Tree resume), `+ --dangerously-skip-permissions` when trusted.
- `panel/createPanel.js` + `lib/sessionJsonl.js`: reader is gated off for `antigravity` (no jsonl transcript yet).
- `package.json`: `agent` enum gains `antigravity`; new `antigravity.trustAllTools` config.

### Tests
- 273 node + 36 vitest passing; verified `resolveAntigravityCli` detects the installed binary, the registry exposes `antigravity`, and the reader path is gated.

## [3.7.13] - 2026-06-04

### Fixed
- **Kiro no longer drifts to the top of the terminal.** Kiro is a full-screen TUI that redraws in the *normal* buffer (`CSI 2J` + cursor-home, no alt-screen). The v3.7.3 fix tracked "is the user at the bottom?" via `onScroll`, but Kiro's own redraws scroll the viewport programmatically and `onScroll` can't distinguish that from a user scroll — so the follow flag flipped off and the view stuck at the top. The real fix is upstream: Kiro terminals now use `scrollback: 0`, giving them alt-screen-like behavior (repaint in place, no scrollback for stale frames to pile into and no room for the viewport to drift), plus an unconditional `scrollToBottom()` after each Kiro write. Claude's inline-output path is unchanged.

### Implementation
- `webviewClient.js`: `new Terminal({ scrollback: IS_KIRO ? 0 : 5000 })`; removed the `kiroStick`/`onScroll` follow flag; Kiro's output handler now `term.write(cleaned, () => term.scrollToBottom())`.

### Tests
- 273 node + 36 vitest passing; rendered the webview client for both agents and asserted the `scrollback` branch, the unconditional Kiro scroll-to-bottom, and that no `kiroStick` references remain.

## [3.7.12] - 2026-06-04

### Fixed
- **The per-agent input tone is back.** Choosing a theme once in Settings wrote `claude` or `kiro` to the global `defaultTheme`, which then pinned every panel — Claude tabs and Kiro tabs both showed the last-picked color instead of each following its own agent. Root cause: the theme picker only had explicit `Claude`/`Kiro` options, so there was no way to ask for "follow the agent," and any pick became a global override.

### Added
- **`Auto (agent)` theme** — now the default. Each panel follows its own agent (Claude → coral, Kiro → purple); `Claude`/`Kiro` remain as explicit pins for users who want one tone everywhere. The theme picker and Settings dropdown both lead with **Auto**.

### Implementation
- `webviewClient.js`: `initialPanelTheme` resolves non-`claude`/`kiro` values (incl. legacy `default`/`midnight`/…) to `'auto'`; `applyTheme()` maps `'auto'` → `IS_KIRO ? 'kiro' : 'claude'` per panel.
- `webviewContent.js`: `Auto` option added to the theme picker (split coral/purple swatch) and the Settings `set-theme` select.
- `package.json`: `defaultTheme` config rewritten from the stale background-theme enum (`default`/`midnight`/`ocean`/…) to `auto`/`claude`/`kiro`, default `auto`.
- `i18n/en.js` + `ko.js`: `themeAuto` label.

### Tests
- 273 node + 36 vitest passing; rendered the webview client for both agents and asserted the `auto` resolution, `IS_KIRO` threading, and explicit-pin guard.

## [3.7.11] - 2026-06-04

### Changed
- **The robot icon is now neutral gray instead of Claude coral.** The robot in the editor title bar (top-right), the activity-bar view container, and the command-palette entries all came from one coral (`#D97757`) `claude-robot.svg`. Now that the launcher hosts non-Claude agents, the icon is a theme-neutral gray so it no longer reads as "Claude" — agent identity is already carried by the per-agent input theme (Claude coral / Kiro purple). The command icons use a light/dark split because VS Code renders contributed command icons as-is without recoloring.

### Implementation
- `icons/claude-robot.svg`: coral `#D97757` → `#8B949E` (used by the dark-theme command icon + the masked activity-bar container icon).
- `icons/claude-robot-light.svg` (new): `#57606A` variant for light themes.
- `package.json`: the `open` / `openTerminal` command icons now point `light` → `claude-robot-light.svg`, `dark` → `claude-robot.svg` (activity-bar container stays `claude-robot.svg`, masked to the theme color anyway).

### Tests
- 273 node + 36 vitest passing (icon/manifest-only change; no test references the icon).

## [3.7.10] - 2026-06-04

### Changed
- **Status bar now says "Agent" instead of "Claude".** The IDE status bar item read `Claude Running` / `Claude Needs Attention` / `Claude Idle` (plus `Claude Done` / `Claude Error`, and `Claude Code` at rest), but the launcher now runs non-Claude agents (Kiro) too, so a hard-coded "Claude" was misleading. The status bar aggregates every open agent tab, so it now reads `Agent Running` / `Agent Idle` / `Agent Needs Attention` / `Agent Done` / `Agent Error`, with `Agent` as the resting (no-tabs) label — both EN and KO locales.

### Implementation
- `i18n/en.js` + `i18n/ko.js`: `sbIdle` / `sbRunning` / `sbAttention` / `sbDone` / `sbError` reworded Claude → Agent.
- `panel/statusIndicator.js`: the no-panel resting label `$(hubot) Claude Code` → `$(hubot) Agent`.

### Tests
- 273 node + 36 vitest passing (no test references the status strings; the unrelated `Claude Code` agent-label tests are unchanged).

## [3.7.9] - 2026-06-04

### Added
- **Kiro Sessions now has Recent Sessions and Trash, matching Claude Sessions.**
  - Ungrouped Kiro sessions are collected under a collapsible **Recent Sessions** header (they used to list flat at the root).
  - A 🗑 action on each Kiro session moves it to **Trash**; the Trash node lists trashed sessions, clicking one restores it, and the Trash header has **Empty Trash** (permanent delete, with a confirmation). Trashing moves the session's `.json` + `.jsonl` into `~/.kiro/sessions/cli/trash/`, so `kiro-cli` and the launcher stop listing it until you restore.

### Implementation
- `tree/SessionTreeDataProvider.js` `_buildAgentGroups()`: wrap ungrouped sessions in a `recentGroup` node; for kiro, append a `kiroTrashGroup` built from `~/.kiro/sessions/cli/trash` via `listKiroSessions(cwd, trashDir)`. New `_kiroTrashDir()`.
- `activation.js`: `trashKiroSession` (move files to trash + drop from kiro groups), `restoreKiroSession` (move back), `emptyKiroTrash` (permanent delete, confirmed). `package.json`: 3 commands + `view/item/context` menus (kiroSession 🗑, kiroTrashed ↺, kiroTrashGroup empty).

### Tests
- 273 node + 36 vitest passing (kiro group/nesting tests updated for the Recent Sessions wrapper; the `.None` leaf-row guard bumped to ≤4 for the trash leaf).

## [3.7.8] - 2026-06-04

### Fixed
- **The reader now shows Kiro tool-use turns instead of dropping them.** A Kiro assistant turn that calls a tool is usually an empty `text` block + a `toolUse` block; the kiro parser only kept non-empty `text`, so those whole turns vanished and tool-heavy conversations looked sparse or empty in the card reader. Tool calls now render as `🔧 <tool> — <purpose>`, so the full conversation flow is visible (truly-empty turns are still skipped).

### Added
- **Rename a session from the sidebar** (Claude Sessions + Kiro Sessions) — a ✎ action on each session row. Kiro has no auto-generated title (it falls back to the session's first message), so this is the reliable way to give a Kiro session a stable name; it works on closed sessions too. The name is stored per agent (`kiroSessionTitles` / `claudeSessionTitles`) and shows as the tree label; an open tab for that session updates live.

### Implementation
- `lib/sessionJsonl.js` `_extractKiroMessages()`: render `toolUse` content blocks (tool name + its `__tool_use_purpose`).
- `activation.js`: new `claudeCodeLauncher.renameSessionTitle` command — writes the entered name to `prov._storeKey('titles')`, refreshes the tree, and syncs any open tab. `package.json`: command + `view/item/context` entries for `kiroSession` and `session`/`subSession` (inline ✎).

### Tests
- 273 node + 36 vitest passing (the kiro parser test now asserts tool-use turns render, empty turns skip).

## [3.7.7] - 2026-06-04

### Added
- **Per-agent startup flags under Settings → Agent.** The Claude agent row now carries two launch toggles, matching Kiro's Trust-all-tools layout:
  - **Effort max (`--effort max`)** — relocated from Settings → General ("Auto Effort Max") to sit next to the agent. Same config key (`claudeCodeLauncher.autoEffortMax`), so your existing setting is preserved.
  - **Bypass permissions (`--dangerously-skip-permissions`)** — new. Launches Claude sessions in bypass-permissions mode (skips tool/permission prompts) without `shift+tab` each time. Off by default; use with care. Config key `claudeCodeLauncher.claude.bypassPermissions`.
  Both apply to newly opened and restarted Claude sessions; the Agent section is now symmetric per agent (Claude: effort/bypass, Kiro: trust-all-tools).

### Implementation
- `panel/createPanel.js` + `panel/restartPty.js`: claude spawn args append `--dangerously-skip-permissions` when `claude.bypassPermissions` is set (alongside the existing `--effort max`).
- `panel/settingsPanel.js`: the Auto Effort Max field is removed from General; the Claude agent row renders Effort-max + Bypass-permissions toggles (added to the settings globals + the write allowlist).
- `package.json`: new `claudeCodeLauncher.claude.bypassPermissions` boolean (default false); `autoEffortMax` description updated (it's a spawn flag now, not an idle-send).

### Tests
- 273 node + 36 vitest passing. The settings panel was rendered and its client script syntax-checked (Effort/Bypass toggles present, kiro block intact, the General field removed).

## [3.7.6] - 2026-06-04

### Fixed
- **Image-paste cancel now works in Kiro tabs.** Kiro's TUI runs in Windows *win32-input-mode* and ignores the client-side backspaces the launcher used to undo an image-path injection, so [취소] couldn't remove an already-injected path. Kiro tabs now **defer** the injection: pasting an image saves the temp PNG and shows a toast with [붙여넣기]/[취소] — the path is written to Kiro only when you confirm, so cancel simply discards it (nothing was injected). Claude tabs keep the immediate inject + backspace-to-cancel behaviour. (Confirmed empirically that neither `0x7f`/`0x08` raw backspaces clear Kiro's input via the launcher.)
- **Renaming a Kiro session now updates its label in the Kiro Sessions sidebar.** Session-title persistence was hardcoded to the `claudeSessionTitles` store and the Kiro Sessions tree only read the kiro metadata title — so a renamed kiro session's new name went to the wrong store and never appeared. `saveSessions()` now splits titles by agent into `claudeSessionTitles` / `kiroSessionTitles`, and `_buildKiroSessions()` reads `kiroSessionTitles` first (falling back to the kiro meta title).

### Implementation
- `handlers/pasteImage.js`: both paste paths skip the upfront `pty.write` when `entry.agent === 'kiro'` and flag the result `deferred`; `panel/messageRouter.js` gains an `inject-paste-file` case that writes the path on confirm.
- `panel/webviewClient.js`: the image-paste-result toast offers [붙여넣기]/[취소] for a deferred (kiro) result.
- `store/sessionManager.js`: title persistence split by agent. `tree/SessionTreeDataProvider.js`: `_buildKiroSessions()` labels from `kiroSessionTitles` first.

### Tests
- 273 node + 36 vitest passing.

### Note
- The Kiro "Trust all tools" toggle persists from 3.7.3 onward (the setting key is registered in the manifest). If it appears to not save, you are likely on a pre-3.7.3 build where the key was unregistered and `config.update` silently dropped it — updating resolves it.

## [3.7.5] - 2026-06-04

### Changed
- **The Kiro tone now extends to the reader's welcome robot and the assistant message accent.** In a Kiro tab the empty-state welcome robot and the vertical accent line on the left of assistant messages were still coral; they now follow the agent theme (purple for Kiro, coral for Claude), matching the input area added in 3.7.4. The standalone reader window (which has no agent theme) keeps the coral fallback.

### Implementation
- `lib/readerRender.js`: the welcome robot SVG's 5 coral fills/stroke became `currentColor` (the 3 white eye/mouth shapes are unchanged), so the robot takes its color from CSS.
- `webviewStyles.js` + `readerView.js`: `.rw-robot` gains `color: var(--accent, #D97757)`; `#reader-area .msg-assistant .msg-body`'s left border uses `var(--accent-glow-strong, …)` (the 0.5-alpha accent, matching the previous coral softness).

### Tests
- 273 node + 36 vitest passing. `renderWelcome()` verified (5 `currentColor` shapes, 3 white eyes kept, no hardcoded coral remaining).

## [3.7.4] - 2026-06-04

### Changed
- **Themes now tint the bottom input area, not the terminal.** A theme used to recolor the whole xterm terminal (background/foreground/cursor) and the window frame. Now the terminal always keeps its default colors, and the theme sets the *tone* of the input panel instead — the accent (focus border, send button, caret, queue/slash highlights, typing glow) **and** the input panel background. Output stays visually consistent across agents.
- **Themes are agent-branded and auto-follow the panel's agent.** Claude tabs get the coral "Claude Dark" tone (identical to before), Kiro tabs get the new purple "Kiro Purple" tone — applied automatically when the tab opens. Override per tab from the theme picker (right-click → Change Theme); an explicit pick in Settings acts as a global override. The old scenic themes (Midnight/Ocean/Forest/Sunset/Aurora/Warm) are removed in favour of this agent-theme model (foundation for future Antigravity/Codex tones).

### Implementation
- `webviewStyles.js`: the input area's hardcoded coral (`#D97757`/`#C96442`) + panel/textarea backgrounds + glows became CSS variables (`--accent`, `--accent-strong`, `--accent-deep`, `--accent-panel-bg`, `--accent-input-bg`, `--accent-glow`, `--accent-glow-strong`, `--accent-muted`) with the original coral as the fallback — so nothing changes until a theme is applied.
- `webviewClient.js`: `themes` is now `{ claude, kiro }`, each with a dark + light input-tone palette; `applyTheme()` sets the CSS variables only (no more `term.options.theme` / frame recolor). The initial theme resolves to an explicit `claude`/`kiro` global pick, else the panel's agent (via the `IS_KIRO` flag threaded from v3.7.3), applied synchronously to avoid a flash.
- `webviewContent.js`: theme picker + settings theme select rebuilt to Claude / Kiro with tone swatches; the queue-add button uses the accent variable.
- `i18n`: `themeClaude` ("Claude Dark") + `themeKiro` ("Kiro Purple"); the theme section retitled "Agent Theme".

### Tests
- 273 node + 36 vitest passing. Rendered webview client + full HTML verified for both agents (palettes present, `applyTheme` sets `--accent`, terminal no longer recolored, picker shows Claude/Kiro, input CSS fully variable-ized).

## [3.7.3] - 2026-06-04

### Added
- **Kiro "Trust all tools" toggle** (CLI Launcher Settings → Agent, under Kiro). When on, Kiro sessions launch with `kiro-cli chat --trust-all-tools` so Kiro may use any tool without asking for confirmation each time. Off by default (Kiro prompts per tool). Applies to newly opened and restarted Kiro sessions; existing tabs pick it up on restart. Config key: `claudeCodeLauncher.kiro.trustAllTools`.

### Fixed
- **Kiro terminal now stays pinned to the bottom** like the Claude terminal, instead of drifting to the top of the pane on new output. Kiro renders a full-screen frame in the *normal* buffer (no alternate screen): it clears with `CSI 2J` and redraws via cursor-home, which made xterm's pre-write "am I at the bottom?" snapshot go stale mid-redraw, so the viewport could land above Kiro's input line. Kiro sessions now follow the bottom on every write via an explicit scroll-intent flag (set from real scroll gestures through `term.onScroll`) rather than the fragile per-write snapshot, so the input line stays visible — and scrolling up still pauses the follow until you return to the bottom. Claude's inline-render path is unchanged.

### Implementation
- `panel/createPanel.js` + `panel/restartPty.js`: append `--trust-all-tools` to the kiro `chat` args when `claudeCodeLauncher.kiro.trustAllTools` is set.
- `panel/webviewContent.js` + `panel/webviewClient.js`: thread the panel's `agent` into the webview as `IS_KIRO`; for kiro the output handler keeps a `kiroStick` follow flag (updated by `term.onScroll`) and `scrollToBottom()`s after each write unless the user scrolled up.
- `panel/settingsPanel.js`: the Kiro agent row gains a "Trust all tools (--trust-all-tools)" checkbox bound to the global; `kiro.trustAllTools` added to the settings globals and the write allowlist.
- `package.json`: new `claudeCodeLauncher.kiro.trustAllTools` boolean (default false).

### Tests
- 273 node + 36 vitest passing. Kiro PTY behaviour confirmed empirically (no alt-screen; `2J` + cursor-home full-redraw), and the rendered webview client was syntax-checked for both agents (`IS_KIRO` true/false).

## [3.7.2] - 2026-06-04

### Fixed
- **Kiro readers no longer show other sessions' transcripts.** With two or more Kiro tabs open in the same folder, every reader rendered whichever session wrote most recently instead of its own conversation. `getSessionJsonlPath()` ignored the session id for Kiro and always returned `findLatestKiroSessionPath(cwd)` (cwd-latest) — fine for one session per cwd, wrong the moment a second appears (verified against two real sessions sharing the vault cwd: both resolved to the newer one). Now, when the real Kiro id is known, the reader reads that exact `<id>.jsonl`; a fresh session — whose id Kiro assigns and we don't know at spawn — is **discovered and pinned** on its first transcript write, then reads its own file thereafter. Our placeholder `crypto.randomUUID()`s never exist as `<id>.jsonl` on disk, so an `existsSync` check cleanly tells a real id from a not-yet-pinned placeholder.

### Implementation
- `lib/sessionJsonl.js` `getSessionJsonlPath()`: for kiro, return `~/.kiro/sessions/cli/<sessionId>.jsonl` when that file exists; only an unknown placeholder id falls back to `findLatestKiroSessionPath(cwd)`.
- `panel/createPanel.js` `startReaderWatch()`: a fresh kiro panel snapshots the session ids that already existed for its cwd, then claims the first NEW, unclaimed id that appears — pinning it onto `entry.sessionId` (and setting `isKiroResume`, so a restart resumes via `--resume-id`) and persisting it. A module-level `_claimedKiroIds` set stops two fresh panels in one cwd from claiming the same id; the claim is released on panel dispose. A Tree-resume owns its real id immediately.
- Known limit: two kiro tabs opened in the same folder *before either writes its first transcript* can still be assigned in the wrong order — there is no on-disk id to disambiguate them yet. Opening them one at a time (the normal flow) is exact.

### Tests
- 273 node + 36 vitest passing. New `kiroReaderPath.test.ts`: a known id resolves to its own file, the older session is not pulled to the newest (the actual bug), and an unknown placeholder falls back to cwd-latest. (`USERPROFILE`+`HOME` overridden so `os.homedir()` resolves the fixtures cross-platform.)

## [3.7.1] - 2026-06-04

### Fixed
- **Kiro sessions now launch on Windows.** Opening a new Kiro session failed with `PTY spawn FAILED: File not found:`. `resolveKiroCli()` only checked the macOS/Linux standalone path (`~/.local/bin/kiro-cli`) and otherwise fell back to the bare command name `kiro-cli.exe`. That bare name passes a `child_process --version` probe (Node resolves it via PATH) but then fails inside node-pty, because winpty/conpty does **not** search PATH — it needs an absolute path. The Windows installer location (`%LOCALAPPDATA%\Kiro-Cli\kiro-cli.exe`) was never checked. The resolver now (1) checks the Windows installer dir, and (2) resolves any PATH hit to an absolute path via `where.exe`, so node-pty always receives a spawnable absolute path. macOS was unaffected because `~/.local/bin/kiro-cli` exists there and was returned as an absolute path. The same hardening was applied to `resolveClaudeCli()`'s PATH fallback (identical latent bug, previously masked because `~/.local/bin/claude.exe` exists on the affected machine).

### Changed
- **New installs enable only Claude by default** (`enabledAgents` default is now `["claude"]`, was `["claude","kiro"]`). Kiro is opt-in — enable it in CLI Launcher Settings → Agent. This keeps the default surface Claude-only for users who don't have Kiro installed; the new-session picker and Kiro Sessions view appear once Kiro is both enabled and installed.

### Implementation
- `pty/resolveCli.js`: new `resolveOnPath(name)` helper — Windows uses `where.exe <name>` (first PATH hit, absolute path); Unix verifies `<name> --version` and returns the bare name (execvp searches PATH). `resolveKiroCli()` gains a `%LOCALAPPDATA%\Kiro-Cli\kiro-cli.exe` check; both resolvers route their PATH fallback through `resolveOnPath` so the returned `shell` is always absolute on Windows.
- `enabledAgents` default changed in `package.json` (config schema) and the four runtime readers: `activation.js`, `handlers/pickAgent.js`, `tree/QuickActionsProvider.js`, `panel/settingsPanel.js`.

### Tests
- 269 node + 36 vitest passing — now green on Windows too. `kiroSessionGroups.test.ts` overrides `USERPROFILE` as well as `HOME`, because `os.homedir()` reads `USERPROFILE` on Windows; the two kiro-grouping cases pointed their fake `~/.kiro` fixtures at `HOME` only and so failed on Windows (a latent test-portability bug from the 3.7.0 Kiro work, not a product regression).

## [3.6.14] - 2026-06-01

### Fixed
- **The terminal pane's content now sits at the pane bottom reliably — including on freshly opened panels/tabs and after `/clear`.** Previously a short startup screen could render at the top of a tall terminal instead of hugging the bottom. The cause was the leftover "background-terminal" trick (the pty forced to 40 logical rows + the xterm CSS-anchored to the pane bottom), whose only consumer — the in-reader choice-bar menu detector — was already removed in 3.6.12. That trick created a pty/xterm row mismatch that bottom-anchoring tried to paper over, which mispositioned content whenever Claude's output was short (a fresh panel, a session right after `/clear`), because Ink renders the input line *after* its content rather than pinned to the screen bottom. The terminal now fits the visible pane normally and the pty resizes to the actual row count, so Claude's input lands at the pane bottom on its own.
- **Navigating an open menu (e.g. `/model`) with the arrow keys no longer collapses the auto-expanded terminal as if you'd already answered.** The input handler clears the rolling affordance tail on a keystroke so a just-answered menu's footer can't keep the prompt-affordance "present" and block the terminal-restore — but it was doing this on *every* key, including the arrows used to move within a still-open menu. Because Ink re-renders a navigated menu only partially (the changed rows, not the footer the detector keys on), clearing mid-navigation lost the footer and falsely restored the terminal. A new `isNavKey()` guard keeps the tail intact on pure cursor-navigation keys (arrows / page / home / end); only an actual answer (digit / Enter / Esc / typing) clears it.

### Implementation
- `webviewClient.js`: removed the `BG_TERM_ROWS = 40` `term.resize` override — the terminal just `fitAddon.fit()`s the visible pane now.
- `webviewStyles.js`: dropped the `#terminal .xterm { position: absolute; bottom: … }` bottom-anchoring; the xterm fills the pane in normal flow with `#terminal`'s padding as inset.
- `messageRouter.js`: the `resize` handler resizes the pty to the actual `msg.rows` (was `Math.max(rows, 40)`); new pure `isNavKey(data)` helper gates the `input` handler's `entry._recentTail = ''` so navigation keys preserve the tail. Idle prompt detection is unchanged — it's byte-based on the PTY footer, which Claude emits even when a tall menu is windowed into a short pane.

### Tests
- 237 node + 36 vitest passing.

## [3.6.13] - 2026-06-01

### Changed
- **The reader's empty state is now a branded welcome screen instead of the bare "Waiting for session output…" line.** Before any conversation output exists — a freshly opened panel, or a session with zero messages yet — the reader shows the Claude Code wordmark, the robot mascot, and a short hint, matching Claude Code's own welcome look. It transitions to the live transcript as soon as messages arrive.

### Implementation
- `readerRender.js`: new `renderWelcome()` returns the splash markup (inline `claude-robot.svg`, static/trusted). `renderBlocks([])` returns it and `createPanel.js` passes it as the initial reader HTML, so both the initial load and the zero-message state are covered — for the split-pane reader and the standalone reader view.
- `.reader-welcome` / `.rw-*` styles added to `webviewStyles.js` and `readerView.js`.

## [3.6.12] - 2026-05-31

### Changed
- **Interactive prompts now fire a desktop notification (and, in reader/split view, auto-expand the bottom terminal) instead of rebuilding the menu as in-reader buttons.** The previous inline y/n prompt-bar and numbered choice-bar screen-scraped raw PTY ANSI to reconstruct Claude's menus as clickable buttons; that mis-fired on plain text (a bare `(y/n)` in prose) and on a `/model` menu rendered above a code diff (phantom options). They are removed. Now, when output settles on an interactive prompt (a `/model`-style menu, a trust/permission prompt, or a y/n), the tab escalates to needs-attention + a desktop notification — regardless of the 7s running threshold, since menus appear in under 3s — and in reader/split view the bottom terminal pane grows so the menu is visible and answerable without dragging, restoring your ratio when the prompt clears.
- **Built-in slash-command autocomplete synced to the current Claude Code (Opus 4.8 era) built-ins.** Removed commands that no longer exist (`/pr-comments` gone v2.1.91, `/vim` gone v2.1.92, `/output-style` folded into `/config`, `/migrate-installer`) and added the current core + integration commands (`/plan`, `/rewind`, `/status`, `/theme`, `/diff`, `/branch`, `/rename`, `/recap`, `/background`, `/tasks`, `/btw`, `/copy`, `/sandbox`, `/privacy-settings`, `/skills`, `/plugin`, `/keybindings`, `/usage-credits`, `/feedback`, `/mobile`, `/desktop`, `/teleport`, `/remote-control`, `/install-slack-app`). Bundled skills (`/code-review`, `/debug`, `/loop`, …) are intentionally excluded — they're surfaced through the personal PKM/OMC catalog. Verified against the official commands reference.
- HUD now shows the active model name; the account status bar shows the full email.

### Implementation
- New `src/lib/promptAffordance.js` — a conservative, idle-gated prompt detector (Claude's interactive footer keywords + a caret-anchored numbered-menu check, not bare tokens). Pure + unit-tested. `createPanel.js` runs it in the idle timer against a rolling `entry._recentTail`, deduped on `entry._promptSig`; `messageRouter.js` drops the tail on user input so a just-answered menu's footer can't keep the affordance "present". Detection is ext-side, so it also fires on background tabs.
- Terminal auto-expand lives in `webviewClient.js` `setupSplitter` (`expandTerminalForPrompt` / `restoreTerminalAfterPrompt`, reader flex-basis ≤40%, never persisted), driven by new `prompt-terminal-expand` / `prompt-terminal-restore` messages.
- Removed: `choicePrompt.js` (+ test/fixture), `detectBinaryPrompt`, `looksLikePrompt`, the `prompt-detected` / `choice-detected` / `prompt-respond` / `choice-respond` protocol, `showPromptBar` / `showChoiceBar` + DOM + CSS, `choiceBarTitle` i18n.
- New `src/pty/backend.js` (`createBackend` / `createPtyBackend`) — a named, behaviour-identical spawn seam used by `createPanel.js`.
- Slash catalog: `BUILTIN_EXTRAS` rewritten (39 entries) in `slashRegistry.js`; `/plan` + `/rewind` added to the primary array; en/ko labels at parity (55 keys each), no duplicates.

### Tests
- 237 node + 36 vitest passing. Independent code review (0 Critical/High) addressed.

## [3.6.11] - 2026-05-30

### Changed
- **`autoEffortMax` now injects `--effort max` as a CLI flag at spawn time instead of typing `/effort max` once the session goes idle.** The previous behaviour sent the slash command through PTY input ~800 ms after the first idle, which left a visible `/effort max` line in the terminal and only took effect once the prompt was ready. The flag path starts the session at max from the first token with no on-screen command. The setting key, persisted value, and settings toggle are unchanged; turning it off falls back to the model's configured baseline effort (e.g. `effortLevel`).

### Implementation
- `createPanel.js`: `args` spreads `...(autoEffortMax ? ['--effort', 'max'] : [])` after `claudeArgs`. The multiplexer wrap reuses the same `args`, so both the direct and `psmux`/`tmux` backends inherit the flag.
- `restartPty.js`: reads `claudeCodeLauncher.autoEffortMax` and appends the same flag to the `--resume` argv, so reload-window restores also start at max.
- `webviewClient.js`: removed the first-idle slash-injection block (`/effort max` + toast); the spawn-time flag supersedes it.

## [3.6.10] - 2026-05-21

### Fixed
- **Republish to recover the win32-x64 artifact.** v3.6.9 shipped darwin-arm64 and linux-x64 to Open VSX but the win32-x64 artifact never became visible: its 23 MB / 78 MB-unpacked vsix (bloated with MSVC build intermediates — see the v3.6.9 `.vscodeignore` note below) exceeded the Open VSX publish gateway's upload timeout, returning HTTP 503 on every attempt. One of those timed-out attempts left a half-registered, *inactive* `3.6.9 (win32-x64)` entry on Open VSX — enough that `ovsx publish` then reported "already published, but currently isn't active and therefore not visible" and refused to re-upload the (now slimmed) artifact at the same version. Since ovsx cannot overwrite an existing version and the inactive entry cannot be cleared via the CLI, v3.6.10 is a clean version bump so all three platforms register fresh. No code changes from v3.6.9 — the `.vscodeignore` slimming (win32 vsix now ~7 MB) and the workflow's idempotent + retry publish loop are already on `main`.
- **Publish workflow no longer treats an inactive duplicate as a successful skip.** The idempotent loop matched the bare string "is already published", which also matched the "...but currently isn't active" variant — so a half-published zombie was silently skipped and the job went green. The match is now narrowed: a plain already-published line is a soft skip, but an "isn't active" / "not visible" variant is surfaced as an error so a broken partial publish can't masquerade as success.

## [3.6.9] - 2026-05-21

### Fixed
- **Sessions placed in a custom group no longer disappear from the tree once newer activity pushes them past the top-30 mtime window.** `_loadSessions` had a hard `.slice(0, 30)` cap inherited from the original Recent Sessions design; that cap was applied before group membership was consulted, so explicit bucketing — the strongest signal a user can give that a session matters — was overridden by raw recency. v3.6.9 keeps the 30-item hot path for the Recent Sessions list AND additionally surfaces group members (regular groups + Resume Later) up to a soft cap of 100 (mtime DESC). The cap aligns with the v3.5.9 file-meta LRU so title parsing stays inside the cache and tree refreshes don't degrade as group sizes grow.

### Added
- **Archive groups for stash-style buckets of large jsonls.** Right-click a custom group → **Toggle Archive Mode**. Archive groups get a `📦` prefix and `archive` icon, have no member cap, and skip the expensive `extractAiTitle` / `extractFirstUserMessage` parse on tree load — only `fs.statSync` runs per member. Labels fall back to the saved title or an 8-char session-id prefix; the metadata row (turns + relative time + size) still parses lazily on first expand and the entry is fully resumable. A 200-member archive of multi-MB sessions costs roughly the same as a 5-member regular group on refresh.
- New storage key `claudeSessionGroupArchived` (array of group names). No migration — empty default means existing groups stay in regular mode.
- New command `claudeCodeLauncher.toggleGroupArchive` exposed in the group context menu and the command palette. Shows a toast confirming the new mode.
- Korean / English i18n strings (`archiveModeOn` / `archiveModeOff` / `archiveGroupNotFound`).

### Implementation
- `_loadSessions(protectedIds, archivedIds)` now derives two id sets in `_buildGroups`, full-extracts top-30 + protected-extra members, and runs a separate cheap path for archived members. Archive membership wins when a session would otherwise be in both buckets (cheaper path).
- `makeGroupNode` reads `claudeSessionGroupArchived` and flips the leaf label / icon for archive groups; tooltip on archived session items advertises `(archived — title not parsed; expand to load)` so users understand why labels read as session-id prefixes.

## [3.6.8] - 2026-05-21

### Changed
- **Coalesce window widened from 8 ms to 32 ms (`createPanel.js:COALESCE_WINDOW_MS`).** v3.6.4 introduced an 8 ms coalescing window for small PTY chunks on the postMessage path, and v3.6.5 routed parser calls through the same window. v3.6.7's PerformanceObserver + main-thread block timer landed in the field and immediately produced an inter-arrival histogram showing why those two fixes left so much on the table: the **9–32 ms bucket holds ~80% of all chunks** on busy panels (one 10-min window: 4 643 / 8 974). An 8 ms window catches almost none of that bucket — every Ink redraw, spinner tick, and cursor blink lands in its own flush. Widening to 32 ms (two 60fps frames, well under the 100 ms perception threshold) makes the coalescing actually bite: flush invocations on a busy panel drop from ~10–15/sec to ~1/sec (~14× reduction), and the four parser calls (`contextParser.feed`, `detectShellRunning`, `detectBinaryPrompt`, `looksLikePrompt`) inherit the same reduction since v3.6.5 hung them on `flushPending`. Large chunks (≥ `SMALL_CHUNK` = 4 KB) still flush immediately so table dumps and session-resume bursts retain their pacing.
- This is **not** a fix for the OS-level main-thread contention that v3.6.7 surfaced (concurrent Playwright + OneDrive sync from sister automations driving 6–9 s block samples in the dump) — that's outside the extension's control. What v3.6.8 buys is **ext-host main-thread headroom during those contention windows**, so the cli-launcher recovers faster instead of accumulating its own scheduling debt on top of the OS-level pressure.

### Implementation
- One-line constant change in `src/panel/createPanel.js` (8 → 32) plus the two surrounding comment blocks updated to reflect the new rationale and rate ceilings.
- No new tests: the change is a single timing constant with no branching; `ptyChunk` tests still cover the SMALL_CHUNK pass-through path; manual verification is via the next diagnostics dump (chunks/flush ratio should rise visibly on busy panels).

### Trade-offs
- **First-chunk latency: +24 ms** in the worst case (8 → 32 ms). Two frames at 60 fps. Imperceptible against the Windows ConPTY baseline of ~20–30 ms; well below the 100 ms human-perception threshold.
- **`needs-attention` detection: up to +32 ms**. The four interactive-prompt detectors run on the coalesced payload now, so a Y/n prompt reaches the reader UI one window later. Functionally invisible — the prompt itself still renders via xterm.write at the same time.
- **Input echo: unaffected** — xterm.js handles local echo without going through the PTY round-trip, so keystroke responsiveness is independent of this window.

## [3.6.7] - 2026-05-20

### Added
- **GC observer + main-thread block timer for diagnostics.** v3.6.5 cut the per-chunk parser cost and v3.6.6 capped the reader DOM, yet a 14:24 KST reproduction with the BigQuery daily-load workflow active still produced a periodic dump that fired **52.4 seconds late** (`elapsed=652.4s` where the scheduler was wired for 600s). That delta is direct evidence the extension-host main thread was blocked for tens of seconds — parser/render were not the residual blocker. v3.6.7 instruments the two prime suspects so the next freeze isolates them on the spot.
  - **GC pause aggregation** — a `perf_hooks.PerformanceObserver` subscribes to GC entries and buckets each into major / minor / other with per-bucket count + total + max duration. Stop-the-world major GCs are the headline number; minor GCs stay visible as a sanity check that V8 is actually running its young-generation cycles. The observer subscribes with `buffered: true` so entries that fire in tight bursts during a GC storm don't get dropped.
  - **Main-thread block sampling** — a 1 Hz `setInterval` measures its own scheduling drift each tick. Whenever the actual fire time exceeds the scheduled interval by more than 500ms, that drift is recorded as a block sample (count + total + max). 500ms filters out normal scheduler jitter (GC minor pauses, OS context switches) while catching the seconds-long pauses that match user-visible freezes. A 52-second block surfaces as a single ~52000ms sample.
- Both axes reset per dump window, identical to the per-panel PTY counters, so consecutive dumps describe the most recent interval — easy to correlate against a freeze the user just experienced.

### Implementation
- New `src/lib/diagnosticsStats.js` carries the four pure helpers (`newGcStats`, `newBlockStats`, `recordGcEntry`, `recordBlockSample`) so they can be unit-tested without a `vscode` runtime shim. `diagnostics.js` `require`s the module and holds the runtime parts (PerformanceObserver subscription + setInterval lifecycle).
- `Diagnostics.start()` wires the observer + block timer; `Diagnostics.dispose()` disconnects the observer + clears the timer (no leak across reload / toggle-off).
- The dump renderer adds two new lines under each `heap:` block: `gc: major count=... / minor count=...` and `main-thread blocks (drift>500ms): count=... total=...ms max=...ms`. No behaviour change beyond the new measurement — hot path PTY recording is untouched.
- 11 new unit tests in `test/unit/diagnosticsStats.test.ts` cover bucket dispatch, accumulation, threshold strictness, and the 52-second block reproduction case.

## [3.6.6] - 2026-05-20

### Fixed
- **Reader DOM auto-prune to keep long sessions bounded.** v3.6.5 cut the per-chunk parser cost but the diagnostics dump from a 17-panel marathon revealed a second leak vector that survived: `#reader-area` grew monotonically as sessions accumulated turns. One panel hit 10,457 DOM nodes / 335KB HTML, others sat at 2,000–4,000 nodes / 70–130KB. Multiply by 17 panels and the webview heap budget went into multi-hundred-MB territory before any Ink storm even happened. v3.6.6 caps the rendered message count in `readerRender.renderBlocks` to the most recent N messages (default 200, configurable via `claudeCodeLauncher.readerMessageCap`, range 20–2000). The cap covers both the split-pane reader (`createPanel.js:startReaderWatch`) and the standalone reader panel (`readerView.js:renderLive` + `renderHtml`) because both funnel through the same `renderBlocks`. A top indicator row (`… N older messages hidden`) appears when truncation kicks in so users see what's happening; the underlying jsonl is untouched. RSS reads per render (no closure-cached cap) so a settings edit takes effect at the next reader refresh without a panel reload.

### Implementation
- `readerRender.js` exports a new `DEFAULT_READER_MESSAGE_CAP = 200` and `renderBlocks(messages, { cap })` signature. When `messages.length > cap`, the rendered output slices the tail (most recent) and prepends a `<div class="reader-truncated">` indicator with the dropped count + the settings key name.
- Both reader call sites (createPanel + readerView × 2 paths) read `claudeCodeLauncher.readerMessageCap` from workspace config per render. Config read is cheap; render frequency is 1s polling at worst.

## [3.6.5] - 2026-05-19

### Fixed
- **Hour-scale ext-host RSS spike pattern that caused 7–60s main-thread blocks (root cause of remaining freezes).** v3.6.4 coalesced the postMessage path but parsing (`contextParser.feed`, `detectShellRunning`, `detectBinaryPrompt`, `looksLikePrompt`) still ran on every raw PTY chunk. v3.6.3+v3.6.4 diagnostics dumps revealed the consequence: during Ink redraw storms 11,000+ chunks/window × 4 parsers × per-call string allocation produced a recurring `200MB → 1060MB → GC → 200MB` cycle in `process.memoryUsage().rss`, and the periodic-dump timer landed 7–60 seconds late on spike windows — direct evidence the V8 major GC was holding the main thread. The user's symptom ("freeze → wait → keys land in burst → freeze again, every ~hour") matched exactly. v3.6.5 moves all four parser calls into `flushPending` so they run on the coalesced 8ms-window payload (≤8 invocations/sec/panel instead of 100+). Parser outputs stay identical because `contextParser` is incremental via its 300-char rolling buffer; `detectShellRunning` / `detectBinaryPrompt` / `looksLikePrompt` each detect from the tail of the data, and tail-window regex actually become **more accurate** on coalesced payloads because keywords no longer split across chunk boundaries.
- **Inactive panel parsing now also coalesces (needs-attention still fires on hidden tabs).** Previously inactive panels still ran 4 parsers per raw chunk to keep prompt detection live; that path is now identical to the active path (parse-then-skip-postMessage) so the same RSS reduction applies regardless of which tab is focused.

### Implementation
- `onData` body is now a 4-line hot path: stale-guard, diagnostics counter, outputBuffer push (inactive), `pendingPayload` append + flush-timer arm.
- `flushPending` carries the full parser pipeline (contextParser, detectShellRunning, detectBinaryPrompt, looksLikePrompt + v2.6.6 fast-path + idleTimer/runningDelayTimer reset) and only branches on `panel.active` for the final `sendPtyChunkPaced`.
- 8ms is half a 60fps frame so needs-attention recognition stays well under the 100ms human-perception threshold.

## [3.6.4] - 2026-05-18

### Fixed
- **Single-panel freezes on Ink redraw storms (SelectInput / spinner screens).** The v3.6.2/v3.6.3 diagnostics confirmed the long-suspected pattern: during a SelectInput or spinner screen, Claude Code's Ink renderer emits **20–30 tiny PTY chunks per second** (cursor blink, status-line partial redraws, selection indicator). One representative 10-minute window logged 15,522 chunks averaging 35B, with **92.6% under 64B and 64% arriving within 33ms of the previous one** — every one of those was firing a separate `panel.webview.postMessage` + `xterm.write` on the webview's main thread, saturating it until a user input keystroke could break through the backlog as a burst, the exact symptom reported. v3.6.4 coalesces small chunks across an 8ms window (half a 60fps frame so input latency is imperceptible) and ships them as one payload through the existing `sendPtyChunkPaced`. Large chunks (≥4KB, the pacer's threshold) still flush immediately so table dumps and session-resume bursts stay paced. Inactive panels keep using the v3.5.7 `outputBuffer` path; coalescing only applies once a panel is active and the webview is ready.
- **`panel undefined` in diagnostics dumps.** `state.diagnostics.recordChunk()` was called with `entry.tabId`, which was never set on the entry object — every panel's stats collapsed into a single "panel undefined" bucket making per-tab attribution useless. Added `tabId` to the entry constructor so `recordChunk` and `recordWebviewMemory` both attribute per panel correctly.

### Implementation
- `pendingPayload` string + `pendingFlushTimer` per panel in `createPanel.js`; the onData hot path appends to the buffer and either flushes when it crosses `SMALL_CHUNK` (4 KB) or schedules a single 8 ms timer to drain. `flushPending()` is idempotent and disposal-safe; `panel.onDidDispose` clears the timer + drops any unsent bytes.
- Parsing (`contextParser.feed`, `detectShellRunning`, `detectBinaryPrompt`, `looksLikePrompt`) **stays per-chunk** so needs-attention recognition remains instant — the coalesce only affects the postMessage path.

## [3.6.3] - 2026-05-18

### Added
- **Webview-side memory probe for diagnostics.** Each webview is its own V8 context, separate from the extension host's, so a leak that freezes a single panel doesn't show up in `process.memoryUsage()`. v3.6.3 adds a per-tab probe that reports `performance.memory.usedJSHeapSize / totalJSHeapSize / jsHeapSizeLimit` plus `xterm.buffer.active.length` (scrollback line count) and the `#reader-area` DOM node count + HTML byte size every 60 seconds. The diagnostics OutputChannel dump now shows `webview-heap`, `xterm-scrollback`, and `reader: dom-nodes=…/html=…` lines under each panel, so a tab that's drifting toward V8's 2 GB ceiling is visible per-panel before it actually freezes.
- Panel blocks now print even when no PTY traffic happened in the dump window, as long as a webview snapshot exists — this surfaces idle tabs whose webview is still creeping.

### Implementation
- New webview-side `__probeWebviewMemory()` in `webviewClient.js` fires immediately (baseline) and then every 60 s via `setInterval`; `window.unload` clears the timer.
- New `webview-memory` message handled by `messageRouter.js` → `state.diagnostics.recordWebviewMemory(tabId, msg)`. Disabled-state cost is one `if (state.diagnostics)` check per minute per panel.
- `Diagnostics.recordWebviewMemory` stashes the latest snapshot per panel; the dump renders `webview-heap (age Ns)` so a probe that stopped reporting is identifiable.

## [3.6.2] - 2026-05-15

### Added
- **Opt-in diagnostics for freeze investigation.** Toggle `claudeCodeLauncher.diagnostics.enabled` and a new `CLI Launcher — Diagnostics` OutputChannel starts receiving a baseline snapshot at startup plus a periodic dump every 10 minutes. Each dump records `process.memoryUsage()` (rss / heapUsed / heapTotal / external) plus, per tab, the number of PTY chunks received, total bytes, average + max chunk size, and **two histograms — chunk size in 7 buckets (≤64B … >64KB) and inter-arrival interval in 5 buckets (≤8ms … >1s).** The histograms make the difference between "many tiny chunks" (Ink redraw storm during a SelectInput / spinner) and "few huge chunks" (initial flush, table dumps) visible at a glance, which is the missing piece for diagnosing the v3.5.5–v3.5.9 freeze fix's residual cases.
- **`Claude: Diagnostics: Dump Now` command** for on-demand snapshots — useful right after reproducing a freeze so the latest interval gets flushed before the periodic timer fires.

### Implementation
- New `src/lib/diagnostics.js` (~155 lines). Disabled-state cost in `createPanel.js:onData` is one `if (state.diagnostics)` null check per PTY chunk; when enabled the hot path does three integer increments + one histogram bump + one timestamp diff.
- Reactive to config changes (`onDidChangeConfiguration`) so toggling on/off doesn't need a window reload.
- Per-panel counters reset after each dump so successive snapshots describe the most recent window, not the lifetime — easier to correlate with a freeze that just happened.
- Closed tabs drop their counters on `panel.onDidDispose` so the rolling map doesn't leak entries.

## [3.6.1] - 2026-05-15

### Added
- **Account status bar item.** A left-aligned status bar entry now shows the active Claude account — `$(account) <organizationName>` when the live account belongs to an org, otherwise the full email. Click it to open the same QuickPick that `Switch Claude Account…` runs (save current, swap, update, delete). The tooltip carries email, organization, plan, and whether the account is saved as a profile. Hides itself entirely when no Claude credentials exist (Claude CLI hasn't been logged in), so users without a `/login` see no stub label. Auto-refreshes after every save/swap/update/delete — no file watcher needed because Claude CLI's background token rotation never changes identity, only credential bytes.

## [3.6.0] - 2026-05-15

### Added
- **Multi-account profile switcher.** New `claudeCodeLauncher.switchAccount` and `claudeCodeLauncher.saveAccount` commands plus a "Switch Account…" button in the settings modal (⚙) let you save a Claude Code login and swap between accounts without going through the full `/logout` + `/login` browser dance each time. Saved profiles live under `~/.claude/account-switcher/<slug>/` (separate from upstream `vishalguptax/claude-manager`'s `manager-accounts/` to avoid data conflicts). A one-time consent modal explains that OAuth tokens are copied in plain text — same format Claude CLI already uses on disk — before the first save. The switcher is a native QuickPick: active profile pinned to the top, duplicates flagged, inline Update/Delete buttons. Switching is two-file atomic (claude.json + .credentials.json) with rollback if either rename fails partway. Active-profile detection cascades through four matchers (credentials hash → `accountUuid` → `userID + email` → email) so Anthropic's background token rotation doesn't silently "unsave" the active profile.
- **Account module + 36 unit tests** — ported from `rockuen/claude-account-switcher` v0.1.1 under `src/account/` (TypeScript) and `test/account/` (vitest). The 881-line `profiles.ts` snapshot/swap/sync core is carried over byte-for-byte; the QuickPick UI (`switcher.ts`) is adapted to use `vscode.ExtensionContext` directly instead of a webview view-provider host. See `NOTICE` for Apache-2.0 attribution.
- **vitest as a second test runner** for the account lane. The existing 210-test `node --test` suite is unchanged (`npm run test:node`); `npm run test:vitest` runs the 36 ported tests; `npm test` runs both.

## [3.5.9] - 2026-05-14

### Fixed
- **Tree refresh fan-out: extractMessageCount made lazy, file meta cached, refresh debounced.** User report: even after v3.5.5–v3.5.8, idle-period freezes still occur on iloom-workspace. Investigation found three sources of repeated work that previous fixes left untouched, all compounding hard when (a) several multi-MB sessions sit in the most-recent 30 and (b) the tree is asked to refresh several times a minute because each of 5 active sessions cycles state during background work.
- **`extractMessageCount` now runs only on expand**, not on every tree refresh. The metadata row (`N turns · relative time · size`) used to be pre-built inside `_loadSessions` for every one of the 30 most-recent jsonls. On iloom, that meant a refresh re-parsed 7 multi-MB scm-pdca sessions every single time even though the user wasn't looking at them. Session items now carry just `_jsonlPath` / `_fileSize` / `_mtime`; `getChildren(element)` composes the metadata row on first expand and caches the result in `_composedChildren`, so re-expand after collapse doesn't re-run anything. Trash items skip `extractMessageCount` entirely — their meta row says "trashed · …" with no turn count.
- **`SessionTreeDataProvider.refresh()` debounced at 500 ms.** PTY state transitions (running → waiting → needs-attention → running) on a busy session can fire `refresh()` a dozen times in a few seconds; 5 sessions doing this concurrently was rebuilding the whole tree at the rate the host could barely keep up with. The debounce coalesces the burst into a single `fire()`. 500 ms is short enough that the user perceives the tree as live but long enough to absorb the common state-change cascade.
- **`extractAiTitle` + `extractFirstUserMessage` results cached by `{mtime, size}`** in a tree-level `_fileMetaCache` (LRU, 100 entries). `extractAiTitle` parses the whole file with no per-line cap (Claude Code rewrites the title as a session grows, so the latest occurrence wins), and that's the worst case on a 48 MB scm-pdca jsonl. Combined with the `_readLinesCached` 2 MB cap from v3.5.6 that excludes big files from sessionJsonl's own cache, the same 48 MB file was being read + parsed top-to-bottom on every refresh. The new cache keys by `{mtime, size}` so unchanged files cost only a `stat()`.
- **Sub-sessions moved from `_children` to `_subSessions`** so the lazy `getChildren` can compose `[metaRow, ...subSessions]` on demand without conflating the always-present metadata row with the sub-session list. Group containers (Resume Later, Custom Groups, Recent Sessions, Trash) still use `_children` — only session items got the new field.

## [3.5.8] - 2026-05-14

### Added
- **Size-based session decoration: yellow for 5+ MB, red for 10+ MB.** v3.5.6 surfaced the per-session size on the expanded metadata row, but the row only appears when expanded — a glance at the collapsed tree gave no hint that a session had grown into the freeze-prone zone. v3.5.8 colors the session label itself: yellow (`editorWarning.foreground`) over 5 MB, red (`errorForeground`) over 10 MB. Hovering a colored session shows a recommendation in the tooltip — `⚠ 큰 세션 (X MB) — 새 세션으로 분할 권장` at 5 MB, `⚠ 매우 큰 세션 (X MB) — 즉시 새 세션으로 분할 권장` at 10 MB. Trash entries get the same color treatment with `휴지통에서 정리 권장` / `휴지통에서도 비우기 권장` wording so users know which trashed sessions are taking up the most disk too.
- **Thresholds are empirical, matching the v3.5.7 risk table:** under 5 MB sessions are entirely safe; 5–10 MB sessions trigger the v3.5.6 cache miss + heavier per-poll work; 10+ MB sessions are the iloom-workspace `a00cfa9a` (18 MB) class that actually started showing the multi-session freeze pattern. Coloring at exactly those thresholds means the visible warning aligns with the practical recommendation: re-split when you see yellow, definitely re-split when you see red.

### Implementation
- New `src/tree/SessionDecorationProvider.js` implementing `vscode.FileDecorationProvider`. Custom URI scheme `claudeCodeLauncher-session://<sessionId>?size=<bytes>&trashed=<0|1>` carries the metadata into the provider so the existing `SessionTreeDataProvider` only has to tag each `TreeItem.resourceUri` and the decoration follows automatically. Registered in `activation.js` next to the tree view.
- `_sizeWarningSuffix()` in `SessionTreeDataProvider` appends the recommendation to the regular hover tooltip too — VSCode renders the file-decoration tooltip on a secondary hover, but the main TreeItem tooltip is more discoverable, so we duplicate the message where users will actually see it.
- 14 unit tests in `test/unit/sessionDecoration.test.ts` cover the threshold boundaries (5/10 MB exact, 18 MB iloom case), trash-vs-active wording, invalid input handling, and URI round-trip.

## [3.5.7] - 2026-05-13

### Fixed
- **Background-task freeze on vaults with many concurrent active sessions.** User pattern: open VSCode on an Obsidian vault with 5 long-running Claude Code sessions (one ~18 MB, several smaller), kick off background tasks, walk away for hours. Coming back, the foreground session's xterm has gone unresponsive — typing produces nothing, output stops updating — and in the worst case VSCode itself locks up and needs a reboot. Root cause: Chromium throttles hidden webview tabs (`requestAnimationFrame` to ~1 Hz, `setTimeout` slow-down), so `panel.webview.postMessage` payloads queue up in the IPC pipe faster than the throttled webview can drain them. With 5 sessions × hours of background output, the queue grows to hundreds of MB, eventually OOM'ing the extension host or the whole window. v3.5.7 holds the data extension-side while a panel is inactive and batch-flushes through the pacer on visibility return.
- **PTY output gating for inactive panels** — `createPanel.js`'s PTY `onData` handler now treats `!panel.active` the same as `!webviewReady`: append to an extension-side buffer, drop oldest chunks past a 1 MB cap (xterm.js's own scrollback is authoritative for visual continuity after the catch-up). `onDidChangeViewState`'s active transition drains the buffer through `sendPtyChunkPaced`, so the catch-up never re-creates the v3.5.5 single-huge-chunk freeze.
- **Reader-Live pauses on hidden panels** — `renderBlocks()` on a multi-MB jsonl produces a multi-MB HTML payload; sending one to a throttled webview every poll was a major piece of the same queue-flooding pattern. Hidden panels now mark a `pendingRender` flag instead of posting; the panel's `onDidChangeViewState` calls `entry._readerCatchUp()` on activation to do a single batched render. The split-pane reader catches up to the current transcript the moment you re-focus a tab.

### Added
- **PTY heartbeat for stuck-session detection.** Some patterns (OS sleep/wake, ConPTY pipe broken, Claude Code child zombied without emitting an exit event) leave an entry stuck in `running` forever — typing goes nowhere because the dead child never reads it, and PTY output never comes back. The classic symptom: closing the tab and resuming the same session restores it. v3.5.7 probes the child pid every 5 minutes with `process.kill(pid, 0)` (no signal sent, just an aliveness check); if the pid is gone but `onExit` never fired, the entry transitions to a new `stuck` state, the tab gets a ⚠ prefix, the icon turns red, and the tree refreshes — so the user knows to restart rather than wait. Slow cadence is deliberate: the goal is post-long-idle recovery hints, not real-time process supervision.
- **`scrollback: 5000` explicit on xterm.** The default 1000 lines fills in minutes on a long task; once full, xterm drops oldest lines and breaks history navigation on background sessions. 5000 covers most real-world session lengths while keeping the per-line memory cost bounded.

## [3.5.6] - 2026-05-13

### Added
- **Session metadata row shows the jsonl file size.** Expanding a session in the sidebar now reads `N turns · relative time · X MB` (or `KB`/`B` for small sessions). Makes it visible at a glance which sessions are growing into multi-MB territory and which can stay collapsed. Trash rows get the same treatment (`trashed · relative time · X MB`). Reuses the single `fs.statSync` call that was already happening for the mtime, so the extra information costs zero new syscalls. New `src/lib/sizeFormat.js` with `formatBytes()` helper kept module-pure for unit testing.

### Fixed
- **Cache size cap so tree refresh on a vault with huge sessions stops accumulating memory.** v3.5.5's line cache assumed jsonls would all be small. In the wild (iloom-workspace inspection: 656 files / 868 MB, with a 54 MB single jsonl and seven 13–48 MB scm-pdca sessions), a tree refresh — which calls `extractAiTitle` + `extractMessageCount` on every session in the project — used to land the biggest files in the LRU 20-slot cache, pinning **500–700 MB** of parsed JSON arrays in resident memory until they aged out. v3.5.6 adds `MAX_CACHEABLE_BYTES = 2 MB`: oversized files still get fully read + parsed (callers see no behavior change), they just skip the cache, so the next call re-parses from disk like in v3.5.4. The active-reader / split-pane render path is unaffected for typical session sizes (≈ 1.3 MB average); only the rare giants pay the re-parse cost they would have paid pre-v3.5.5 anyway.

## [3.5.5] - 2026-05-13

### Fixed
- **Extension host freeze when a large PTY chunk meets a chokidar event storm.** A single 51 KB PTY chunk (observed in the wild on session resume with a box-drawing + giant-table redraw) used to be handed to `panel.webview.postMessage` as one payload, serialized + IPC-marshalled + xterm-parsed on a single tick of the main thread. Combined with rapid-fire chokidar events from `repoSync` watching a vault that overlapped with hourly automation (sed temp files, log rotation), the extension host would tip into the `unresponsive` state — *every* session frozen, no key input, no new sessions, and eventually `PTY exited, code: undefined`. v3.5.5 unblocks both contributors.
- **`src/lib/ptyChunk.js`** — new module. Chunks ≤ 4 KB go through `postMessage` unchanged (no overhead); larger chunks are sliced into 4 KB pieces with `setImmediate` between each, so other pending tasks (other sessions' PTY data, keystrokes, command-palette dispatches) interleave. Slice boundaries avoid splitting in the middle of an ANSI CSI/OSC sequence; xterm.js's parser buffers partial escapes correctly anyway, but respecting boundaries keeps each IPC payload self-contained. `createPanel`, `restartPty`, and the webview-ready buffer-flush all route through the new helper. 14 unit tests cover plain text, ANSI-heavy frames, CSI/OSC boundaries, disposed-mid-flush, and the small/empty/large size matrix.

### Changed
- **`repoSync` chokidar watcher hardened against event storms.** The previous `ignored: /(^|[\/\\])\../` only excluded dot files, so `node_modules`, log rotation outputs, `*.tmp` files, and short-lived sed temp files (`sedLOvKxk` pattern) all fired add/change/unlink events. Combined with the matching `console.log` per event, this saturated the Extension Host console at 100+ lines/s during automation bursts. v3.5.5 ignores by default: dot files, `node_modules`, `log/`/`logs/` directories, `*.log` + rotated variants, `*.tmp`, `sed***` temp files, and vim swap files. New `claudeCodeLauncher.repoSync.extraIgnore` setting (array of glob/regex strings) lets users append more without forking the defaults.
- **`awaitWriteFinish: { stabilityThreshold: 1000, pollInterval: 100 }`** added to the watcher options. Transient files that are created and deleted within the window emit no event at all — exactly the right behavior for sed-style temp files that are gone before they need to be tracked.
- **`[sync]` console output throttled to ≤ 10 lines per minute** with a single "(suppressed N more events…)" line summarizing the overflow. Real repo activity stays debuggable; pathological event storms no longer drown out everything else in the host console.
- **`_pendingChanges` counter capped at 100 000.** `runSync` recomputes the real count from `git status --porcelain` anyway, so further increments past the cap during event storms were pure waste (and a memory smell in the status-bar tooltip).

### Performance
- **`sessionJsonl` line-cache.** `extractAiTitle`, `extractMessages`, and `extractMessageCount` used to each do a fresh `fs.readFileSync + JSON.parse` per call. A single split-pane reader render tick calls extractAiTitle *and* extractMessages back-to-back, so a 4 MB jsonl turned into 8 MB of disk read + two full parse passes per poll — and with 5 concurrent sessions polling, that compounded badly. v3.5.5 caches parsed lines keyed by `{mtime, size}`; repeat reads of an unchanged snapshot share one parse, and the cache invalidates automatically when the file actually changes. 8 new unit tests in `test/unit/sessionJsonlCache.test.ts` cover the cache reuse path, mtime/size invalidation, `_clearLineCache` semantics, and bounded LRU eviction at the 20-entry cap.
- **Reader polling interval 250/200 ms → 1000 ms.** Both `createPanel.js`'s split-pane reader and `readerView.js`'s standalone reader used to poll the active session's jsonl every 200–250 ms. Claude Code batch-flushes the jsonl at turn-end (empirically: 5 turn flushes with +35/+39/+15/+40/+7 line jumps, zero mid-stream increments), so polling faster than the actual flush cadence just burns `stat()` calls. 1 s keeps the "live" feel while cutting OS work per active session 4×–5×. Combined with the line-cache above, post-change re-renders also do one parse instead of two.

### Maintenance
- **GitHub Actions bumped to v5 series** (`actions/checkout`, `actions/setup-node`, `actions/upload-artifact`, `actions/download-artifact`). Avoids the Node 20 → Node 24 runtime deprecation deadline (2026-06-02). Workflow logic unchanged — same matrix (win32-x64 / darwin-arm64 / linux-x64), same ovsx publish step.

## [3.5.4] - 2026-05-07

### Fixed
- **`Ctrl+Wheel` no longer scrolls while zooming.** v3.5.3 attached the wheel listeners during the bubble phase, but xterm's `.xterm-viewport` and the reader's native overflow scroll both react during the target phase, so the user saw the font resize *and* a simultaneous scroll. Listeners now run in capture phase (`{ capture: true, passive: false }`) and call `stopPropagation()` only when `Ctrl` is held — the inner scroll handlers never see those events, so Ctrl+Wheel is a pure zoom. Without `Ctrl` the early-return path leaves the event untouched, so normal wheel-scroll keeps working at native speed.

## [3.5.3] - 2026-05-07

### Added
- **`Ctrl+Wheel` zooms the terminal and the reader.** Hover the terminal area and `Ctrl + scroll up/down` resizes the xterm font; hover the reader area and `Ctrl + scroll up/down` resizes the reader font. Each side honors its existing slider's range (terminal 8–22 px, reader 10–24 px) and step (1 px). Without `Ctrl` the wheel still scrolls normally — terminal scrollback in the xterm pane, reader content in the reader pane.
- Persistence is unchanged: each zoom step fires the same `save-setting` message the sliders use (`defaultFontSize` / `readerFontSize`), so the new size carries to the next panel and stays in sync with the Settings modal sliders.

### Notes
- `wheel` listeners are registered with `{ passive: false }` and `preventDefault()` only when `Ctrl` is held, so non-zoom scrolling stays at native speed and the webview's outer page never zooms.

## [3.5.2] - 2026-05-06

### Added
- **Blue tab dot when a background shell is keeping a session warm.** When Claude Code prints `* Baked for … · N shell still running` after a turn, the panel now repaints the tab icon blue (`#2196F3`) instead of falling back to the gray idle dot. Reads at a glance: gray = nothing happening, yellow = thinking, blue = idle but a `Bash` shell is still running in the background, green = done, red = error. The tab icon is the only thing that changes — `entry.state` and the status bar are untouched, so existing automations keep working.
- New tab-icon state `shell-running` (asset `icons/claude-shell.svg`) and a `setIdleIcon(panel, entry, …)` helper in `statusIndicator.js` that picks between gray and blue based on a 30-second freshness window, with a self-rescheduling timer so the dot fades back to gray when the shell genuinely finishes (Claude Code does not always re-emit the line, so we cannot rely on a negative match).
- `src/lib/shellRunningDetect.js` — the regex extraction (`/(\d+)\s+shells?\s+still\s+running/i`) lives in its own helper so PTY detection works the same way from `createPanel` and `restartPty`. ANSI escape sequences are stripped before matching.
- 8 new unit tests in `test/unit/shellRunningDetect.test.ts` covering the canonical sentence, plurals, ANSI-coloured output, the chunk-tail trim, and the false-positive guards (no count, zero count, "1 shell" footer, plain "Bash shell exited"). Suite is now 153/153 passing.

## [3.5.1] - 2026-05-06

### Fixed
- **Restore platform-specific Open VSX publish.** v3.5.0 was published to Open VSX as a single universal VSIX (the v3.5.0 git tag was never pushed, so the GitHub Actions matrix build did not run). The universal package only ships one ABI build of `node-pty`, so on platforms whose Electron ABI does not match the build host the extension fails on session start with `node-pty native module incompatible`. v3.5.1 republishes through the existing matrix workflow (`win32-x64`, `darwin-arm64`, `linux-x64`) so each platform receives its own correctly rebuilt `node-pty`. No code changes vs v3.5.0.

## [3.5.0] - 2026-05-06

### Changed
- **Every session is rendered as `Collapsed`.** Sibling rows always reserve VSCode's caret column now, which fixes the v3.4.8–v3.4.15 "leaf-only sub-group children look flush with the sub-group header" bug at its root cause. The TreeView's column-reservation rule is what holds the hierarchy together — not label-prefix or padded-SVG hacks.
- **Session expand reveals a stat row** (`N turns · relative time`). Previously the caret expanded into nothing, which felt off. The metadata row both anchors the column hierarchy and gives the expand a real payload. Sub-sessions, when present, follow the metadata row. Trash entries get the same treatment.

### Removed
- **U+3000 ideographic-space label prefix workaround** (v3.4.13) and **padded-SVG icon assets** (v3.4.14, `icons/comment-discussion-padded.svg`, `icons/comment-draft-padded.svg`). Both replaced by the structural fix above.

### Fixed
- **Leaf-only sub-group children visibly nest under their sub-group header.** Seven prior iterations (v3.4.8 ASCII space, v3.4.9 NBSP, v3.4.10 `│` glyph, v3.4.11 phantom row, v3.4.13 ideographic-space prefix, v3.4.14 padded SVG, v3.4.15 thin prefix) attempted cosmetic fixes; v3.5.0 fixes it structurally by promoting all leaf sessions to `Collapsed` so VSCode's tree renderer reserves the same caret column for every sibling.

## [3.4.15] - 2026-05-06

### Reverted
- **Padded-SVG icon experiment (v3.4.14) reverted.** VSCode's tree view enforces a 16×16 icon column and `fill="currentColor"` is not applied to file/dataUri icons, so the 32×16 padded SVG rendered as a tiny black square instead of an icon shifted right. Returned to v3.4.13's thin label prefix (`　` × 1) for leaf-only sub-group children. Users wanting a more pronounced hierarchy depth should raise `workbench.tree.indent` in their `settings.json` — that's the only knob VSCode exposes for tree row indent. The padded SVG assets remain on disk in case a future approach can use them.

## [3.4.14] - 2026-05-06

### Changed
- **Leaf-only sub-group children: icon physically moves inward, not just the label.** Earlier attempts (NBSP/em-space prefix v3.4.8/9, visible `│` glyph v3.4.10, phantom row v3.4.11, ideographic-space prefix v3.4.13) all relied on label tricks, leaving the bubble icon glued to the same X as the sub-group folder. v3.4.14 swaps the codicon for a 32×16 SVG variant whose left half is transparent and right half carries the bubble path — the icon column itself slides 16px right, the label follows it, and the result reads as a true deeper hierarchy level. Two new assets (`icons/comment-discussion-padded.svg`, `icons/comment-draft-padded.svg`) ship with the extension; only leaf-only-sub-group children get the swap, so Recent Sessions and mixed groups remain untouched.

## [3.4.13] - 2026-05-06

### Fixed
- **Leaf-only sub-group children now visibly indent below the sub-group header.** When a custom group holds only leaf sessions (no sub-sub-groups), VSCode's tree skips the `▷` column and the children sit flush with their parent header — making "CLI 런처" look like a sibling of "서브 개인" instead of its child. Mixed groups (those with at least one sub-group) keep VSCode's native indent because the column is already reserved. Leaf-only groups now prefix each child label with U+3000 IDEOGRAPHIC SPACE × 4, the only practical way to add visible horizontal space inside a TreeItem (NBSP and EM SPACE both get collapsed by the renderer). The prefix is applied only on the leaf-only path, so groups with sub-groups remain untouched and identical to Recent Sessions.

## [3.4.12] - 2026-05-06

### Reverted
- **Phantom row removed.** v3.4.11's phantom collapsible sibling reserved the `▷` column at the cost of an empty extra row that users found visually noisy. Reverted to VSCode's native tree indent, which already nests sub-groups and their children correctly. The remaining "leaf-only sub-group children look flush with the sub-group header" case is a workbench tree quirk; users wanting a more pronounced hierarchy can raise `workbench.tree.indent` in their `settings.json` (default 8 → e.g. 16) — that affects every tree, not just this one, but is the only knob VSCode exposes for indent depth.

## [3.4.11] - 2026-05-06

### Fixed
- **Group children now align exactly like Recent Sessions.** v3.4.8/v3.4.9 (NBSP prefix) failed silently — VSCode tree label collapses non-breaking spaces. v3.4.10 (`│` glyph prefix) worked but added a printable artifact in front of every row. The new approach mirrors why Recent Sessions itself indents: it has a collapsible sibling somewhere in the list, so VSCode reserves a `▷` column for the whole group. Custom leaf-only groups now insert one phantom collapsible sibling (empty label, empty children, `contextValue='phantom'`) at the bottom — the column appears, every real child snaps to the same indent, and no labels are touched. Sub-group cases skip the phantom because sub-groups already provide the column.

## [3.4.10] - 2026-05-06

### Fixed
- **Group child indent now uses a visible tree-line glyph.** v3.4.8/v3.4.9 tried 4×NBSP and 8×NBSP prefixes, but VSCode's tree label renderer collapses leading non-breaking spaces too — the prefix never made it to screen. Switched to `│` (U+2502 BOX DRAWINGS LIGHT VERTICAL) + 2×NBSP, which renders the way scope guides do in editor gutters and finally makes the hierarchy obvious for leaf-only groups. The clone path is otherwise unchanged.

## [3.4.9] - 2026-05-06

### Fixed
- **Group child indent now actually shows.** v3.4.8's 4×NBSP prefix wasn't visible — either VSCodium normalized leading non-breaking spaces too, or the same-version vsix re-install short-circuited cache reload. Bumped to v3.4.9 (forces a real activation cycle) and widened the prefix to 8×NBSP. If this still reads flush against the group header, the next iteration switches to a visible tree-line glyph (e.g. `│`).

## [3.4.8] - 2026-05-06

### Fixed
- **Custom group children now visibly indent under the folder header.** Sessions inside a custom group sat flush against the group's own indent, so the hierarchy read as a single block. The cause was VSCode's TreeView only reserving a `▷` collapse column when at least one sibling is collapsible — Recent Sessions usually has a sub-session in the mix, so its children auto-align, but a leaf-only custom group skipped that column entirely. The tree provider now clones each direct child with a thin two-space label indent (preserving `_sessionId`, `command`, `iconPath`, sub-session `_children`, etc.) so leaf-only groups read with the same visual nesting users expect from Recent Sessions.

## [3.4.7] - 2026-05-06

### Fixed
- **In-panel reader on Windows now actually receives session output.** The split-layout reader stayed pinned at "Waiting for session output…" on Windows even after Claude Code wrote the first turn to its jsonl. Root cause: `lib/sessionJsonl.getSessionJsonlPath()` folded `[/\\' ]` to `-` but did **not** include `:`, so a Windows cwd like `C:\Users\foo\proj` encoded to `C:-Users-foo-proj` and the watcher tailed a path that doesn't exist — Claude Code's actual folder is `C--Users-foo-proj` (both `:` and `\` collapsed to `-`). macOS paths never contain `:`, so the bug never surfaced on Mac. The strip set now includes `:`.

### Changed
- **Splitter drag now reaches reader=92% (terminal=8%).** v3.4.1 introduced a dynamic minRows guard (`1 − terminalMinRows×charHeight/splitH`) that pinned reader's max at ~0.55–0.60 on typical heights, so users couldn't make the terminal narrow when reading a long answer. The cap is back to a flat 0.92 — `#terminal`'s CSS `min-height` + xterm scrollback keep the pane usable, and anyone who clips the Claude TUI ctx line can simply drag back. `terminalMinRows` setting is kept for forward compatibility but no longer feeds the drag clamp.

### Added
- **"Reader Default Height" slider in the settings modal.** Settings → Split Layout (Default) now has a sibling slider that controls the default reader/terminal ratio (15–92%, in 1% steps). Mirrors the in-panel splitter drag — both write the same `claudeCodeLauncher.splitRatio` globalState — so users can either drag the handle or set a precise value from the modal, and changes live-preview into the active panel as the slider moves. The slider re-syncs from the live `flexBasis` whenever the modal reopens, so a recent drag isn't shown as stale.

### Internal
- New `test/unit/sessionJsonl.test.ts` — 8 cases covering macOS leading-slash, Windows backslash, Windows forward-slash, apostrophe (`Won's 2nd Brain`), space, drive-letter casing preservation, missing-arg null-return, and the full `~/.claude/projects/` anchoring.

## [3.4.6] - 2026-05-04

### Fixed
- **Bare-filename anchor click no longer falls into the noop branch.** v3.4.5 added bare-filename matching in `linkifyHtml` and cwd resolution in `messageRouter.open-path`, but the webview-side `setupReaderLinks` only dispatched `open-path` for hrefs starting with `/`, `~`, `file://`, or a Windows drive letter. Bare hrefs like `README.md` matched none of those branches, fell through, and the click silently no-op'd — so the router's new cwd resolution never ran. The handler now treats any anchor with `class="auto-link"` (i.e. anything `linkifyHtml` itself produced) as a path candidate and dispatches `open-path`, leaving absolute-prefix paths and existing markdown-form `[txt](/path)` links on their previous routing.

## [3.4.5] - 2026-05-04

### Added
- **Bare-filename autolink + cwd-relative resolution.** Plain `README.md`, `src/foo.ts`, `package.json` style references now turn into clickable anchors in the reader (previously only absolute paths and tilde / drive-prefixed paths matched). The `open-path` router resolves any non-absolute click against the active Claude session's `entry.cwd` before stat, so `README.md` clicked inside a `cli-launcher-for-claude` session opens `/Users/.../cli-launcher-for-claude/README.md` — and `handleOpenFile`'s existing `fileAssociations` honors the user's `.md → Obsidian` mapping (with IDE fallback when Obsidian isn't installed). Right-click "Open File" already worked this way; left-click now matches.

### Internal
- New `BARE_FILE_RE` in `src/lib/readerRender.js` — known-extension match with a negative lookahead that excludes paths already covered by `FILE_PATH_RE` (absolute / tilde / Windows drive). Anchor href stays as the bare token; resolution lives entirely in the router so the rendered HTML is portable.
- 6 new `linkifyHtml.test.ts` cases — bare filename, bare relative path with directory, bare filename in inline `<code>`, coexistence with absolute paths, unknown-extension rejection, `:LINE` suffix preservation.

## [3.4.4] - 2026-05-04

### Changed
- **Inline `<code>` no longer blocks reader autolink.** Claude Code answers commonly backtick-quote paths (`` `/Users/foo/bar.md` ``) — under v3.4.3's protection list those landed inside an `<code>` element and `linkifyHtml` skipped them, so the rendered token wasn't clickable. Inline `<code>` is now linkified just like surrounding paragraph text. Multi-line `<pre>` code blocks remain protected so a 200-line snippet doesn't sprout dozens of stray anchors.

## [3.4.3] - 2026-05-04

### Added
- **Plain-text autolink in the reader.** Reader-area now turns plain-text URLs, known-extension file paths (`.md`, `.ts`, `.json`, `.png`, `.pdf`, …), and folder paths (anything ending with `/`) into clickable anchors automatically — no markdown link syntax required. The existing reader anchor click handler routes them through the same `open-link` / `open-path` flow that already powered markdown-form links: URLs go to the system browser, files open in the IDE (with `:LINE` suffix honored), folders open in Finder/Explorer.

### Internal
- New `linkifyHtml(html)` in `src/lib/readerRender.js`. Three-stage protection: stash existing `<pre>` / `<code>` / `<a>` / `<script>` / `<style>` regions as placeholders → run URL / file-path / folder-path regex sweeps (each new anchor also stashed so subsequent passes can't double-wrap) → restore all stashes. Trailing sentence punctuation (`.,;:!?)]`) is excluded from anchor matches via lookahead so URLs/paths preserve readable surrounding text.
- New `LINKIFY_EXTENSIONS` (60+ entries: code, config, docs, images, archives, media). Conservative list — only triggers on filenames ending with these so generic dotted phrases stay plain text.
- New `test/unit/linkifyHtml.test.ts` — 20 unit tests cover URL wrapping, deep paths, trailing punctuation, `<code>`/`<pre>`/`<script>` protection, existing `<a>` non-double-wrap, tilde + drive-letter paths, `:LINE` suffix preservation, mixed URL+path+folder paragraphs, and unknown-extension rejection.

## [3.4.2] - 2026-05-04

### Changed
- **`terminalMinRows` default 8 → 14.** v3.4.1's 8-row floor was enough for the legacy Claude Code TUI but not for v2.1+ — the new layout reserves more rows for the prompt header (`Claude Code v2.x.x`), the model line, the cwd line, the bypass-permissions hint, and the input prompt itself, pushing the ctx status line out of frame on tall reader / short terminal splits. 14 covers the v2.1+ idle layout with a one-line margin. Users on smaller fonts can still lower it via settings; users seeing the ctx line clipped can raise it.

## [3.4.1] - 2026-05-04

### Fixed
- **Split layout no longer hides the Claude Code TUI status line.** With the v3.2.1 default ratio of 0.85 (reader 85% / terminal 15%), tall fonts or shorter window heights could shrink the xterm pane below the row that draws `ctx:XX%` / `Claude idle` info. Because Claude redraws based on the current row count, the ctx line stopped appearing in PTY chunks, which in turn broke the launcher's toolbar `ctx` indicator. The splitter now enforces a configurable minimum xterm row count: drag clamping uses a dynamic max ratio derived from the live cell height, and a saved ratio that violates the guard is corrected on startup (and re-corrected on window resize).

### Settings (new)
- `claudeCodeLauncher.terminalMinRows` (default `8`, range 3–30) — minimum xterm rows the terminal pane is guaranteed when split layout is on. Increase if you use a larger reader font; decrease if you intentionally want a tiny terminal.

### Internal
- `setupSplitter` (`src/panel/webviewClient.js`) gained `getCharHeight()` (measures cell height from the live terminal element instead of poking xterm internals), `computeMaxRatio()` (translates the row-count guard into a per-frame ratio cap), and `enforceMinRows()` (re-applies the cap on startup + window resize, and persists the corrected ratio so future panels start inside the guard).

## [3.4.0] - 2026-05-04

### Added
- **Slash registry — extra Claude Code built-ins in autocomplete.** Every Claude Code built-in slash that already had a translation in v3.2.1 but was never spread into the live menu now appears in the autocomplete dropdown by default: `/resume`, `/export`, `/usage`, `/effort`, `/fast`, `/output-style`, `/statusline`, `/security-review`, `/agents`, `/mcp`, `/hooks`, `/permissions`, `/ide`, `/add-dir`, `/vim`, `/bug`, `/install-github-app`, `/upgrade`, `/migrate-installer`, `/release-notes`.
- **Personal catalog override (opt-in).** A maintainer can drop a `src/lib/slashRegistry.local.js` sibling file to wire in their own `.claude/commands/*.md` project slashes (tagged `[PKM]`) and `/oh-my-claudecode:<skill>` catalog (tagged `[OMC]` / `[OMC alias]`) without publishing them. The local file is `.gitignore`d, so personal slashes never land in the published vsix. See **README §"Registering your own slashes"** for a Claude Code prompt that builds the file from your local environment.

### Settings (new)
- `claudeCodeLauncher.slashRegistry.includeBuiltinExtras` (default `true`) — include the extra Claude Code built-ins in the dropdown.
- `claudeCodeLauncher.slashRegistry.includePkm` (default `true`) — include `[PKM]`-tagged project slashes loaded from the personal override (no-op for users without `slashRegistry.local.js`).
- `claudeCodeLauncher.slashRegistry.includeOmc` (default `true`) — include `[OMC]`-tagged oh-my-claudecode slashes loaded from the personal override (no-op for users without `slashRegistry.local.js`).

### Internal
- New `src/lib/slashRegistry.js` — public-build catalog (BUILTIN_EXTRAS only) plus a `try { require('./slashRegistry.local') } catch` shim that loads personal catalogs when present. Each entry stores `desc` as `{ ko, en }`; `resolveExtraSlashes(locale, options, T)` flattens to `{ cmd, desc }[]` server-side so the webview client only handles the rendered shape. Display order: PKM → OMC alias → OMC namespaced → built-in extras (built-ins last so the long alphabetical tail doesn't bury custom commands).
- `createPanel.js` resolves the registry once per panel and forwards it through `getWebviewContent` → `getClientScript` to the webview as the new `EXTRA_SLASH` array. The existing `customSlashCommands` user-editable list is preserved verbatim (still spread before `EXTRA_SLASH`).
- New `test/unit/slashRegistry.test.ts` — 18 unit tests cover the public-build empty-catalog path, `setLocalOverride()` test seam, group toggles, locale picking, prefix tagging, T fallback, partial-override semantics, and reset behavior. `tsconfig.test.json` opts the JS module in via `allowJs: true` + explicit include.

## [3.3.0] - 2026-05-03

### Added
- **Open Link from selection** — drag-select any URL or domain in the xterm or split-layout reader, right-click → "링크 열기 / Open Link" → opens in the external browser. Accepts `http(s)://…` as-is, `www.…` and `domain.tld[/path]` get an automatic `https://` prefix. Wrapping punctuation (quotes, parens, angle brackets) and trailing punctuation are stripped before matching. Selections that don't look like a URL (plain words, emails, unsupported schemes) show a "유효한 URL이 아닙니다" toast instead of dispatching. The extension-side `open-link` handler keeps its `^https?://` guard, so client-side normalization can never bypass scheme safety.

### Internal
- New `normalizeUrlFromSelection` helper in `webviewClient.js` — stage A (whitespace/newline collapse + outer punctuation strip), stage B (scheme detection), stage C (domain-shape regex with TLD 2–24). 19 input cases verified (http/https, www, deep paths, country TLDs, wrapping punctuation, emails rejected, foreign schemes rejected).
- `messageRouter.js` unchanged — the existing `case 'open-link'` keeps `vscode.env.openExternal` gated to `^https?://`. Reader-side `setupReaderLinks` and ctxMenu both feed through the same single sink.

## [3.2.1] - 2026-05-03

### Added
- **Inline binary prompt approval (Phase 4-extra)** — PTY output is matched against `[Y/n]`, `[y/N]`, `(y/n)`, `(yes/no)` patterns at the chunk tail. When detected, a small bar above the reader shows Approve / Reject buttons; click writes `key + CR` back into the PTY. `[Y/n]` highlights Approve as default; `[y/N]` highlights Reject. `(yes/no)` writes the full word. Auto-hides after 30s; dismiss (×) clears without sending input. Hides when split layout is off.
- **Reader Font Size slider** — Settings → "Reader Font Size" range (10–24px, default 12). The reader pane uses a CSS variable `--reader-font-size`, so timestamps, message headers, code blocks, and the meta header all scale proportionally via em. Live applies on drag without reload; persisted as a global user setting.

### Changed
- **Default split ratio 0.7 → 0.85** — new tabs reserve 85% for the reader, ~15% for the xterm TUI, matching the design intent of "TUI ~4 lines small, reader prominent". Existing per-tab ratios in `globalState` are preserved.
- **Slash command translations expanded** — Korean and English labels added for `/resume`, `/export`, `/usage`, `/effort`, `/fast`, `/output-style`, `/statusline`, `/security-review`, `/agents`, `/mcp`, `/hooks`, `/permissions`, `/ide`, `/add-dir`, `/vim`, `/bug`, `/install-github-app`, `/upgrade`, `/migrate-installer`, `/release-notes`.

### Fixed
- **Binary prompt re-fire after response** — terminal redraws and post-response command echoes that replayed the original prompt text were re-triggering the inline bar. `detectBinaryPrompt` now anchors matching to the trailing 400 chars (where the cursor parks waiting for input), and `createPanel` tracks `_lastPromptKey` / `_lastPromptAt` to suppress an identical kind+snippet within a 5-second window. The dedupe key is cleared on `prompt-respond` so a legitimate follow-up prompt right after the response can still fire.

### Settings (new)
- `claudeCodeLauncher.readerFontSize` (default `12`, range 10–24) — font size in pixels for the reader pane. Children scale via em.

## [3.2.0] - 2026-05-03

### Added
- **Reader Live Watch (Phase 1)** — chokidar polling tail of the active session jsonl auto-refreshes the standalone reader panel as Claude streams new turns. 200ms debounce after each turn-end flush. macOS fsevents misses single-file watches under hidden `~/.claude/projects/...`, so polling (`usePolling: true, interval: 200`) is used for reliability. The ● live dot in the top-right flashes on each refresh.
- **Reader Input Box (Phase 2)** — textarea + Send at the reader bottom. Three-mode payload routing matching the main editor: >`pasteToFileThreshold` → temp file + `@<path>`, multiline → bracketed paste sequence (`\x1b[200~ ... \x1b[201~`), single line → `text + \r`. IME-safe Enter (`e.isComposing`). Typing indicator pulses orange from PTY write until the assistant turn lands (`lastRole` payload check). PTY-dead state disables input + shows inline error.
- **Split Layout (Phase 3)** — single cli-launcher panel now hosts the markdown reader and the xterm TUI together with a drag splitter between them. Default 70/30 reader/terminal, persisted to `globalState` (`claudeCodeLauncher.splitRatio`), clamped 0.15–0.85 so neither pane collapses. Toolbar 👁 (replacing 📖) toggles the split for the active tab only; new setting `claudeCodeLauncher.splitLayoutDefault` decides the initial state for newly opened tabs. Standalone reader panel is still reachable via the right-click context menu.
- **Reader file/folder open (Phase 4)** — anchor clicks inside the reader route through the extension. `http(s)` reuses the existing `open-link` handler; absolute paths, `~` paths, `file://`, and `:LINE` suffixes go through a new `open-path` case that stats and dispatches to `handleOpenFile` or `handleOpenFolder`. Right-click in the reader works too: when xterm has no selection, `ctxSelectionCache` / `readSelection` fall back to `window.getSelection()`, so the existing Open File / Open Folder context items operate on selected reader text.

### Changed
- **Assistant role color → Claude orange.** Both the split-layout reader (`webviewStyles`) and the standalone reader panel (`readerView`) use `#D97757` (dark) / `#C96442` (light) for the assistant role badge and message-body left border. User role color (cyan/blue) is unchanged.
- **Toolbar 📖 → 👁.** The button that opened the standalone reader was repurposed: it now toggles the in-panel split layout. The standalone reader stays available via the right-click context menu (Reader).

### Internal
- New `src/lib/readerRender.js` — `escapeHtml`, `formatStamp`, `buildMeta`, `renderBlocks` extracted from `readerView` so both `readerView` and `createPanel` share a single rendering path.
- `createPanel.js` gained `startReaderWatch(entry, panel)` — chokidar polling on the session jsonl, 200ms-debounced render, posts `reader-update` to the webview. Cleaned up via `entry._stopReaderWatch` on dispose.
- `messageRouter.js` gained two new cases: `save-split-ratio` (writes `globalState`) and `open-path` (file:// decode, `~` expand, `:LINE` strip, `fs.statSync` → dispatch).
- `webviewClient.js` gained `setupSplitter`, `setupReaderLinks`, `applySplitVisibility`, `markReaderTyping` (4 trigger points: xterm Enter, editor textarea, queue, custom buttons), and a `reader-update` message handler.

### Settings (new)
- `claudeCodeLauncher.splitLayoutDefault` (default `false`) — show the in-panel reader+terminal split by default in new tabs.

## [3.1.0] - 2026-05-02

### Added
- **Reader panel** — read-only markdown viewer for the active session. Pulls user / assistant turns directly from the session jsonl (`~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl`) instead of scraping the PTY transcript, so the rendered output is clean markdown with zero ANSI / CR / alt-screen workarounds. Filters out thinking blocks, `tool_use` / `tool_result`, attachments, sidechain, and system-tag-prefixed strings. Single shared panel: subsequent invocations re-render in place.
  - **Theme toggle** in the top-right (☀ / 🌙) — choice persists in `ExtensionContext.globalState`. Default = dark; both themes use brighter foreground tokens for legibility. CSP locks the panel to a nonce'd inline script.
  - **Save as Markdown** (💾) — `showSaveDialog` defaulted to `<workspace>/reader-<timestamp>-<title>.md`. Writes user / assistant turns as `## user — <ts>` / `## assistant — <ts>` sections; the success toast offers an Open action.
  - Entry points: toolbar 📖 button + right-click "Open in Reader".
- **Sidebar tree label fallback** — sessions without a saved title now fall back to the jsonl `ai-title` (Claude Code's auto-generated title) before the first-user-message fallback. Both saved and ai-titled sessions get the `comment-discussion` icon.
- **Repo Sync — Sprint 1: auto-commit + push.** When `claudeCodeLauncher.repoSync.autoCommit` is on, file changes are buffered behind a debounce window (default 5 min) and flushed via `git add -A && commit -m "[<device>] auto-sync: <ts> (<n>)"` followed by a fire-and-forget push. Failures surface on a new left-aligned status bar item (states: disabled / idle / pending / syncing / error). On first use, an InputBox prompts for a device name and saves it to user settings (`ConfigurationTarget.Global`). New commands: `Repo Sync: Set Device Name`, `Repo Sync: Open Settings`.
- **Repo Sync — hot reload.** `onDidChangeConfiguration` restarts the watcher when any `repoSync.*` key changes — Reload Window is no longer required.
- **Repo Sync — shutdown safety.** `deactivate()` runs a synchronous best-effort commit so the last debounce window's changes don't get stranded if VS Code is closed before the timer fires.

### Changed
- **Export Conversation removed.** The 💾 export button (which scraped the xterm viewport with all its ANSI / alt-screen quirks) was replaced by the new Reader. The `src/handlers/exportConversation.js` module, the `export-conversation` message route, the `export-result` toast handler, and 9 i18n keys (`exportTip`, `ctxExport`, `exportingToast`, `exportDone`, `exportFailToast`, `exportFail`, `exportLabel`, `conversationSaved`, `fsExportWarn`) were all dropped.

### Internal
- New `src/lib/sessionJsonl.js` — shared jsonl parser used by both the sidebar tree label fallback and the reader panel. Handles the encoded-cwd path convention (`[/\\' ]` → `-`), ai-title scan, first-user-message scan, and message extraction.
- New `marked@^18` dependency for jsonl text → HTML rendering.

### Settings (new)
- `claudeCodeLauncher.repoSync.autoCommit` (default `false`)
- `claudeCodeLauncher.repoSync.deviceName` (default `""` — prompted on first sync)
- `claudeCodeLauncher.repoSync.debounceMs` (default `300000`, min `10000`)

## [3.0.4] - 2026-05-02

### Changed
- **HUD status bar — no click handler.** Removed the `command:` binding on the HUD status bar item. Hovering still surfaces the same rate-limit tooltip; clicking is now a deliberate no-op so the bar acts as a passive indicator. The `claudeCodeLauncher.hud.show` command (which dumped the raw HUD JSON to the orchestration output channel) was deleted entirely along with its package.json registration.
- **HUD percentages — integers.** `formatPct()` now uses `Math.round()` instead of `toFixed(1)`, so the status bar reads `5h:28%` / `7d:9%` instead of `28.0%` / `9.0%`. The tooltip mirrors the same precision.
- **OMC mode — always-on by default + status pill removed.** The dedicated `$(organization) OMC` / `$(organization) OMC OFF` status bar pill and the first-run onboarding info message were both removed. `activateOMCMode()` now flips the `claudeCodeLauncher.omcModeActive` context key to `true` on activate without consulting `decideInitialMode()` — CCG and HUD UI surface immediately on first install. The `claudeCodeLauncher.omc.enter` / `omc.exit` commands stay registered (and persist via `globalState`) for power users who want to flip the mode off through the command palette.

### Internal
- `omcMode.ts` shrank from 152 → ~75 lines after dropping the status bar UI, the onboarding branch, and the initial-state decision tree. The pure logic in `omcModeLogic.ts` and its six `decideInitialMode` unit tests are unchanged — the function is still re-exported from `omcMode.ts` so any external import keeps working.
- `HUDStatusBarItem` tooltip dropped the `_Click to open CLI Launcher HUD._` footer that turned misleading once the click handler was gone.

## [3.0.3] - 2026-04-29

### Changed
- **HUD status bar — one-decimal percentages.** `5h` and `7d` rate-limit usage now render with one decimal place (`28.0%`) instead of the raw float that occasionally surfaced JS arithmetic noise like `28.000000000000004%`. Tooltip mirrors the same precision.
- **7d reset clock — 12-hour am/pm form.** Switched from the 24-hour `M/D, Hh` form to a more compact 12-hour form: `5/6,6am` / `5/6,6pm` (`12am` for midnight, `12pm` for noon). The comma now sits flush against the hour to keep the segment tight.

### Internal
- Added `formatPct(v)` helper used by both the status bar and the tooltip so percent formatting can't drift between the two surfaces.

## [3.0.2] - 2026-04-28

### Changed
- **HUD status bar — trimmed to rate-limits only.** Removed the model name, context-window %, and session cost segments from the status bar pill. The bar now surfaces only the two rate-limit pieces most operators actually watch:
  - `$(clock) 5h:NN% (HH:MM)` — 5-hour window with reset clock time.
  - `$(calendar) 7d:NN% (M/D,HHh)` — 7-day window with month/day + reset hour.
- Status bar color now tracks the higher of 5h / 7d usage (≥85% failed-red, ≥60% running-amber, otherwise OMC orange) instead of context %.
- Tooltip mirrors the same two-line layout — model / session / context / cost markdown sections were removed; both rate limits now show their reset time.

### Internal
- Dropped unused `shortModel` / `formatUsd` re-exports and the `formatDuration` helper from `HUDStatusBarItem.ts`. The pure formatters in `hudFormatters.ts` are kept as-is (still covered by unit tests so no test churn).

## [3.0.1] - 2026-04-26

### Fixed
- **Multiplexer backend on Windows**: opening the launcher with
  `claudeCodeLauncher.terminal.defaultBackend = "multiplexer"` produced a
  `Claude Code 시작 실패: File not found:` toast and disposed the panel
  before any output. Root cause: bare binary names (`psmux`/`tmux`) were
  passed to `pty.spawn`, but node-pty's `WindowsPtyAgent` does not search
  `PATH` — it calls `fs.existsSync()` on the string directly, so the spawn
  threw "File not found:" even though `child_process.execFileSync` had
  successfully resolved the same binary in the detect step. Now resolved to
  an absolute path via `where` / `which` during detect and reused for
  spawn. Hosts without psmux/tmux still fall back silently to webview.

## [3.0.0] - 2026-04-26

### OMC integration arc — major chapter restart

After the brief Podium fork was archived, active development returned to this repo
and shipped the OMC integration as additive features on top of the v2.6.6 launcher.
None of the v2.6.x behavior was removed. The v3.0 number reflects the surface area
added (TS toolchain, multi-backend terminal, OMC-gated UI), not breaking changes.

#### Added — toolchain (Phase 0)
- TypeScript + esbuild + `node:test` build pipeline.
- `vscode` engine bumped to `^1.85.0`.

#### Added — multiplexer abstraction (Phase 1, 6, 9, 12)
- `IMultiplexerBackend` + `TmuxBackend` (Mac/Linux) + `PsmuxBackend` (Windows).
- New settings: `terminal.defaultBackend`, `terminal.multiplexerLifecycle`,
  `multiplexer.preferred`.
- Smart `Open Claude Code (use default backend)` wrapper drives keybinding +
  editor title icon. Explicit *Open Claude Code* (Webview) and *Open Claude Code
  in tmux/psmux* commands stay in the palette for per-action overrides.
- In-place multiplexer mode: same Webview tab, multiplexer client inside.
- `kill-on-close` lifecycle (default) avoids zombie sessions; `detached` for
  external attach workflows; *Clean Up Detached Multiplexer Sessions* command.
- Silent Webview fallback when no multiplexer binary is on PATH.

#### Added — OMC mode (Phase 3, 4)
- `OMCRuntime.detectOMC()` two-of-three majority detection.
- `claudeCodeLauncher.omcModeActive` context key + *Enter / Exit OMC Mode*.
- One-time onboarding info message when OMC is detected.

#### Added — CCG tri-model viewer (Phase 5)
- Sidebar tree of every `/ccg` artifact pair (`.omc/artifacts/ask/`).
- Per-pair Webview comparison panel (~10 KB esbuild bundle).
- Commands: *Show CCG*, *Refresh CCG*, *Open CCG Pair*, *Rerun CCG* (OMC-gated).

#### Added — HUD status bar (Phase 7)
- `<workspace>/.omc/state/hud-stdin-cache.json` watcher.
- Status bar pill: model / context % / total cost / 5-hour rate-limit %.
- *Show HUD Snapshot* dumps the live JSON to the orchestration output channel.

#### Added — file-path UX (Phase 11)
- Brace expansion in *Open File* / *Open Folder* handlers — patterns like
  `worker-{1,2,3}/answer.md` open every alternative in one click.

#### Added — nested session groups (Phase 13 + hotfixes)
- Sub-folder support up to depth 3 (e.g. `Work/Backend/API`).
- *Add Sub-Group* + *New Sub-Group…* in *Move to Group…* picker.
- *Rename Group* migrates every descendant path prefix automatically.
- *Delete Group* removes self + descendants behind a confirm dialog.
- Single-segment groups continue to work identically (zero regression).

#### Added — per-session backend override (Phase 10)
- *Resume in Webview* / *Resume in tmux/psmux* on the right-click menu of any
  saved session.
- IDE-startup auto-restore respects `terminal.defaultBackend`.

#### Added — in-app settings (Phase 8b, 12)
- *Default Terminal* and *Multiplexer Lifecycle* dropdowns in the launcher's
  gear modal — same dotted keys as the host Settings UI.

#### Fixed
- `colors.ts`/`HUD` modules split so unit tests don't need a vscode mock.
- Editor title button regained its Claude robot icon after Phase 8 hand-off.
- Empty sub-group `null` dereference in the tree builder (Phase 13 hotfix).
- Sub-group disappear-on-move where moving the last session out of a root
  group emptied the path key and lost both root and sub-group from the
  tree — preserve key + render-time ancestor synthesis (Phase 13 hotfix-2).

#### Background
This release closes the cli-launcher → Podium → cli-launcher round-trip.
The Podium fork is archived at v0.16.0; OMC features now live here as
opt-in extensions of the launcher rather than a separate product.

## [2.7.25] - 2026-04-22

### Final Deprecation Release

This release marks the **end of `rockuen.cli-launcher-for-claude`**. The extension has been rebranded and continues as **Podium CLI Launcher for Claude** — please install the new extension for future updates:

- **New GitHub repo**: https://github.com/rockuen/podium
- **New Open VSX listing**: `rockuen.podium`
- **Migration**: VSCode/Antigravity has no automatic upgrade path between different extension IDs. Uninstall `rockuen.cli-launcher-for-claude` and install `rockuen.podium` manually.

### Content

The functional content of v2.7.25 is **identical to v2.6.6** (stable launcher, no Podium orchestration). Intermediate versions v2.6.7 through v2.7.24 were WIP integration builds now superseded by the Podium rebrand and no longer distributed here.

## [2.6.6] - 2026-04-17

### Added
- **Interactive prompt detection — fast-path to needs-attention** — When the PTY emits a Claude CLI confirmation prompt ("Do you want to…", "[Y/n]", "Press Enter to continue…", etc.), the tab now flips to `needs-attention` immediately instead of waiting out the 7-second running threshold. Brief prompts that finished setup in 2 seconds and silently sat asking for a Yes/No no longer go unnoticed.
- **Tab title blink while needs-attention** — The webview tab title prefixes a `⚠` glyph that flashes every 800 ms whenever the tab is unfocused **and** in `needs-attention` state. Self-stops when you focus the tab, when the state transitions away, or when the panel is disposed. Combined with the existing desktop notification + status bar prominent background, the tab is now genuinely hard to miss when Claude is waiting for an answer.

## [2.6.5] - 2026-04-17

### Added
- **Reorder custom buttons in settings** — Each custom button row in the Settings → Custom Buttons list now has ▲/▼ arrows next to the delete X. Click to swap with the adjacent row. The top row's ▲ and the bottom row's ▼ are hidden so you always know what will happen. Order is persisted to `customButtons` and reloads into the toolbar on the next window reload.
- **Edit custom buttons in place** — Click the label or command text of any custom button row to turn it into an inline input. Enter commits the edit, Escape cancels, blur commits. No separate edit dialog — same hover affordance pattern as the delete X and the new move arrows.
- **Auto /effort max on first idle** — Optional toggle in Settings. When on, each session automatically sends `/effort max` the first time it reaches an idle state after startup. Useful when Reload Window restores many resume-later sessions and you want them all back on max effort without visiting each tab. Off by default. Fires once per session — manually changing the effort later is not overridden.

### Changed
- **Smooth wheel scroll in normal mode** — Enabled xterm.js `smoothScrollDuration: 120` so wheel scrolling over the scrollback buffer glides between frames instead of jumping line-by-line. Applies only to xterm's native scroll API path (normal buffer with scrollback), so fullscreen TUI mode is unaffected — the TUI (Claude CLI) still drives its own partial redraws there, and any fake CSS smoothing would collide with partial frame updates and re-introduce ghost artifacts.

## [2.6.4] - 2026-04-17

### Added
- **Redraw screen — recover from fullscreen rendering corruption without losing context** — Wheel scrolling in Claude CLI's fullscreen TUI sometimes leaves overlapping text or ghost lines behind (the TUI's partial-redraw pipeline doesn't always flush its frame buffer cleanly). Added a `↻` button in the toolbar (visible only while alternate screen is active) and a `Ctrl+Shift+R` shortcut that trigger a full redraw. Mechanism: webview repaints xterm via `term.refresh()`, then the extension toggles the PTY size by 1 column and back — Claude CLI receives two SIGWINCH signals and redraws from scratch. Unlike `/clear` or `/compact`, **no session, scrollback, or conversation state is touched** — it's a purely visual refresh.

## [2.6.3] - 2026-04-16

### Fixed
- **FS mode stuck detecting fullscreen when Claude CLI isn't in it — wheel scroll broken** — The mouse-mode tracking flag was kept alive by the enable/disable escape sequences alone. If Claude ever failed to emit the disable sequence on TUI exit (or a write-chunk boundary sliced the sequence and broke our regex), `isMouseMode` stayed `true` indefinitely, hijacking wheel events into SGR reports that the non-fullscreen Claude CLI couldn't consume. Now wheel forwarding requires **both** `isAlternateScreen` (authoritative via `term.buffer.onBufferChange`) **and** `isMouseMode`, and any return to the normal screen buffer force-clears the mouse-mode flag.

### Added
- **Click FS indicator to force normal mode** — Escape hatch for rare cases where detection is still wrong. Clicking the amber `FS` badge in the toolbar toggles a user override: the badge turns grey, strikes through (`FS×`), and the terminal behaves as if fullscreen were off — wheel scrolls locally, drag/copy work as usual. Click again to return to auto-detect. The override auto-clears when the buffer returns to normal, so you don't have to remember to toggle it back.

## [2.6.2] - 2026-04-16

### Fixed
- **Ctrl+C still forwarded to PTY after copy (leaking ^C to Claude CLI exit prep)** — The v2.6.1 document-level Ctrl+C handler correctly did the clipboard copy, but it also naively skipped all `<textarea>` targets to preserve native input copy. xterm.js uses a hidden `xterm-helper-textarea` to capture keyboard input, so focus inside the terminal classified as TEXTAREA → the handler skipped → xterm's internal processing forwarded ^C to the PTY. Claude CLI then started its "Press Ctrl+C again to exit" countdown even though the copy had succeeded. Now we detect xterm's internal textarea by checking `#terminal.contains(e.target)` and always proceed with copy in that case, only bailing for real user-facing inputs. Added `stopImmediatePropagation()` and restored a selection-guard inside `attachCustomKeyEventHandler` (returns `false` when selection exists) as belt-and-suspenders protection.
- **Open Folder failed for partial/nested paths** — `handleOpenFile` had a basename-search fallback that walked the cwd tree up to depth 6 to locate files like `slack-manifests/01-demand-forecast.yaml`, but `handleOpenFolder` skipped this branch and just errored out when the first resolve attempt failed. Mirrored the same fallback so selecting a relative file path and choosing "Open Folder" now finds the file anywhere in the workspace tree and opens its containing directory in the OS file explorer.

## [2.6.1] - 2026-04-16

### Changed
- **Context indicator click → `/compact`** — Clicking the toolbar context-usage bar used to re-query usage via `/context`. But usage already updates automatically from output, so the click was most often used when the bar entered the danger zone and the user wanted to compact anyway. One less command to type.

### Fixed
- **Ctrl+C copy unreliable after drag-select** — `attachCustomKeyEventHandler` only fires when xterm's internal textarea has focus, but drag-to-select in fullscreen/alternate-screen mode can leave focus on the viewport div instead. Moved the Ctrl+C copy logic to a document-level capture-phase listener so it runs regardless of which element inside the webview holds focus. Real `<input>`/`<textarea>` targets are skipped so native input-field copy still works, and the "send ^C to PTY when no selection" path is preserved (non-handled events fall through to xterm's default).

## [2.6.0] - 2026-04-16

### Added
- **Custom session sorting** — Sessions within a group (or at top level in Recent Sessions) can now be reordered manually. Two methods: (1) right-click → "Move Up" / "Move Down" for precise adjustments, (2) drag-and-drop for direct positioning. Sort order is persisted in `claudeSessionSortOrder` and takes precedence over the default mtime-based order.
- **2-level session nesting** — Sessions can now contain sub-sessions for hierarchical organization. Right-click a top-level session → "Nest Under Session..." → pick a parent from the QuickPick. Maximum depth is 2 (Group → Session → Sub-session). Sub-sessions appear indented under their parent regardless of their own group membership. Use "Unnest (Move to Top Level)" on a sub-session to flatten it back.
- **Drag & drop session management** — Drag a session onto a custom group → moves it there. Drag onto another session → inserts it right before the target, inheriting the target's group and parent (so dropping on a sub-session places the dragged item as a sibling under the same parent). Multi-select is supported (`canSelectMany: true`). 2-level safety guard prevents drops that would exceed the depth limit.
- **Custom group ordering** — Groups can now be reordered the same two ways as sessions: (1) right-click a group header → "Move Group Up" / "Move Group Down", (2) drag a group header onto another group to insert it right before. Group order is persisted by rewriting the `claudeSessionGroups` object with the new key order (modern JS engines preserve non-integer-string key insertion order).

### Changed
- **Session icons — titled vs untitled** — Titled sessions (with a user-assigned name) use `comment-discussion` (two overlapping speech bubbles). Untitled sessions use `comment-draft` (dashed-border bubble) so the two kinds are visually distinguishable at a glance. Removed the earlier `folder` override that rendered every grouped session identical to its group header.
- **Context value assignments** — Tree items now carry explicit `contextValue` strings (`session`, `subSession`, `customGroup`, `recentGroup`, `resumeLaterGroup`, `trashGroup`, `trashed`). Existing `moveToGroup` / `trashSession` menu conditions switched from negative matching to positive matching so they no longer leak onto group headers.

### Internal
- `SessionTreeDataProvider` gains `handleDrag` / `handleDrop` (for `TreeDragAndDropController`) and helpers `_getScope` / `_getSiblings` / `_writeSortOrder` / `moveSessionUp` / `moveSessionDown` / `setSessionParent` / `removeSessionParent` / `moveGroupUp` / `moveGroupDown` / `_reorderGroupsBefore` / `_writeGroupOrder`.
- D&D uses two MIME types — `application/vnd.code.tree.claudecodelauncher.sessions` (session items) and `...groups` (custom group headers) — so group drags can't accidentally act like session moves.
- New storage keys: `claudeSessionSortOrder` (integer map, sparse 10/20/30...) and `claudeSessionParent` (session→parent sessionId map). No migration needed; group order continues to live in `claudeSessionGroups` key order.

## [2.5.7] - 2026-04-16

### Added
- **Fullscreen mode detection & indicator** — Claude CLI's new fullscreen mode uses alternate screen buffer + mouse reporting, which breaks text selection and other launcher features. The launcher now detects both `\e[?1049h` (alternate screen) and `\e[?100Xh` (mouse tracking) escape sequences in real-time and shows an amber "FS" badge in the toolbar. A one-time toast hint reminds the user that Shift+drag bypasses mouse capture for text selection.
- **Context menu works in fullscreen** — Right-click context menu listener switched from bubble to capture phase, so it fires even when xterm.js mouse reporting intercepts and stops propagation of the event.
- **Export warns in alternate screen** — When exporting from fullscreen mode, a toast warns that only the current viewport is captured (the normal buffer with full scroll history is not accessible from the alternate screen).
- **Scroll FAB auto-hidden in fullscreen** — The scroll-to-bottom button is suppressed in alternate screen mode since the TUI application manages its own scrolling.

## [2.5.6] - 2026-04-15

### Added
- **Toast "열기" link after paste-to-file** — When a large paste is saved to a temp file, the notification toast shows a clickable `[열기]` link that opens the saved text file in the editor. Lets you verify exactly what Claude will see via the `@path` reference.
- **Toast "취소" link on attachments** — Both the text paste-to-file toast and the image paste toast now carry a red `[취소]` link. Clicking it sends N DELs (0x7f) into the PTY to wipe the just-injected `@path`/image-path from the prompt and deletes the backing temp file, so the attachment never existed as far as Claude is concerned. Saves you hitting backspace N-hundred times. Caveat: if you've already typed prompt text after the paste, those trailing chars get erased first — cancel promptly.
- **Image paste thumbnail preview** — When a screenshot is pasted, the toast now renders a small thumbnail (max 96×64) of the exact bitmap that was captured, so a wrong clipboard (pasted the previous screenshot by mistake) is obvious before Claude sees it. Thumbnail is reused on the success toast, which additionally gets the `[열기]` + `[취소]` links.
- **TSV → Markdown preview in toast** — Conversion toast previously said only "TSV → Markdown 표 변환". It now reports dimensions, e.g. "📊 TSV → Markdown: 6행 × 4열", so a wrong clipboard is obvious at a glance.

### Fixed
- **Toast action links weren't clickable** — `#paste-toast` had `pointer-events:none` in CSS (so the toast wouldn't block terminal clicks under it). That also blocked the new `[열기]` link. Root fix: keep the toast non-interactive by default, but set `pointer-events:auto` on action links individually.
- **Idle 1s scroll polling removed (B4)** — `scroll-fab` visibility was driven by a 1-second `setInterval(checkScroll, 1000)` on every open panel, doing a DOM query even when the terminal was idle. Replaced with a direct `scroll` listener on xterm's `.xterm-viewport` element (attached once it materializes). Zero work while idle; identical behavior when scrolling.

### Internal
- `tryConvertTsvToMarkdown` now returns `{ markdown, rows, cols } | null` instead of `text`. Callers switched to explicit null check.
- `showToast(message, opts)` now accepts `opts.actions = [{ label, onClick, color? }, ...]` for multi-link rows; legacy `opts.action` still supported. New `opts.image` renders a prepended thumbnail. Toast auto-dismiss bumped 2.5s → 4s to give time to click.
- `paste-file-ready` / `image-paste-result` messages carry `fullPath` (native separators) alongside `cliPath`. New router cases: `open-paste-file` (routes to `vscode.open`), `cancel-paste-file` (unlinks the temp file).

## [2.5.5] - 2026-04-15

### Fixed
- **Excel cell selection pasted as PNG instead of text** — Excel puts both tab-separated text AND a rendered PNG on the clipboard for any cell range. The v2.5.4 paste handler iterated `clipboardData.items` and caught the image entry first, which meant tabular data was silently uploaded as an image instead of kept as text. Paste now **prioritizes text**: if `clipboardData.getData('text')` returns anything, the text path runs (with optional TSV→Markdown conversion and the existing size-based paste-to-file threshold). Image handling only fires when there is no text on the clipboard (pure screenshots).

### Added
- **TSV → Markdown table auto-conversion** — When a paste is detected as a tab-separated table (≥2 rows with the same ≥2 column count), it is converted to a Markdown table before injection so Claude can parse it directly. Enabled by default; disable with `claudeCodeLauncher.pasteTableAsMarkdown = false` to keep the raw TSV. `|` characters inside cells are escaped as `\\|` to keep the table valid. Converted pastes are injected via `term.paste()` so xterm's bracketed-paste wrapping still applies.

## [2.5.4] - 2026-04-15

### Fixed
- **Paste truncation — root workaround via `@path`** — v2.4.3's 256B/20ms chunked writes still lost bytes in prolonged large pastes because Ink (Claude CLI's TUI layer) runs its own line editor on top of ConPTY, and that editor drops bytes when reads can't keep up with writes over ~1–2KB. Chunking only lowered the rate, didn't remove the drop. Now when clipboard text exceeds `claudeCodeLauncher.pasteToFileThreshold` characters (default **2000**, set `0` to disable), the webview intercepts the paste, saves the text to `<os.tmpdir()>/claude-launcher-paste/paste-<timestamp>-<rand>.txt`, and injects `@<absolute-path> ` into the PTY instead. The CLI's `@file` reference reads the file directly, sidestepping PTY bulk-write entirely. No truncation possible because the PTY only sees a short path. Temp files older than 7 days are swept on each paste.
- **Export Conversation — transcript corrupted by terminal reflow (redone correctly)** — v2.5.2 tried to fix this by capturing raw `pty.onData` bytes and stripping ANSI, but Claude CLI is an Ink (TUI) app that expresses layout via cursor-move + partial writes, so blind ANSI stripping discards layout meaning and produces mangled text. Export now uses `term.selectAll() + term.getSelection()`, which runs through xterm.js's virtual-terminal state machine (already handles cursor moves, `isWrapped` line merges, and render state) and then trims trailing whitespace per line. Render output is now export output.

### Added
- **`claudeCodeLauncher.pasteToFileThreshold`** setting (default 2000, min 0) — 0 disables the paste-to-file behavior and restores direct PTY paste for all sizes.

### Removed
- `src/pty/rawBuffer.js` and related `appendRaw`/`resetRaw` hooks added in v2.5.2 (unused after switching Export to `getSelection`).

## [2.5.2] - 2026-04-15

### Fixed
- **Export Conversation — transcript corrupted by terminal reflow** — Previously the transcript was reconstructed by iterating xterm's render buffer (`term.buffer.active.getLine(i).translateToString(true)`). Two failure modes stacked: (1) soft-wrapped long lines (e.g. a long URL warning exceeding `cols`) were split across physical rows and `\n`-joined, chopping one sentence into two; (2) Windows ConPTY live-reflows already-emitted lines when the terminal resizes, which could then collapse many logical lines into one very wide row padded with hundreds of trailing spaces — producing the wall-of-spaces blob users reported. Export now reads from a new **per-entry raw PTY capture** (`pty.onData` → `entry.rawOutput`, ring-trimmed at 10MB by whole lines) and runs it through a dedicated `sanitizeForExport()` that strips CSI/OSC/DCS escape sequences, collapses `\r\n` → `\n`, and resolves lone `\r` progress-bar overwrites by keeping only the text after the last `\r` on each line. Render state of the terminal no longer affects export fidelity.

### Internal
- New module `src/pty/rawBuffer.js` (`appendRaw` / `resetRaw` / `sanitizeForExport` / `MAX_RAW_BUFFER = 10MB`).
- `pty.onData` handlers in `createPanel.js` + `restartPty.js` call `appendRaw(entry, data)`; `restartPty` calls `resetRaw(entry)` when spawning the new process so a restart starts the raw transcript fresh.
- `handleExportConversation` signature changed from `(text, entry, panel)` to `(entry, panel)`. Webview no longer scrapes its render buffer; it just sends `{ type: 'export-conversation' }`.
- `entry.rawOutput` is in-memory only (not persisted to `sessions.json`).

## [2.5.1] - 2026-04-15

### Fixed
- **`sessions.json` partial-write / cross-window race** — `sessionStoreUpdate` previously did `readFileSync` → mutate → `writeFileSync`, so two windows (or two flushes inside one window) flushing back-to-back could clobber each other's keys, and a crash mid-write left a truncated/corrupt JSON file the next launch couldn't parse. Writes now go through a `.tmp.<pid>.<ts>` file with `fsync` + atomic `rename`, and tmp files are cleaned up on failure.
- **Particle effect RAF kept burning CPU when disabled** — `animateParticles` re-scheduled itself via `requestAnimationFrame` every frame even when `particlesEnabled` was off, leaving an idle ~60 fps no-op loop running. Now the loop exits on disable, and both toggle paths (right-click "Particles" + slash command `toggle-particles`) restart it on re-enable.

### Removed
- **Dead `set-memo` message handler** — Router accepted a `set-memo` webview message that no client code ever sent (real memo flow is `request-edit-memo` → `showInputBox` → `memo-updated`). Removed handler + protocol comment.

## [2.5.0] - 2026-04-15

### Changed
- **Internal refactor — module split** — `extension.js` (4,386 lines) split into a thin 3-line entry + 23 modules under `src/`. No user-visible behavior changes. Structure only. Module layout:
  - `src/activation.js` — activate/deactivate lifecycle, command registration (10 commands under `claudeCodeLauncher.*`)
  - `src/state.js` — runtime state singleton (panels Map, tabCounter, statusBar, sessionTreeProvider, context)
  - `src/i18n/` — locale strings (en/ko) and runtime resolution
  - `src/store/` — session JSON persistence (`sessions.json`) + save/restore
  - `src/tree/` — `SessionTreeDataProvider` for the sidebar
  - `src/pty/` — `writePtyChunked`/`killPtyProcess`/`resolveClaudeCli` + `createContextParser()` factory (dedupes what was previously duplicated between createPanel and restartPty)
  - `src/panel/` — `createPanel`, `restartPty`, `messageRouter` (19 webview→ext types dispatched from one table), `statusIndicator`, `webviewContent`/`webviewStyles`/`webviewClient` (HTML/CSS/JS separated as JS modules; true static split scheduled for v2.6)
  - `src/handlers/` — toolbar, openFile (with partial-path recovery), openFolder, pasteImage, dropFiles, exportConversation, desktopNotification

### Fixed
- **XSS via innerHTML (pre-existing, hardened during refactor)** — Settings list renders for custom buttons / custom slash commands / file associations / slash menu concatenated user input directly into `innerHTML`. Added `escapeHtml()` helper and applied it at 5 injection points. DOM structure unchanged, string sanitization only.

### Internal
- Session schema (`sessions.json` keys and 6-field session object) unchanged — existing user sessions load transparently.
- Command IDs under `claudeCodeLauncher.*` preserved (legacy naming kept to protect existing `keybindings.json` bindings).
- `WebviewPanelSerializer` still not used — retained self-managed restore via `sessions.json` and activate-time `restoreSessions`.

## [2.4.3] - 2026-04-14

### Fixed
- **Long paste truncation (recurrence)** — v2.4.0's `writePtyChunked` (1024B/10ms) still dropped bytes on Windows ConPTY under sustained writes, and concurrent `writePtyChunked` calls (paste + typing) could interleave chunks because each call started its own setTimeout chain. Now a per-entry write queue serializes all writes, chunk size dropped to 256B and delay bumped to 20ms for ConPTY buffer headroom, and chunk boundaries skip UTF-16 surrogate pair splits so emoji/astral chars don't corrupt.

## [2.4.2] - 2026-04-13

### Fixed
- **Open File — Windows default app not launched** — Two issues combined silently: (1) `vscode.env.openExternal(Uri.file(...))` on Windows/Antigravity didn't hand off to the OS default app, and (2) when users had explicit `fileAssociations` like `.xlsx→excel`, the code invoked `spawn('excel', [...])` which fails with ENOENT since `excel` isn't in PATH. Both paths now route through `cmd.exe /c start "" "<path>"` (with `windowsVerbatimArguments` so `cmd` sees the quoted path intact), deferring to Windows file association to resolve the default app. Added a spawn error listener so future failures surface as a warning toast instead of silent.
- **Open File — partial/mid-drag selection** — "Open File" now uses the same `resolvePathFragment` recovery as Open Folder (cwd → ancestors → home dir → platform roots), so mid-drag fragments like `Downloads\foo.xlsx` resolve correctly. Previously only the basename-search fallback ran, which couldn't reach files outside `entry.cwd` (e.g. `~/Downloads`) and silently failed with "File not found".
- **`~` expansion for Open File** — `~`, `~/foo` now expand to the home directory.
- **Directory-as-file rejection** — If the resolved path points to a directory, Open File now warns instead of attempting to open it as a file.

## [2.4.1] - 2026-04-12

### Fixed
- **Open Folder — partial/mid-drag selection** — Context menu "Open Folder" now correctly resolves partial paths (e.g., mid-drag of an absolute path selecting `rockuen/obsidian/...`). Introduced `resolvePathFragment` which tries cwd → ancestors (walk-up) → home dir → platform roots (`/Users` on Mac, `/home` on Linux), accepting only paths that actually exist. Previously walked up to any existing parent and silently opened the wrong folder (often cwd).
- **Open Folder — lost selection on right-click** — Some environments (notably Mac Electron + xterm canvas) cleared the selection during `mousedown`/`contextmenu`, causing "Select text first" toasts even with visible selection. Now caches the selection at `contextmenu` time and falls back to it when live selection is empty.
- **`~` expansion** — `~`, `~/foo` now expand to home directory on Mac/Linux.

### Added
- **Open Folder — success toast** — Shows "Open folder: <path>" on success (parity with Open File).
- **Invalid path warning** — Shows "Cannot open folder (invalid or partial path)" instead of silently opening an unrelated ancestor directory.

## [2.4.0] - 2026-04-08

### Security
- **Command injection hardening** — Replaced all `exec()` with `execFile`/`spawn` + argument arrays (`killPtyProcess`, `showDesktopNotification`, `handleOpenFile`, `handleOpenFolder`, `readClipboardImageFromSystem`)
- **URL scheme validation** — `open-link` handler now rejects non-http(s) URLs (prevents `javascript:`, `vscode:` execution)
- **Windows path injection fix** — `openNative` uses `vscode.env.openExternal` instead of `cmd /c start` for untrusted paths

### Fixed
- **Long text paste truncation** — `writePtyChunked()` splits large inputs into 1024-byte chunks with 10ms intervals (ConPTY buffer overflow fix)
- **Stale PTY handler race** — Added `entry.pty !== thisPty` guard on all `onData`/`onExit` handlers to prevent old PTY exit events from corrupting new PTY state
- **Restart PTY robustness** — Kill old PTY before spawn, reset `_disposed` flag, debounce with `_restarting` guard, use stored `cols/rows` instead of hardcoded 120x30
- **Deactivate saves dead sessions** — Filter `!entry.pty` entries to prevent restoring finished conversations on reload
- **Null PTY guards** — `handlePasteImage`, `handleDropFiles` now check `entry.pty` before write
- **File descriptor leak** — `_extractFirstUserMessage` uses `try/finally` for `fs.closeSync`
- **Particle animation** — Skip render loop when particles are disabled (CPU savings)
- **CLI resolve timeout** — `execFileSync` with 1.5s timeout (was `execSync` 3s blocking)

## [2.3.7] - 2026-04-07

### Fixed
- **"Webview is disposed" errors** — Added `_disposed` guard flag and `try/catch` protection to all async `postMessage` calls (PTY `onExit`, `setTimeout` callbacks, clipboard `exec`). Cleared `runningDelayTimer` in `onDidDispose` to prevent stale timer firing.

## [2.3.6] - 2026-04-03

### Fixed
- **Clean copy (trim trailing whitespace)** — `getCleanSelection()` trims trailing spaces from each line when copying terminal text. Applied to Ctrl+C, context menu Copy, Open File, and Open Folder.

## [2.3.1] - 2026-03-26

### Fixed
- **Context usage parsing overhaul** — Comprehensive ANSI strip (CSI, OSC, 2-byte ESC, all control chars including CR/DEL), rolling 300-char buffer for cross-chunk pattern capture, optional colon in keyword regex (`컨텍스트:` format), broad fallback regex for resilient % detection

### Added
- **Inline group management icons** — Rename/Delete icons on custom group headers, Empty Trash icon on trash group header
- **Session group context values** — `customGroup` and `trashGroup` context values for precise menu targeting
- **Group rename command** — Rename groups with expanded state preservation
- **Debug logging** — One-time context buffer sample log for parsing diagnostics

## [2.3.0] - 2026-03-26

### Added
- **Custom session groups** — Unlimited user-defined groups, QuickPick session move, "Remove from Group" to ungroup
- **Trash / Restore** — Delete moves sessions to trash folder, Restore brings them back, Empty Trash with confirmation dialog
- **Group collapse state persistence** — `onDidExpandElement`/`onDidCollapseElement` tracking, restored on refresh
- **i18n nls files** — `package.nls.json` (English) + `package.nls.ko.json` (Korean) for sidebar labels

### Fixed
- **`const projDir` duplicate declaration** — Reused variable in `_buildGroups()` for Trash group

## [2.1.6] - 2026-03-24

### Fixed
- **CLI resolution for npm installs** — Fixed "Cannot create process, error code 2" on Windows when Claude CLI is installed via `npm install -g`. node-pty cannot execute `.cmd` shim files directly; now wraps with `cmd.exe /c` automatically.
- Unified CLI path resolution into `resolveClaudeCli()` function (3-step: `~/.local/bin` → npm global → PATH fallback)

## [2.1.0] - 2026-03-24

### Added
- **i18n support** — English and Korean, auto-detected from IDE language setting
- **Settings modal** — In-extension settings UI (gear icon / right-click menu)
  - Theme, font size, font family, sound, particles toggle
  - Custom buttons and slash commands management
  - Export/Import settings as JSON for sharing
- **Context usage indicator** — Toolbar progress bar showing token usage (click to refresh)
- **Custom slash commands** — User-defined commands in autocomplete dropdown via settings
- **Custom buttons** — Configurable input panel buttons via settings
- **Ctrl+C copy** — Copy selected text with Ctrl+C, send interrupt when no selection
- **CLI not found detection** — Shows install guide when Claude Code CLI is missing

### Changed
- Toolbar simplified — removed zoom, paste image, sound buttons (accessible via settings/shortcuts)
- Queue button unified — single button for add + run
- Slash commands genericized — standard CLI commands only, personal skills via custom settings

## [2.0.0] - 2026-03-22

### Added
- Webview + xterm.js + node-pty based terminal
- Tab icon status display (idle/running/done/error)
- Session save/restore with split view support
- Slash command autocomplete (/ input dropdown)
- Task queue with sequential execution
- Input history (Ctrl+Up/Down)
- Image paste (PowerShell/osascript fallback)
- Windows desktop toast notifications
- 7 background themes with ambient glow effects
- Background particle effects
- Tab color tags, tab memo
- File path click to open (Obsidian/browser/editor)
- Keyboard shortcut overlay (Ctrl+?)
- Search bar (Ctrl+F) with xterm-addon-search
- Conversation export to markdown
- Response timer
- "Close (Resume Later)" with sidebar session grouping
- Cross-platform support (Windows/Mac)
- Install script (install.sh)
