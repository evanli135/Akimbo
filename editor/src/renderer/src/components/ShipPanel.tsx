// The Ship panel: what the orchestrator will do, its node agents at work, and
// what got verified. See GOVERNANCE.md.

import { useEffect, useState } from 'react';
import type { OpKind } from '../../../shared/governance';
import type { Governance } from '../governance/useGovernance';
import { hasKind, withProject } from '../model/kinds';
import { validateBehavior } from '../model/validate';
import type { Project } from '../model/types';
import { Icon } from './icons';
import { KindIcon } from './KindIcon';

const OP_LABEL: Record<OpKind, string> = { implement: 'implement', reimplement: 'reimplement', retry: 'retry', keep: 'up to date', move: 'move', retire: 'retire' };

const STATE_LABEL: Record<string, string> = {
  queued: 'queued',
  writing: 'writing code',
  integrating: 'integrating',
  fixing: 'fixing',
  verifying: 'verifying',
  done: 'done',
  failed: 'failed',
};

function NodeName({ kind }: { kind: string }) {
  return (
    <span className="ship-node-name">
      {hasKind(kind) && <KindIcon kind={kind} size={14} />}
      {kind}
    </span>
  );
}

/** Paste a Claude API key once; it's checked, then saved outside the project (~/.config/akimbo). */
function KeyForm({ gov }: { gov: Governance }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    if (!key.trim() || busy) return;
    setBusy(true);
    setError(null);
    gov
      .setKey(key)
      .then(() => setKey(''), (e) => setError(String(e?.message ?? e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className="ship-note bad ship-key">
      <div>Node agents need a Claude API key. It's checked with Anthropic, then saved on this computer only (<code>~/.config/akimbo</code>), never in the project.</div>
      <form
        className="ship-key-row"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input type="password" className="ship-key-input" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
        <button type="submit" className="btn" disabled={!key.trim() || busy}>
          {busy ? 'Checking…' : 'Save key'}
        </button>
      </form>
      {error && <div className="ship-key-error">{error}</div>}
      <small>Or set <code>ANTHROPIC_API_KEY</code>, or start the editor with <code>AKIMBO_AGENT=stub</code> to try the pipeline without a model.</small>
    </div>
  );
}

/**
 * Ship compiles agents' code with Rust. Without it, offer to set up Akimbo's own copy
 * (once, into the app's folder), and on macOS Apple's Command Line Tools for linking.
 */
function ToolchainForm({ gov }: { gov: Governance }) {
  const t = gov.info?.toolchain;
  if (!t || t.ready) return null;
  const setup = gov.setup;
  const needsRust = !t.version || !t.wasm;
  return (
    <div className="ship-note bad ship-key">
      {needsRust && (
        <>
          <div>
            Ship builds your agents' code with Rust{t.version ? ', which needs the browser (wasm) target here' : ''}. Akimbo can set up its own copy, once: about {t.downloadMb} MB on disk, kept in Akimbo's folder. Nothing else on your computer changes.
          </div>
          <div className="ship-key-row">
            <button className="btn" disabled={setup?.busy} onClick={() => void gov.installRust()}>
              {setup?.busy ? 'Setting up…' : 'Set up Rust'}
            </button>
            {setup && <span className={`ship-setup-line${setup.error ? ' error' : ''}`}>{setup.text}</span>}
          </div>
        </>
      )}
      {!t.linker.ok && (
        <>
          <div>{t.linker.hint}</div>
          {t.linker.install === 'xcode' && (
            <div className="ship-key-row">
              <button className="btn" onClick={gov.installXcode}>Install Command Line Tools…</button>
              <small>Apple's installer opens; come back when it's done.</small>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Contract errors that would only waste an agent run: Ship waits until they're fixed. */
function contractErrors(project: Project): string[] {
  return withProject(project, () =>
    Object.entries(project.behaviors).flatMap(([kind, list]) =>
      list.filter((b) => !b.draft).flatMap((b) => validateBehavior(kind, b, project).filter((i) => i.level === 'error').map((i) => `${kind}.${b.name}: ${i.message}`)),
    ),
  );
}

export function ShipPanel({ gov, project, onClose }: { gov: Governance; project: Project; onClose: () => void }) {
  const { info, plan, running, agents, log, result } = gov;
  const blockers = contractErrors(project);
  const [showLinks, setShowLinks] = useState<string | null>(null);

  // Re-plan as the project changes while the panel is open (refreshPlan changes with the project).
  useEffect(() => {
    if (running || result) return;
    const t = setTimeout(gov.refreshPlan, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gov.refreshPlan, running]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const work = plan?.work ?? 0;
  const nodes = [...(plan?.nodes ?? [])].sort((a, b) => Number(b.agent) - Number(a.agent) || a.kind.localeCompare(b.kind));
  const noCreds = info && !info.credentials;
  const noRust = !!info?.toolchain && !info.toolchain.ready;
  const view = running ? 'running' : result ? 'result' : 'plan';

  return (
    <div className="ship-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="ship-panel" role="dialog" aria-label="Ship">
        <header className="ship-head">
          <div className="ship-title">
            <Icon name="ship" size={20} />
            <div>
              <div className="panel-title">Ship</div>
              <small>
                {info ? (info.agent === 'stub' ? 'Stub agents (AKIMBO_AGENT=stub): no model, deterministic' : `One agent per node · ${info.model}${info.escalation ? `, ${info.escalation} if a fix fails` : ''}`) : 'Governance needs the desktop app'}
              </small>
            </div>
          </div>
          <button className="icon-btn sm" title="Close (Esc)" onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </header>

        <div className="ship-body">
          {!gov.available && <div className="ship-note bad">The orchestrator runs in Electron's main process. Open the editor app to ship.</div>}
          {noCreds && <KeyForm gov={gov} />}
          <ToolchainForm gov={gov} />
          {gov.planError && <div className="ship-note bad">{gov.planError}</div>}

          {view === 'plan' && plan && (
            <>
              <p className="ship-lede">
                {work === 0
                  ? 'Every behavior is shipped against its current contract. Shipping now re-verifies the whole game.'
                  : (() => {
                      const agents = nodes.filter((n) => n.agent).length;
                      const moves = nodes.reduce((m, n) => m + n.ops.filter((o) => o.op === 'move').length, 0);
                      const parts = [
                        agents ? `start ${agents} node agent${agents === 1 ? '' : 's'} for ${work - moves} behavior${work - moves === 1 ? '' : 's'}` : '',
                        moves ? `move ${moves} behavior${moves === 1 ? '' : 's'} to ${moves === 1 ? 'its' : 'their'} renamed class (no agent)` : '',
                      ].filter(Boolean);
                      return `The orchestrator will ${parts.join(' and ')}, then build and verify everything together.`;
                    })()}
              </p>
              <ul className="ship-nodes">
                {nodes.map((n) => (
                  <li key={n.kind} className={`ship-node ${n.agent ? 'has-agent' : ''}`}>
                    <div className="ship-node-row">
                      <NodeName kind={n.kind} />
                      {n.agent ? (
                        <span className="ship-agent-badge">
                          <Icon name="agent" size={14} /> agent
                        </span>
                      ) : (
                        <span className="ship-muted">no agent needed</span>
                      )}
                      {n.links.length > 0 && (
                        <button className="ship-link-btn" onClick={() => setShowLinks(showLinks === n.kind ? null : n.kind)} title="Cross-node context the orchestrator gives this node's agent">
                          <Icon name="link" size={14} /> {n.links.length}
                        </button>
                      )}
                    </div>
                    <div className="ship-ops">
                      {n.ops.map((o) => (
                        <span key={o.key} className={`ship-op ${o.op}`} title={o.op === 'keep' ? `${OP_LABEL.keep}: ${o.reason}` : o.reason}>
                          <i className="ship-op-mark" />
                          <span className="ship-op-name">{o.key.split('.')[1]}</span>
                          {o.op !== 'keep' && <span className="ship-op-tag">{OP_LABEL[o.op]}</span>}
                        </span>
                      ))}
                    </div>
                    {showLinks === n.kind && (
                      <ul className="ship-links">
                        {n.links.map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}

          {view === 'running' && (
            <>
              <ul className="ship-agents">
                {agents.length === 0 && <li className="ship-muted">Planning and staging the engine…</li>}
                {agents.map((a) => (
                  <li key={a.kind} className={`ship-agent ${a.state}`}>
                    <NodeName kind={a.kind} />
                    <span className="ship-state">
                      <span className="status-dot" />
                      {STATE_LABEL[a.state]}
                    </span>
                    {a.detail && <span className="ship-detail">{a.detail}</span>}
                  </li>
                ))}
              </ul>
              <Log log={log} />
            </>
          )}

          {view === 'result' && result && (
            <>
              {result.error ? (
                <div className="ship-note bad">{result.error}</div>
              ) : (
                <p className="ship-lede">
                  {result.ok ? 'Shipped. Every behavior is verified.' : `${result.behaviors.filter((b) => b.status !== 'verified').length} behavior(s) not verified; the rest shipped.`}{' '}
                  <span className="ship-muted">
                    {result.rounds} fix round{result.rounds === 1 ? '' : 's'}
                    {result.agent === 'claude' && ` · ${result.tokens.input.toLocaleString()} in / ${result.tokens.output.toLocaleString()} out tokens`}
                  </span>
                </p>
              )}
              <ul className="ship-results">
                {[...result.behaviors]
                  .sort((a, b) => Number(a.status === 'verified') - Number(b.status === 'verified') || a.key.localeCompare(b.key))
                  .map((b) => (
                    <li key={b.key}>
                      <div className="ship-result-row">
                        <span className="mono">{b.key}</span>
                        <span className={`status-pill ${b.status}`}>
                          <span className="status-dot" />
                          {b.status === 'verified' ? 'Verified' : b.status === 'failing' ? 'Failing' : 'Not shipped'}
                        </span>
                        {b.unexercised && (
                          <span className="ship-untested" title="Verification played the stage with every bound input, but nothing made this behavior run, so only its compile was checked">
                            never ran
                          </span>
                        )}
                      </div>
                      {b.report.length > 0 && (
                        <pre className="ship-report">{b.report.map((r) => (r.length > 600 ? `${r.slice(0, 600)}…` : r)).join('\n')}</pre>
                      )}
                    </li>
                  ))}
              </ul>
              <Log log={log} />
            </>
          )}
        </div>

        {blockers.length > 0 && !running && (
          <div className="ship-blockers">
            <b>Fix {blockers.length === 1 ? 'this contract' : `these ${blockers.length} contracts`} first.</b> An agent can't fix a contract, so shipping it would only spend a run.
            <ul>
              {blockers.slice(0, 8).map((b) => (
                <li key={b}>{b}</li>
              ))}
              {blockers.length > 8 && <li>…and {blockers.length - 8} more</li>}
            </ul>
          </div>
        )}
        <footer className="ship-foot">
          <button className="btn" onClick={onClose}>
            {running ? 'Hide' : 'Close'}
          </button>
          {view === 'result' && (
            <button className="btn" onClick={() => gov.reset()} title="Back to the plan">
              Plan again
            </button>
          )}
          <button className="btn primary" disabled={running || !gov.available || !!noCreds || noRust || !plan || blockers.length > 0} onClick={() => gov.ship()}>
            <Icon name="ship" size={18} />
            {running ? 'Shipping…' : work > 0 ? `Ship ${work} behavior${work === 1 ? '' : 's'}` : 'Re-verify'}
          </button>
        </footer>
      </section>
    </div>
  );
}

function Log({ log }: { log: Governance['log'] }) {
  if (!log.length) return null;
  return (
    <div className="ship-log">
      {log.map((l, i) => (
        <div key={i}>
          {l.kind && <span className="ship-log-kind">{l.kind}</span>}
          {l.text}
        </div>
      ))}
    </div>
  );
}
