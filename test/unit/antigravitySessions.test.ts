// Antigravity (agy) sessions: listing, new-tab id discovery, the reader's
// transcript parser, and the 'Antigravity Sessions' tree provider.
//
// v3.34.0 rewrote the listing. agy (1.0.x through 1.5.x) keeps, under its data
// dir (~/.gemini/antigravity-cli, or <project>/.agent-sessions/antigravity):
//   conversations/<id>.db       — one per conversation; the filename is the id
//                                 `agy --conversation <id>` resumes, and only
//                                 conversations with a local .db can be resumed.
//   conversation_summaries.db   — SQLite index: title, preview, workspace_uris
//                                 (file:// URIs), last_modified_time,
//                                 parent_conversation_id (subagents),
//                                 app_data_dir ('antigravity' = the IDE).
//   brain/<id>/.system_generated/logs/transcript(_full).jsonl — one line per step.
//   history.jsonl               — the TUI's PROMPT history: one line per typed
//                                 prompt, `conversationId` only from a
//                                 conversation's second prompt on.
// The old code read history.jsonl as one line per session and paired id-less
// lines with .db files by recency rank. The fixtures below are made up but
// follow the real shapes.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Module from 'node:module';
import { pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-var-requires */
const { DatabaseSync } = require('node:sqlite');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-sessions-'));
const wsDir = path.join(tmpRoot, 'workspace');
fs.mkdirSync(wsDir, { recursive: true });

const T0 = Date.parse('2026-06-04T20:00:00Z');

// Go's time format as agy writes it: a space, 7 fraction digits, an offset.
function goTime(ms: number) {
  return new Date(ms).toISOString().replace('T', ' ').replace(/\.(\d{3})Z$/, (_m, frac) => '.' + frac + '0000+00:00');
}
function fileUri(p: string) {
  return pathToFileURL(p).href;
}

type Summary = {
  id: string;
  title?: string;
  preview?: string;
  time: number;
  cwd?: string;
  uris?: string[];
  parent?: string;
  app?: string;
};

function writeSummaries(baseDir: string, rows: Summary[], opts: { keepOpen?: boolean } = {}) {
  const db = new DatabaseSync(path.join(baseDir, 'conversation_summaries.db'));
  if (opts.keepOpen) db.exec('PRAGMA journal_mode=WAL');
  db.exec(`CREATE TABLE IF NOT EXISTS conversation_summaries (
    conversation_id text, title text NOT NULL DEFAULT "", preview text NOT NULL DEFAULT "",
    step_count integer NOT NULL DEFAULT 0, last_modified_time datetime NOT NULL,
    workspace_uris text NOT NULL, status text NOT NULL DEFAULT "",
    parent_conversation_id text NOT NULL DEFAULT "", nesting_depth integer NOT NULL DEFAULT 0,
    app_data_dir text NOT NULL DEFAULT "", raw_summary blob, PRIMARY KEY (conversation_id))`);
  const ins = db.prepare(`INSERT OR REPLACE INTO conversation_summaries
    (conversation_id, title, preview, last_modified_time, workspace_uris, parent_conversation_id, nesting_depth, app_data_dir)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const r of rows) {
    const uris = r.uris || (r.cwd ? [fileUri(r.cwd)] : []);
    ins.run(r.id, r.title || '', r.preview || '', goTime(r.time), JSON.stringify(uris),
      r.parent || '', r.parent ? 1 : 0, r.app === undefined ? 'antigravity-cli' : r.app);
  }
  if (opts.keepOpen) return db; // leaves -wal / -shm on disk, rows in the wal
  db.close();
  return null;
}

function writeDbs(baseDir: string, ids: string[]) {
  const dir = path.join(baseDir, 'conversations');
  fs.mkdirSync(dir, { recursive: true });
  for (const id of ids) fs.writeFileSync(path.join(dir, id + '.db'), 'db');
}

function transcriptDir(baseDir: string, id: string) {
  return path.join(baseDir, 'brain', id, '.system_generated', 'logs');
}

function writeTranscript(baseDir: string, id: string, lines: any[], opts: { full?: boolean; cut?: boolean; mtime?: number } = {}) {
  const dir = transcriptDir(baseDir, id);
  fs.mkdirSync(dir, { recursive: true });
  const text = lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';
  const files = [];
  if (opts.cut !== false) files.push(path.join(dir, 'transcript.jsonl'));
  if (opts.full) files.push(path.join(dir, 'transcript_full.jsonl'));
  for (const f of files) {
    fs.writeFileSync(f, text);
    if (opts.mtime) fs.utimesSync(f, new Date(opts.mtime), new Date(opts.mtime));
  }
}

const userLine = (text: string, step = 0, extra = '') => ({
  step_index: step, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE',
  created_at: '2026-06-04T20:00:00Z',
  content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-06-04.\n</ADDITIONAL_METADATA>${extra}`,
});

function tmpAgy(name: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-' + name + '-'));
  return { dir, cleanup: () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} } };
}

// Home fixture the provider reads (~/.gemini/antigravity-cli/...).
const agyHomeDir = path.join(tmpRoot, '.gemini', 'antigravity-cli');
fs.mkdirSync(agyHomeDir, { recursive: true });
writeDbs(agyHomeDir, ['conv-a', 'conv-b', 'conv-c', 'conv-other']);
writeSummaries(agyHomeDir, [
  { id: 'conv-a', preview: 'Newest', time: T0 - 1000, cwd: wsDir },
  { id: 'conv-b', title: 'Middle', time: T0 - 2000, cwd: wsDir },
  { id: 'conv-c', preview: 'Oldest', time: T0 - 3000, cwd: wsDir },
  { id: 'conv-other', preview: 'Other cwd', time: T0, cwd: path.join(tmpRoot, 'elsewhere') },
]);

// ─── Minimal vscode stub ────────────────────────────────────────────────────
class FakeTreeItem {
  label: any;
  collapsibleState: any;
  contextValue: any;
  constructor(label: any, collapsibleState: any) {
    this.label = label;
    this.collapsibleState = collapsibleState;
  }
}
const vscodeStub: any = {
  workspace: {
    workspaceFolders: [{ uri: { fsPath: wsDir } }],
    getConfiguration: () => ({ get: (_k: string, d: any) => d }),
  },
  window: {},
  env: { language: 'en' },
  EventEmitter: class { event = () => {}; fire() {} },
  ThemeIcon: class { constructor(public id: string) {} },
  TreeItem: FakeTreeItem,
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  DataTransferItem: class { constructor(public value: any) {} },
};

const origLoad = (Module as any)._load;
(Module as any)._load = function (request: string, ...rest: any[]) {
  if (request === 'vscode') return vscodeStub;
  return origLoad.apply(this, [request, ...rest]);
};

const origHome = process.env.HOME;
const origUserProfile = process.env.USERPROFILE;
process.env.HOME = tmpRoot;
process.env.USERPROFILE = tmpRoot;

const sj = require('../../src/lib/sessionJsonl');
const {
  listAntigravitySessions, listKiroSessions, getSessionJsonlPath, extractMessages,
  snapshotAntigravitySessions, pickAntigravityDiscovery, findAntigravityConversationDb,
  findAntigravityTranscriptPath, antigravityTranscriptCandidates, _extractAgyMessages,
  _setNodeSqliteForTest, _clearLineCache, extractAiTitle,
} = sj;
const { sessionStoreGet, sessionStoreUpdate } = require('../../src/store/sessionStore');
const { SessionTreeDataProvider } = require('../../src/tree/SessionTreeDataProvider');

(Module as any)._load = origLoad;

function reset() {
  const f = path.join(wsDir, '.claude-launcher', 'sessions.json');
  if (fs.existsSync(f)) fs.unlinkSync(f);
}

// ─── Listing: summaries db (node:sqlite) ────────────────────────────────────

test('listAntigravitySessions: ids from conversations/*.db, metadata from the summaries db, cwd filter, newest first', () => {
  const out = listAntigravitySessions(wsDir);
  assert.deepEqual(out.map((s: any) => s.sessionId), ['conv-a', 'conv-b', 'conv-c']);
  assert.deepEqual(out.map((s: any) => s.title), ['Newest', 'Middle', 'Oldest']); // title || preview
  assert.equal(out[0].cwd, wsDir);
  assert.equal(out[0].mtime, T0 - 1000); // Go time string → epoch-ms
  assert.equal(listAntigravitySessions(undefined as any).length, 4);
});

test('listAntigravitySessions leaves out subagents, the IDE, and conversations not on this machine', (t) => {
  const a = tmpAgy('filter');
  t.after(a.cleanup);
  writeDbs(a.dir, ['top', 'sub', 'ide']);
  writeSummaries(a.dir, [
    { id: 'top', preview: 'Top level', time: T0, cwd: wsDir },
    { id: 'sub', preview: 'Subagent', time: T0 + 1, cwd: wsDir, parent: 'top' },
    { id: 'ide', preview: 'IDE chat', time: T0 + 2, cwd: wsDir, app: 'antigravity' },
    // Synced from another machine: summaries row, but no conversations/ghost.db here.
    { id: 'ghost', preview: 'Other device', time: T0 + 3, cwd: wsDir },
  ]);
  assert.deepEqual(listAntigravitySessions(wsDir, a.dir).map((s: any) => s.sessionId), ['top']);
  // A history line naming a subagent / IDE conversation does not bring it back.
  fs.writeFileSync(path.join(a.dir, 'history.jsonl'), [
    { display: 'sub prompt', timestamp: T0, workspace: wsDir, conversationId: 'sub' },
    { display: 'ide prompt', timestamp: T0, workspace: wsDir, conversationId: 'ide' },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n');
  _clearLineCache();
  assert.deepEqual(listAntigravitySessions(wsDir, a.dir).map((s: any) => s.sessionId), ['top']);
});

test('listAntigravitySessions picks up history lines appended after the last read', (t) => {
  const a = tmpAgy('histcache');
  _setNodeSqliteForTest(null);
  t.after(() => { _setNodeSqliteForTest(undefined); a.cleanup(); });
  writeDbs(a.dir, ['h1', 'h2']);
  const hist = path.join(a.dir, 'history.jsonl');
  fs.writeFileSync(hist, JSON.stringify({ display: 'h1 again', timestamp: T0, workspace: wsDir, conversationId: 'h1' }) + '\n');
  assert.deepEqual(listAntigravitySessions(wsDir, a.dir).map((s: any) => s.sessionId), ['h1']);
  fs.appendFileSync(hist, JSON.stringify({ display: 'h2 again', timestamp: T0 + 1, workspace: wsDir, conversationId: 'h2' }) + '\n');
  assert.deepEqual(listAntigravitySessions(wsDir, a.dir).map((s: any) => s.sessionId), ['h2', 'h1']);
});

test('listAntigravitySessions: a -wal left without its -shm is not read, and nothing is created', (t) => {
  const a = tmpAgy('walonly');
  t.after(a.cleanup);
  writeDbs(a.dir, ['main-row', 'wal-row']);
  writeSummaries(a.dir, [{ id: 'main-row', preview: 'In the main file', time: T0, cwd: wsDir }]);
  // agy crashed: a -wal with no -shm next to it (contents irrelevant here).
  fs.writeFileSync(path.join(a.dir, 'conversation_summaries.db-wal'), '');
  const before = fs.readdirSync(a.dir).sort();
  assert.deepEqual(listAntigravitySessions(wsDir, a.dir).map((s: any) => s.sessionId), ['main-row']);
  assert.deepEqual(fs.readdirSync(a.dir).sort(), before);
});

test('listAntigravitySessions titles an untitled conversation from its first request', (t) => {
  const a = tmpAgy('title');
  t.after(a.cleanup);
  writeDbs(a.dir, ['untitled']);
  writeSummaries(a.dir, [{ id: 'untitled', time: T0, cwd: wsDir }]);
  writeTranscript(a.dir, 'untitled', [
    userLine('Draw a small lighthouse\nwith a red roof'),
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Sure.' },
  ]);
  const [s] = listAntigravitySessions(wsDir, a.dir);
  assert.equal(s.title, 'Draw a small lighthouse'); // first line, tags dropped
});

test('listAntigravitySessions reads workspace_uris (percent-encoding, drive letters, several roots)', (t) => {
  const a = tmpAgy('uris');
  t.after(a.cleanup);
  const odd = path.join(tmpRoot, "Won's 2nd Brain");
  writeDbs(a.dir, ['odd', 'multi']);
  writeSummaries(a.dir, [
    { id: 'odd', preview: 'Odd name', time: T0, cwd: odd },
    { id: 'multi', preview: 'Two roots', time: T0 - 1, uris: [fileUri(path.join(tmpRoot, 'first')), fileUri(wsDir)] },
  ]);
  const oddList = listAntigravitySessions(odd, a.dir);
  assert.deepEqual(oddList.map((s: any) => s.sessionId), ['odd']);
  assert.equal(oddList[0].cwd, odd);
  // A conversation listed under every root it was opened with; cwd = the match.
  const multi = listAntigravitySessions(wsDir, a.dir);
  assert.deepEqual(multi.map((s: any) => s.sessionId), ['multi']);
  assert.equal(multi[0].cwd, wsDir);
  // Drive-case / slash differences and the cross-OS trailing-segment match.
  if (process.platform === 'win32') {
    assert.equal(listAntigravitySessions(odd.toUpperCase().replace(/\\/g, '/'), a.dir).length, 1);
  }
  assert.equal(listAntigravitySessions("/Users/someone/elsewhere/" + path.basename(path.dirname(odd)) + "/Won's 2nd Brain", a.dir).length, 1);
  assert.equal(listAntigravitySessions('/Users/someone/other-vault', a.dir).length, 0);
});

test('listAntigravitySessions sees rows still in the -wal file while agy has the db open', (t) => {
  const a = tmpAgy('wal');
  writeDbs(a.dir, ['live']);
  const db = writeSummaries(a.dir, [{ id: 'live', preview: 'Live one', time: T0, cwd: wsDir }], { keepOpen: true });
  t.after(() => { try { db.close(); } catch {} a.cleanup(); });
  assert.ok(fs.existsSync(path.join(a.dir, 'conversation_summaries.db-wal')));
  assert.deepEqual(listAntigravitySessions(wsDir, a.dir).map((s: any) => s.title), ['Live one']);
});

test('listAntigravitySessions does not create -wal / -shm beside a closed db', (t) => {
  const a = tmpAgy('nowal');
  t.after(a.cleanup);
  writeDbs(a.dir, ['x']);
  // A WAL-mode db closed cleanly: no -wal / -shm left (the vault's usual state).
  const db = new DatabaseSync(path.join(a.dir, 'conversation_summaries.db'));
  db.exec('PRAGMA journal_mode=WAL');
  db.close();
  writeSummaries(a.dir, [{ id: 'x', preview: 'X', time: T0, cwd: wsDir }]);
  const before = fs.readdirSync(a.dir).sort();
  assert.equal(listAntigravitySessions(wsDir, a.dir).length, 1);
  assert.deepEqual(fs.readdirSync(a.dir).sort(), before);
});

test('listAntigravitySessions: missing pieces and a corrupt index degrade, never throw', (t) => {
  const a = tmpAgy('bad');
  t.after(a.cleanup);
  assert.deepEqual(listAntigravitySessions(wsDir, a.dir), []); // nothing at all
  writeDbs(a.dir, ['h1']);
  assert.deepEqual(listAntigravitySessions(wsDir, a.dir), []); // a .db alone says nothing about its cwd
  fs.writeFileSync(path.join(a.dir, 'conversation_summaries.db'), 'not a database');
  fs.writeFileSync(path.join(a.dir, 'history.jsonl'), [
    'not json',
    JSON.stringify({ display: 'second prompt', timestamp: T0, workspace: wsDir, conversationId: 'h1' }),
  ].join('\n'));
  assert.deepEqual(listAntigravitySessions(wsDir, a.dir).map((s: any) => s.sessionId), ['h1']); // history fallback
});

// ─── Listing: no node:sqlite (history.jsonl fallback) ───────────────────────

test('without node:sqlite: history lines with an id, newest per id, titled and dated by the transcript', (t) => {
  const a = tmpAgy('nosqlite');
  _setNodeSqliteForTest(null);
  t.after(() => { _setNodeSqliteForTest(undefined); a.cleanup(); });
  writeDbs(a.dir, ['c1', 'c2']);
  writeSummaries(a.dir, [{ id: 'c1', title: 'From the db', time: T0, cwd: wsDir }]); // unreadable now
  fs.writeFileSync(path.join(a.dir, 'history.jsonl'), [
    // c1: first prompt (no id), then two more with the id
    { display: 'first prompt of c1', timestamp: T0 - 9000, workspace: wsDir },
    { display: 'second prompt of c1', timestamp: T0 - 8000, workspace: wsDir, conversationId: 'c1' },
    { display: 'third prompt of c1', timestamp: T0 - 7000, workspace: wsDir, conversationId: 'c1' },
    // c2: in another folder
    { display: 'c2 again', timestamp: T0 - 6000, workspace: path.join(tmpRoot, 'elsewhere'), conversationId: 'c2' },
    // another machine's conversation: no local .db
    { display: 'remote', timestamp: T0, workspace: wsDir, conversationId: 'remote-id' },
    // a single-prompt conversation never gets an id line
    { display: 'one-shot', timestamp: T0 + 1000, workspace: wsDir },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n');
  writeTranscript(a.dir, 'c1', [userLine('Plan the garden beds')], { mtime: T0 - 500 });

  const out = listAntigravitySessions(wsDir, a.dir);
  assert.deepEqual(out.map((s: any) => s.sessionId), ['c1']);
  assert.equal(out[0].title, 'Plan the garden beds');
  assert.equal(Math.round(out[0].mtime / 1000), Math.round((T0 - 500) / 1000));
  // No transcript: the newest history line's display + timestamp.
  const other = listAntigravitySessions(path.join(tmpRoot, 'elsewhere'), a.dir);
  assert.deepEqual(other.map((s: any) => [s.sessionId, s.title, s.mtime]), [['c2', 'c2 again', T0 - 6000]]);
});

// The vault stopped syncing conversation_summaries.db (history.jsonl still
// syncs), so a machine can have conversations and history but no index — or an
// index that won't open. Both take the same history path as a host without
// node:sqlite.
for (const [label, prepare] of [
  ['the summaries db is missing', (_dir: string) => {}],
  ['the summaries db fails to open', (dir: string) => fs.writeFileSync(path.join(dir, 'conversation_summaries.db'), 'SQLite format 3 but not really')],
  ['the summaries db has no conversation_summaries table', (dir: string) => {
    const db = new DatabaseSync(path.join(dir, 'conversation_summaries.db'));
    db.exec('CREATE TABLE something_else (x text)');
    db.close();
  }],
] as Array<[string, (dir: string) => void]>) {
  test(`with node:sqlite but ${label}: history lines with an id, titled and dated by the transcript`, (t) => {
    const a = tmpAgy('nosummaries');
    t.after(a.cleanup);
    writeDbs(a.dir, ['s1', 's2', 'sub']);
    prepare(a.dir);
    fs.writeFileSync(path.join(a.dir, 'history.jsonl'), [
      { display: 'first prompt of s1', timestamp: T0 - 9000, workspace: wsDir },
      { display: 'second prompt of s1', timestamp: T0 - 8000, workspace: wsDir, conversationId: 's1' },
      { display: 's2 follow-up', timestamp: T0 - 4000, workspace: wsDir, conversationId: 's2' },
      { display: 'synced from the other PC', timestamp: T0, workspace: wsDir, conversationId: 'not-here' },
    ].map((l) => JSON.stringify(l)).join('\n') + '\n');
    writeTranscript(a.dir, 's1', [userLine('Sort the photo folders')], { full: true, mtime: T0 - 100 });
    // A subagent's transcript: no history line, so it never lists.
    writeTranscript(a.dir, 'sub', [{ source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: 'You are a helper.' }]);
    const out = listAntigravitySessions(wsDir, a.dir);
    assert.deepEqual(out.map((s: any) => s.sessionId), ['s1', 's2']);
    assert.equal(out[0].title, 'Sort the photo folders');            // transcript's first request
    assert.equal(Math.round(out[0].mtime / 1000), Math.round((T0 - 100) / 1000)); // transcript mtime
    assert.deepEqual([out[1].title, out[1].mtime], ['s2 follow-up', T0 - 4000]); // no transcript: history
    assert.equal(out[0].cwd, wsDir);
    // The same machine's view through the discovery snapshot.
    assert.deepEqual([...snapshotAntigravitySessions(wsDir, a.dir).mtimes.keys()].sort(), ['s1', 's2']);
  });
}

// With the index file gone, agy rebuilds its rows from conversations/*.db on
// the next start: the titles agy gave are lost, and a row may lack its
// workspace. Titles then come from the first request; a row with no workspace
// is placed by history like a missing row.
test('a rebuilt summaries db: untitled rows take the first request, rows with no workspace go by history', (t) => {
  const a = tmpAgy('rebuilt');
  t.after(a.cleanup);
  writeDbs(a.dir, ['r1', 'r2', 'r3']);
  writeSummaries(a.dir, [
    { id: 'r1', time: T0, cwd: wsDir, app: '' },
    { id: 'r2', time: T0 - 1000, uris: [], app: '' },
    { id: 'r3', time: T0 - 2000, uris: [], app: '' },
  ]);
  fs.writeFileSync(path.join(a.dir, 'history.jsonl'), [
    { display: 'r2 second prompt', timestamp: T0 - 5000, workspace: wsDir, conversationId: 'r2' },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n');
  writeTranscript(a.dir, 'r1', [userLine('Label the spice jars')]);
  writeTranscript(a.dir, 'r2', [userLine('Fix the bike chain')]);
  const out = listAntigravitySessions(wsDir, a.dir);
  // r3: no workspace in its row and no history line, so no cwd to list it under.
  assert.deepEqual(out.map((s: any) => [s.sessionId, s.title, s.cwd]), [
    ['r1', 'Label the spice jars', wsDir],
    ['r2', 'Fix the bike chain', wsDir],
  ]);
  assert.equal(out[1].mtime, T0 - 1000); // the row's time still wins over history
});

// ─── New-tab id discovery ───────────────────────────────────────────────────

test('snapshotAntigravitySessions records every local id and the cwd rows\' times', (t) => {
  const a = tmpAgy('snap');
  t.after(a.cleanup);
  writeDbs(a.dir, ['mine', 'theirs', 'sub']);
  writeSummaries(a.dir, [
    { id: 'mine', preview: 'm', time: T0, cwd: wsDir },
    { id: 'theirs', preview: 't', time: T0, cwd: path.join(tmpRoot, 'elsewhere') },
    { id: 'sub', preview: 's', time: T0, cwd: wsDir, parent: 'mine' },
  ]);
  const snap = snapshotAntigravitySessions(wsDir, a.dir);
  assert.deepEqual([...snap.ids].sort(), ['mine', 'sub', 'theirs']);
  assert.deepEqual([...snap.mtimes], [['mine', T0]]);
});

test('pickAntigravityDiscovery: a fresh tab takes the first new, unclaimed conversation only', () => {
  const before = { ids: new Set(['old']), mtimes: new Map([['old', T0]]) };
  const list = [
    { sessionId: 'old', mtime: T0 + 5000 },    // existed (and moved on) — not a fresh tab's
    { sessionId: 'taken', mtime: T0 + 4000 },  // new but another tab owns it
    { sessionId: 'new', mtime: T0 + 3000 },
  ];
  assert.equal(pickAntigravityDiscovery(list, before, new Set(['taken']), false).sessionId, 'new');
  assert.equal(pickAntigravityDiscovery(list.slice(0, 2), before, new Set(['taken']), false), null);
});

test('pickAntigravityDiscovery: a --continue tab takes the conversation that moved on, not a new one', () => {
  const before = { ids: new Set(['a', 'b']), mtimes: new Map([['a', T0], ['b', T0 - 1000]]) };
  // Nothing moved yet; a fresh tab beside it started 'n' — not this tab's.
  assert.equal(pickAntigravityDiscovery([
    { sessionId: 'n', mtime: T0 + 10 }, { sessionId: 'a', mtime: T0 }, { sessionId: 'b', mtime: T0 - 1000 },
  ], before, new Set(), true), null);
  // 'a' moved on → ours.
  assert.equal(pickAntigravityDiscovery([
    { sessionId: 'a', mtime: T0 + 20 }, { sessionId: 'n', mtime: T0 + 10 },
  ], before, new Set(), true).sessionId, 'a');
  // Claimed by another tab → skipped.
  assert.equal(pickAntigravityDiscovery([{ sessionId: 'a', mtime: T0 + 20 }], before, new Set(['a']), true), null);
  // The folder had no conversation: --continue starts one, and that is ours.
  const empty = { ids: new Set(['elsewhere']), mtimes: new Map() };
  assert.equal(pickAntigravityDiscovery([{ sessionId: 'n', mtime: T0 }], empty, new Set(), true).sessionId, 'n');
});

// ─── Reader path ─────────────────────────────────────────────────────────────

test('getSessionJsonlPath(antigravity): the uncut transcript, the cut one, a pending path, or null', (t) => {
  const conv = path.join(agyHomeDir, 'conversations');
  t.after(() => {
    for (const id of ['both', 'cut', 'pending']) {
      try { fs.rmSync(path.join(conv, id + '.db'), { force: true }); } catch {}
      try { fs.rmSync(path.join(agyHomeDir, 'brain', id), { recursive: true, force: true }); } catch {}
    }
  });
  writeDbs(agyHomeDir, ['both', 'cut', 'pending']);
  writeTranscript(agyHomeDir, 'both', [userLine('x')], { full: true });
  writeTranscript(agyHomeDir, 'cut', [userLine('x')]);
  const logs = (id: string) => transcriptDir(agyHomeDir, id);
  assert.equal(getSessionJsonlPath('both', wsDir, 'antigravity'), path.join(logs('both'), 'transcript_full.jsonl'));
  assert.equal(getSessionJsonlPath('cut', wsDir, 'antigravity'), path.join(logs('cut'), 'transcript.jsonl'));
  // A real conversation that hasn't written a step yet: where it will appear.
  assert.equal(getSessionJsonlPath('pending', wsDir, 'antigravity'), path.join(logs('pending'), 'transcript.jsonl'));
  // A launcher placeholder id never has a .db.
  assert.equal(getSessionJsonlPath('3f0c1b7e-placeholder', wsDir, 'antigravity'), null);
  assert.equal(findAntigravityConversationDb('3f0c1b7e-placeholder', wsDir), null);
  assert.equal(findAntigravityTranscriptPath('pending', wsDir), null);
  assert.deepEqual(antigravityTranscriptCandidates('pending', wsDir),
    [path.join(logs('pending'), 'transcript_full.jsonl'), path.join(logs('pending'), 'transcript.jsonl')]);
});

// ─── Reader parser ───────────────────────────────────────────────────────────

test('agy parser: the typed request and the replies, without metadata, tool output or system steps', () => {
  const msgs = _extractAgyMessages([
    { step_index: 0, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', status: 'DONE', content: 'You are a subagent.' },
    userLine('Rename the export button', 1,
      '\n<USER_SETTINGS_CHANGE>\nmodel changed\n</USER_SETTINGS_CHANGE>\n<ADDITIONAL_METADATA>\n<SKILL>\nskill body\n</SKILL>\n</ADDITIONAL_METADATA>'),
    { step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', thinking: 'hidden reasoning',
      tool_calls: [
        { name: 'view_file', args: { AbsolutePath: '/x/app.ts', toolSummary: 'Reading the button' } },
        { name: 'read_file', args: { Path: '/x/b.ts' } },
      ] },
    { step_index: 3, source: 'MODEL', type: 'VIEW_FILE', status: 'DONE', content: 'file contents…' },
    { step_index: 4, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: 'tool output' },
    { step_index: 5, source: 'SYSTEM', type: 'EPHEMERAL_MESSAGE', status: 'DONE', content: 'reminder' },
    { step_index: 6, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Renamed it to **Export CSV**.',
      created_at: '2026-06-04T20:01:00Z' },
    { step_index: 7, source: 'MODEL', type: 'SOMETHING_NEW', status: 'DONE', content: 'unknown step type' },
    null,
    'a string line',
  ]);
  assert.deepEqual(msgs.map((m: any) => m.role), ['user', 'assistant', 'assistant']);
  assert.equal(msgs[0].text, 'Rename the export button');
  assert.equal(msgs[1].text, '`🔧 view_file` — Reading the button\n`🔧 read_file`');
  assert.equal(msgs[2].text, 'Renamed it to **Export CSV**.');
  assert.equal(msgs[2].timestamp, '2026-06-04T20:01:00Z');
});

test('agy parser: a cut request (no closing tag), JSON-string tool args, a reply with text and tools', () => {
  const msgs = _extractAgyMessages([
    { source: 'USER_EXPLICIT', type: 'USER_INPUT', content: '<USER_REQUEST>\nA very long request that was cut', truncated_fields: ['content'] },
    { source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'bare prompt\n<ADDITIONAL_METADATA>\nmeta\n</ADDITIONAL_METADATA>' },
    { source: 'USER_EXPLICIT', type: 'USER_INPUT', content: '<ADDITIONAL_METADATA>\nonly metadata\n</ADDITIONAL_METADATA>' },
    { source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Running it now.',
      tool_calls: [{ name: 'run_command', args: JSON.stringify({ CommandLine: 'npm test', toolSummary: 'Run the tests' }) }, { args: {} }] },
  ]);
  assert.deepEqual(msgs.map((m: any) => m.text), [
    'A very long request that was cut',
    'bare prompt',
    'Running it now.\n\n`🔧 run_command` — Run the tests\n`🔧 tool`',
  ]);
});

test('agy parser: a metadata block cut off at the end never shows as the request', () => {
  const msgs = _extractAgyMessages([
    { source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'water the ferns\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-06-04T2', truncated_fields: ['content'] },
  ]);
  assert.deepEqual(msgs.map((m: any) => m.text), ['water the ferns']);
});

test('agy reader: extractMessages reads the transcript and picks up appended steps', (t) => {
  const a = tmpAgy('reader');
  t.after(a.cleanup);
  writeTranscript(a.dir, 'r1', [userLine('First question')]);
  const p = path.join(transcriptDir(a.dir, 'r1'), 'transcript.jsonl');
  _clearLineCache();
  assert.deepEqual(extractMessages(p, 'antigravity').map((m: any) => m.role), ['user']);
  fs.appendFileSync(p, JSON.stringify({ source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'An answer.' }) + '\n');
  const after = extractMessages(p, 'antigravity');
  assert.deepEqual(after.map((m: any) => m.text), ['First question', 'An answer.']);
  assert.equal(extractAiTitle(p, 'antigravity'), null);
});

test('reader messages are parsed per agent: an agy transcript read as claude yields nothing', (t) => {
  const a = tmpAgy('kind');
  t.after(a.cleanup);
  writeTranscript(a.dir, 'k1', [userLine('hello')]);
  const p = path.join(transcriptDir(a.dir, 'k1'), 'transcript.jsonl');
  _clearLineCache();
  assert.equal(extractMessages(p, 'claude').length, 0);
  assert.equal(extractMessages(p, 'antigravity').length, 1);
});

test('listKiroSessions matches the same workspace across OSes by trailing segments', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiro-xplat-'));
  fs.writeFileSync(path.join(dir, 'k1.json'), JSON.stringify({
    session_id: 'k1', title: 'Win session', cwd: "c:\\Obsidian\\Won's 2nd Brain",
    updated_at: new Date(T0).toISOString(),
  }));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  assert.equal(listKiroSessions("/Users/rockuen/obsidian/Won's 2nd Brain", dir).length, 1);
  assert.equal(listKiroSessions("c:/Obsidian/Won's 2nd Brain", dir).length, 1);
  assert.equal(listKiroSessions('/Users/rockuen/obsidian/iloom-workspace', dir).length, 0);
});

// ─── Provider: agentMode 'antigravity' ──────────────────────────────────────

test('antigravity provider _storeKey resolves to antigravity-prefixed keys', () => {
  const agy = new SessionTreeDataProvider({}, 'antigravity');
  assert.equal(agy._storeKey('groups'), 'antigravitySessionGroups');
  assert.equal(agy._storeKey('parent'), 'antigravitySessionParent');
  assert.equal(agy._storeKey('sortOrder'), 'antigravitySessionSortOrder');
  assert.equal(agy._storeKey('titles'), 'antigravitySessionTitles');
});

test('antigravity group store is independent of claude + kiro', () => {
  reset();
  const agy = new SessionTreeDataProvider({}, 'antigravity');
  const claude = new SessionTreeDataProvider({}, 'claude');
  const kiro = new SessionTreeDataProvider({}, 'kiro');
  agy._moveToGroup(['conv-a'], 'AgyGroup');
  claude._moveToGroup(['claude-x'], 'ClaudeGroup');
  kiro._moveToGroup(['kiro-x'], 'KiroGroup');
  assert.deepEqual(sessionStoreGet('antigravitySessionGroups', {}), { AgyGroup: ['conv-a'] });
  assert.deepEqual(sessionStoreGet('claudeSessionGroups', {}), { ClaudeGroup: ['claude-x'] });
  assert.deepEqual(sessionStoreGet('kiroSessionGroups', {}), { KiroGroup: ['kiro-x'] });
  assert.equal(JSON.stringify(sessionStoreGet('claudeSessionGroups', {})).includes('conv-a'), false);
});

// v3.27.0: Recent Sessions is split into period nodes by default — read the
// session leaves through them.
function recentLeaves(recent: any): any[] {
  return recent._children.flatMap((n: any) => (n._periodKey ? n._children : [n]));
}

test('antigravity build groups its conversations + lists the rest under Recent Sessions', () => {
  reset();
  const agy = new SessionTreeDataProvider({}, 'antigravity');
  sessionStoreUpdate('antigravitySessionGroups', { Work: ['conv-a'] });
  const roots = agy._buildAntigravitySessions();
  const groupNode = roots.find((n: any) => n.contextValue === 'customGroup');
  assert.ok(groupNode, 'expected a customGroup node');
  assert.equal(groupNode._groupName, 'Work');
  assert.equal(groupNode._agentMode, 'antigravity');
  assert.equal(groupNode._children.length, 1);
  assert.equal(groupNode._children[0]._sessionId, 'conv-a');
  const recent = roots.find((n: any) => n.contextValue === 'recentGroup');
  assert.ok(recent, 'expected a recentGroup node');
  const ungrouped = recentLeaves(recent)
    .filter((n: any) => n.contextValue === 'antigravitySession')
    .map((n: any) => n._sessionId)
    .sort();
  assert.deepEqual(ungrouped, ['conv-b', 'conv-c']);
});

test('antigravity session item carries the conversation-resume command', () => {
  reset();
  const agy = new SessionTreeDataProvider({}, 'antigravity');
  const roots = agy._buildAntigravitySessions();
  const recent = roots.find((n: any) => n.contextValue === 'recentGroup');
  const item = recentLeaves(recent).find((n: any) => n._sessionId === 'conv-a');
  assert.ok(item, 'conv-a should be present');
  assert.equal(item.command.command, 'claudeCodeLauncher.resumeSession');
  assert.equal(item.command.arguments[0], 'conv-a');
  assert.deepEqual(item.command.arguments[1], { agent: 'antigravity', antigravityResume: true, cwd: wsDir, title: 'Newest' });
});

test('antigravity nesting persists under the antigravity parent key + renders as children', () => {
  reset();
  const agy = new SessionTreeDataProvider({}, 'antigravity');
  const res = agy.setSessionParent('conv-b', 'conv-a');
  assert.equal(res.ok, true);
  assert.deepEqual(sessionStoreGet('antigravitySessionParent', {}), { 'conv-b': 'conv-a' });
  assert.deepEqual(sessionStoreGet('claudeSessionParent', {}), {});
  const roots = agy._buildAntigravitySessions();
  const recent = roots.find((n: any) => n.contextValue === 'recentGroup');
  const parent = recentLeaves(recent).find((n: any) => n._sessionId === 'conv-a');
  assert.ok(parent && Array.isArray(parent._children) && parent._children.length === 1);
  assert.equal(parent._children[0]._sessionId, 'conv-b');
  assert.equal(parent._children[0].contextValue, 'subSession');
});

test('antigravity provider uses antigravity-scoped DnD MIME types', () => {
  const agy = new SessionTreeDataProvider({}, 'antigravity');
  const claude = new SessionTreeDataProvider({}, 'claude');
  const kiro = new SessionTreeDataProvider({}, 'kiro');
  assert.notEqual(agy._sessionMime, claude._sessionMime);
  assert.notEqual(agy._sessionMime, kiro._sessionMime);
  assert.notEqual(agy._groupMime, kiro._groupMime);
  assert.match(agy._sessionMime, /antigravitysessions/);
  assert.match(agy._groupMime, /antigravitygroups/);
  assert.deepEqual(agy.dropMimeTypes.sort(), [agy._groupMime, agy._sessionMime].sort());
});

// ─── Wiring (source checks) ─────────────────────────────────────────────────

test('agy tabs: the reader is no longer gated off, and rename never adopts the folder\'s newest conversation', () => {
  const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
  const createPanel = read('src/panel/createPanel.js');
  assert.doesNotMatch(createPanel, /if \(entry\.agent === 'antigravity'\) return null;/);
  assert.doesNotMatch(createPanel, /agent === 'antigravity'\s*\?\s*false/); // split layout no longer forced off
  assert.match(createPanel, /pickAntigravityDiscovery\(/);
  assert.match(createPanel, /_claimedAgyIds\.delete\(entry\.sessionId\)/);
  for (const rel of ['src/panel/messageRouter.js', 'src/activation.js']) {
    assert.doesNotMatch(read(rel), /sessions\[0\]\.sessionId/, rel);
  }
  assert.doesNotMatch(read('src/panel/settingsPanel.js'), /READER_NO_SUPPORT/);
  const activation = read('src/activation.js');
  assert.match(activation, /sidecar = path\.join\(baseDir, 'brain', sessionId\);/); // Trash takes brain/<id>/ along
  assert.doesNotMatch(activation, /handoffAgyUnsupported/);
});

test('agy discovery: only a tab that sent Enter adopts, and a restart re-snapshots before --continue', () => {
  const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
  const createPanel = read('src/panel/createPanel.js');
  // Two fresh tabs in one folder: agy creates the conversation at the first
  // prompt, so the tab nobody typed into must not take it.
  assert.match(createPanel, /if \(!entry\._enterSentAt\) return null;/);
  // The snapshot is read from the entry on every poll (restartPty replaces it).
  assert.match(createPanel, /listAntigravitySessions\(entry\.cwd\), entry\._agyBefore, _claimedAgyIds/);
  const restart = read('src/panel/restartPty.js');
  assert.match(restart, /entry\._agyBefore = snapshotAntigravitySessions\(entry\.cwd\);/);
  assert.match(restart, /entry\._enterSentAt = 0;/);
  // A pinned conversation that was trashed is reported, not resumed.
  assert.match(restart, /entry\.isAntigravityResume && !findAntigravityConversationDb\(entry\.sessionId, entry\.cwd\)/);
});

test('writePtyChunked marks when a tab last sent Enter', () => {
  const { writePtyChunked } = require(path.join(process.cwd(), 'src/pty/write'));
  const written: string[] = [];
  const entry: any = { pty: { write: (d: string) => written.push(d) } };
  writePtyChunked(entry, 'typing');
  assert.equal(entry._enterSentAt, undefined);
  writePtyChunked(entry, 'prompt\r');
  assert.ok(entry._enterSentAt > 0);
});

test('cleanup temp workspace', () => {
  process.env.HOME = origHome;
  if (origUserProfile === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = origUserProfile;
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
});
