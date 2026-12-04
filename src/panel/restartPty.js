// @module panel/restartPty — restart Claude CLI in same panel keeping cols/rows/sessionId.
// Reuses createContextParser; safer than spawning a fresh parser per chunk.

const vscode = require('vscode');
const state = require('../state');
const { t } = require('../i18n');
const { resolveClaudeCli, resolveKiroCli, resolveAntigravityCli, resolveCodexCli, resolveGrokCli, resolveGjcCli, resolveChiefCli } = require('../pty/resolveCli');
const { findCodexSessionPath, findGrokSessionPath, findGrokEventsPath, findGjcSessionPath, findAntigravityConversationDb, snapshotAntigravitySessions } = require('../lib/sessionJsonl');
const { readAgentTurnState } = require('../lib/agentTurnState');
const { prepareProjectSessionEnvironment } = require('../lib/projectSessions');
const { clearCodexDaemonPidsFor } = require('../lib/codexDaemonPid');
const { loadNodePty } = require('../pty/loadNodePty');
const { killPtyProcess } = require('../pty/kill');
const { createContextParser } = require('../pty/contextParser');
const { saveSessions } = require('../store/sessionManager');
const { setTabIcon, updateStatusBar, setIdleIcon, startAttentionBlink } = require('./statusIndicator');
const { setPanelTitle } = require('./panelTitle');
const { detectShellRunning } = require('../lib/shellRunningDetect');
const { claudeEffortArgs } = require('../lib/claudeEffort');
const { applyAgentCliEnv, claudeHookArgs } = require('../handlers/agentCli');
const { pendingAfterOutput, outputRunStart, isSustainedRun } = require('../lib/agentNotify');
const { sendPtyChunkPaced } = require('../lib/ptyChunk');

const IDLE_DELAY_MS = 3000;

function restartPty(entry, panel, context, extensionPath) {
  if (entry._restarting) return;
  entry._restarting = true;

  let pty;
  try {
    pty = loadNodePty();
  } catch (e) {
    entry._restarting = false;
    vscode.window.showErrorMessage(t('nodePtyFail') + e.message);
    return;
  }

  // Restart with the PANEL's OWN agent, never the global default. Reading the
  // claudeCodeLauncher.agent setting here (the original code) respawned a
  // kiro/antigravity/gjc tab as whatever the global default was — e.g. a Claude
  // tab restarted while the default is gjc ran `gjc --resume <claude-id>`.
  // entry.agent is set by createPanel for every panel; legacy agent-less
  // entries predate the field and were always Claude.
  const agent = entry.agent || 'claude';
  let shell, args, extraEnv = {};
  if (agent === 'kiro') {
    const resolvedKiro = resolveKiroCli();
    if (!resolvedKiro) {
      entry._restarting = false;
      vscode.window.showErrorMessage('Kiro CLI (kiro-cli) not found.');
      return;
    }
    shell = resolvedKiro.shell;
    // kiro resume args, same precedence as createPanel: a Tree-resumed panel
    // (entry.isKiroResume, real kiro id) restarts via --resume-id; otherwise
    // --resume (cwd-latest) for a known sessionId, or a fresh ['chat'].
    const kiroArgs = entry.isKiroResume
      ? ['chat', '--resume-id', entry.sessionId]
      : (entry.sessionId ? ['chat', '--resume'] : ['chat']);
    // --trust-all-tools (opt-in): let Kiro use any tool without per-call
    // confirmation. Flag order after the chat subcommand is not significant.
    if (!entry.noPermissionBypass && vscode.workspace.getConfiguration('claudeCodeLauncher').get('kiro.trustAllTools', false)) {
      kiroArgs.push('--trust-all-tools');
    }
    args = [...resolvedKiro.args, ...kiroArgs];
  } else if (agent === 'antigravity') {
    const resolvedAgy = resolveAntigravityCli();
    if (!resolvedAgy) {
      entry._restarting = false;
      vscode.window.showErrorMessage('Antigravity CLI (agy) not found.');
      return;
    }
    shell = resolvedAgy.shell;
    // agy resume args, same precedence as createPanel: Tree-resume (real agy id)
    // → --conversation <id>; known sessionId (auto-restore) → --continue;
    // neither → [] (fresh session).
    // Same as createPanel: a pinned conversation that is gone was trashed or
    // cleaned up; agy would only exit with `conversation "<id>" not found`.
    if (entry.isAntigravityResume && !findAntigravityConversationDb(entry.sessionId, entry.cwd)) {
      vscode.window.showWarningMessage(`This Antigravity conversation is not on this machine — it was moved to Trash, cleaned up, or started on another device (${entry.sessionId}).`);
      entry._restarting = false;
      return;
    }
    const agyArgs = entry.isAntigravityResume
      ? ['--conversation', entry.sessionId]
      : (entry.sessionId ? ['--continue'] : []);
    // Not pinned yet and now continuing the folder's latest conversation: let
    // the reader's discovery adopt the one agy goes on with (createPanel). The
    // snapshot and the Enter mark restart with this spawn, so a conversation
    // the previous run created (and exited before it was pinned) is the one
    // --continue resumes and the tab adopts once it moves on.
    if (!entry.isAntigravityResume && entry.sessionId) {
      entry._agyContinue = true;
      entry._agyBefore = snapshotAntigravitySessions(entry.cwd);
      entry._enterSentAt = 0;
    }
    if (!entry.noPermissionBypass && vscode.workspace.getConfiguration('claudeCodeLauncher').get('antigravity.trustAllTools', false)) {
      agyArgs.push('--dangerously-skip-permissions');
    }
    args = [...resolvedAgy.args, ...agyArgs];
  } else if (agent === 'codex') {
    const resolvedCodex = resolveCodexCli();
    if (!resolvedCodex) {
      entry._restarting = false;
      vscode.window.showErrorMessage('Codex CLI (codex) not found.');
      return;
    }
    shell = resolvedCodex.shell;
    extraEnv = resolvedCodex.env || {};
    // codex resume args, same precedence as createPanel: Tree-resume (real
    // rollout UUID) → resume <id>; known sessionId (auto-restore) → resume
    // --last; neither → [] (fresh TUI session).
    const codexArgs = (entry.isCodexResume || (entry.sessionId && findCodexSessionPath(entry.sessionId, null, entry.cwd)))
      ? ['resume', entry.sessionId]
      : (entry.sessionId ? ['resume', '--last'] : []);
    // --dangerously-bypass-approvals-and-sandbox (opt-in via codex.trustAllTools),
    // same as createPanel: skip all approval prompts + sandbox. Global flag, so
    // it works after the resume subcommand too.
    if (!entry.noPermissionBypass && vscode.workspace.getConfiguration('claudeCodeLauncher').get('codex.trustAllTools', false)) {
      codexArgs.push('--dangerously-bypass-approvals-and-sandbox');
    }
    if (entry.noPermissionBypass) codexArgs.push('--sandbox', 'workspace-write', '--ask-for-approval', 'on-request');
    args = [...resolvedCodex.args, ...codexArgs];
  } else if (agent === 'grok') {
    const resolvedGrok = resolveGrokCli();
    if (!resolvedGrok) {
      entry._restarting = false;
      vscode.window.showErrorMessage('Grok CLI (grok) not found.');
      return;
    }
    shell = resolvedGrok.shell;
    // grok resume args, same precedence as createPanel: exact real id →
    // --resume <id>; known placeholder id → --resume (cwd-latest); neither →
    // fresh TUI session.
    const grokArgs = (entry.isGrokResume || (entry.sessionId && findGrokSessionPath(entry.sessionId, null, entry.cwd)))
      ? ['--resume', entry.sessionId]
      : (entry.sessionId ? ['--resume'] : []);
    if (!entry.noPermissionBypass && vscode.workspace.getConfiguration('claudeCodeLauncher').get('grok.trustAllTools', false)) {
      grokArgs.push('--always-approve');
    }
    args = [...resolvedGrok.args, ...grokArgs];
  } else if (agent === 'gjc') {
    const resolvedGjc = resolveGjcCli();
    if (!resolvedGjc) {
      entry._restarting = false;
      vscode.window.showErrorMessage('Gajae Code CLI (gjc) not found.');
      return;
    }
    shell = resolvedGjc.shell;
    // gjc resume args, same precedence as createPanel: a resolvable id (Tree-
    // resume / pinned fresh) → resume the EXACT jsonl by PATH (`gjc -r <path>`);
    // a known placeholder id → `gjc -c` (cwd-latest); neither → fresh session.
    const gjcResumePath = (entry.isGjcResume || (entry.sessionId && findGjcSessionPath(entry.sessionId, null, entry.cwd)))
      ? findGjcSessionPath(entry.sessionId, null, entry.cwd)
      : null;
    // v3.27.0: same as createPanel — a pinned session that is gone was
    // trashed or deleted; `gjc -c` would continue some other session.
    if (entry.isGjcResume && !gjcResumePath) {
      vscode.window.showWarningMessage(`This Gajae (gjc) session is no longer on disk — it was moved to Trash or deleted (${entry.sessionId}).`);
      entry._restarting = false;
      return;
    }
    const gjcArgs = gjcResumePath ? ['-r', gjcResumePath]
      : (entry.sessionId ? ['-c'] : []);
    // Profile/model/thinking only on a fresh restart (no sessionId) — a resume
    // restores the session's own choice. Claude's --effort is never passed to
    // gjc.
    if (!entry.sessionId) {
      const gjcCfg = vscode.workspace.getConfiguration('claudeCodeLauncher');
      const gjcProfile = (gjcCfg.get('gjc.profile', '') || '').trim();
      if (gjcProfile) gjcArgs.push('--mpreset', gjcProfile);
      const gjcModel = (gjcCfg.get('gjc.model', '') || '').trim();
      if (gjcModel) gjcArgs.push('--model', gjcModel);
      const gjcThinking = (gjcCfg.get('gjc.thinking', '') || '').trim();
      if (gjcThinking) gjcArgs.push('--thinking', gjcThinking);
    }
    args = [...resolvedGjc.args, ...gjcArgs];
  } else if (agent === 'chief') {
    const resolvedChief = resolveChiefCli();
    if (!resolvedChief) {
      entry._restarting = false;
      vscode.window.showErrorMessage('Chief launcher wrapper is missing from this extension install. Reinstall CLI Launcher for Claude.');
      return;
    }
    shell = resolvedChief.shell;
    extraEnv = resolvedChief.env || {};
    const hadSessionId = !!entry.sessionId;
    if (!entry.sessionId) entry.sessionId = require('crypto').randomUUID();
    const chiefArgs = hadSessionId
      ? ['--resume', entry.sessionId]
      : ['--session-id', entry.sessionId];
    args = [...resolvedChief.args, ...chiefArgs, '--cwd', entry.cwd];
  } else {
    // agent === 'claude' (default) — original logic preserved
    const resolved = resolveClaudeCli();
    if (!resolved) {
      entry._restarting = false;
      vscode.window.showErrorMessage('Claude Code CLI not found.');
      return;
    }
    shell = resolved.shell;
    const claudeCfg = vscode.workspace.getConfiguration('claudeCodeLauncher');
    const bypassPermissions = !entry.noPermissionBypass && claudeCfg.get('claude.bypassPermissions', false);
    args = [...resolved.args, ...(entry.sessionId ? ['--resume', entry.sessionId] : []), ...claudeEffortArgs(claudeCfg), ...(bypassPermissions ? ['--dangerously-skip-permissions'] : []), ...(entry.noPermissionBypass ? ['--permission-mode', 'default'] : []), ...claudeHookArgs()];
  }

  // Kill old PTY before spawning new one to prevent orphaned processes.
  // Detach its data listener first — the kill flushes ConPTY's buffered
  // output, which would otherwise land in the old onData handler.
  if (entry._ptyDataSub) {
    try { entry._ptyDataSub.dispose(); } catch (_) {}
    entry._ptyDataSub = null;
  }
  if (entry.pty) {
    killPtyProcess(entry.pty);
    entry.pty = null;
  }
  entry._recentTail = '';   // fresh run — don't let the prior session's prompt
  entry._promptSig = null;  // footer satisfy the idle prompt-affordance check
  if (entry.idleTimer) { clearTimeout(entry.idleTimer); entry.idleTimer = null; }
  entry._disposed = false;
  // v3.28.0: the new process proves its hooks afresh (the setting may be off
  // now, or the agent CLI down) — until then the tab guesses again.
  entry._hookSignals = false;
  entry._pendingDone = null;
  entry._turnAnnounced = false;
  entry._agentFlagged = false;
  entry._lastTurnEndT = null;
  entry._lastHookPromptAt = 0;

  try {
    const sessionEnv = { ...prepareProjectSessionEnvironment(agent, entry.cwd, process.env), ...extraEnv };
    // A daemon.pid left from before a reboot (lib/codexDaemonPid).
    if (agent === 'codex') clearCodexDaemonPidsFor(sessionEnv, entry.cwd);
    applyAgentCliEnv(sessionEnv, { tabId: entry.tabId, agent, cwd: entry.cwd });
    const ptyProcess = pty.spawn(shell, args, {
      name: 'xterm-256color',
      cols: entry._lastCols || 120,
      rows: entry._lastRows || 30,
      cwd: entry.cwd,
      env: { ...sessionEnv, FORCE_COLOR: '1', COLORFGBG: '15;0' }
    });

    entry.pty = ptyProcess;
    entry.state = 'running';
    setTabIcon(panel, 'running', extensionPath);
    setPanelTitle(entry);
    try { panel.webview.postMessage({ type: 'state', state: 'running' }); } catch (_) {}
    saveSessions();
    updateStatusBar();
    entry._restarting = false;

    // Re-attach PTY events with fresh parser instance
    const thisPty = ptyProcess;
    const contextParser = createContextParser();
    entry._ptyDataSub = ptyProcess.onData(data => {
      if (entry._disposed || entry.pty !== thisPty) return; // disposed/stale handler guard
      sendPtyChunkPaced(panel, data, entry);

      const usage = contextParser.feed(data, entry);
      if (usage) {
        try { panel.webview.postMessage({ type: 'context-usage', ...usage }); } catch (_) {}
      }

      // v3.5.2: mirror createPanel — record background-shell hint for blue dot.
      const bgShells = detectShellRunning(data);
      if (bgShells != null) {
        entry._bgShells = bgShells;
        entry._bgShellsAt = Date.now();
      }

      let grokTurnComplete = false;
      if (entry.agent === 'grok') {
        try {
          grokTurnComplete = readAgentTurnState('grok', findGrokEventsPath(entry.sessionId, null, entry.cwd)).state === 'complete';
        } catch (_) {}
      }

      // v3.28.0: hook tabs (see createPanel): sustained output cancels a
      // pending Stop; an agent-set flag survives Claude's redraws.
      const outAt = Date.now();
      entry._outputRunStart = outputRunStart(entry._outputRunStart, entry._lastOutputAt, outAt);
      entry._lastOutputAt = outAt;
      if (entry._pendingDone) entry._pendingDone = pendingAfterOutput(entry._pendingDone, outAt);
      if (entry._hookSignals && isSustainedRun(entry._outputRunStart, outAt)) {
        entry._agentFlagged = false;
        entry._turnAnnounced = false;
      }
      const hookFlagged = entry._hookSignals && entry._agentFlagged && entry.state === 'needs-attention';

      if (!grokTurnComplete && !hookFlagged && entry.state !== 'running' && entry.state !== 'done' && entry.state !== 'error') {
        entry.state = 'running';
        setTabIcon(panel, 'running', extensionPath);
        try { panel.webview.postMessage({ type: 'state', state: 'running' }); } catch (_) {}
        updateStatusBar();
      }

      if (grokTurnComplete) {
        if (entry.state === 'running') {
          if (entry.idleTimer) clearTimeout(entry.idleTimer);
          entry.idleTimer = setTimeout(() => {
            if (entry._disposed) return;
            if (!entry.pty || entry.state === 'done' || entry.state === 'error') return;
            if (entry.state !== 'running') return;
            if (panel.active) {
              entry.state = 'waiting';
              setIdleIcon(panel, entry, extensionPath);
              try { panel.webview.postMessage({ type: 'state', state: 'waiting' }); } catch (_) {}
            } else {
              entry.state = 'needs-attention';
              setTabIcon(panel, 'done', extensionPath);
              try { panel.webview.postMessage({ type: 'state', state: 'needs-attention' }); } catch (_) {}
              try { panel.webview.postMessage({ type: 'notify' }); } catch (_) {}
              startAttentionBlink(panel, entry, extensionPath);
            }
            updateStatusBar();
            state.refreshSessionTrees();
          }, 0);
        }
      } else {
        if (entry.idleTimer) clearTimeout(entry.idleTimer);
        entry.idleTimer = setTimeout(() => {
          if (entry._disposed) return;
          if (!entry.pty || entry.state === 'done' || entry.state === 'error') return;
          // v3.28.0: the quiet after a Stop confirms it (createPanel).
          if (entry._pendingDone && entry._settleHookTab) { entry._settleHookTab(); return; }
          // An agent-set flag stays until focus / a new turn.
          if (entry._hookSignals && entry._agentFlagged && entry.state === 'needs-attention') return;
          // Otherwise quiet only turns the icon idle in a hook tab; it never
          // flags it (see createPanel onOutputSettled).
          if (panel.active || entry._hookSignals) {
            entry.state = 'waiting';
            setIdleIcon(panel, entry, extensionPath);
            try { panel.webview.postMessage({ type: 'state', state: 'waiting' }); } catch (_) {}
          } else {
            entry.state = 'needs-attention';
            setTabIcon(panel, 'done', extensionPath);
            try { panel.webview.postMessage({ type: 'state', state: 'needs-attention' }); } catch (_) {}
            try { panel.webview.postMessage({ type: 'notify' }); } catch (_) {}
            startAttentionBlink(panel, entry, extensionPath);
          }
          updateStatusBar();
          state.refreshSessionTrees();
        }, IDLE_DELAY_MS);
      }
    });

    ptyProcess.onExit(({ exitCode }) => {
      if (entry.pty !== thisPty) return; // stale handler guard
      if (entry.idleTimer) clearTimeout(entry.idleTimer);
      const isSuccess = exitCode === 0 || exitCode === null || exitCode === undefined;
      entry.state = isSuccess ? 'done' : 'error';
      entry.pty = null;
      saveSessions();
      updateStatusBar();

      if (!entry._disposed) {
        if (isSuccess) {
          setTabIcon(panel, 'done', extensionPath);
          setPanelTitle(entry, { suffix: t('suffixDone') });
          try { panel.webview.postMessage({ type: 'state', state: 'done' }); } catch (_) {}
        } else {
          setTabIcon(panel, 'error', extensionPath);
          setPanelTitle(entry, { suffix: t('suffixError').replace('{0}', exitCode) });
          try { panel.webview.postMessage({ type: 'state', state: 'error' }); } catch (_) {}
        }
        try { panel.webview.postMessage({ type: 'process-exited', exitCode, canResume: !!entry.sessionId }); } catch (_) {}
      }
    });

  } catch (e) {
    entry._restarting = false;
    vscode.window.showErrorMessage(t('restartFail') + e.message);
  }
}

module.exports = { restartPty };
