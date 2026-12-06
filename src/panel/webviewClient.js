// @module panel/webviewClient — client-side JavaScript injected into the webview.
// Phase 3c: extracted from webviewContent.js. Contains ${} interpolation for initial state.
// v2.6.0 plan: convert to real static client.js with __CLAUDE_INIT__ JSON injection.

const { clientSource: copySelectionClientSource } = require('../lib/copySelection');
const { clientSource: terminalScrollClientSource } = require('../lib/terminalScroll');
const { clientSource: linkDragSelectClientSource } = require('../lib/linkDragSelect');
const { clientSource: tableSelectClientSource } = require('../lib/tableSelect');
const { clientSource: shortcutKeyClientSource } = require('../lib/shortcutKey');

function getClientScript(ctx) {
  const { T, settings, fontSize, bg, fg, cursor, border, outerBg, statusGray, isDark, memo, customButtons, customSlashCommands, splitRatio, splitLayoutOn, extraSlashes, agent } = ctx;
  const initialSplitRatio = (splitRatio != null && Number.isFinite(Number(splitRatio))) ? Number(splitRatio) : 0.85;
  const initialSplitOn = splitLayoutOn === true;
  return `
    const vscode = acquireVsCodeApi();
    const T = ${JSON.stringify(T)};
    const SETTINGS = ${JSON.stringify(settings)};
    // Which backend this panel runs. Kiro/Grok render full-screen TUIs, which
    // need a different bottom-follow strategy than Claude's inline output —
    // see scrollback below.
    const IS_KIRO = ${JSON.stringify(agent === 'kiro')};
    const IS_ANTIGRAVITY = ${JSON.stringify(agent === 'antigravity')};
    const IS_CODEX = ${JSON.stringify(agent === 'codex')};
    const IS_GROK = ${JSON.stringify(agent === 'grok')};
    const IS_GJC = ${JSON.stringify(agent === 'gjc')};
    const IS_CHIEF = ${JSON.stringify(agent === 'chief')};
    const IS_DARK = ${JSON.stringify(isDark)};
    // Theme = INPUT-AREA tone (accent / panel bg / caret / glow), NOT terminal
    // colors. 'auto' (the default) follows the agent: claude -> coral,
    // kiro -> purple, antigravity -> azure, codex -> slate, grok -> black/dark,
    // gjc -> strong red/yellow.
    // An explicit claude/kiro/antigravity/codex/grok/gjc pick in Settings pins
    // one tone for all panels; legacy values (default/midnight/...) resolve to
    // 'auto'.
    // For Grok, always force the black theme for the input area (brand match).
    // Other agents respect explicit defaultTheme or fall back to auto (agent-specific).
    const initialPanelTheme = IS_GROK
      ? 'grok'
      : (SETTINGS.defaultTheme === 'claude' || SETTINGS.defaultTheme === 'kiro' || SETTINGS.defaultTheme === 'antigravity' || SETTINGS.defaultTheme === 'codex' || SETTINGS.defaultTheme === 'grok' || SETTINGS.defaultTheme === 'gjc' || SETTINGS.defaultTheme === 'chief')
        ? SETTINGS.defaultTheme
        : 'auto';
    let currentThemeName = initialPanelTheme;
    // Escape user input before injecting into innerHTML.
    // Phase 5 hotfix for XSS via customButtons.label / customSlashCommands / fileAssociations / taskQueue.
    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    }

    // v2.5.5/6: Detect a tab-separated table (Excel selection) and render as
    // Markdown. Strict detector: ≥2 rows, every row has the same number of
    // tab-separated columns (≥2). Returns { markdown, rows, cols } or null.
    function tryConvertTsvToMarkdown(text) {
      const stripped = text.replace(/\\r?\\n+$/, '');
      const lines = stripped.split(/\\r?\\n/);
      if (lines.length < 2) return null;
      const cols = lines[0].split('\\t').length;
      if (cols < 2) return null;
      for (const l of lines) {
        if (l.split('\\t').length !== cols) return null;
      }
      const rows = lines.map(l => l.split('\\t').map(c => c.replace(/\\|/g, '\\\\|').trim()));
      const fmt = r => '| ' + r.join(' | ') + ' |';
      const sep = fmt(rows[0].map(() => '---'));
      return {
        markdown: [fmt(rows[0]), sep, ...rows.slice(1).map(fmt)].join('\\n'),
        rows: rows.length,
        cols: cols
      };
    }
    const fitAddon = new FitAddon.FitAddon();
    const dot = document.getElementById('status-dot');
    const statusText = document.getElementById('toolbar-status');

    const term = new Terminal({
      cursorBlink: true,
      fontSize: ${fontSize},
      fontFamily: '${settings.fontFamily.replace(/'/g, "\\'")}',
      theme: {
        background: '${bg}',
        foreground: '${fg}',
        cursor: '${cursor}',
        // v2.6.0: explicit selection color. Light theme was previously using
        // '#ddd' (border color) which is invisible on a white background.
        selectionBackground: '${isDark ? "rgba(100, 150, 220, 0.4)" : "rgba(30, 100, 200, 0.25)"}'
      },
      // v2.6.5: smooth wheel scroll in normal mode (scrollback view).
      // Only affects xterm.js's native scroll API path — has no effect in
      // alternate-screen/TUI mode where Claude CLI drives partial redraws.
      smoothScrollDuration: 120,
      // v3.5.7: explicit scrollback. Default is 1000 lines which fills up in
      // minutes on a long task; once full, xterm.js drops oldest lines,
      // breaking history navigation on background sessions. 5000 covers most
      // real-world sessions while keeping the per-line memory cost bounded.
      // v3.10.4: kiro gets the same scrollback as every other agent. kiro is a
      // full-screen TUI in the NORMAL buffer (no alt-screen), but on 2.6.x it
      // repaints via synchronized output (?2026) rather than 2J-clearing every
      // frame, so xterm's own scrollback works — the wheel scrolls history just
      // like PowerShell / Windows Terminal do for kiro. (v3.7.13 forced 0 to
      // stop a "jump to top" drift from heavy 2J redraws on older kiro builds.)
      // v3.11.1: grok-build uses alt-screen + mouse tracking by default and
      // still emits 2J redraws when --no-alt-screen is used; keep Grok's terminal
      // as a live frame. Kiro keeps the restored standard scrollback above.
      scrollback: IS_GROK ? 0 : 5000,
      allowProposedApi: true
    });

    const webLinksAddon = new WebLinksAddon.WebLinksAddon((event, uri) => {
      vscode.postMessage({ type: 'open-link', url: uri });
    });
    const searchAddon = new SearchAddon.SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(webLinksAddon);
    term.loadAddon(searchAddon);
    term.open(document.getElementById('terminal'));
    // Fit the terminal to the actual visible pane. (The old background-terminal
    // PoC forced 40 logical rows + bottom-anchored the xterm via CSS so menus
    // would render fully for the now-removed choice-bar detector; that
    // mispositioned Claude's input when its content was short — a fresh panel or
    // post-/clear — because Ink renders input-after-content, not screen-bottom.
    // Detection is now byte-based on the PTY footer and menu visibility comes
    // from the prompt-driven terminal auto-expand, so a normal fit is simpler
    // and keeps Claude's input naturally at the pane bottom.)
    fitAddon.fit();

    // Terminal renderer (v3.36.0). xterm's default DOM renderer lays out and
    // repaints HTML rows on every change — that is the CPU an agent's
    // streaming output, scrolling and full-screen TUI redraws cost. The WebGL
    // addon draws glyphs from a GPU texture instead. Setting terminalRenderer:
    // 'webgl' (default) or 'dom'. A tab stays on DOM where WebGL would be
    // software-rendered (no GPU acceleration: slower than DOM) and goes back
    // to DOM when its GPU context is lost (too many WebGL tabs, sleep/resume,
    // a driver reset).
    let rendererSetting = SETTINGS.terminalRenderer === 'dom' ? 'dom' : 'webgl';
    let rendererActive = 'dom';
    let rendererNote = '';
    let webglAddon = null;
    let webglLosses = 0; // contexts this tab has lost; retried while <= 2

    // A hardware WebGL2 context, or false. failIfMajorPerformanceCaveat makes
    // Chromium refuse a software one; the renderer string catches the rest.
    function webglIsHardware() {
      try {
        const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
        if (!gl) return false;
        let software = false;
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        if (info) software = /swiftshader|llvmpipe|softpipe|basic render|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || ''));
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext(); // give the probe's context back at once
        return !software;
      } catch (_) {
        return false;
      }
    }

    function enableWebglRenderer() {
      if (webglAddon) return;
      if (typeof WebglAddon === 'undefined' || !WebglAddon.WebglAddon) { rendererNote = 'addon not loaded'; return; }
      if (!webglIsHardware()) { rendererNote = 'no GPU acceleration'; return; }
      let addon = null;
      try {
        addon = new WebglAddon.WebglAddon();
        addon.onContextLoss(() => {
          webglLosses++;
          disableWebglRenderer('GPU context lost');
          afterRendererChange();
        });
        term.loadAddon(addon);
        webglAddon = addon;
        rendererActive = 'webgl';
        rendererNote = '';
      } catch (e) {
        // xterm keeps an addon whose activate() threw: dispose it so its
        // canvases and listeners go.
        if (addon) { try { addon.dispose(); } catch (_) {} }
        rendererNote = 'WebGL failed: ' + (e && e.message ? e.message : String(e));
      }
    }

    function disableWebglRenderer(note) {
      if (webglAddon) { try { webglAddon.dispose(); } catch (_) {} } // xterm returns to DOM
      webglAddon = null;
      rendererActive = 'dom';
      rendererNote = note || '';
    }

    function updateRendererLabel() {
      const toggle = document.getElementById('set-webgl');
      const status = document.getElementById('set-webgl-status');
      if (toggle) toggle.classList.toggle('on', rendererSetting === 'webgl');
      if (status) status.textContent = rendererActive === 'webgl' ? 'active' : (rendererSetting === 'webgl' ? 'DOM: ' + (rendererNote || 'not active') : '');
    }

    // The renderers measure a cell differently: refit (refitTerminal keeps the
    // view at the bottom only if it was there) and tell the PTY when the grid
    // changed.
    function afterRendererChange() {
      updateRendererLabel();
      const cols = term.cols, rows = term.rows;
      refitTerminal();
      if (term.cols !== cols || term.rows !== rows) {
        vscode.postMessage({ type: 'resize', cols: term.cols, rows: term.rows });
      }
      console.log('[CLI Launcher] terminal renderer: ' + rendererActive + (rendererNote ? ' (' + rendererNote + ')' : ''));
    }

    function applyRendererSetting(renderer) {
      rendererSetting = renderer === 'dom' ? 'dom' : 'webgl';
      const before = rendererActive;
      if (rendererSetting === 'dom') disableWebglRenderer('');
      else enableWebglRenderer();
      if (rendererActive !== before) afterRendererChange();
      else updateRendererLabel();
    }

    // A lost context (a long resume, a driver reset) is retried when the tab
    // is shown again, twice at most so a GPU that keeps dropping it settles on DOM.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (rendererSetting !== 'webgl' || rendererActive !== 'dom' || rendererNote !== 'GPU context lost') return;
      if (webglLosses > 2) return;
      applyRendererSetting('webgl');
    });

    applyRendererSetting(rendererSetting);
    // End terminal renderer.

    // Terminal panes follow the live bottom only while the viewport is already
    // parked there: scroll up to pause the follow, scroll back down to resume.
    // Until v3.23.1 this was a hard pin (PIN_TERMINAL_TO_BOTTOM), so every PTY
    // chunk yanked the user out of scrollback — see src/lib/terminalScroll.js.
    // Full-screen TUIs (alt screen) and scrollback-less panes still pin, since
    // their live frame is the whole content.
    ${terminalScrollClientSource()}
    function terminalWasAtBottom() {
      try { return term.buffer.active.viewportY >= term.buffer.active.baseY; } catch (_) { return true; }
    }
    function shouldPinTerminal(wasAtBottom) {
      return shouldFollowBottom({ wasAtBottom: wasAtBottom });
    }
    function scrollTerminalToBottom() {
      try { term.scrollToBottom(); } catch (_) {}
    }
    // Every refit reflows scrollback and can move the viewport off the bottom,
    // with no output chunk behind it to correct the result — so each one probes
    // BEFORE the fit and restores the bottom only if that is where the user was.
    // Miss one and that pane silently strands the user above the live content
    // (v3.12.0's "stale upper rows" reports came from exactly this class of
    // path, and were papered over with an unconditional pin instead).
    function refitTerminal() {
      const wasAtBottom = terminalWasAtBottom();
      try { fitAddon.fit(); } catch (_) {}
      if (shouldPinTerminal(wasAtBottom)) scrollTerminalToBottom();
    }

    // ── Fullscreen mode detection + mouse mode suppression (v2.5.7) ──
    // Claude CLI's fullscreen mode uses alternate screen buffer + mouse
    // reporting. Mouse reporting makes xterm.js forward mouse events to the
    // PTY instead of handling selection locally, which breaks drag-select,
    // copy, context-menu, and other launcher features.
    //
    // Strategy: strip mouse-mode escape sequences from the PTY output BEFORE
    // they reach term.write(), so xterm.js never enters mouse mode. We still
    // detect them for the UI indicator. Alternate screen is left intact since
    // the TUI needs it for rendering.
    let isAlternateScreen = false;
    let isMouseMode = false;
    let forceNormalMode = false; // v2.6.3: user override — force normal mode
    let fsHintShown = false;
    const fsIndicator = document.getElementById('fs-indicator');

    // Detect mouse tracking from raw PTY data (for UI indicator only).
    function checkMouseMode(data) {
      if (/\\x1b\\[\\?(?:100[0-6]|1015)(?:;(?:100[0-6]|1015))*h/.test(data)) {
        if (!isMouseMode) { isMouseMode = true; updateFullscreenUI(); }
      }
      if (/\\x1b\\[\\?(?:100[0-6]|1015)(?:;(?:100[0-6]|1015))*l/.test(data)) {
        if (isMouseMode) { isMouseMode = false; updateFullscreenUI(); }
      }
    }

    // Strip mouse-mode sequences so xterm.js never enters mouse reporting.
    // Covers: 1000-1006 (tracking modes), 1015 (urxvt extended), including
    // combined forms like Grok's \x1b[?1003;1006h.
    // This preserves normal drag-select, Ctrl+C copy, and context menu.
    function stripMouseMode(data) {
      return data.replace(/\\x1b\\[\\?(?:100[0-6]|1015)(?:;(?:100[0-6]|1015))*[hl]/g, '');
    }

    // Alternate screen buffer detection via xterm.js API.
    // v2.6.3: when returning to normal buffer, force-clear any stuck mouse-mode
    // flag. Claude CLI sometimes fails to emit the disable sequence on exit,
    // or chunks split the sequence across writes so our regex misses it. The
    // alternate-screen flag is authoritative via xterm's buffer API, so use it
    // to gate mouse-mode as well.
    term.buffer.onBufferChange((buf) => {
      const alt = buf.type === 'alternate';
      if (alt !== isAlternateScreen) {
        isAlternateScreen = alt;
        if (!alt) {
          isMouseMode = false;
          forceNormalMode = false;
        }
        updateFullscreenUI();
      }
    });

    // v2.6.3: single source of truth for "is the TUI actively capturing mouse?"
    // Requires BOTH alt-screen AND mouse-mode, and user can override via click.
    function isTuiMouseActive() {
      if (forceNormalMode) return false;
      return isAlternateScreen && isMouseMode;
    }

    // v2.6.4: redraw button is only meaningful while a TUI owns the screen.
    const btnRedraw = document.getElementById('btn-redraw');

    function updateFullscreenUI() {
      const detected = isAlternateScreen || isMouseMode;
      if (btnRedraw) btnRedraw.style.display = isAlternateScreen ? 'inline-flex' : 'none';
      if (isTuiMouseActive() && !fsHintShown) {
        fsHintShown = true;
        showToast(T.fsHintToast);
      }
      if (isAlternateScreen && !forceNormalMode) {
        scrollFab.style.display = 'none';
      }
    }

    // v2.6.3: clicking the FS indicator toggles a user override that forces
    // normal-mode behavior even when detection says fullscreen. Escape hatch
    // for cases where Claude leaves the flag stuck or the user simply wants
    // local wheel scroll instead of forwarding to the TUI.
    if (fsIndicator) fsIndicator.addEventListener('click', () => {
      const detected = isAlternateScreen || isMouseMode;
      if (!detected) return;
      forceNormalMode = !forceNormalMode;
      updateFullscreenUI();
      showToast(forceNormalMode ? T.fsOverrideOn : T.fsOverrideOff);
      term.focus();
    });

    // v2.6.4: force a full TUI redraw without touching session, scrollback,
    // or conversation history. Useful when fullscreen rendering gets
    // corrupted (overlapping text, ghost lines) after wheel scrolling.
    // Client side repaints xterm; extension side toggles the PTY size so
    // Claude CLI receives two SIGWINCH signals and redraws from scratch.
    function redrawScreen() {
      // v3.36.0: under WebGL, garbled glyphs live in the addon's texture
      // atlas, which term.refresh() reuses — rebuild it.
      if (webglAddon) { try { webglAddon.clearTextureAtlas(); } catch (_) {} }
      try { term.refresh(0, term.rows - 1); } catch (_) {}
      vscode.postMessage({ type: 'redraw-screen' });
      showToast(T.redrawToast);
    }
    if (btnRedraw) {
      btnRedraw.addEventListener('click', () => {
        redrawScreen();
        term.focus();
      });
    }
    // Ctrl+Shift+R — browser-style "hard reload" semantics, applied here to
    // the TUI only. Capture-phase listener so it beats xterm's own handler.
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) return;
      if (!shortcutKeyIs(e, 'r')) return;
      if (!isAlternateScreen) return; // no TUI, let xterm/browser default win
      e.preventDefault();
      e.stopPropagation();
      redrawScreen();
    }, true);

    // Forward mouse wheel to PTY as SGR mouse reports when fullscreen.
    // Without mouse-mode sequences xterm.js converts wheel→arrow keys in
    // alternate screen, causing input-history cycling instead of scrolling.
    // We intercept wheel in capture phase, construct the SGR report, and
    // send it to the PTY directly. Button 64=up, 65=down per SGR spec.
    //
    // v2.6.0: removed the 1-5x magnitude multiplier. Browsers and trackpads
    // already fire many wheel events per physical gesture (10-20+). The old
    // multiplier could produce 50-100 SGR reports per second, overwhelming
    // the TUI's partial-redraw pipeline and leaving ghost-text artifacts.
    //
    // v2.6.3: require alt-screen + mouse-mode + !forceNormalMode. A stuck
    // mouse-mode flag alone (e.g. leftover from a prior fullscreen session)
    // no longer hijacks wheel scroll.
    (function attachWheelForward() {
      const screen = document.querySelector('.xterm-screen');
      if (!screen) { setTimeout(attachWheelForward, 200); return; }
      screen.addEventListener('wheel', (e) => {
        if (!isTuiMouseActive()) return; // normal mode: let xterm.js handle
        e.preventDefault();
        e.stopPropagation();
        const rect = screen.getBoundingClientRect();
        const cellW = rect.width / term.cols;
        const cellH = rect.height / term.rows;
        const x = Math.max(1, Math.min(term.cols, Math.floor((e.clientX - rect.left) / cellW) + 1));
        const y = Math.max(1, Math.min(term.rows, Math.floor((e.clientY - rect.top) / cellH) + 1));
        const btn = e.deltaY < 0 ? 64 : 65;
        const seq = '\\x1b[<' + btn + ';' + x + ';' + y + 'M';
        vscode.postMessage({ type: 'input', data: seq });
      }, { passive: false, capture: true });
    })();

    // (The resolved initial theme is applied right after applyTheme() is
    // defined below — synchronously, so kiro tabs don't flash coral first.)

    // Trim trailing whitespace from each line of terminal selection
    function getCleanSelection() {
      const sel = term.getSelection();
      if (!sel) return '';
      return sel.split('\\n').map(line => line.replace(/\\s+$/, '')).join('\\n');
    }

    // Shared with the extension host + unit tests (src/lib/copySelection.js).
    // Inlined verbatim so the Ctrl+C priority rules can't drift from the tests.
    ${copySelectionClientSource()}

    // Ctrl/Cmd + letter in any input mode (src/lib/shortcutKey.js).
    ${shortcutKeyClientSource()}

    // Single clipboard write path for the panel (terminal Ctrl+C, Reader code
    // blocks). navigator.clipboard is the fast path; when the webview is not
    // the focused document Chromium rejects it, so fall back to the extension
    // host (vscode.env.clipboard) instead of silently swallowing the error and
    // still reporting success — the old behavior left "Copied" on screen with
    // an untouched clipboard.
    async function copyTextToClipboard(text) {
      if (typeof text !== 'string' || !text) return false;
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        try {
          vscode.postMessage({ type: 'copy-text', text: text });
          return true;
        } catch (_e) {
          return false;
        }
      }
    }

    // Last terminal selection, for the panel-level Ctrl+C (v2.5.7 cache; see
    // the copy handler below). Context-menu actions do NOT use it.
    // v3.31.1: follows the selection, cleared with it. Kept only while it was
    // non-empty, a selection that had disappeared (a click in the terminal,
    // new output) still made Ctrl+C "copy" old text instead of sending ^C to
    // stop Claude.
    let lastSelectionCache = '';
    term.onSelectionChange(() => {
      lastSelectionCache = getCleanSelection().trim();
    });
    // v3.30.2: the text Open File / Open Folder / Open Link / Copy act on is
    // the selection in the area that was right-clicked — nothing older and
    // nothing from the other area. readSelection() used to fall back to
    // lastSelectionCache, the last terminal selection ever made, so a
    // right-click with nothing selected (or with the selection in the reader
    // while an old terminal selection lingered — xterm keeps its selection
    // when you click elsewhere) opened whatever path was selected minutes ago.
    //   terminal: xterm's selection, read when the item is clicked — on macOS
    //     xterm's own contextmenu handler (rightClickSelectsWord) selects the
    //     word under the pointer after our capture listener has run, and
    //     xterm 5 keeps its selection through the menu click. If output
    //     cleared it in between, the snapshot from that same right-click.
    //   reader: the DOM selection, snapshotted when the menu opened (the
    //     menu click would collapse it).
    //   elsewhere (toolbar, input bar): the DOM selection, else the terminal's.
    let ctxOrigin = 'other';
    let ctxDomSelection = '';
    let ctxTermSelection = '';
    function readSelection() {
      // v3.31.0: selected reader table cells, tab-separated (lib/tableSelect).
      if (ctxOrigin === 'reader' && readerTableSelect && readerTableSelect.hasSelection()) {
        return readerTableSelect.getText();
      }
      const live = getCleanSelection();
      const termSelection = ctxOrigin === 'reader' ? '' : (live && live.trim() ? live : ctxTermSelection);
      const domSelection = ctxOrigin === 'terminal' ? '' : ctxDomSelection;
      return resolveCopyText({
        termSelection: termSelection,
        cachedTermSelection: '',
        domSelection: domSelection,
        fromTerminal: ctxOrigin === 'terminal',
      });
    }

    // One line for the toast: a wrapped selection arrives with its rows.
    function selectionPreview(sel) {
      const flat = String(sel).replace(/\\s*[\\r\\n]+\\s*/g, ' ').trim();
      return flat.length > 80 ? flat.slice(0, 80) + '…' : flat;
    }

    // Open File / Open Folder send the selection as it is: the extension reads
    // it (wrapped rows, quotes, particles, :LINE, file://, /c/… — see
    // lib/pathSelection) and opens the first reading that exists.
    function openSelectedAsFile() {
      const sel = readSelection();
      if (!sel) {
        showToast(T.selectTextFirst);
        return;
      }
      vscode.postMessage({ type: 'open-file', filePath: sel, line: 0 });
      showToast(T.openFileToast + selectionPreview(sel));
    }

    function openSelectedAsFolder() {
      const sel = readSelection();
      if (!sel) {
        showToast(T.selectTextFirst);
        return;
      }
      vscode.postMessage({ type: 'open-folder', filePath: sel });
      showToast(T.openFolderToast + selectionPreview(sel));
    }

    // v3.3: drag-selected text → open in external browser. Accepts:
    //   - http(s)://… (passes through)
    //   - www.example.com[/path]    (auto-prefix https://)
    //   - example.com[/path]        (domain-like, auto-prefix https://)
    // Rejects emails, plain words, and selections without a TLD-shaped tail.
    // The router only allows http(s)://, so any malformed string we hand off
    // is silently dropped there too — this client check is the UX layer
    // (toast feedback + scheme prefix) on top of that hard guard.
    function normalizeUrlFromSelection(raw) {
      if (!raw) return null;
      let t = String(raw).replace(/[\\r\\n]+/g, '').trim();
      // strip wrapping punctuation: quotes, brackets, parens, then trailing punctuation
      t = t.replace(/^['"\\\`<(\\[]+|['"\\\`>)\\].,;:!?]+$/g, '').trim();
      if (!t) return null;
      if (/^https?:\\/\\//i.test(t)) return t;
      if (/^www\\./i.test(t)) return 'https://' + t;
      if (t.includes('@')) return null; // email, not URL
      // domain-like: label(.label)+ TLD(2-24) (path)
      // examples: example.com, sub.example.co.kr, example.io/foo?bar=1
      if (/^[a-z0-9][a-z0-9.\\-]*\\.[a-z]{2,24}(?:\\/[^\\s]*)?$/i.test(t)) {
        return 'https://' + t;
      }
      return null;
    }

    function openSelectedAsLink() {
      const sel = readSelection();
      if (!sel) {
        showToast(T.selectTextFirst);
        return;
      }
      const url = normalizeUrlFromSelection(sel);
      if (!url) {
        const preview = sel.length > 60 ? sel.slice(0, 60) + '…' : sel;
        showToast(T.notValidUrl + preview);
        return;
      }
      vscode.postMessage({ type: 'open-link', url: url });
      showToast(T.openLinkToast + url);
    }

    // Context usage indicator
    const ctxIndicator = document.getElementById('context-indicator');
    const ctxBarFill = document.getElementById('ctx-bar-fill');
    const ctxLabel = document.getElementById('ctx-label');

    function updateContextIndicator(payload) {
      payload = payload || {};
      const primary = payload.used;
      const total = payload.total;
      const pct = payload.pct;
      ctxIndicator.style.display = 'inline-flex';
      ctxIndicator.title = T.ctxUsageTip;
      ctxLabel.textContent = primary + '/' + total + (pct != null ? ' ' + pct + '%' : '');
      const p = pct != null ? pct : 0;
      ctxBarFill.style.width = Math.min(p, 100) + '%';
      if (p >= 80) {
        ctxBarFill.style.background = '#f44336';
        ctxLabel.style.color = '#f44336';
      } else if (p >= 50) {
        ctxBarFill.style.background = '#e8a317';
        ctxLabel.style.color = '#e8a317';
      } else {
        ctxBarFill.style.background = '#4caf50';
        ctxLabel.style.color = '#888';
      }
    }

    // v2.6.1: clicking the context indicator now triggers /compact directly.
    // Previously it ran /context to re-query usage, but the bar already
    // auto-updates from output — so clicking was most often used when the
    // bar hit the danger zone (80%+) and the user wanted to compact anyway.
    ctxIndicator.addEventListener('click', () => {
      vscode.postMessage({ type: 'input', data: '/compact' + String.fromCharCode(13) });
      showToast(T.ctxCompacting);
      term.focus();
    });

    // Sound toggle
    let soundEnabled = SETTINGS.soundEnabled !== false;
    const soundBtn = document.getElementById('btn-sound');
    const ctxSoundItem = document.getElementById('ctx-sound');

    function updateSoundUI() {
      soundBtn.textContent = soundEnabled ? '\\u{1F514}' : '\\u{1F515}';
      soundBtn.title = soundEnabled ? T.ctxSoundOff : T.ctxSoundOn;
      ctxSoundItem.innerHTML = (soundEnabled ? T.ctxSoundOff : T.ctxSoundOn) + '<span class="shortcut">' + (soundEnabled ? '\\u{1F514}' : '\\u{1F515}') + '</span>';
    }

    soundBtn.addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      updateSoundUI();
      showToast(soundEnabled ? T.soundOnToast : T.soundOffToast);
      term.focus();
    });

    // Font zoom
    const FONT_MIN = 8;
    const FONT_MAX = 22;
    const FONT_STEP = 1;
    let currentFontSize = ${fontSize};
    const fontLabel = document.getElementById('font-size-label');

    function setFontSize(size) {
      currentFontSize = Math.max(FONT_MIN, Math.min(FONT_MAX, size));
      term.options.fontSize = currentFontSize;
      fontLabel.textContent = currentFontSize + 'px';
      refitTerminal();
      vscode.postMessage({ type: 'resize', cols: term.cols, rows: term.rows });
    }

    // Input with history
    const inputHistory = [];
    let historyIndex = -1;
    let editorHistoryIdx = -1;
    let editorHistoryDraft = '';
    let currentLine = '';
    let lineBuffer = '';

    // Phase 3: pulse the reader's ● dot when the user submits via any path
    // (xterm direct input, editor textarea, queue, custom button). Idempotent
    // — adding the typing class twice is fine. The reader-update handler
    // releases it on the next 'assistant' turn.
    function markReaderTyping() {
      const dot = document.getElementById('reader-live-dot');
      if (dot) dot.classList.add('typing');
    }

    term.onData(data => {
      // Track input for history
      if (data === '\\r') {
        // Enter pressed: save line to history
        if (lineBuffer.trim().length > 0) {
          // Don't add duplicates of the last entry
          if (inputHistory.length === 0 || inputHistory[inputHistory.length - 1] !== lineBuffer.trim()) {
            inputHistory.push(lineBuffer.trim());
            if (inputHistory.length > 100) inputHistory.shift();
          }
          markReaderTyping();
        }
        lineBuffer = '';
        historyIndex = -1;
        currentLine = '';
      } else if (data === '\\x7f') {
        // Backspace
        lineBuffer = lineBuffer.slice(0, -1);
      } else if (data.length === 1 && data.charCodeAt(0) >= 32) {
        // Printable character
        lineBuffer += data;
      }
      vscode.postMessage({ type: 'input', data: data });
    });

    // Toolbar buttons
    document.getElementById('btn-new').addEventListener('click', () => {
      vscode.postMessage({ type: 'toolbar', action: 'new-tab' });
    });
    document.getElementById('btn-paste-img').addEventListener('click', () => {
      vscode.postMessage({ type: 'check-clipboard-image' });
      showToast(T.clipboardChecking);
      term.focus();
    });
    // Phase 3 toolbar toggle: 👁 flips the split layout on/off for THIS panel
    // only. The settings modal has a separate toggle that controls the default
    // for new panels. Show/hide reader-area + splitter, then refit xterm so it
    // reflows into the new vertical space.
    let splitOn = ${initialSplitOn};
    function applySplitVisibility() {
      const reader = document.getElementById('reader-area');
      const splitter = document.getElementById('splitter');
      if (!reader || !splitter) return;
      reader.style.display = splitOn ? '' : 'none';
      splitter.style.display = splitOn ? '' : 'none';
      refitTerminal();
      try { vscode.postMessage({ type: 'resize', cols: term.cols, rows: term.rows }); } catch (_) {}
    }
    document.getElementById('btn-toggle-split').addEventListener('click', () => {
      splitOn = !splitOn;
      applySplitVisibility();
      term.focus();
    });
    document.getElementById('btn-handoff').addEventListener('click', () => {
      vscode.postMessage({ type: 'invoke-command', command: 'claudeCodeLauncher.handoffToOther' });
      term.focus();
    });
    // v3.22.0: copy a deep link to THIS session. Routed as a toolbar action
    // (not invoke-command) so the extension side gets this panel's entry —
    // invoke-command carries no tab id and would fall back to the active tab.
    document.getElementById('btn-copy-link').addEventListener('click', () => {
      vscode.postMessage({ type: 'toolbar', action: 'copy-link' });
      term.focus();
    });

    // Settings modal
    const settingsModal = document.getElementById('settings-modal');
    const setTheme = document.getElementById('set-theme');
    const setFontsize = document.getElementById('set-fontsize');
    const setFontsizeLabel = document.getElementById('set-fontsize-label');
    const setReaderFontsize = document.getElementById('set-reader-fontsize');
    const setReaderFontsizeLabel = document.getElementById('set-reader-fontsize-label');
    const setFontfamily = document.getElementById('set-fontfamily');
    const setSound = document.getElementById('set-sound');
    const setParticles = document.getElementById('set-particles');
    const setSplitLayout = document.getElementById('set-split-layout');
    const setSplitRatio = document.getElementById('set-split-ratio');
    const setSplitRatioLabel = document.getElementById('set-split-ratio-label');

    function toggleSettings() {
      const visible = settingsModal.style.display === 'block';
      settingsModal.style.display = visible ? 'none' : 'block';
      if (!visible) {
        setTheme.value = currentThemeName;
        setFontsize.value = currentFontSize;
        setFontsizeLabel.textContent = currentFontSize + 'px';
        if (setReaderFontsize) {
          const rfs = SETTINGS.readerFontSize || 12;
          setReaderFontsize.value = rfs;
          if (setReaderFontsizeLabel) setReaderFontsizeLabel.textContent = rfs + 'px';
        }
        // Resync the split-ratio slider — drags / keyboard adjustments since
        // the modal was last opened persisted to globalState but SETTINGS in
        // this webview holds the value at panel-open time. Pull the freshest
        // ratio from the live reader-area flexBasis so the slider reflects
        // what the user actually sees, falling back to SETTINGS if the
        // reader is hidden.
        if (setSplitRatio) {
          const reader = document.getElementById('reader-area');
          let live = null;
          if (reader && reader.style.flexBasis) {
            const fb = parseFloat(reader.style.flexBasis);
            if (Number.isFinite(fb) && fb > 0) live = fb;
          }
          const pct = Math.max(15, Math.min(95, Math.round(live != null ? live : ((SETTINGS.splitRatio || 0.85) * 100))));
          setSplitRatio.value = pct;
          if (setSplitRatioLabel) setSplitRatioLabel.textContent = pct + '%';
        }
      }
    }

    document.getElementById('btn-settings').addEventListener('click', () => {
      toggleSettings();
      term.focus();
    });
    document.getElementById('settings-close').addEventListener('click', () => {
      settingsModal.style.display = 'none';
      term.focus();
    });

    setTheme.addEventListener('change', () => {
      const v = setTheme.value;
      SETTINGS.defaultTheme = v;
      vscode.postMessage({ type: 'save-setting', key: 'defaultTheme', value: v });
      const item = document.querySelector('.theme-item[data-theme="' + v + '"]');
      if (item) item.click();
    });

    setFontsize.addEventListener('input', () => {
      const v = parseInt(setFontsize.value);
      setFontsizeLabel.textContent = v + 'px';
      setFontSize(v);
      vscode.postMessage({ type: 'save-setting', key: 'defaultFontSize', value: v });
    });

    // Reader font size — applies the CSS var --reader-font-size on
    // #reader-area so child elements (msg-head, ts, reader-meta, code) all
    // scale proportionally via em. Persisted as a user setting so it
    // re-applies across panels and reloads.
    if (setReaderFontsize) {
      setReaderFontsize.addEventListener('input', () => {
        const v = parseInt(setReaderFontsize.value);
        if (setReaderFontsizeLabel) setReaderFontsizeLabel.textContent = v + 'px';
        const reader = document.getElementById('reader-area');
        if (reader) reader.style.setProperty('--reader-font-size', v + 'px');
        SETTINGS.readerFontSize = v;
        vscode.postMessage({ type: 'save-setting', key: 'readerFontSize', value: v });
      });
    }

    // v3.5.3 → v3.5.4: Ctrl+Wheel zoom for terminal and reader. Mirrors each
    // slider's step/range and persists through the same save-setting message,
    // so the next panel and the slider stay in sync.
    //
    // Listeners run in CAPTURE phase: xterm's xterm-viewport and the reader's
    // native overflow scroll both react to wheel during target/bubble phase.
    // Catching during capture and calling stopPropagation when Ctrl is held
    // means the inner scroll handlers never see the event, so zoom does not
    // double up with a scroll. Without Ctrl we early-return without
    // stopping anything, so normal wheel scroll remains untouched.
    const READER_FONT_MIN = 10;
    const READER_FONT_MAX = 24;
    const readerAreaEl = document.getElementById('reader-area');
    const termWrapEl = document.getElementById('terminal-wrapper');
    if (termWrapEl) {
      termWrapEl.addEventListener('wheel', (e) => {
        if (!e.ctrlKey) return;
        // v3.21.4: #reader-area lives INSIDE #terminal-wrapper, and both wheel
        // handlers run in CAPTURE phase — so the wrapper (the ancestor) fired
        // first and stopPropagation'd, and Ctrl+Wheel anywhere over the reader
        // resized the TERMINAL font while the reader's own handler never ran.
        // Hand those events back to the reader by bailing out here.
        const overReader = readerAreaEl && e.target && readerAreaEl.contains(e.target);
        if (overReader) return;
        e.preventDefault();
        e.stopPropagation();
        const delta = e.deltaY < 0 ? FONT_STEP : -FONT_STEP;
        const next = Math.max(FONT_MIN, Math.min(FONT_MAX, currentFontSize + delta));
        if (next === currentFontSize) return;
        setFontSize(next);
        if (setFontsize) setFontsize.value = next;
        if (setFontsizeLabel) setFontsizeLabel.textContent = next + 'px';
        vscode.postMessage({ type: 'save-setting', key: 'defaultFontSize', value: next });
      }, { passive: false, capture: true });
    }
    const readerEl = readerAreaEl;
    if (readerEl) {
      // Fenced code blocks are often ready-to-use commands, drafts, or config.
      // Event delegation survives live reader updates that replace blocksHtml.
      readerEl.addEventListener('click', async (e) => {
        const button = e.target && e.target.closest && e.target.closest('.reader-code-copy');
        if (!button || !readerEl.contains(button)) return;
        e.preventDefault();
        e.stopPropagation();
        const code = button.closest('.reader-code-block')?.querySelector('code');
        if (!code) return;
        const text = (code.textContent || '').replace(/\\n$/, '');
        if (!text.trim()) {
          showToast(T.readerCopyFailed);
          return;
        }
        const ok = await copyTextToClipboard(text);
        if (ok) {
          button.classList.add('copied');
          button.title = T.copied;
          button.setAttribute('aria-label', T.copied);
          showToast(T.copied);
          setTimeout(() => {
            if (!button.isConnected) return;
            button.classList.remove('copied');
            button.title = T.readerCopyBlock;
            button.setAttribute('aria-label', T.readerCopyBlock);
          }, 1600);
        } else {
          showToast(T.readerCopyFailed);
        }
      });

      readerEl.addEventListener('wheel', (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        e.stopPropagation();
        const cur = parseInt(SETTINGS.readerFontSize) || 12;
        const delta = e.deltaY < 0 ? 1 : -1;
        const next = Math.max(READER_FONT_MIN, Math.min(READER_FONT_MAX, cur + delta));
        if (next === cur) return;
        readerEl.style.setProperty('--reader-font-size', next + 'px');
        SETTINGS.readerFontSize = next;
        if (setReaderFontsize) setReaderFontsize.value = next;
        if (setReaderFontsizeLabel) setReaderFontsizeLabel.textContent = next + 'px';
        vscode.postMessage({ type: 'save-setting', key: 'readerFontSize', value: next });
      }, { passive: false, capture: true });
    }

    let fontFamilyTimer = null;
    setFontfamily.addEventListener('input', () => {
      clearTimeout(fontFamilyTimer);
      fontFamilyTimer = setTimeout(() => {
        const v = setFontfamily.value;
        term.options.fontFamily = v;
        refitTerminal();
        vscode.postMessage({ type: 'save-setting', key: 'defaultFontFamily', value: v });
      }, 500);
    });

    setSound.addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      setSound.classList.toggle('on', soundEnabled);
      updateSoundUI();
      vscode.postMessage({ type: 'save-setting', key: 'soundEnabled', value: soundEnabled });
    });

    if (setSplitLayout) {
      setSplitLayout.addEventListener('click', () => {
        const next = !setSplitLayout.classList.contains('on');
        setSplitLayout.classList.toggle('on', next);
        vscode.postMessage({ type: 'save-setting', key: 'splitLayoutDefault', value: next });
      });
    }

    const setInputStartOpen = document.getElementById('set-input-start-open');
    if (setInputStartOpen) {
      setInputStartOpen.addEventListener('click', () => {
        const next = !setInputStartOpen.classList.contains('on');
        setInputStartOpen.classList.toggle('on', next);
        SETTINGS.inputStartOpen = next;
        vscode.postMessage({ type: 'save-setting', key: 'inputStartOpen', value: next });
      });
    }

    // v3.4.7: settings-modal slider for the default split ratio. Mirrors the
    // splitter drag handle — both write to the same globalState key via
    // 'save-split-ratio'. Live-applies the new ratio to the current panel so
    // the user sees the layout shift while sliding (no Apply button needed).
    if (setSplitRatio) {
      setSplitRatio.addEventListener('input', () => {
        const v = parseInt(setSplitRatio.value);
        if (setSplitRatioLabel) setSplitRatioLabel.textContent = v + '%';
        const ratio = Math.max(0.15, Math.min(0.95, v / 100));
        const reader = document.getElementById('reader-area');
        if (reader) {
          reader.style.flexBasis = (ratio * 100) + '%';
          refitTerminal();
          try { vscode.postMessage({ type: 'resize', cols: term.cols, rows: term.rows }); } catch (_) {}
        }
        SETTINGS.splitRatio = ratio;
        vscode.postMessage({ type: 'save-split-ratio', ratio });
      });
    }

    // Custom Buttons management
    let localButtons = ${JSON.stringify(customButtons || [])};
    const btnListEl = document.getElementById('set-buttons-list');

    function renderBtnList() {
      const n = localButtons.length;
      btnListEl.innerHTML = localButtons.map((b, i) =>
        '<div class="set-item" data-bi="' + i + '">' +
          '<span class="set-item-field" data-field="label" title="Click to edit" style="font-weight:600;">' + escapeHtml(b.label) + '</span>' +
          '<span class="set-item-field" data-field="command" title="Click to edit" style="color:${statusGray};">' + escapeHtml(b.command) + '</span>' +
          '<span class="set-item-move' + (i === 0 ? ' disabled' : '') + '" data-bi="' + i + '" data-dir="up" title="Move up">&#x25B2;</span>' +
          '<span class="set-item-move' + (i === n - 1 ? ' disabled' : '') + '" data-bi="' + i + '" data-dir="down" title="Move down">&#x25BC;</span>' +
          '<span class="set-item-del" data-bi="' + i + '" title="Delete">&#x2715;</span>' +
        '</div>'
      ).join('');
    }
    renderBtnList();

    // v2.6.5: inline edit. Click label/command span → turns into <input>.
    // Enter commits · Escape cancels · blur commits. Rendering is fully
    // replaced on commit/cancel so stray listeners die with the old DOM.
    function startBtnEdit(span) {
      const row = span.closest('.set-item');
      if (!row) return;
      const bi = parseInt(row.dataset.bi);
      const key = span.dataset.field;
      const original = localButtons[bi][key];

      const input = document.createElement('input');
      input.type = 'text';
      input.value = original;
      input.className = 'set-item-input';

      let done = false;
      const commit = () => {
        if (done) return; done = true;
        const v = input.value.trim();
        if (v && v !== original) {
          localButtons[bi][key] = v;
          vscode.postMessage({ type: 'save-setting', key: 'customButtons', value: localButtons });
          showToast('Reload to apply button changes');
        }
        renderBtnList();
      };
      const cancel = () => {
        if (done) return; done = true;
        renderBtnList();
      };

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      });
      input.addEventListener('blur', commit);

      span.replaceWith(input);
      input.focus();
      input.select();
    }

    btnListEl.addEventListener('click', (e) => {
      const move = e.target.closest('.set-item-move');
      if (move && !move.classList.contains('disabled')) {
        const i = parseInt(move.dataset.bi);
        const j = move.dataset.dir === 'up' ? i - 1 : i + 1;
        if (j < 0 || j >= localButtons.length) return;
        const tmp = localButtons[i];
        localButtons[i] = localButtons[j];
        localButtons[j] = tmp;
        renderBtnList();
        vscode.postMessage({ type: 'save-setting', key: 'customButtons', value: localButtons });
        showToast('Reload to apply button changes');
        return;
      }
      const del = e.target.closest('.set-item-del');
      if (del) {
        localButtons.splice(parseInt(del.dataset.bi), 1);
        renderBtnList();
        vscode.postMessage({ type: 'save-setting', key: 'customButtons', value: localButtons });
        showToast('Reload to apply button changes');
        return;
      }
      const field = e.target.closest('.set-item-field');
      if (field) startBtnEdit(field);
    });

    document.getElementById('set-btn-add').addEventListener('click', () => {
      const label = document.getElementById('set-btn-label').value.trim();
      const cmd = document.getElementById('set-btn-cmd').value.trim();
      if (!label || !cmd) return;
      localButtons.push({ label, command: cmd });
      document.getElementById('set-btn-label').value = '';
      document.getElementById('set-btn-cmd').value = '';
      renderBtnList();
      vscode.postMessage({ type: 'save-setting', key: 'customButtons', value: localButtons });
      showToast('Reload to apply button changes');
    });

    // Custom Slash Commands management
    const CUSTOM_SLASH = ${JSON.stringify(customSlashCommands || [])};
    // Built-in extras + PKM + OMC slashes resolved server-side from
    // src/lib/slashRegistry.js. Locale-resolved into flat { cmd, desc } pairs
    // and gated by claudeCodeLauncher.slashRegistry.{includeBuiltinExtras,
    // includePkm, includeOmc}. Not user-editable from settings UI; user-owned
    // slashes still go through CUSTOM_SLASH.
    const EXTRA_SLASH = ${JSON.stringify(extraSlashes || [])};
    // Custom + extra slash commands feed the live slash menu (slashCommands
    // array below). The settings-UI CRUD for these moved to the global
    // settings panel (settingsPanel.js).

    document.getElementById('settings-export').addEventListener('click', () => {
      vscode.postMessage({ type: 'export-settings' });
    });
    document.getElementById('settings-import').addEventListener('click', () => {
      vscode.postMessage({ type: 'import-settings' });
    });

    setParticles.addEventListener('click', () => {
      setParticlesEnabled(!particlesEnabled);
      vscode.postMessage({ type: 'save-setting', key: 'particlesEnabled', value: particlesEnabled });
    });

    // v3.36.0: GPU renderer toggle. Applied here at once; the saved setting
    // then reaches the other tabs through 'renderer-setting'.
    document.getElementById('set-webgl').addEventListener('click', () => {
      applyRendererSetting(rendererSetting === 'webgl' ? 'dom' : 'webgl');
      vscode.postMessage({ type: 'save-setting', key: 'terminalRenderer', value: rendererSetting });
    });

    // Tab memo
    const memoEl = document.getElementById('toolbar-memo');
    let currentMemo = \`${memo ? memo.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$') : ''}\`;

    function updateMemoDisplay() {
      memoEl.textContent = currentMemo ? '| ' + currentMemo : T.addMemo;
      memoEl.style.opacity = currentMemo ? '1' : '0.5';
    }
    updateMemoDisplay();

    document.getElementById('toolbar-title').addEventListener('click', () => {
      vscode.postMessage({ type: 'rename-tab' });
    });

    memoEl.addEventListener('click', () => {
      vscode.postMessage({ type: 'request-edit-memo' });
    });

    // Theme picker
    // v2.6.0: each theme now carries an explicit 'selection' color. The
    // previous code fed the 'border' color to xterm.js selectionBackground,
    // which worked for dark themes but collapsed to near-invisible on the
    // light default (#ddd on #fff).
    const themePicker = document.getElementById('theme-picker');
    // Agent input-tone themes. Each carries a dark + light INPUT-AREA palette
    // (the terminal itself is never recolored). 'claude' reproduces the original
    // coral accent exactly, so nothing changes for Claude tabs; each other
    // agent gets a distinct tone.
    const themes = {
      claude: {
        dark:  { accent: '#D97757', accentStrong: '#E8956A', accentDeep: '#C96442', panelBg: '#2a2220', inputBg: '#1e1a18', glow: 'rgba(217,119,87,0.3)', glowStrong: 'rgba(217,119,87,0.5)', muted: '#8a7060' },
        light: { accent: '#C96442', accentStrong: '#D97757', accentDeep: '#b5512f', panelBg: '#faf5f0', inputBg: '#ffffff', glow: 'rgba(201,100,66,0.2)', glowStrong: 'rgba(201,100,66,0.35)', muted: '#b8a090' }
      },
      kiro: {
        dark:  { accent: '#9d7bff', accentStrong: '#b79bff', accentDeep: '#7c5cff', panelBg: '#211a2e', inputBg: '#181425', glow: 'rgba(157,123,255,0.3)', glowStrong: 'rgba(157,123,255,0.5)', muted: '#8a7fa8' },
        light: { accent: '#7c5cff', accentStrong: '#9d7bff', accentDeep: '#6344e0', panelBg: '#f5f0fa', inputBg: '#ffffff', glow: 'rgba(124,92,255,0.2)', glowStrong: 'rgba(124,92,255,0.35)', muted: '#9a90b8' }
      },
      antigravity: {
        dark:  { accent: '#34c2e0', accentStrong: '#5bd2ec', accentDeep: '#1fa0be', panelBg: '#15222b', inputBg: '#0e1820', glow: 'rgba(52,194,224,0.3)', glowStrong: 'rgba(52,194,224,0.5)', muted: '#6a8794' },
        light: { accent: '#1496b6', accentStrong: '#34c2e0', accentDeep: '#0c7491', panelBg: '#ecf7fb', inputBg: '#ffffff', glow: 'rgba(20,150,182,0.2)', glowStrong: 'rgba(20,150,182,0.35)', muted: '#5a8594' }
      },
      codex: {
        // Slate — the only achromatic tone (OpenAI's black-based identity), so
        // a codex tab is identifiable at a glance against the three chromatic
        // agents (claude coral / kiro purple / antigravity azure).
        dark:  { accent: '#64748b', accentStrong: '#94a3b8', accentDeep: '#475569', panelBg: '#20262e', inputBg: '#161b21', glow: 'rgba(100,116,139,0.3)', glowStrong: 'rgba(100,116,139,0.5)', muted: '#7d8896' },
        light: { accent: '#475569', accentStrong: '#64748b', accentDeep: '#334155', panelBg: '#f1f5f9', inputBg: '#ffffff', glow: 'rgba(71,85,105,0.2)', glowStrong: 'rgba(71,85,105,0.35)', muted: '#94a3b8' }
      },
      grok: {
        // Black / near-black tone to match Grok's identity (very dark input + white typed text)
        dark:  { accent: '#e5e5e5', accentStrong: '#f4f4f5', accentDeep: '#a1a1aa', panelBg: '#0a0a0a', inputBg: '#171717', inputFg: '#f4f4f5', glow: 'rgba(229,229,229,0.18)', glowStrong: 'rgba(229,229,229,0.32)', muted: '#a1a1aa' },
        light: { accent: '#18181b', accentStrong: '#27272a', accentDeep: '#3f3f46', panelBg: '#f4f4f5', inputBg: '#ffffff', inputFg: '#18181b', glow: 'rgba(24,24,27,0.12)', glowStrong: 'rgba(24,24,27,0.22)', muted: '#71717a' }
      },
      gjc: {
        // Gajae Code — intense red as the base, with yellow used only as the hot accent.
        dark:  { accent: '#ff261f', accentStrong: '#ffd22e', accentDeep: '#b80000', panelBg: '#2d0505', inputBg: '#180303', glow: 'rgba(255,38,31,0.34)', glowStrong: 'rgba(255,210,46,0.42)', muted: '#ff8a64' },
        light: { accent: '#d90000', accentStrong: '#ffb800', accentDeep: '#a40000', panelBg: '#fff1e6', inputBg: '#fffaf6', glow: 'rgba(217,0,0,0.22)', glowStrong: 'rgba(255,184,0,0.34)', muted: '#bd5a45' }
      },
      chief: {
        // Chief (Storytell.ai) — warm gold/amber brand, matching the chief tab icon (#F5C842).
        dark:  { accent: '#F5C842', accentStrong: '#FFDB6B', accentDeep: '#C99A1E', panelBg: '#2a2410', inputBg: '#1c1808', glow: 'rgba(245,200,66,0.32)', glowStrong: 'rgba(245,200,66,0.5)', muted: '#b3a05f' },
        light: { accent: '#B8860B', accentStrong: '#E0A92A', accentDeep: '#946c08', panelBg: '#fdf8e6', inputBg: '#fffdf5', glow: 'rgba(184,134,11,0.2)', glowStrong: 'rgba(184,134,11,0.35)', muted: '#9c8a52' }
      }
    };
    const termWrapper = document.getElementById('terminal-wrapper');

    let themePickerOpenTime = 0;
    function showThemePicker() {
      const visible = themePicker.style.display === 'block';
      themePicker.style.display = visible ? 'none' : 'block';
      if (!visible) themePickerOpenTime = Date.now();
    }

    // Theme drives the INPUT-AREA tone via CSS variables only — it no longer
    // recolors the terminal (term.options.theme), the window frame, or the body
    // background, so the terminal looks identical across themes. Only the bottom
    // input panel (accent, panel bg, textarea bg, caret/glow, send button)
    // changes tone.
    function applyTheme(themeName) {
      // 'auto' resolves to this panel's agent tone.
      const resolvedName = themeName === 'auto' ? (IS_KIRO ? 'kiro' : IS_ANTIGRAVITY ? 'antigravity' : IS_CODEX ? 'codex' : IS_GROK ? 'grok' : IS_GJC ? 'gjc' : IS_CHIEF ? 'chief' : 'claude') : themeName;
      const def = themes[resolvedName];
      if (!def) return;
      const t = IS_DARK ? def.dark : def.light;
      const r = document.documentElement.style;
      r.setProperty('--accent', t.accent);
      r.setProperty('--accent-strong', t.accentStrong);
      r.setProperty('--accent-deep', t.accentDeep);
      r.setProperty('--accent-panel-bg', t.panelBg);
      r.setProperty('--accent-input-bg', t.inputBg);
      if (t.inputFg) r.setProperty('--accent-input-fg', t.inputFg);
      else r.removeProperty('--accent-input-fg');
      r.setProperty('--accent-glow', t.glow);
      r.setProperty('--accent-glow-strong', t.glowStrong);
      r.setProperty('--accent-muted', t.muted);
      currentThemeName = themeName;
    }
    // Apply the resolved initial theme synchronously (claude → no-op vs the CSS
    // fallbacks; kiro → purple immediately, no coral flash).
    applyTheme(initialPanelTheme);
    // Extra safety for Grok: ensure black input theme is applied even on first paint.
    if (IS_GROK) {
      applyTheme('grok');
    }

    themePicker.addEventListener('click', (e) => {
      const item = e.target.closest('.theme-item');
      if (!item) return;
      const themeName = item.dataset.theme;
      applyTheme(themeName);
      themePicker.style.display = 'none';
      showToast(T.themeApplied + item.textContent.trim());
      term.focus();
    });

    document.addEventListener('click', (e) => {
      if (!themePicker.contains(e.target) && Date.now() - themePickerOpenTime > 200) {
        themePicker.style.display = 'none';
      }
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      setFontSize(currentFontSize + FONT_STEP);
      term.focus();
    });
    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      setFontSize(currentFontSize - FONT_STEP);
      term.focus();
    });

    // Search bar
    const searchBar = document.getElementById('search-bar');
    const searchInput = document.getElementById('search-input');
    const searchCount = document.getElementById('search-count');
    let searchVisible = false;

    function toggleSearch(show) {
      searchVisible = show;
      searchBar.style.display = show ? 'flex' : 'none';
      if (show) {
        searchInput.focus();
        searchInput.select();
      } else {
        searchCount.textContent = '';
        searchInput.value = '';
        searchAddon.clearDecorations();
        term.focus();
      }
    }

    searchInput.addEventListener('input', () => {
      const query = searchInput.value;
      if (query) {
        searchAddon.findPrevious(query);
      } else {
        searchAddon.clearDecorations();
        searchCount.textContent = '';
      }
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        if (searchInput.value) searchAddon.findPrevious(searchInput.value);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (searchInput.value) searchAddon.findNext(searchInput.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        toggleSearch(false);
      }
    });
    document.getElementById('search-next').addEventListener('click', () => {
      if (searchInput.value) searchAddon.findNext(searchInput.value);
    });
    document.getElementById('search-prev').addEventListener('click', () => {
      if (searchInput.value) searchAddon.findPrevious(searchInput.value);
    });
    document.getElementById('search-close').addEventListener('click', () => {
      toggleSearch(false);
    });

    // Toast notification.
    // v2.5.6: opts.image — prepend a small thumbnail (for image paste preview).
    //         opts.action = { label, onClick } — append ONE clickable "[label]" link.
    // v2.5.7: opts.actions = [{ label, onClick }, ...] — append multiple links.
    //         The toast root has pointer-events:none in CSS so it doesn't block
    //         terminal clicks; we re-enable pointer-events on the links only.
    let toastTimer = null;
    function showToast(message, opts) {
      const toast = document.getElementById('paste-toast');
      toast.innerHTML = '';
      if (opts && opts.image) {
        const thumb = document.createElement('img');
        thumb.src = opts.image;
        thumb.style.cssText = 'max-width:96px;max-height:64px;margin-right:8px;vertical-align:middle;border-radius:4px;border:1px solid rgba(255,255,255,0.2);';
        toast.appendChild(thumb);
      }
      toast.appendChild(document.createTextNode(message));
      const actionList = (opts && opts.actions) || (opts && opts.action ? [opts.action] : []);
      for (const a of actionList) {
        if (typeof a.onClick !== 'function') continue;
        const link = document.createElement('span');
        link.textContent = ' [' + (a.label || 'action') + ']';
        link.style.cssText = 'color:' + (a.color || '#4aa3ff') + ';cursor:pointer;text-decoration:underline;margin-left:6px;pointer-events:auto;';
        link.addEventListener('click', (e) => {
          e.stopPropagation();
          a.onClick();
          toast.style.opacity = '0';
          setTimeout(() => { toast.style.display = 'none'; }, 300);
          if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
        });
        toast.appendChild(link);
      }
      toast.style.display = 'block';
      toast.style.opacity = '1';
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => { toast.style.display = 'none'; }, 300);
      }, 4000);
    }

    // v2.5.7: send N DELs to undo a just-injected attachment path in the PTY.
    // Ink/readline TUIs treat 0x7f (DEL) as backspace. Works only if the user
    // hasn't typed further characters after the injection; if they did, those
    // trailing chars get erased first — a reasonable trade for simplicity.
    function sendBackspaces(count) {
      if (count <= 0) return;
      vscode.postMessage({ type: 'input', data: '\\x7f'.repeat(count) });
    }

    // Notification sound
    function playNotifySound() {
      if (!soundEnabled) return;
      try {
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(660, ctx.currentTime + 0.1);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.3);
        osc.onended = () => ctx.close();
      } catch (_) {}
    }

    // Messages from extension
    window.addEventListener('message', event => {
      const msg = event.data;
      if (msg.type === 'output') {
        checkMouseMode(msg.data);
        const cleaned = stripMouseMode(msg.data);
        if (IS_GROK) {
          // Grok is a full-screen TUI with 2J/synchronized redraw bursts; with
          // scrollback 0 this keeps the live frame pinned.
          term.write(cleaned, scrollTerminalToBottom);
        } else {
          const wasAtBottom = terminalWasAtBottom();
          term.write(cleaned, () => {
            if (shouldPinTerminal(wasAtBottom)) scrollTerminalToBottom();
            // Output alone can change whether the follow is paused, and growing
            // the buffer does not necessarily fire a viewport scroll event.
            checkScroll();
          });
        }
      }
      if (msg.type === 'state') {
        // Hide restart bar when active
        if (msg.state === 'running' || msg.state === 'waiting') {
          document.getElementById('restart-bar').style.display = 'none';
        }
        updateState(msg.state);
      }
      if (msg.type === 'notify') {
        playNotifySound();
      }
      // v3.35.0: claudeCodeLauncher.particlesEnabled changed (Settings UI,
      // settings.json, an import) — follow it without reopening the tab.
      if (msg.type === 'particles-setting') {
        if ((msg.enabled === true) !== particlesEnabled) setParticlesEnabled(msg.enabled === true);
      }
      // v3.36.0: claudeCodeLauncher.terminalRenderer changed.
      if (msg.type === 'renderer-setting') {
        applyRendererSetting(msg.renderer === 'dom' ? 'dom' : 'webgl');
      }
      if (msg.type === 'title-updated') {
        document.getElementById('toolbar-title').textContent = msg.title;
      }
      if (msg.type === 'memo-updated') {
        currentMemo = msg.memo;
        updateMemoDisplay();
      }
      if (msg.type === 'paste-file-ready') {
        if (msg.error) {
          showToast('\\u274C \\uD30C\\uC77C \\uC800\\uC7A5 \\uC2E4\\uD328');
        } else {
          // Inject "@<path> " into the PTY input. Trailing space lets user
          // type a prompt right after without worrying about path boundary.
          const injection = '@' + msg.cliPath + ' ';
          vscode.postMessage({ type: 'input', data: injection });
          const kb = Math.round(msg.size / 1024 * 10) / 10;
          const fsPath = msg.fullPath || msg.cliPath;
          const injectedLen = injection.length;
          showToast(
            '\\uD83D\\uDCCE ' + msg.fileName + ' (' + kb + 'KB) \\uCCA8\\uBD80\\uB428',
            {
              actions: [
                {
                  label: '\\uC5F4\\uAE30',
                  onClick: () => vscode.postMessage({ type: 'open-paste-file', path: fsPath })
                },
                {
                  label: '\\uCDE8\\uC18C',
                  color: '#ff7b7b',
                  onClick: () => {
                    sendBackspaces(injectedLen);
                    vscode.postMessage({ type: 'cancel-paste-file', path: fsPath });
                  }
                }
              ]
            }
          );
        }
      }
      if (msg.type === 'image-paste-result') {
        if (msg.success) {
          const opts = { image: lastImageDataUrl };
          if (msg.deferred && msg.fullPath) {
            // kiro: the path was NOT injected yet (kiro ignores the client-side
            // backspaces claude uses to undo, so cancel-by-backspace can't work).
            // Inject on confirm; discard the temp file on cancel.
            opts.actions = [
              {
                label: '\\uBD99\\uC5EC\\uB123\\uAE30',
                onClick: () => vscode.postMessage({ type: 'inject-paste-file', path: msg.injectPath || msg.fullPath })
              },
              {
                label: '\\uCDE8\\uC18C',
                color: '#ff7b7b',
                onClick: () => vscode.postMessage({ type: 'cancel-paste-file', path: msg.fullPath })
              }
            ];
          } else if (msg.fullPath) {
            // Image handler PTY-writes "<forward-slash path> " so backspace
            // count = path.length + 1 (space). char count is the same either
            // way because backslash/forward-slash is 1-char-per-sep.
            const injectedLen = msg.fullPath.length + 1;
            opts.actions = [
              {
                label: '\\uC5F4\\uAE30',
                onClick: () => vscode.postMessage({ type: 'open-paste-file', path: msg.fullPath })
              },
              {
                label: '\\uCDE8\\uC18C',
                color: '#ff7b7b',
                onClick: () => {
                  sendBackspaces(injectedLen);
                  vscode.postMessage({ type: 'cancel-paste-file', path: msg.fullPath });
                }
              }
            ];
          }
          showToast(T.imageDone + msg.filename, opts);
          lastImageDataUrl = null;
        } else if (msg.reason && msg.reason !== 'clipboard-no-image') {
          showToast(T.imageFailToast + msg.reason);
          lastImageDataUrl = null;
        }
      }
      if (msg.type === 'context-usage') {
        updateContextIndicator(msg);
      }
      // Auto-expand / restore the bottom terminal pane around an interactive
      // prompt (ext detects it idle-gated). Handlers live in setupSplitter,
      // exposed on window; guard in case the splitter isn't set up yet.
      if (msg.type === 'prompt-terminal-expand') {
        if (window.__promptTerminalExpand) window.__promptTerminalExpand();
      }
      if (msg.type === 'prompt-terminal-restore') {
        if (window.__promptTerminalRestore) window.__promptTerminalRestore();
      }
      if (msg.type === 'process-exited') {
        const isError = msg.exitCode && msg.exitCode !== 0;
        restartMsg.textContent = isError
          ? T.processErrorExit.replace('{0}', msg.exitCode)
          : T.processNormalExit;
        restartBtn.textContent = msg.canResume ? '\\u25B6 ' + T.resumeRestart : '\\u25B6 ' + T.newStart;
        restartBar.style.display = 'flex';
      }
      // Phase 3 split layout: jsonl watcher in createPanel pushes rendered
      // markdown blocks here. Preserve scroll position unless near bottom
      // (auto-scroll); pulse the ● dot; release typing class only when an
      // assistant turn arrives so user-only flushes keep the indicator alive.
      if (msg.type === 'reader-update') {
        const blocksEl = document.getElementById('reader-blocks');
        const metaEl = document.getElementById('reader-meta');
        const areaEl = document.getElementById('reader-area');
        const dotEl = document.getElementById('reader-live-dot');
        if (!blocksEl || !areaEl) return;
        const wasNearBottom = (areaEl.scrollTop + areaEl.clientHeight) >= (areaEl.scrollHeight - 80);
        if (typeof msg.meta === 'string' && metaEl) metaEl.textContent = msg.meta;
        if (typeof msg.blocksHtml === 'string') blocksEl.innerHTML = msg.blocksHtml;
        if (wasNearBottom) areaEl.scrollTop = areaEl.scrollHeight;
        if (dotEl) {
          if (msg.lastRole === 'assistant') dotEl.classList.remove('typing');
          dotEl.classList.add('flash');
          setTimeout(() => dotEl.classList.remove('flash'), 500);
        }
      }
    });

    // Restart bar
    const restartBar = document.getElementById('restart-bar');
    const restartMsg = document.getElementById('restart-msg');
    const restartBtn = document.getElementById('restart-btn');

    restartBtn.addEventListener('click', () => {
      restartBar.style.display = 'none';
      vscode.postMessage({ type: 'restart-session' });
      showToast(T.restartingToast);
    });

    // Response timer
    const timerEl = document.getElementById('toolbar-timer');
    let timerInterval = null;
    let timerStart = 0;

    function startTimer() {
      stopTimer();
      timerStart = Date.now();
      timerEl.style.display = 'inline';
      timerEl.textContent = '0:00';
      timerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - timerStart) / 1000);
        const m = Math.floor(elapsed / 60);
        const s = elapsed % 60;
        timerEl.textContent = m + ':' + String(s).padStart(2, '0');
      }, 1000);
    }

    function stopTimer() {
      if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
      timerEl.style.display = 'none';
    }

    const termWrapperEl = document.getElementById('terminal-wrapper');
    function updateState(state) {
      const states = {
        running:           { color: '#e8a317', text: T.stRunning },
        waiting:           { color: '#888',    text: T.stWaiting },
        'needs-attention': { color: '#4caf50', text: T.stAttention },
        done:              { color: '#4caf50', text: T.stDone },
        error:             { color: '#f44336', text: T.stError }
      };
      const s = states[state];
      if (s) {
        dot.style.background = s.color;
        statusText.textContent = s.text;
        statusText.style.color = s.color;
      }
      // Ambient glow
      termWrapperEl.className = '';
      termWrapperEl.classList.add('glow-' + state);
      if (state === 'running') {
        startTimer();
      } else {
        stopTimer();
      }
      // Track state for queue auto-start
      lastKnownState = state;
      // autoEffortMax is now injected as a CLI flag (--effort max) at spawn
      // time (createPanel.js / restartPty.js), so the session starts at max
      // with no visible /effort message. Old slash-injection on first idle
      // removed to avoid the on-screen command.
      // Queue: auto-send next item when idle
      if (state === 'waiting' || state === 'needs-attention') {
        if (queueRunning && queueCurrentIndex >= 0) {
          queueCurrentIndex++;
          if (queueCurrentIndex < taskQueue.length) {
            queueStatus.textContent = T.queueRunning + (queueCurrentIndex + 1) + '/' + taskQueue.length;
            renderQueue();
            setTimeout(() => sendQueueItem(queueCurrentIndex), 500);
          } else {
            sendQueueItem(queueCurrentIndex); // triggers completion
          }
        } else if (!queueRunning && taskQueue.length > 0) {
          // Auto-start queue when idle and items are pending
          setTimeout(() => startQueue(), 500);
        }
      }
    }

    // ── Clipboard paste (v2.5.5: text priority) ──
    // Capture phase: intercept BEFORE xterm.js processes the paste event.
    //
    // Excel etc. put BOTH tab-separated text AND a rendered PNG on the
    // clipboard. Before v2.5.5 we iterated items[] and caught image first,
    // so table selections became PNG uploads. Now: if text exists, treat as
    // text (optionally converting TSV→Markdown). Image path only kicks in
    // when there is no text (pure screenshot paste).
    let lastWebviewPasteTime = 0;
    document.addEventListener('paste', (e) => {
      const rawText = e.clipboardData?.getData('text') || '';

      if (rawText) {
        const tableOn = SETTINGS.pasteTableAsMarkdown !== false;
        const conv = tableOn ? tryConvertTsvToMarkdown(rawText) : null;
        const text = conv ? conv.markdown : rawText;
        const converted = !!conv;

        const thresholdRaw = SETTINGS.pasteToFileThreshold;
        const threshold = (thresholdRaw === undefined || thresholdRaw === null) ? 2000 : thresholdRaw;

        // Over threshold → paste-to-file (sidesteps PTY write truncation).
        if (threshold > 0 && text.length > threshold) {
          e.preventDefault();
          e.stopPropagation();
          lastWebviewPasteTime = Date.now();
          const kb = Math.round(text.length / 1024 * 10) / 10;
          showToast('\\uD83D\\uDCCE ' + kb + 'KB \\u2192 \\uD30C\\uC77C \\uC800\\uC7A5 \\uC911...');
          vscode.postMessage({ type: 'paste-large-text', text: text });
          return;
        }

        // Converted TSV → inject the Markdown form via term.paste so xterm
        // handles bracketed-paste wrapping if the app requests it.
        if (converted) {
          e.preventDefault();
          e.stopPropagation();
          lastWebviewPasteTime = Date.now();
          term.paste(text);
          showToast('\\uD83D\\uDCCA TSV \\u2192 Markdown: ' + conv.rows + '\\uD589 \\u00D7 ' + conv.cols + '\\uC5F4');
          return;
        }

        // Plain small text: let xterm handle it normally (default browser paste).
        return;
      }

      // No text on clipboard → fall through to image handling (screenshots).
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault();
          e.stopPropagation();
          lastWebviewPasteTime = Date.now();
          const blob = item.getAsFile();
          if (!blob) return;
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = reader.result;
            const base64 = dataUrl.split(',')[1];
            if (base64) {
              // v2.5.6: preview the pasted image as a thumbnail in the toast
              // so the user can spot a wrong clipboard immediately.
              lastImageDataUrl = dataUrl;
              showToast(T.imagePasting, { image: dataUrl });
              vscode.postMessage({ type: 'paste-image', data: base64 });
            }
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
    }, true); // <-- capture phase

    // v2.5.6: retained between paste-dispatch and the image-paste-result echo
    // so the "done" toast can reuse the same thumbnail without re-encoding.
    let lastImageDataUrl = null;

    // v2.6.2: Ctrl+C copy at document level (capture phase).
    // xterm's attachCustomKeyEventHandler only fires when xterm's internal
    // textarea has focus. Drag-to-select in fullscreen/alternate-screen can
    // leave focus on the viewport div instead, so the xterm handler misses
    // the Ctrl+C. Document capture catches it everywhere.
    //
    // IMPORTANT: xterm.js uses a hidden <textarea class="xterm-helper-textarea">
    // to capture keyboard input, so a naive "skip INPUT/TEXTAREA" guard would
    // silently skip xterm's own textarea and let ^C leak through to the PTY
    // (Claude CLI then starts its "press Ctrl+C again to exit" countdown even
    // after a successful clipboard copy). Instead we check whether the target
    // is inside our xterm container (#terminal). If yes → it's xterm's helper
    // textarea, proceed with copy. If no and target is a real user-facing
    // input → bail so native Ctrl+C (browser-level copy) still works in the
    // search/editor/settings inputs.
    //
    // We also stopImmediatePropagation to make sure no bubble-phase listener
    // (including xterm's own internal hooks) fires ^C forwarding.
    //
    // v3.20.8: which selection wins is resolved by resolveCopyText(), keyed on
    // where the ^C came from. A ^C in the Reader now prefers the live DOM
    // selection over xterm's (which survives clicks outside #terminal), and a
    // whitespace-only terminal selection no longer counts as a selection —
    // both used to hand the clipboard stale or blank text.
    const termContainer = document.getElementById('terminal');
    // v3.31.0: reader table cell selection (lib/tableSelect), set up with the
    // reader links further down.
    let readerTableSelect = null;
    function copyReaderTable() {
      if (readerTableSelect.copy()) { showToast(T.copied); return; }
      copyTextToClipboard(readerTableSelect.getText()).then((ok) => {
        showToast(ok ? T.copied : T.readerCopyFailed);
      });
    }
    document.addEventListener('keydown', (e) => {
      // v3.31.1: by keyCode as well (lib/shortcutKey) — Korean input mode
      // reports 'ㅊ' and Caps Lock 'C', and a key this handler skips goes to
      // VS Code's own copy, which re-focuses the terminal / message box first
      // and so copies nothing from the reader.
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !shortcutKeyIs(e, 'c')) return;
      const inTerm = termContainer && e.target && termContainer.contains(e.target);
      if (!inTerm) {
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA') return; // real user input
      }
      // Selected reader table cells copy as cells (tab-separated text + an
      // HTML table), so they paste into Excel cell by cell.
      if (!inTerm && readerTableSelect && readerTableSelect.hasSelection()) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        copyReaderTable();
        return;
      }
      let domSelection = '';
      try {
        domSelection = (window.getSelection && window.getSelection().toString()) || '';
      } catch (_) {}
      const sel = resolveCopyText({
        termSelection: getCleanSelection(),
        cachedTermSelection: lastSelectionCache,
        domSelection: domSelection,
        fromTerminal: !!inTerm,
      });
      if (!sel) return; // no selection → let ^C pass through to xterm → PTY
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      lastSelectionCache = '';
      copyTextToClipboard(sel).then((ok) => {
        showToast(ok ? T.copied : T.readerCopyFailed);
      });
    }, true);

    // Fallback: on Ctrl+V, ask extension to check system clipboard via PowerShell
    // Handles cases where webview paste event doesn't include image data
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true;
      const mod = event.ctrlKey || event.metaKey;

      // Ctrl+?: toggle shortcut overlay
      if (mod && (event.key === '?' || (event.shiftKey && event.key === '/'))) {
        event.preventDefault();
        toggleShortcutOverlay();
        return false;
      }

      // Ctrl+Up/Down: input history
      if (mod && event.key === 'ArrowUp' && inputHistory.length > 0) {
        event.preventDefault();
        if (historyIndex === -1) {
          currentLine = lineBuffer;
          historyIndex = inputHistory.length - 1;
        } else if (historyIndex > 0) {
          historyIndex--;
        }
        // Clear current line and insert history item
        const clearLen = lineBuffer.length;
        let clear = '';
        for (let i = 0; i < clearLen; i++) clear += '\\x7f';
        vscode.postMessage({ type: 'input', data: clear });
        const text = inputHistory[historyIndex];
        vscode.postMessage({ type: 'input', data: text });
        lineBuffer = text;
        return false;
      }
      if (mod && event.key === 'ArrowDown') {
        event.preventDefault();
        if (historyIndex === -1) return false;
        let text;
        if (historyIndex < inputHistory.length - 1) {
          historyIndex++;
          text = inputHistory[historyIndex];
        } else {
          historyIndex = -1;
          text = currentLine;
        }
        const clearLen = lineBuffer.length;
        let clear = '';
        for (let i = 0; i < clearLen; i++) clear += '\\x7f';
        vscode.postMessage({ type: 'input', data: clear });
        vscode.postMessage({ type: 'input', data: text });
        lineBuffer = text;
        return false;
      }

      // Ctrl+Shift+Enter: multiline editor
      if (mod && event.shiftKey && event.key === 'Enter') {
        event.preventDefault();
        toggleEditor();
        return false;
      }

      // Ctrl+C: document-level capture does the copy, but keep a belt-and-
      // suspenders guard here: if a selection exists, tell xterm NOT to
      // process the event (return false). This blocks xterm from sending
      // ^C to the PTY if the document capture somehow missed it (e.g. the
      // capture phase didn't stop propagation early enough on some hosts).
      // When no selection exists, return true so xterm sends ^C normally —
      // that's the Claude CLI "Ctrl+C twice to exit" prep behavior the user
      // actually wants.
      if (mod && !event.shiftKey && shortcutKeyIs(event, 'c')) {
        // Same emptiness rules as the document capture (v3.20.8): a
        // whitespace-only drag is NOT a selection, so ^C keeps reaching the PTY.
        const guardSel = resolveCopyText({
          termSelection: getCleanSelection(),
          cachedTermSelection: lastSelectionCache,
          domSelection: '',
          fromTerminal: true,
        });
        if (guardSel) {
          return false;
        }
        return true;
      }

      // Ctrl+F: toggle search bar
      if (mod && !event.shiftKey && shortcutKeyIs(event, 'f')) {
        event.preventDefault();
        toggleSearch(!searchVisible);
        return false;
      }

      // Ctrl+V: clipboard image fallback
      if (mod && !event.shiftKey && shortcutKeyIs(event, 'v')) {
        setTimeout(() => {
          if (Date.now() - lastWebviewPasteTime > 300) {
            vscode.postMessage({ type: 'check-clipboard-image' });
          }
        }, 150);
        return true;
      }

      // Ctrl+= / Ctrl+-: font zoom
      if (mod && (event.key === '=' || event.key === '+')) {
        event.preventDefault();
        setFontSize(currentFontSize + FONT_STEP);
        return false;
      }
      if (mod && event.key === '-') {
        event.preventDefault();
        setFontSize(currentFontSize - FONT_STEP);
        return false;
      }
      // Ctrl+0: reset font size
      if (mod && event.key === '0') {
        event.preventDefault();
        setFontSize(${fontSize});
        return false;
      }

      return true;
    });

    // ── Context menu ──
    const ctxMenu = document.getElementById('context-menu');

    function showContextMenu(x, y) {
      ctxMenu.style.display = 'block';
      // Keep menu within viewport
      const rect = ctxMenu.getBoundingClientRect();
      const maxX = window.innerWidth - rect.width - 8;
      const maxY = window.innerHeight - rect.height - 8;
      ctxMenu.style.left = Math.min(x, maxX) + 'px';
      ctxMenu.style.top = Math.min(y, maxY) + 'px';
    }

    function hideContextMenu() {
      ctxMenu.style.display = 'none';
    }

    // v2.5.7: capture phase so contextmenu fires even when xterm.js mouse
    // reporting intercepts and stopPropagation's the event in bubble phase.
    document.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      // v3.30.2: remember which area was right-clicked and snapshot the DOM
      // selection before the menu click collapses it (see readSelection).
      const readerEl = document.getElementById('reader-area');
      ctxOrigin = termContainer && e.target && termContainer.contains(e.target) ? 'terminal'
        : readerEl && e.target && readerEl.contains(e.target) ? 'reader'
        : 'other';
      ctxDomSelection = '';
      try {
        ctxDomSelection = (window.getSelection && window.getSelection().toString()) || '';
      } catch (_) {}
      ctxTermSelection = getCleanSelection();
      showContextMenu(e.clientX, e.clientY);
    }, true);

    document.addEventListener('click', (e) => {
      if (!ctxMenu.contains(e.target)) hideContextMenu();
    });
    // Also close on a press outside the menu: a link drag in the reader
    // swallows the click that ends it (lib/linkDragSelect), so the click
    // listener above never sees it.
    document.addEventListener('mousedown', (e) => {
      if (ctxMenu.style.display === 'block' && !ctxMenu.contains(e.target)) hideContextMenu();
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && ctxMenu.style.display === 'block') {
        hideContextMenu();
      }
    });

    ctxMenu.addEventListener('click', (e) => {
      const item = e.target.closest('.ctx-item');
      if (!item) return;
      hideContextMenu();
      const action = item.dataset.action;

      switch (action) {
        case 'copy': {
          // Table cells: with the HTML table too, for Excel (copyReaderTable).
          if (ctxOrigin === 'reader' && readerTableSelect && readerTableSelect.hasSelection()) {
            copyReaderTable();
            break;
          }
          const sel = readSelection();
          if (sel) {
            lastSelectionCache = '';
            copyTextToClipboard(sel).then((ok) => {
              showToast(ok ? T.copied : T.readerCopyFailed);
            });
          }
          break;
        }
        case 'open-file':
          openSelectedAsFile();
          break;
        case 'open-folder':
          openSelectedAsFolder();
          break;
        case 'open-link':
          openSelectedAsLink();
          break;
        case 'paste':
          navigator.clipboard.readText().then(text => {
            if (text) vscode.postMessage({ type: 'input', data: text });
          }).catch(() => {});
          break;
        case 'paste-image':
          vscode.postMessage({ type: 'check-clipboard-image' });
          showToast(T.clipboardChecking);
          break;
        case 'search':
          toggleSearch(!searchVisible);
          break;
        case 'clear':
          vscode.postMessage({ type: 'toolbar', action: 'clear' });
          break;
        case 'zoom-in':
          setFontSize(currentFontSize + FONT_STEP);
          break;
        case 'zoom-out':
          setFontSize(currentFontSize - FONT_STEP);
          break;
        case 'zoom-reset':
          setFontSize(${fontSize});
          break;
        case 'reader':
          vscode.postMessage({ type: 'open-reader' });
          break;
        case 'edit-memo':
          memoEl.click();
          break;
        case 'toggle-particles':
          // This tab only; the setting (and so the other tabs) stays as is.
          setParticlesEnabled(!particlesEnabled);
          showToast(particlesEnabled ? T.particlesOnToast : T.particlesOffToast);
          break;
        case 'change-theme':
          showThemePicker();
          break;
        case 'toggle-sound':
          soundEnabled = !soundEnabled;
          updateSoundUI();
          showToast(soundEnabled ? T.soundOnToast : T.soundOffToast);
          break;
        case 'settings':
          toggleSettings();
          break;
        case 'close-resume':
          vscode.postMessage({ type: 'close-resume' });
          break;
      }
      term.focus();
    });

    // Input panel (bottom fixed)
    const inputPanel = document.getElementById('input-panel');
    const editorTextarea = document.getElementById('editor-textarea');
    let inputPanelVisible = SETTINGS.inputStartOpen !== false;
    inputPanel.style.display = inputPanelVisible ? 'block' : 'none';
    inputPanel.style.display = 'block';

    function toggleEditor() {
      inputPanelVisible = !inputPanelVisible;
      inputPanel.style.display = inputPanelVisible ? 'block' : 'none';
      if (inputPanelVisible) {
        editorTextarea.focus();
      } else {
        term.focus();
      }
      const wasBottom = terminalWasAtBottom();
      fitAddon.fit();
      if (shouldPinTerminal(wasBottom)) scrollTerminalToBottom();
      vscode.postMessage({ type: 'resize', cols: term.cols, rows: term.rows });
    }

    function sendEditorContent() {
      const text = editorTextarea.value;
      if (!text.trim()) return;
      flashSend();
      // Let the extension build a submit payload per agent. Claude/Codex are
      // more reliable when launcher textarea submits are delivered as
      // bracketed paste + Enter instead of raw text + CR.
      term.focus();
      vscode.postMessage({ type: 'submit-input', text });
      markReaderTyping();
      // Add to input history
      if (text.trim().length > 0) {
        if (inputHistory.length === 0 || inputHistory[inputHistory.length - 1] !== text.trim()) {
          inputHistory.push(text.trim());
          if (inputHistory.length > 100) inputHistory.shift();
        }
        historyIndex = -1;
        editorHistoryIdx = -1;
        editorHistoryDraft = '';
      }
      editorTextarea.value = '';
      autoResizeTextarea();
      editorTextarea.focus();
    }

    document.getElementById('editor-send').addEventListener('click', sendEditorContent);

    document.querySelectorAll('.custom-cmd-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const cmd = btn.getAttribute('data-cmd');
        if (cmd) {
          vscode.postMessage({ type: 'input', data: cmd + String.fromCharCode(13) });
          markReaderTyping();
        }
        term.focus();
      });
    });

    // Task queue
    const taskQueue = [];
    let queueRunning = false;
    let queueCurrentIndex = -1;
    const queueList = document.getElementById('queue-list');
    const queueStatus = document.getElementById('queue-status');
    const queueRunBtn = document.getElementById('queue-run');
    const queueAddBtn = document.getElementById('queue-add');

    function renderQueue() {
      if (taskQueue.length === 0) {
        queueList.style.display = 'none';
        queueRunBtn.style.display = 'none';
        queueStatus.style.display = 'none';
        return;
      }
      queueList.style.display = 'block';
      queueRunBtn.style.display = 'inline-block';
      queueList.innerHTML = taskQueue.map((item, i) => {
        const active = queueRunning && i === queueCurrentIndex ? ' active' : '';
        const done = queueRunning && i < queueCurrentIndex ? ' style="opacity:0.4"' : '';
        return '<div class="queue-item' + active + '"' + done + '>' +
          '<span class="qi-num">#' + (i + 1) + '</span>' +
          '<span class="qi-text">' + item.replace(/</g, '&lt;') + '</span>' +
          (queueRunning ? '' : '<span class="qi-del" data-qi="' + i + '">&#x2715;</span>') +
          '</div>';
      }).join('');
    }

    let lastKnownState = 'waiting';
    let autoEffortMaxSent = false;

    queueAddBtn.addEventListener('click', () => {
      const text = editorTextarea.value.trim();
      if (!text) return;
      taskQueue.push(text);
      editorTextarea.value = '';
      autoResizeTextarea();
      renderQueue();
      editorTextarea.focus();
      // Auto-start if idle
      if (!queueRunning && (lastKnownState === 'waiting' || lastKnownState === 'needs-attention')) {
        startQueue();
      }
    });

    queueList.addEventListener('click', (e) => {
      const del = e.target.closest('.qi-del');
      if (del && !queueRunning) {
        taskQueue.splice(parseInt(del.dataset.qi), 1);
        renderQueue();
      }
    });

    function startQueue() {
      if (queueRunning || taskQueue.length === 0) return;
      queueRunning = true;
      queueCurrentIndex = 0;
      queueStatus.textContent = T.queueRunning + '1/' + taskQueue.length;
      queueStatus.style.display = 'block';
      renderQueue();
      sendQueueItem(0);
    }

    function sendQueueItem(index) {
      if (index >= taskQueue.length) {
        // Queue finished
        queueRunning = false;
        queueCurrentIndex = -1;
        taskQueue.length = 0;
        renderQueue();
        return;
      }
      const text = taskQueue[index];
      const lines = text.split('\\n');
      for (let i = 0; i < lines.length; i++) {
        if (i > 0) vscode.postMessage({ type: 'input', data: '\\n' });
        vscode.postMessage({ type: 'input', data: lines[i] });
      }
      vscode.postMessage({ type: 'input', data: '\\r' });
      markReaderTyping();
    }

    // Slash command menu
    const slashMenu = document.getElementById('slash-menu');
    const claudeSlashCommands = [
      { cmd: '/compact', desc: T.slashCompact },
      { cmd: '/clear', desc: T.slashClear },
      { cmd: '/context', desc: T.slashContext },
      { cmd: '/plan', desc: T.slashPlan },
      { cmd: '/rewind', desc: T.slashRewind },
      { cmd: '/model', desc: T.slashModel },
      { cmd: '/cost', desc: T.slashCost },
      { cmd: '/help', desc: T.slashHelp },
      { cmd: '/memory', desc: T.slashMemory },
      { cmd: '/config', desc: T.slashConfig },
      { cmd: '/review', desc: T.slashReview },
      { cmd: '/doctor', desc: T.slashDoctor },
      { cmd: '/init', desc: T.slashInit },
      { cmd: '/login', desc: T.slashLogin },
      { cmd: '/logout', desc: T.slashLogout },
      { cmd: '/terminal-setup', desc: T.slashTerminalSetup },
    ];
    const chiefSlashCommands = [
      { cmd: '/wash', desc: T.slashChiefWash },
      { cmd: '/reply', desc: T.slashChiefReply },
      { cmd: '/doc', desc: T.slashChiefDoc },
      { cmd: '/tone', desc: T.slashChiefTone },
      { cmd: '/shorten', desc: T.slashChiefShorten },
      { cmd: '/profile', desc: T.slashChiefProfile },
      { cmd: '/new', desc: T.slashChiefNew },
      { cmd: '/intel', desc: T.slashChiefIntel },
      { cmd: '/provider', desc: T.slashChiefProvider },
      { cmd: '/web', desc: T.slashChiefWeb },
      { cmd: '/upload', desc: T.slashChiefUpload },
      { cmd: '/help', desc: T.slashHelp },
    ];
    const slashCommands = [
      ...(IS_CHIEF ? chiefSlashCommands : claudeSlashCommands),
      ...CUSTOM_SLASH,
      ...(IS_CHIEF ? [] : EXTRA_SLASH),
    ];
    let slashActiveIndex = 0;
    let slashFiltered = [];

    function showSlashMenu(query) {
      slashFiltered = slashCommands.filter(c =>
        c.cmd.toLowerCase().includes(query.toLowerCase()) ||
        c.desc.toLowerCase().includes(query.toLowerCase())
      );
      if (slashFiltered.length === 0) {
        slashMenu.style.display = 'none';
        return;
      }
      slashActiveIndex = 0;
      renderSlashMenu();
      slashMenu.style.display = 'block';
    }

    function renderSlashMenu() {
      slashMenu.innerHTML = slashFiltered.map((c, i) =>
        '<div class="slash-item' + (i === slashActiveIndex ? ' active' : '') + '" data-index="' + i + '">' +
        '<span class="slash-cmd">' + escapeHtml(c.cmd) + '</span>' +
        '<span class="slash-desc">' + escapeHtml(c.desc) + '</span>' +
        '</div>'
      ).join('');
      // Keep active item visible
      const activeEl = slashMenu.querySelector('.slash-item.active');
      if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
    }

    function selectSlashCommand(index) {
      const cmd = slashFiltered[index];
      if (!cmd) return;
      // Replace the /query with the full command
      const text = editorTextarea.value;
      const lastSlash = text.lastIndexOf('/');
      editorTextarea.value = text.substring(0, lastSlash) + cmd.cmd;
      slashMenu.style.display = 'none';
      editorTextarea.focus();
    }

    slashMenu.addEventListener('click', (e) => {
      const item = e.target.closest('.slash-item');
      if (item) selectSlashCommand(parseInt(item.dataset.index));
    });

    let inputResizeFrame = null;
    function refitTerminalAfterInputResize(wasAtBottom) {
      if (inputResizeFrame) cancelAnimationFrame(inputResizeFrame);
      inputResizeFrame = requestAnimationFrame(() => {
        inputResizeFrame = null;
        try {
          fitAddon.fit();
          if (shouldPinTerminal(wasAtBottom)) scrollTerminalToBottom();
          vscode.postMessage({ type: 'resize', cols: term.cols, rows: term.rows });
        } catch (_) {}
      });
    }

    function autoResizeTextarea() {
      const wasAtBottom = terminalWasAtBottom();
      editorTextarea.style.height = 'auto';
      const maxHeight = Math.max(120, Math.min(Math.round(window.innerHeight * 0.4), 320));
      const h = Math.max(36, Math.min(editorTextarea.scrollHeight, maxHeight));
      editorTextarea.style.height = h + 'px';
      editorTextarea.style.overflowY = editorTextarea.scrollHeight > maxHeight ? 'auto' : 'hidden';
      refitTerminalAfterInputResize(wasAtBottom);
    }
    window.addEventListener('resize', autoResizeTextarea);

    // Typing effects
    const typingRipple = document.getElementById('typing-ripple');
    let typingTimer = null;
    let keystrokeCount = 0;

    function spawnRipple() {
      const dot = document.createElement('div');
      dot.className = 'ripple-dot';
      const rect = editorTextarea.getBoundingClientRect();
      const parentRect = typingRipple.getBoundingClientRect();
      dot.style.left = (Math.random() * rect.width) + 'px';
      dot.style.top = (Math.random() * rect.height) + 'px';
      typingRipple.appendChild(dot);
      setTimeout(() => dot.remove(), 600);
    }

    function updateTypingGlow() {
      if (editorTextarea.value.length === 0) {
        editorTextarea.classList.remove('typing', 'typing-intense');
        keystrokeCount = 0;
        return;
      }
      keystrokeCount++;
      if (keystrokeCount > 10) {
        editorTextarea.classList.add('typing-intense');
        editorTextarea.classList.remove('typing');
      } else {
        editorTextarea.classList.add('typing');
        editorTextarea.classList.remove('typing-intense');
      }
      if (typingTimer) clearTimeout(typingTimer);
      typingTimer = setTimeout(() => {
        editorTextarea.classList.remove('typing', 'typing-intense');
        keystrokeCount = 0;
      }, 1500);
    }

    function flashSend() {
      editorTextarea.classList.remove('typing', 'typing-intense');
      editorTextarea.classList.add('send-flash');
      setTimeout(() => editorTextarea.classList.remove('send-flash'), 400);
      keystrokeCount = 0;
    }

    editorTextarea.addEventListener('input', () => {
      autoResizeTextarea();
      updateTypingGlow();
      if (editorTextarea.value.length > 0 && Math.random() < 0.4) spawnRipple();
      const text = editorTextarea.value;
      const lastLine = text.split('\\n').pop();
      // Match /command at start of line or after whitespace
      const slashMatch = lastLine.match(/(?:^|\\s)\\/(\\S*)$/);
      if (slashMatch) {
        showSlashMenu('/' + slashMatch[1]);
      } else {
        slashMenu.style.display = 'none';
      }
    });

    editorTextarea.addEventListener('keydown', (e) => {
      // Slash menu navigation
      if (slashMenu.style.display === 'block') {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          slashActiveIndex = Math.min(slashActiveIndex + 1, slashFiltered.length - 1);
          renderSlashMenu();
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          slashActiveIndex = Math.max(slashActiveIndex - 1, 0);
          renderSlashMenu();
          return;
        }
        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          selectSlashCommand(slashActiveIndex);
          return;
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          selectSlashCommand(slashActiveIndex);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          slashMenu.style.display = 'none';
          return;
        }
      }

      // Ctrl+ArrowUp/Down: editor input history
      if (e.key === 'ArrowUp' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
        if (inputHistory.length === 0) return;
        e.preventDefault();
        if (editorHistoryIdx === -1) editorHistoryDraft = editorTextarea.value;
        if (editorHistoryIdx < inputHistory.length - 1) {
          editorHistoryIdx++;
          editorTextarea.value = inputHistory[inputHistory.length - 1 - editorHistoryIdx];
          autoResizeTextarea();
        }
        return;
      }
      if (e.key === 'ArrowDown' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
        if (editorHistoryIdx < 0) return;
        e.preventDefault();
        editorHistoryIdx--;
        if (editorHistoryIdx < 0) {
          editorTextarea.value = editorHistoryDraft || '';
        } else {
          editorTextarea.value = inputHistory[inputHistory.length - 1 - editorHistoryIdx];
        }
        autoResizeTextarea();
        return;
      }

      // Enter: send, Shift+Enter: newline
      // e.isComposing: IME 조합 중(한글 등) Enter는 무시
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.isComposing) {
        e.preventDefault();
        sendEditorContent();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        toggleEditor();
      }
    });

    // Shortcut overlay
    const scOverlay = document.getElementById('shortcut-overlay');
    function toggleShortcutOverlay() {
      const visible = scOverlay.style.display === 'flex';
      scOverlay.style.display = visible ? 'none' : 'flex';
      if (visible) term.focus();
    }
    scOverlay.addEventListener('click', (e) => {
      if (e.target === scOverlay) toggleShortcutOverlay();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && scOverlay.style.display === 'flex') {
        toggleShortcutOverlay();
      }
    });

    // Scroll to bottom FAB
    const scrollFab = document.getElementById('scroll-fab');
    let isAtBottom = true;

    // xterm viewport scroll detection
    // v2.5.7: suppress in alternate screen — TUI manages own scrolling
    const checkScroll = () => {
      if (isAlternateScreen) { scrollFab.style.display = 'none'; return; }
      // Same probe the follow policy uses. A pixel threshold can disagree with
      // it by a row — and in that gap the follow is paused while the only
      // affordance that resumes it stays hidden.
      const atBottom = terminalWasAtBottom();
      if (atBottom !== isAtBottom) {
        isAtBottom = atBottom;
        scrollFab.style.display = isAtBottom ? 'none' : 'flex';
      }
    };

    // v2.5.6 (B4): replaced 1s polling with direct scroll listener on xterm's
    // viewport element. The viewport is created by xterm after open(), so we
    // attach once it appears (short retry). No work while the tab is idle.
    (function attachViewportScroll() {
      const viewport = document.querySelector('.xterm-viewport');
      if (!viewport) { setTimeout(attachViewportScroll, 200); return; }
      viewport.addEventListener('scroll', checkScroll, { passive: true });
      checkScroll();
    })();

    scrollFab.addEventListener('click', () => {
      term.scrollToBottom();
      scrollFab.style.display = 'none';
      isAtBottom = true;
      term.focus();
    });

    // Resize (debounced + size-change guard to prevent flicker)
    let resizeTimer = null;
    let lastCols = 0;
    let lastRows = 0;
    let lastObsWidth = 0;
    let lastObsHeight = 0;
    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      // Only process if size actually changed by more than 5px
      if (Math.abs(rect.width - lastObsWidth) < 5 && Math.abs(rect.height - lastObsHeight) < 5) return;
      lastObsWidth = rect.width;
      lastObsHeight = rect.height;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const wasAtBottom = terminalWasAtBottom();
        fitAddon.fit();
        if (shouldPinTerminal(wasAtBottom)) scrollTerminalToBottom();
        if (term.cols !== lastCols || term.rows !== lastRows) {
          lastCols = term.cols;
          lastRows = term.rows;
          vscode.postMessage({ type: 'resize', cols: term.cols, rows: term.rows });
        }
      }, 200);
    });
    resizeObserver.observe(document.getElementById('terminal'));

    // Particle system. v3.35.0: off by default. On an idle tab it cost about a
    // fifth of a CPU core (measured 24% vs 2% on one panel), mostly a blurred
    // shadow per particle redrawn 60 times a second. When on it now draws at
    // most 30 frames a second, without shadowBlur, and only while this panel
    // has focus and is visible.
    const pCanvas = document.getElementById('particle-canvas');
    const pCtx = pCanvas.getContext('2d');
    let particles = [];
    let particleState = 'waiting';
    let particlesEnabled = SETTINGS.particlesEnabled === true;
    const PARTICLE_COUNT = 30;
    const PARTICLE_FRAME_MS = 1000 / 30;
    const PARTICLE_BASE_FRAME_MS = 1000 / 60; // speeds below are per 60 fps frame
    let particleRaf = 0;
    let particleLastFrame = 0; // time of the last draw
    let particleNextDue = 0;   // when the next draw is due (0 = draw now)
    // Kept by the focus / blur events themselves: right after switching back
    // from another app, document.hasFocus() can lag the focus event.
    let particleWindowFocused = document.hasFocus();
    pCanvas.style.display = particlesEnabled ? 'block' : 'none';

    function resizeCanvas() {
      pCanvas.width = pCanvas.parentElement.clientWidth;
      pCanvas.height = pCanvas.parentElement.clientHeight;
    }
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    function createParticle() {
      return {
        x: Math.random() * pCanvas.width,
        y: Math.random() * pCanvas.height,
        vx: (Math.random() - 0.5) * 0.3,
        vy: (Math.random() - 0.5) * 0.3 - 0.1,
        size: Math.random() * 2 + 0.5,
        alpha: Math.random() * 0.3 + 0.1,
        pulse: Math.random() * Math.PI * 2
      };
    }

    for (let i = 0; i < PARTICLE_COUNT; i++) particles.push(createParticle());

    // step = how many 60 fps frames this draw stands for, so particles keep
    // their speed at 30 fps (and after a skipped frame).
    function drawParticles(step) {
      pCtx.clearRect(0, 0, pCanvas.width, pCanvas.height);
      const isRunning = particleState === 'running';
      const speed = (isRunning ? 3 : 1) * step;
      const rgb = (isRunning ? [232, 163, 23] : (particleState === 'needs-attention' ? [76, 175, 80] : [${isDark ? '160, 160, 180' : '100, 100, 120'}])).join(',');

      for (const p of particles) {
        p.pulse += 0.02 * step;
        p.x += p.vx * speed;
        p.y += p.vy * speed;
        const alpha = Math.max(0, p.alpha + Math.sin(p.pulse) * 0.1);

        // Wrap around
        if (p.x < 0) p.x = pCanvas.width;
        if (p.x > pCanvas.width) p.x = 0;
        if (p.y < 0) p.y = pCanvas.height;
        if (p.y > pCanvas.height) p.y = 0;

        // A larger, fainter disc stands in for the old shadowBlur glow.
        pCtx.fillStyle = 'rgba(' + rgb + ',' + (alpha * 0.25) + ')';
        pCtx.beginPath();
        pCtx.arc(p.x, p.y, isRunning ? p.size * 3 : p.size * 2, 0, Math.PI * 2);
        pCtx.fill();
        pCtx.fillStyle = 'rgba(' + rgb + ',' + alpha + ')';
        pCtx.beginPath();
        pCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        pCtx.fill();
      }
    }

    function particlesShouldRun() {
      return particlesEnabled && particleWindowFocused && document.visibilityState === 'visible';
    }

    function animateParticles(now) {
      particleRaf = 0;
      if (!particlesShouldRun()) return;
      particleRaf = requestAnimationFrame(animateParticles);
      // Draws are due every PARTICLE_FRAME_MS on a running schedule (2 ms of
      // slack for frame jitter), so any refresh rate averages 30 a second.
      if (particleNextDue && now < particleNextDue - 2) return;
      const step = particleLastFrame ? Math.min((now - particleLastFrame) / PARTICLE_BASE_FRAME_MS, 4) : 1;
      particleNextDue = (particleNextDue && now - particleNextDue < PARTICLE_FRAME_MS)
        ? particleNextDue + PARTICLE_FRAME_MS
        : now + PARTICLE_FRAME_MS; // first draw, or fell behind: restart the schedule
      particleLastFrame = now;
      drawParticles(step);
    }

    // One loop at most: every start goes through here.
    function startParticles() {
      if (particleRaf || !particlesShouldRun()) return;
      particleLastFrame = 0;
      particleNextDue = 0;
      particleRaf = requestAnimationFrame(animateParticles);
    }

    function stopParticles() {
      if (particleRaf) { cancelAnimationFrame(particleRaf); particleRaf = 0; }
    }

    function setParticlesEnabled(on) {
      particlesEnabled = on;
      pCanvas.style.display = on ? 'block' : 'none';
      setParticles.classList.toggle('on', on);
      document.getElementById('ctx-particles').innerHTML = (on ? T.ctxParticlesOff : T.ctxParticlesOn) + '<span class="shortcut">&#x2728;</span>';
      if (on) {
        startParticles();
      } else {
        stopParticles();
        pCtx.clearRect(0, 0, pCanvas.width, pCanvas.height);
      }
    }

    // Focus leaves the panel (editor, another tab, another app) or the tab is
    // hidden: stop drawing. It picks up again when the panel is back.
    window.addEventListener('focus', () => { particleWindowFocused = true; startParticles(); });
    window.addEventListener('blur', () => { particleWindowFocused = false; stopParticles(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') startParticles();
      else stopParticles();
    });
    startParticles();

    // Sync particle state with terminal state
    const origUpdateState = updateState;
    updateState = function(state) {
      origUpdateState(state);
      particleState = state;
    };

    // Phase 4 reader: route <a> clicks inside the reader back to the
    // extension. The webview blocks file:// navigation entirely, and http(s)
    // anchors would otherwise rely on host default behavior. Centralizing
    // here keeps reader-side clicks using the same handlers as xterm
    // (open-link for URLs; open-path for absolute paths, ~paths, and
    // file:// — ext side stats and dispatches to file vs folder).
    (function setupReaderLinks() {
      const reader = document.getElementById('reader-area');
      if (!reader) return;
      const readerFileExtRe = /\\.(?:md|mdx|txt|json|jsonc|yaml|yml|toml|xml|csv|tsv|log|env|lock|ini|cfg|conf|js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|kts|scala|swift|php|c|cc|cpp|cxx|h|hpp|m|mm|css|scss|sass|less|html?|vue|svelte|sh|bash|zsh|fish|ps1|bat|cmd|sql|graphql|gql|proto|png|jpe?g|gif|webp|svg|ico|bmp|heic|avif|pdf|docx?|xlsx?|pptx?|rtf|odt|ods|zip|tar|gz|tgz|bz2|7z|rar|dmg|iso|mp3|mp4|mov|avi|wav|flac|m4a|webm)(?::\\d+)?$/i;
      function isReaderPathHref(href) {
        if (!href) return false;
        let h = String(href).trim();
        if (!h || /^https?:\\/\\//i.test(h) || /^mailto:/i.test(h) || /^javascript:/i.test(h) || h[0] === '#') return false;
        if (/^file:\\/\\//i.test(h) || h.startsWith('/') || h.startsWith('~') || /^[A-Za-z]:[\\\\/]/.test(h)) return true;
        try { h = decodeURIComponent(h); } catch (_) {}
        const withoutAnchor = h.replace(/[?#].*$/, '');
        if (/^(?:\\.{1,2}[\\\\/])/.test(withoutAnchor) && readerFileExtRe.test(withoutAnchor)) return true;
        return readerFileExtRe.test(withoutAnchor);
      }
      // v3.28.2: links don't drag (CSS). Without the drag, a press that moves
      // and is released on the same link fires click, so treat a press that
      // moved at least the browser's 4px drag threshold as not a click — the same press
      // that used to start a drag still opens nothing. Keyboard / assistive
      // clicks (detail 0, clientX/Y 0) skip the check: downX/Y are stale then.
      let downX = 0, downY = 0;
      reader.addEventListener('mousedown', (e) => { downX = e.clientX; downY = e.clientY; }, true);
      reader.addEventListener('click', (e) => {
        const a = e.target.closest('a');
        if (!a) return;
        const href = a.getAttribute('href');
        if (!href) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.detail !== 0 && (Math.abs(e.clientX - downX) >= 4 || Math.abs(e.clientY - downY) >= 4)) return;
        if (/^https?:\\/\\//i.test(href)) {
          vscode.postMessage({ type: 'open-link', url: href });
          return;
        }
        // v3.4.6: any auto-link anchor (made by linkifyHtml) is by definition
        // a path candidate — bare README.md, src/foo.ts, etc. The router
        // resolves non-absolute paths against entry.cwd before stat, so a
        // relative href without a leading slash still reaches handleOpenFile.
        const isAutoLink = a.classList && a.classList.contains('auto-link');
        if (isAutoLink
            || isReaderPathHref(href)) {
          vscode.postMessage({ type: 'open-path', path: href });
          return;
        }
        // mailto:, anchors, relative refs — let the webview default decide
        // (most are no-ops here, which matches the previous behavior).
      });
    })();

    // v3.30.2: a drag that starts on a reader link selects text, so an
    // auto-linked path can be selected for Open File / Open Folder (Chrome
    // never starts a selection from a link). See lib/linkDragSelect.
    // v3.31.0: a drag from one table cell into another selects a block of
    // cells, like a spreadsheet (lib/tableSelect). Installed first: its
    // document mousemove listener must run before the link drag's.
    ${tableSelectClientSource()}
    ${linkDragSelectClientSource()}
    (function setupReaderLinkDragSelect() {
      const reader = document.getElementById('reader-area');
      if (!reader) return;
      // A press on the context menu (Copy, Open File…) keeps the cells.
      readerTableSelect = installTableSelect(reader, { keep: (t) => !!(ctxMenu && ctxMenu.contains(t)) });
      installLinkDragSelect(reader);
    })();

    // Phase 3 splitter: drag handle between reader and terminal. Saves the
    // ratio on mouseup (one write per drag, not per pixel). Calls fitAddon
    // during drag so xterm reflows visibly while the user resizes; the final
    // resize message lands on mouseup.
    //
    // v3.4.1 minRows guard: clamp the reader's max share so the terminal pane
    // always has at least \`terminalMinRows\` xterm rows. Without this guard,
    // a saved 0.85 ratio (or aggressive splitter drag) can shrink the terminal
    // below the Claude Code TUI status line — at which point ctx info stops
    // arriving at the launcher's PTY parser.
    (function setupSplitter() {
      const split = document.getElementById('content-split');
      const reader = document.getElementById('reader-area');
      const splitter = document.getElementById('splitter');
      const terminalEl = document.getElementById('terminal');
      if (!split || !reader || !splitter) return;

      const TERMINAL_MIN_ROWS = ${JSON.stringify(Number(settings.terminalMinRows) || 8)};

      let dragging = false;
      let lastRatio = ${initialSplitRatio};
      let pendingFit = null;

      // Measure xterm cell height from the live terminal element. Avoids
      // poking into xterm._core internals (whose shape changes between
      // versions). Falls back to 17px if measurement fails (term not laid
      // out yet, or we're called before the first fit).
      const getCharHeight = () => {
        try {
          if (terminalEl && term && term.rows && term.rows > 0) {
            const h = terminalEl.clientHeight;
            if (h > 0) {
              const cell = h / term.rows;
              if (cell >= 8 && cell <= 60) return cell;
            }
          }
        } catch (_) {}
        return 17;
      };

      // Flat cap at 0.95 (terminal >= ~5%) to allow very narrow terminal pane.
      // Especially useful for Grok (full-screen TUI + reader). The CSS
      // min-height on #terminal + scrollback keep it usable.
      const computeMaxRatio = () => {
        const splitH = split.getBoundingClientRect().height;
        if (!splitH || splitH <= 0) return null;
        return 0.95;
      };

      // Re-applies a ratio under the current minRows guard and refits xterm.
      // Used both at startup (to correct a saved 0.85 that violates the guard)
      // and after window resize.
      const enforceMinRows = () => {
        const max = computeMaxRatio();
        if (max == null) return;
        const current = parseFloat(reader.style.flexBasis) || (lastRatio * 100);
        const currentRatio = current / 100;
        if (currentRatio > max) {
          reader.style.flexBasis = (max * 100) + '%';
          lastRatio = max;
          refitTerminal();
          try { vscode.postMessage({ type: 'resize', cols: term.cols, rows: term.rows }); } catch (_) {}
          // Persist the corrected ratio so future tabs / sessions also start
          // inside the guard.
          try { vscode.postMessage({ type: 'save-split-ratio', ratio: max }); } catch (_) {}
        }
      };

      const fitTerm = () => {
        // Probed here, not inside the frame: by the time the rAF runs, the
        // layout change that prompted the refit has already moved the viewport.
        const wasAtBottom = terminalWasAtBottom();
        if (pendingFit) cancelAnimationFrame(pendingFit);
        pendingFit = requestAnimationFrame(() => {
          pendingFit = null;
          try { fitAddon.fit(); } catch (_) {}
          if (shouldPinTerminal(wasAtBottom)) scrollTerminalToBottom();
          try { vscode.postMessage({ type: 'resize', cols: term.cols, rows: term.rows }); } catch (_) {}
        });
      };

      // Auto-expand the bottom terminal when an interactive prompt is detected
      // so the user can see/answer a /model-style menu without dragging. Only
      // in split (reader) view; never SHRINKS the terminal; does NOT persist
      // (save-split-ratio) since it's temporary; restores the user's ratio when
      // the prompt clears — unless they dragged the splitter meanwhile.
      let promptExpand = null; // { from, to } while expanded, else null
      function expandTerminalForPrompt() {
        if (!splitOn || promptExpand != null) return;
        const curBasis = parseFloat(reader.style.flexBasis);
        const curRatio = Number.isFinite(curBasis) ? curBasis / 100 : lastRatio;
        const target = Math.min(curRatio, 0.40); // reader <= 40% → terminal >= 60%
        if (target >= curRatio - 0.005) return;   // terminal already large enough
        promptExpand = { from: curRatio, to: target };
        reader.style.flexBasis = (target * 100) + '%';
        fitTerm();
      }
      function restoreTerminalAfterPrompt() {
        if (promptExpand == null) return;
        const from = promptExpand.from, to = promptExpand.to;
        promptExpand = null;
        const curRatio = (parseFloat(reader.style.flexBasis) || (to * 100)) / 100;
        if (Math.abs(curRatio - to) > 0.01) return; // user dragged → respect it
        reader.style.flexBasis = (from * 100) + '%';
        fitTerm();
      }
      window.__promptTerminalExpand = expandTerminalForPrompt;
      window.__promptTerminalRestore = restoreTerminalAfterPrompt;

      splitter.addEventListener('mousedown', (e) => {
        dragging = true;
        splitter.classList.add('dragging');
        document.body.style.cursor = 'ns-resize';
        document.body.style.userSelect = 'none';
        e.preventDefault();
      });

      document.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        const rect = split.getBoundingClientRect();
        if (rect.height <= 0) return;
        const raw = (e.clientY - rect.top) / rect.height;
        const dynamicMax = computeMaxRatio();
        const upperBound = (dynamicMax != null) ? dynamicMax : 0.95;
        const ratio = Math.max(0.15, Math.min(upperBound, raw));
        reader.style.flexBasis = (ratio * 100) + '%';
        lastRatio = ratio;
        fitTerm();
      });

      document.addEventListener('mouseup', () => {
        if (!dragging) return;
        dragging = false;
        splitter.classList.remove('dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        fitTerm();
        vscode.postMessage({ type: 'save-split-ratio', ratio: lastRatio });
      });

      // Window resize: when the panel changes height, the previously valid
      // ratio may now violate minRows. Re-enforce.
      window.addEventListener('resize', enforceMinRows);

      // Startup: defer until xterm has laid out (term.rows reflects real cell
      // height), then correct the saved ratio if it violates the guard.
      // Two-phase wait — one frame for layout, then a microtask for measurement.
      requestAnimationFrame(() => {
        requestAnimationFrame(enforceMinRows);
      });
    })();

    term.focus();

    // Signal extension that webview is ready to receive PTY output
    vscode.postMessage({ type: 'webview-ready' });

    // v3.6.3: webview-side memory probe. Reports the webview's V8 heap +
    // xterm scrollback line count + reader DOM size every 60s so the
    // diagnostics OutputChannel can correlate per-tab leaks that the
    // extension-host process.memoryUsage() can't see (each webview is its
    // own V8 context). Probe body is cheap: one performance.memory read +
    // two DOM queries. messageRouter drops the message when the toggle is
    // off, so the only always-on cost is the setInterval + one postMessage
    // per minute — well below the freeze threshold we're investigating.
    function __probeWebviewMemory() {
      try {
        const mem = (typeof performance !== 'undefined' && performance.memory) ? {
          used: performance.memory.usedJSHeapSize,
          total: performance.memory.totalJSHeapSize,
          limit: performance.memory.jsHeapSizeLimit,
        } : null;
        const xtermScrollback = (typeof term !== 'undefined' && term && term.buffer && term.buffer.active) ? term.buffer.active.length : null;
        const readerArea = document.getElementById('reader-area');
        const readerDomCount = readerArea ? readerArea.querySelectorAll('*').length : 0;
        const readerHtmlSize = readerArea ? readerArea.innerHTML.length : 0;
        vscode.postMessage({
          type: 'webview-memory',
          mem: mem,
          xtermScrollback: xtermScrollback,
          readerDomCount: readerDomCount,
          readerHtmlSize: readerHtmlSize,
        });
      } catch (_) { /* probe failures are non-fatal */ }
    }
    __probeWebviewMemory();
    const __webviewMemoryInterval = setInterval(__probeWebviewMemory, 60000);
    window.addEventListener('unload', function () {
      try { clearInterval(__webviewMemoryInterval); } catch (_) { /* ignore */ }
    });
`;
}

module.exports = { getClientScript };
