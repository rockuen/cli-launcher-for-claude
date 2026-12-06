// Panel effects that cost CPU (v3.35.0).
//
// Particles: on an idle panel the effect cost about a fifth of a CPU core
// (24% vs 2%, one panel, measured). It is off by default now; when on it
// draws at most 30 frames a second without shadowBlur, only while the panel
// has focus and is visible, and an open tab follows the setting without
// being reopened.
//
// Running glow: the 2 s box-shadow pulse repainted the whole panel every
// frame while an agent worked (~47% of a core per visible tab in a browser
// mock-up). The glow is steady now.
//
// The animation block of the rendered client script is run against a fake
// canvas, document and requestAnimationFrame, so the loop itself is checked,
// not just its source.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';

// webviewClient / webviewContent are CommonJS and not emitted into .test-out;
// load them from the repo root (same as webviewInput.test.ts).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getClientScript } = require(path.join(process.cwd(), 'src/panel/webviewClient'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getWebviewContent } = require(path.join(process.cwd(), 'src/panel/webviewContent'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getStyles } = require(path.join(process.cwd(), 'src/panel/webviewStyles'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require(path.join(process.cwd(), 'src/i18n/en'));

const FRAME_60 = 1000 / 60;

function renderClient(settings: Record<string, unknown>, agent = 'claude'): string {
  return getClientScript({
    T: {},
    settings: { fontFamily: 'monospace', defaultTheme: 'auto', ...settings },
    fontSize: 14,
    bg: '#000000',
    fg: '#ffffff',
    cursor: '#ffffff',
    border: '#333333',
    outerBg: '#000000',
    statusGray: '#888888',
    isDark: true,
    memo: '',
    customButtons: [],
    customSlashCommands: [],
    splitRatio: 0.85,
    splitLayoutOn: false,
    extraSlashes: [],
    agent,
  });
}

function particleBlock(settings: Record<string, unknown>): string {
  const src = renderClient(settings);
  const start = src.indexOf('// Particle system.');
  const end = src.indexOf('// Sync particle state with terminal state', start);
  assert.notEqual(start, -1, 'particle block start');
  assert.notEqual(end, -1, 'particle block end');
  return src.slice(start, end);
}

type Listener = () => void;

function makeEnv(settings: Record<string, unknown>, focused = true, random = 0.75) {
  let rafSeq = 0;
  const rafQueue = new Map<number, (t: number) => void>();
  const winListeners: Record<string, Listener[]> = {};
  const docListeners: Record<string, Listener[]> = {};
  const draws = { clear: 0, fill: 0 };
  const ctx2d = {
    fillStyle: '',
    clearRect() { draws.clear++; },
    beginPath() {},
    arc() {},
    fill() { draws.fill++; },
    set shadowBlur(_v: number) { throw new Error('shadowBlur must not be used'); },
  };
  const canvas = {
    width: 800,
    height: 600,
    style: { display: '' },
    parentElement: { clientWidth: 800, clientHeight: 600 },
    getContext: () => ctx2d,
  };
  const ctxMenu = { innerHTML: '' };
  const toggleCalls: boolean[] = [];
  const doc = {
    visibilityState: 'visible',
    focused,
    hasFocus() { return this.focused; },
    getElementById(id: string) {
      if (id === 'particle-canvas') return canvas;
      if (id === 'ctx-particles') return ctxMenu;
      throw new Error('unexpected element ' + id);
    },
    addEventListener(type: string, fn: Listener) { (docListeners[type] = docListeners[type] || []).push(fn); },
  };
  const fixedMath = Object.create(Math);
  fixedMath.random = () => random;
  const sandbox: Record<string, unknown> = {
    SETTINGS: settings,
    T: { ctxParticlesOff: 'Particles Off', ctxParticlesOn: 'Particles On' },
    setParticles: { classList: { toggle: (_c: string, on: boolean) => { toggleCalls.push(on); } } },
    document: doc,
    window: { addEventListener(type: string, fn: Listener) { (winListeners[type] = winListeners[type] || []).push(fn); } },
    requestAnimationFrame(fn: (t: number) => void) { const id = ++rafSeq; rafQueue.set(id, fn); return id; },
    cancelAnimationFrame(id: number) { rafQueue.delete(id); },
    Math: fixedMath,
  };
  vm.createContext(sandbox);
  vm.runInContext(particleBlock(settings), sandbox);
  let now = 1000;
  return {
    doc,
    draws,
    canvas,
    ctxMenu,
    toggleCalls,
    pending: () => rafQueue.size,
    // One display frame: run what was queued, as the browser would.
    frame(ms = FRAME_60) {
      now += ms;
      const cbs = [...rafQueue.values()];
      rafQueue.clear();
      for (const cb of cbs) cb(now);
    },
    frames(n: number, ms = FRAME_60) { for (let i = 0; i < n; i++) this.frame(ms); },
    fireWindow(type: string) { for (const fn of winListeners[type] || []) fn(); },
    fireDocument(type: string) { for (const fn of docListeners[type] || []) fn(); },
    run: (code: string) => vm.runInContext(code, sandbox),
    // Run the webview's 'particles-setting' message branch against this env.
    message(data: Record<string, unknown>) {
      const src = renderClient({});
      const start = src.indexOf("if (msg.type === 'particles-setting')");
      const end = src.indexOf("if (msg.type === 'title-updated')", start);
      assert.ok(start !== -1 && end !== -1, 'particles-setting branch');
      vm.runInContext('(function (msg) {' + src.slice(start, end) + '})(' + JSON.stringify(data) + ')', sandbox);
    },
  };
}

test('off by default: no setting means nothing is scheduled or drawn', () => {
  const env = makeEnv({});
  assert.equal(env.pending(), 0);
  assert.equal(env.canvas.style.display, 'none');
  env.frames(30);
  assert.equal(env.draws.clear, 0);
  env.fireWindow('focus');
  assert.equal(env.pending(), 0, 'focus does not start a disabled effect');
});

test('particlesEnabled: false stays off; anything but true is off', () => {
  for (const value of [false, 'true', 1, null]) {
    const env = makeEnv({ particlesEnabled: value });
    assert.equal(env.pending(), 0, String(value));
  }
});

test('on: draws at most 30 frames a second on a 60 Hz display, without shadowBlur', () => {
  const env = makeEnv({ particlesEnabled: true });
  assert.equal(env.pending(), 1);
  assert.equal(env.canvas.style.display, 'block');
  env.frames(60); // one second
  assert.equal(env.draws.clear, 30);
  assert.equal(env.draws.fill, 30 * 30 * 2, '30 particles, halo + dot each');
});

test('other refresh rates and frame jitter still average 30 draws a second', () => {
  for (const hz of [75, 120, 144]) {
    const env = makeEnv({ particlesEnabled: true });
    env.frames(hz, 1000 / hz);
    assert.ok(env.draws.clear >= 29 && env.draws.clear <= 31, hz + ' Hz: ' + env.draws.clear);
  }
  const env = makeEnv({ particlesEnabled: true });
  for (let i = 0; i < 60; i++) env.frame(i % 2 ? 17.1 : 16.2); // a jittery 60 Hz
  assert.ok(env.draws.clear >= 29 && env.draws.clear <= 31, 'jitter: ' + env.draws.clear);
});

test('particles keep their speed at 30 fps', () => {
  // Math.random = 0.75 → vx = 0.075 px per 60 fps frame; one second ≈ 4.5 px.
  const env = makeEnv({ particlesEnabled: true });
  const x0 = env.run('particles[0].x') as number;
  env.frames(60);
  const moved = (env.run('particles[0].x') as number) - x0;
  assert.ok(Math.abs(moved - 4.5) < 0.2, 'moved ' + moved);
});

test('focus leaving the panel stops the loop; coming back resumes it', () => {
  const env = makeEnv({ particlesEnabled: true });
  env.doc.focused = false;
  env.fireWindow('blur');
  assert.equal(env.pending(), 0);
  const before = env.draws.clear;
  env.frames(30);
  assert.equal(env.draws.clear, before, 'no drawing without focus');
  env.doc.focused = true;
  env.fireWindow('focus');
  assert.equal(env.pending(), 1);
});

test('a tab that opens without focus waits for it (restored tabs)', () => {
  const env = makeEnv({ particlesEnabled: true }, false);
  assert.equal(env.pending(), 0);
  env.frames(10);
  assert.equal(env.draws.clear, 0);
  env.doc.focused = true;
  env.fireWindow('focus');
  assert.equal(env.pending(), 1);
});

test('the focus event starts it even before document.hasFocus() catches up', () => {
  const env = makeEnv({ particlesEnabled: true });
  env.fireWindow('blur');
  assert.equal(env.pending(), 0);
  env.doc.focused = false; // lagging behind the event
  env.fireWindow('focus');
  assert.equal(env.pending(), 1);
  env.frames(6);
  assert.ok(env.draws.clear >= 3);
});

test('a hidden tab stops; visible again resumes', () => {
  const env = makeEnv({ particlesEnabled: true });
  env.doc.visibilityState = 'hidden';
  env.fireDocument('visibilitychange');
  assert.equal(env.pending(), 0);
  env.doc.visibilityState = 'visible';
  env.fireDocument('visibilitychange');
  assert.equal(env.pending(), 1);
});

test('starting again while running keeps a single loop', () => {
  const env = makeEnv({ particlesEnabled: true });
  env.fireWindow('focus');
  env.fireWindow('focus');
  env.run('setParticlesEnabled(true)');
  env.fireDocument('visibilitychange');
  assert.equal(env.pending(), 1);
  env.frames(60);
  assert.equal(env.draws.clear, 30);
});

test('turning it off stops, clears the canvas and flips the menu and toggle', () => {
  const env = makeEnv({ particlesEnabled: true });
  env.frames(4);
  const clears = env.draws.clear;
  env.run('setParticlesEnabled(false)');
  assert.equal(env.pending(), 0);
  assert.equal(env.draws.clear, clears + 1, 'last frame wiped');
  assert.equal(env.canvas.style.display, 'none');
  assert.ok(env.ctxMenu.innerHTML.startsWith('Particles On'));
  assert.deepEqual(env.toggleCalls, [false]);
  env.run('setParticlesEnabled(true)');
  assert.equal(env.pending(), 1);
  assert.ok(env.ctxMenu.innerHTML.startsWith('Particles Off'));
});

test('the setting defaults to false in package.json and createPanel', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
  const confs = Array.isArray(pkg.contributes.configuration) ? pkg.contributes.configuration : [pkg.contributes.configuration];
  const prop = confs.map((c: { properties: Record<string, { default: unknown }> }) => c.properties['claudeCodeLauncher.particlesEnabled']).find(Boolean);
  assert.equal(prop.default, false);
  const createPanel = fs.readFileSync(path.join(process.cwd(), 'src/panel/createPanel.js'), 'utf8');
  assert.ok(createPanel.includes("config.get('particlesEnabled', false)"));
});

test('createPanel tells an open tab when the setting changes and drops the listener with the panel (source)', () => {
  const createPanel = fs.readFileSync(path.join(process.cwd(), 'src/panel/createPanel.js'), 'utf8');
  const start = createPanel.indexOf('const particlesConfigSub = vscode.workspace.onDidChangeConfiguration(');
  assert.notEqual(start, -1);
  const blockEnd = createPanel.indexOf('\n  });', start) + 6; // the listener's own closing line (LF or CRLF)
  const block = createPanel.slice(start, blockEnd);
  assert.ok(block.includes("e.affectsConfiguration('claudeCodeLauncher.particlesEnabled')"));
  assert.ok(block.includes("type: 'particles-setting'"));
  // Disposed by its own onDidDispose right after it, i.e. before the agent is
  // spawned: the failed-start path disposes the panel and returns early.
  const own = createPanel.indexOf('panel.onDidDispose(() => { try { particlesConfigSub.dispose(); } catch (_) {} });', blockEnd);
  assert.ok(own > blockEnd && own - blockEnd < 20, 'own onDidDispose follows the listener');
  assert.ok(own < createPanel.indexOf('// Spawn CLI', start), 'registered before the agent starts');
});

test('the tab follows a particles-setting message', () => {
  const env = makeEnv({ particlesEnabled: true });
  env.message({ type: 'particles-setting', enabled: false });
  assert.equal(env.pending(), 0);
  assert.equal(env.run('particlesEnabled'), false);
  assert.equal(env.canvas.style.display, 'none');
  env.message({ type: 'particles-setting', enabled: false }); // same value: no change
  assert.deepEqual(env.toggleCalls, [false]);
  env.message({ type: 'particles-setting', enabled: true });
  assert.equal(env.pending(), 1);
  assert.equal(env.run('particlesEnabled'), true);
  env.message({ type: 'particles-setting', enabled: 'yes' }); // anything but true is off
  assert.equal(env.run('particlesEnabled'), false);
});

test('the settings toggle and the right-click label start from the setting', () => {
  const html = (particlesEnabled: unknown) => getWebviewContent(
    'xterm.css', 'xterm.js', 'fit.js', 'links.js', 'search.js', true, 14, 'Tab', '', [], en,
    { fontFamily: 'monospace', defaultTheme: 'auto', particlesEnabled }, [], 0.85, '', false, [], 'claude',
  ) as string;
  const label = (h: string) => (h.match(/id="ctx-particles">([^<]*)</) || [])[1];
  const toggleOn = (h: string) => /class="settings-toggle on" id="set-particles"/.test(h);
  assert.equal(label(html(undefined)), en.ctxParticlesOn);
  assert.equal(toggleOn(html(undefined)), false);
  assert.equal(label(html(true)), en.ctxParticlesOff);
  assert.equal(toggleOn(html(true)), true);
});

test('the rendered client parses for every agent and setting', () => {
  for (const agent of ['claude', 'codex', 'grok', 'kiro', 'antigravity']) {
    for (const particlesEnabled of [undefined, false, true]) {
      const src = renderClient({ particlesEnabled }, agent);
      assert.doesNotThrow(() => new vm.Script(src), agent + ' ' + String(particlesEnabled));
      assert.ok(!/pCtx\.shadowBlur/.test(src));
    }
  }
});

function renderStyles(isDark: boolean): string {
  return getStyles({
    isDark, outerBg: '#000', bg: '#111', fg: '#eee', cursor: '#fff', border: '#333',
    scrollThumb: '#444', scrollTrack: '#222', toolbarBg: '#222', toolbarBorder: '#333',
    btnBg: '#333', btnHover: '#444', statusGreen: '#4caf50', statusOrange: '#ffaa3b', statusGray: '#888',
  });
}

function cssRule(css: string, selector: string): string {
  const start = css.indexOf(selector + ' {');
  assert.notEqual(start, -1, selector);
  return css.slice(start, css.indexOf('}', start));
}

test('the running glow is steady: no repeating animation on the panel', () => {
  for (const isDark of [true, false]) {
    const css = renderStyles(isDark);
    const running = cssRule(css, '#terminal-wrapper.glow-running');
    assert.ok(running.includes('animation: none'), running);
    assert.ok(/box-shadow:\s*0 0 14px var\(--glow-color\)/.test(running), 'still glows');
    assert.ok(!css.includes('glow-pulse'), 'the pulse keyframes are gone');
    assert.ok(/transition:[^;]*box-shadow 0\.5s/.test(cssRule(css, '#terminal-wrapper')), 'the glow eases in once');
    // No #terminal-wrapper rule may loop an animation.
    const wrapperRules = css.split('#terminal-wrapper').slice(1).map((r) => r.slice(0, r.indexOf('}')));
    for (const r of wrapperRules) assert.ok(!/animation:[^;]*infinite/.test(r), r);
  }
});
