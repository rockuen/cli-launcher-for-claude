// Terminal renderer (v3.36.0).
//
// WebGL by default, DOM on request (claudeCodeLauncher.terminalRenderer), and
// DOM on its own where WebGL would be software-rendered or when the tab's GPU
// context is lost. The renderer block of the rendered webview script is run
// against a fake xterm, WebglAddon, canvas and document.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vm from 'node:vm';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getClientScript } = require(path.join(process.cwd(), 'src/panel/webviewClient'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { getWebviewContent } = require(path.join(process.cwd(), 'src/panel/webviewContent'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const en = require(path.join(process.cwd(), 'src/i18n/en'));

function renderClient(settings: Record<string, unknown>): string {
  return getClientScript({
    T: {},
    settings: { fontFamily: 'monospace', defaultTheme: 'auto', ...settings },
    fontSize: 14, bg: '#000000', fg: '#ffffff', cursor: '#ffffff', border: '#333333', outerBg: '#000000',
    statusGray: '#888888', isDark: true, memo: '', customButtons: [], customSlashCommands: [],
    splitRatio: 0.85, splitLayoutOn: false, extraSlashes: [], agent: 'claude',
  });
}

function rendererBlock(settings: Record<string, unknown>): string {
  const src = renderClient(settings);
  const start = src.indexOf('// Terminal renderer (v3.36.0).');
  const end = src.indexOf('// End terminal renderer.', start);
  assert.ok(start !== -1 && end !== -1, 'renderer block markers');
  return src.slice(start, end);
}

interface EnvOpts {
  gpu?: 'hardware' | 'none' | 'swiftshader';
  addon?: 'ok' | 'missing' | 'throws' | 'loadThrows';
  atBottom?: boolean;
  colsAfterFit?: number; // what fit() sets cols to
}

// Objects made inside the vm context have its own prototypes.
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

function makeEnv(settings: Record<string, unknown>, opts: EnvOpts = {}) {
  const gpu = opts.gpu || 'hardware';
  const posted: Array<Record<string, unknown>> = [];
  const probes: Array<Record<string, unknown>> = [];
  let probesReleased = 0;
  const addons: Array<{ disposed: boolean; lost?: () => void }> = [];
  const loaded: unknown[] = [];
  let scrolledToBottom = 0;
  const term = {
    cols: 100,
    rows: 30,
    buffer: { active: { viewportY: opts.atBottom === false ? 10 : 50, baseY: 50 } },
    loadAddon(a: unknown) {
      if (opts.addon === 'loadThrows') throw new Error('WebGL2 not supported');
      loaded.push(a);
    },
    scrollToBottom() { scrolledToBottom++; },
  };
  let fitCols = opts.colsAfterFit;
  const fitAddon = { fit() { if (fitCols) term.cols = fitCols; } };
  const toggle = { on: false, classList: { toggle(_c: string, on: boolean) { toggle.on = on; } } };
  const status = { textContent: '' };
  const gl = {
    getExtension(name: string) {
      if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 0x9246 };
      if (name === 'WEBGL_lose_context') return { loseContext() { probesReleased++; } };
      return null;
    },
    getParameter() {
      return gpu === 'swiftshader' ? 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' : 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Direct3D11 vs_5_0 ps_5_0, D3D11)';
    },
  };
  class FakeWebglAddon {
    disposed = false;
    lost?: () => void;
    constructor() {
      if (opts.addon === 'throws') throw new Error('WebGL2 not supported');
      addons.push(this);
    }
    onContextLoss(cb: () => void) { this.lost = cb; }
    dispose() { this.disposed = true; }
  }
  const docListeners: Record<string, Array<() => void>> = {};
  const sandbox: Record<string, unknown> = {
    SETTINGS: settings,
    term,
    fitAddon,
    // Stand-in for the client's refitTerminal (probe, fit, restore the bottom
    // only if the view was there), covered by terminalScroll.test.ts.
    refitTerminal() {
      const b = term.buffer.active;
      const wasAtBottom = b.viewportY >= b.baseY;
      fitAddon.fit();
      if (wasAtBottom) term.scrollToBottom();
    },
    vscode: { postMessage(m: Record<string, unknown>) { posted.push(m); } },
    document: {
      visibilityState: 'visible',
      addEventListener(type: string, fn: () => void) { (docListeners[type] = docListeners[type] || []).push(fn); },
      createElement(tag: string) {
        assert.equal(tag, 'canvas');
        return {
          getContext(type: string, attrs: Record<string, unknown>) {
            probes.push({ type, ...attrs });
            return gpu === 'none' ? null : gl;
          },
        };
      },
      getElementById(id: string) {
        if (id === 'set-webgl') return toggle;
        if (id === 'set-webgl-status') return status;
        return null;
      },
    },
    console: { log() {} },
  };
  if (opts.addon !== 'missing') sandbox.WebglAddon = { WebglAddon: FakeWebglAddon };
  vm.createContext(sandbox);
  vm.runInContext(rendererBlock(settings), sandbox);
  return {
    term, posted, probes, addons, loaded, toggle, status,
    probesReleased: () => probesReleased,
    setFitCols: (n: number) => { fitCols = n; },
    scrolledToBottom: () => scrolledToBottom,
    active: () => vm.runInContext('rendererActive', sandbox) as string,
    apply: (r: string) => vm.runInContext('applyRendererSetting(' + JSON.stringify(r) + ')', sandbox),
    showAgain() {
      (sandbox.document as { visibilityState: string }).visibilityState = 'hidden';
      for (const fn of docListeners.visibilitychange || []) fn();
      (sandbox.document as { visibilityState: string }).visibilityState = 'visible';
      for (const fn of docListeners.visibilitychange || []) fn();
    },
    message(data: Record<string, unknown>) {
      const src = renderClient({});
      const start = src.indexOf("if (msg.type === 'renderer-setting')");
      const call = src.indexOf('applyRendererSetting(msg.renderer', start);
      const end = src.indexOf('}', call) + 1; // the branch's closing brace
      assert.ok(start !== -1 && call !== -1, 'renderer-setting branch');
      vm.runInContext('(function (msg) {' + src.slice(start, end) + '})(' + JSON.stringify(data) + ')', sandbox);
    },
  };
}

test('WebGL by default on a GPU: the addon is loaded and the toggle says active', () => {
  const env = makeEnv({});
  assert.equal(env.active(), 'webgl');
  assert.equal(env.addons.length, 1);
  assert.deepEqual(env.loaded, env.addons);
  assert.equal(env.toggle.on, true);
  assert.equal(env.status.textContent, 'active');
  assert.equal(env.probes.length, 1);
  assert.deepEqual(plain(env.probes[0]), { type: 'webgl2', failIfMajorPerformanceCaveat: true });
  assert.equal(env.probesReleased(), 1, 'the probe context is given back');
});

test('no GPU acceleration (no hardware context): stays on DOM and says why', () => {
  const env = makeEnv({}, { gpu: 'none' });
  assert.equal(env.active(), 'dom');
  assert.equal(env.addons.length, 0);
  assert.equal(env.toggle.on, true, 'the setting is still webgl');
  assert.equal(env.status.textContent, 'DOM: no GPU acceleration');
});

test('a software renderer (SwiftShader) counts as no GPU acceleration', () => {
  const env = makeEnv({}, { gpu: 'swiftshader' });
  assert.equal(env.active(), 'dom');
  assert.equal(env.addons.length, 0);
  assert.equal(env.probesReleased(), 1);
  assert.equal(env.status.textContent, 'DOM: no GPU acceleration');
});

test("terminalRenderer 'dom': no probe, no addon, toggle off", () => {
  const env = makeEnv({ terminalRenderer: 'dom' });
  assert.equal(env.active(), 'dom');
  assert.equal(env.probes.length, 0);
  assert.equal(env.addons.length, 0);
  assert.equal(env.toggle.on, false);
  assert.equal(env.status.textContent, '');
});

test('anything but dom means webgl', () => {
  for (const value of ['webgl', 'WebGL', 'canvas', 1, null]) {
    assert.equal(makeEnv({ terminalRenderer: value }).active(), 'webgl', String(value));
  }
});

test('addon script missing or failing: DOM with the reason', () => {
  const missing = makeEnv({}, { addon: 'missing' });
  assert.equal(missing.active(), 'dom');
  assert.equal(missing.status.textContent, 'DOM: addon not loaded');
  const throws = makeEnv({}, { addon: 'throws' });
  assert.equal(throws.active(), 'dom');
  assert.equal(throws.status.textContent, 'DOM: WebGL failed: WebGL2 not supported');
  // The real failure: activate() throwing inside loadAddon — the half-made
  // addon is disposed.
  const loadThrows = makeEnv({}, { addon: 'loadThrows' });
  assert.equal(loadThrows.active(), 'dom');
  assert.equal(loadThrows.addons.length, 1);
  assert.equal(loadThrows.addons[0].disposed, true);
  assert.equal(loadThrows.status.textContent, 'DOM: WebGL failed: WebGL2 not supported');
});

test('a lost context is retried when the tab is shown again, at most twice', () => {
  const env = makeEnv({});
  for (let loss = 1; loss <= 2; loss++) {
    env.addons[env.addons.length - 1].lost!();
    assert.equal(env.active(), 'dom', 'loss ' + loss);
    env.showAgain();
    assert.equal(env.active(), 'webgl', 'retried after loss ' + loss);
  }
  env.addons[env.addons.length - 1].lost!();
  env.showAgain();
  assert.equal(env.active(), 'dom', 'third loss: stays on DOM');
  assert.equal(env.status.textContent, 'DOM: GPU context lost');
  assert.equal(env.addons.length, 3);
});

test('showing the tab does not retry a tab that is on DOM for another reason', () => {
  const noGpu = makeEnv({}, { gpu: 'none' });
  noGpu.showAgain();
  assert.equal(noGpu.probes.length, 1, 'no second probe');
  const byChoice = makeEnv({ terminalRenderer: 'dom' });
  byChoice.showAgain();
  assert.equal(byChoice.addons.length, 0);
});

test('a lost GPU context sends the tab back to DOM, refits and tells the PTY', () => {
  const env = makeEnv({});
  assert.equal(env.active(), 'webgl');
  env.posted.length = 0;
  env.setFitCols(101); // DOM measures the cell a hair differently
  env.addons[0].lost!();
  assert.equal(env.addons[0].disposed, true);
  assert.equal(env.active(), 'dom');
  assert.equal(env.status.textContent, 'DOM: GPU context lost');
  assert.deepEqual(plain(env.posted), [{ type: 'resize', cols: 101, rows: 30 }]);
});

test('switching renderers refits, keeps the bottom pinned, and posts resize only when the grid changed', () => {
  const env = makeEnv({});
  env.posted.length = 0;
  const pinsBefore = env.scrolledToBottom();
  env.apply('dom');
  assert.equal(env.active(), 'dom');
  assert.equal(env.addons[0].disposed, true);
  assert.equal(env.scrolledToBottom(), pinsBefore + 1);
  assert.deepEqual(plain(env.posted), [], 'same grid, no resize');

  const scrolledUp = makeEnv({ terminalRenderer: 'dom' }, { atBottom: false, colsAfterFit: 99 });
  scrolledUp.apply('webgl');
  assert.equal(scrolledUp.scrolledToBottom(), 0, 'reading history: not yanked to the bottom');
  assert.deepEqual(plain(scrolledUp.posted), [{ type: 'resize', cols: 99, rows: 30 }]);
});

test('applying the same renderer again changes nothing; one addon at a time', () => {
  const env = makeEnv({});
  env.apply('webgl');
  env.apply('webgl');
  assert.equal(env.addons.length, 1);
  env.apply('dom');
  env.apply('dom');
  env.apply('webgl');
  assert.equal(env.addons.length, 2);
  assert.equal(env.addons.filter((a) => !a.disposed).length, 1);
});

test('the tab follows a renderer-setting message', () => {
  const env = makeEnv({});
  env.message({ type: 'renderer-setting', renderer: 'dom' });
  assert.equal(env.active(), 'dom');
  assert.equal(env.toggle.on, false);
  env.message({ type: 'renderer-setting', renderer: 'webgl' });
  assert.equal(env.active(), 'webgl');
  assert.equal(env.toggle.on, true);
});

test('the setting defaults to webgl (package.json, createPanel) and reaches open tabs (source)', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
  const confs = Array.isArray(pkg.contributes.configuration) ? pkg.contributes.configuration : [pkg.contributes.configuration];
  const prop = confs.map((c: { properties: Record<string, { default: unknown; enum: unknown }> }) => c.properties['claudeCodeLauncher.terminalRenderer']).find(Boolean);
  assert.equal(prop.default, 'webgl');
  assert.deepEqual(prop.enum, ['webgl', 'dom']);
  assert.ok(pkg.dependencies['xterm-addon-webgl'], 'shipped as a runtime dependency');

  const createPanel = fs.readFileSync(path.join(process.cwd(), 'src/panel/createPanel.js'), 'utf8');
  assert.ok(createPanel.includes("config.get('terminalRenderer', 'webgl') === 'dom' ? 'dom' : 'webgl'"));
  assert.ok(createPanel.includes("'xterm-addon-webgl', 'lib', 'xterm-addon-webgl.js'"));
  assert.ok(createPanel.includes('splitLayoutDefault, extraSlashes, agent, webglAddonUri);'), 'URI passed to the page');
  const start = createPanel.indexOf('const panelConfigSub = vscode.workspace.onDidChangeConfiguration(');
  const block = createPanel.slice(start, createPanel.indexOf('\n  });', start));
  assert.ok(block.includes("e.affectsConfiguration('claudeCodeLauncher.terminalRenderer')"));
  assert.ok(block.includes("type: 'renderer-setting'"));
});

test('the addon script and the toggle are in the page', () => {
  const html = (terminalRenderer: unknown, webglUri?: string) => getWebviewContent(
    'xterm.css', 'xterm.js', 'fit.js', 'links.js', 'search.js', true, 14, 'Tab', '', [], en,
    { fontFamily: 'monospace', defaultTheme: 'auto', terminalRenderer }, [], 0.85, '', false, [], 'claude', webglUri,
  ) as string;
  const withUri = html(undefined, 'webgl.js');
  assert.ok(withUri.includes('<script src="webgl.js"></script>'));
  assert.ok(withUri.indexOf('<script src="webgl.js">') < withUri.indexOf('const vscode = acquireVsCodeApi()'), 'loaded before the client script');
  assert.ok(!html(undefined).includes('webgl.js'), 'no tag without a URI');
  assert.ok(/class="settings-toggle on" id="set-webgl"/.test(withUri));
  assert.ok(/class="settings-toggle " id="set-webgl"/.test(html('dom', 'webgl.js')));
});

test('the renderer switch refits through refitTerminal (no new fit() call site)', () => {
  const block = rendererBlock({});
  assert.ok(block.includes('refitTerminal();'));
  assert.ok(!block.includes('fitAddon.fit()'));
});

test('toggle saves the setting, redraw rebuilds the glyph atlas, export/import carry the renderer (source)', () => {
  const client = renderClient({});
  const click = client.slice(client.indexOf("document.getElementById('set-webgl').addEventListener('click'"));
  assert.ok(click.slice(0, 400).includes("vscode.postMessage({ type: 'save-setting', key: 'terminalRenderer', value: rendererSetting })"));
  const redraw = client.slice(client.indexOf('function redrawScreen()'), client.indexOf('function redrawScreen()') + 400);
  assert.ok(redraw.includes('webglAddon.clearTextureAtlas()'));
  const router = fs.readFileSync(path.join(process.cwd(), 'src/panel/messageRouter.js'), 'utf8');
  assert.ok(router.includes("terminalRenderer: cfg.get('terminalRenderer')"), 'export');
  assert.ok(/const keys = \[[^\]]*'terminalRenderer'/.test(router), 'import');
});
