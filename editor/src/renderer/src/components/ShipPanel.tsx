// The Ship panel: what the orchestrator will do, its node agents at work, and
// what got verified. See GOVERNANCE.md.

import { useEffect, useState } from 'react';
import type { OpKind } from '../../../shared/governance';
import type { Governance } from '../governance/useGovernance';
import { hasKind } from '../model/kinds';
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

export function ShipPanel({ gov, onClose }: { gov: Governance; onClose: () => void }) {
  const { info, plan, running, agents, log, result } = gov;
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
                {info ? (info.agent === 'stub' ? 'Stub agents (AKIMBO_AGENT=stub): no model, deterministic' : `One agent per node · ${info.model}`) : 'Governance needs the desktop app'}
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
                        <span key={o.key} className={`ship-op ${o.op}`} title={o.reason}>
                          <span className="mono">{o.key.split('.')[1]}</span>
                          <span className="ship-op-tag">{OP_LABEL[o.op]}</span>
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

        <footer className="ship-foot">
          <button className="btn" onClick={onClose}>
            {running ? 'Hide' : 'Close'}
          </button>
          {view === 'result' && (
            <button className="btn" onClick={() => gov.reset()} title="Back to the plan">
              Plan again
            </button>
          )}
          <button className="btn primary" disabled={running || !gov.available || !!noCreds || !plan} onClick={() => gov.ship()}>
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
