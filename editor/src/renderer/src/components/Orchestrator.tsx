import type { Governance } from '../governance/useGovernance';

type Tone = 'busy' | 'idle' | 'good' | 'bad' | 'off';

/** What the orchestrator is doing, in a word and a line. */
function statusOf(gov: Governance): { tone: Tone; status: string; detail: string } {
  if (!gov.available) return { tone: 'off', status: 'Offline', detail: 'Agents run in the desktop app' };
  if (gov.running) {
    const live = gov.agents.filter((a) => a.state !== 'done' && a.state !== 'failed');
    const lead = live[0];
    const last = gov.log[gov.log.length - 1];
    return {
      tone: 'busy',
      status: live.length ? `Orchestrating ${live.length} agent${live.length === 1 ? '' : 's'}` : 'Planning',
      detail: lead ? `${lead.kind}: ${lead.state}${lead.detail ? ` · ${lead.detail}` : ''}` : (last?.text ?? 'Reading contracts…'),
    };
  }
  if (gov.info && !gov.info.credentials) return { tone: 'off', status: 'No API key', detail: 'Add one in the Ship panel' };
  if (gov.result) {
    const failed = gov.result.behaviors.filter((b) => b.status !== 'verified').length;
    return gov.result.ok
      ? { tone: 'good', status: 'Idle · last ship verified', detail: `${gov.result.behaviors.length} behavior${gov.result.behaviors.length === 1 ? '' : 's'} in ${gov.result.rounds} round${gov.result.rounds === 1 ? '' : 's'}` }
      : { tone: 'bad', status: 'Idle · last ship failed', detail: gov.result.error ?? `${failed} behavior${failed === 1 ? '' : 's'} not verified` };
  }
  const pending = gov.plan?.nodes.reduce((n, node) => n + node.ops.filter((o) => o.op !== 'keep').length, 0) ?? 0;
  return { tone: 'idle', status: 'Idle', detail: pending ? `${pending} change${pending === 1 ? '' : 's'} ready to ship` : 'Everything shipped' };
}

function money(usd: number): string {
  if (usd === 0) return '$0.00';
  if (usd < 0.01) return '<$0.01';
  return `$${usd.toFixed(usd < 100 ? 2 : 0)}`;
}

/** The orchestrator's mark: a core with agents in orbit. The orbit turns and the core pulses while it works. */
function OrchestratorMark() {
  return (
    <svg className="orch-mark" viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <g className="orch-orbit">
        <ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-24 12 12)" strokeDasharray="2 2.2" opacity="0.55" />
        <circle className="orch-agent a1" cx="21" cy="8" r="1.6" />
        <circle className="orch-agent a2" cx="3" cy="16" r="1.6" />
        <circle className="orch-agent a3" cx="15.5" cy="15.6" r="1.2" />
      </g>
      <g className="orch-core">
        <path className="orch-top" d="m12 6.5 4.5 2.5L12 11.5 7.5 9z" />
        <path className="orch-side" d="M16.5 9v5L12 16.5v-5z" />
        <path d="m12 6.5 4.5 2.5v5L12 16.5 7.5 14V9zM7.5 9l4.5 2.5L16.5 9M12 11.5v5" />
      </g>
    </svg>
  );
}

/** Pinned to the bottom of the Inspector: the orchestrator, its status, and what it has spent. Click to open Ship. */
export function Orchestrator({ gov, onOpen }: { gov: Governance; onOpen: () => void }) {
  const { tone, status, detail } = statusOf(gov);
  const t = gov.spentTokens;
  return (
    <button className={`orchestrator tone-${tone}`} onClick={onOpen} title="Orchestrator: plans ships and directs the node agents. Click to open the Ship panel.">
      <span className="orch-icon">
        <OrchestratorMark />
      </span>
      <span className="orch-text">
        <span className="orch-label">
          Orchestrator
          {gov.info && gov.info.agent !== 'stub' && <span className="orch-model">{gov.info.model}</span>}
        </span>
        <span className="orch-status-label">Current status</span>
        <span className="orch-status">{status}</span>
        <span className="orch-detail">{detail}</span>
      </span>
      <span className="orch-spend" title={`${t.input.toLocaleString()} input + ${t.output.toLocaleString()} output tokens across ships from this editor`}>
        <span className="orch-status-label">$ Used</span>
        <span className="orch-usd">{money(gov.spentUsd)}</span>
        <span className="orch-tokens">{((t.input + t.output) / 1000).toFixed(t.input + t.output < 10000 ? 1 : 0)}k tok</span>
      </span>
    </button>
  );
}
