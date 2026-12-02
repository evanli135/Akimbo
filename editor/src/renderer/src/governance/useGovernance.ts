// Editor side of governance: plan, ship, progress, and the status badges.
//
// Badges are derived, not stored: a behavior is "verified" only if the lockfile
// says so for its *current* contract hash. While a ship runs, the behaviors it
// is working on show "shipping".

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import type { AgentState, Lock, ShipEvent, ShipPlan, ShipResult } from '../../../shared/governance';
import type { Project } from '../model/types';
import type { EditorAction } from '../model/store';
import { buildShipRequest, shipStatus } from './brief';
import { costUsd } from './pricing';

export interface AgentRow {
  kind: string;
  state: AgentState;
  detail?: string;
}

export interface Governance {
  available: boolean;
  info: { agent: 'claude' | 'stub'; model: string; credentials: boolean; source: string } | null;
  plan: ShipPlan | null;
  planError: string | null;
  running: boolean;
  agents: AgentRow[];
  log: { kind?: string; text: string }[];
  result: ShipResult | null;
  refreshPlan: () => void;
  ship: () => void;
  /** Check and save a Claude API key (to ~/.config/akimbo, never the project). Rejects with a readable message. */
  setKey: (key: string) => Promise<void>;
  /** Leave the result view and plan again. */
  reset: () => void;
  /** Dollars spent on agent tokens by ships from this editor (kept across sessions). */
  spentUsd: number;
  /** Tokens across those ships. */
  spentTokens: { input: number; output: number };
}

const SPEND_KEY = 'akimbo.spend.v1';
type Spend = { usd: number; input: number; output: number };
function loadSpend(): Spend {
  try {
    const s = JSON.parse(localStorage.getItem(SPEND_KEY) ?? 'null');
    if (s && typeof s.usd === 'number') return s;
  } catch {
    /* storage unavailable */
  }
  return { usd: 0, input: 0, output: 0 };
}

const api = () => window.akimbo?.governance;

export function useGovernance(project: Project, dispatch: Dispatch<EditorAction>): Governance {
  const [info, setInfo] = useState<Governance['info']>(null);
  const [lock, setLock] = useState<Lock | null>(null);
  const [plan, setPlan] = useState<ShipPlan | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [log, setLog] = useState<Governance['log']>([]);
  const [result, setResult] = useState<ShipResult | null>(null);
  const shippingKeys = useRef<Set<string>>(new Set());
  const [spend, setSpend] = useState<Spend>(loadSpend);
  const model = useRef<string | undefined>(undefined);
  model.current = info?.model;
  // Each finished ship adds its tokens to the running total.
  const addSpend = useCallback((r: ShipResult) => {
    if (!r.tokens.input && !r.tokens.output) return;
    setSpend((s) => {
      const next = { usd: s.usd + costUsd(model.current, r.tokens), input: s.input + r.tokens.input, output: s.output + r.tokens.output };
      try {
        localStorage.setItem(SPEND_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable: the total still shows this session */
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const g = api();
    if (!g) return;
    g.info().then(setInfo, () => setInfo(null));
    g.lock().then(setLock, () => setLock(null));
    return g.onEvent((e: ShipEvent) => {
      if (e.type === 'plan') setPlan(e.plan);
      if (e.type === 'agent') setAgents((xs) => [...xs.filter((x) => x.kind !== e.kind), { kind: e.kind, state: e.state, detail: e.detail }].sort((a, b) => a.kind.localeCompare(b.kind)));
      if (e.type === 'log') setLog((xs) => [...xs.slice(-80), { kind: e.kind, text: e.text }]);
      if (e.type === 'done') setResult(e.result);
    });
  }, []);

  // Badges: lockfile + current contracts (+ live "shipping").
  const statuses = useMemo(() => {
    const s = shipStatus(project, lock);
    for (const k of shippingKeys.current) if (s[k]) s[k] = { status: 'shipping', report: [] };
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.behaviors, project.classes, project.extensions, project.globals, lock, running]);
  useEffect(() => {
    if (api()) dispatch({ type: 'setShipStatus', statuses });
  }, [statuses, dispatch]);

  const refreshPlan = useCallback(() => {
    const g = api();
    if (!g) return;
    setPlanError(null);
    g.plan(buildShipRequest(project)).then(setPlan, (e) => setPlanError(String(e?.message ?? e)));
  }, [project]);

  const ship = useCallback(() => {
    const g = api();
    if (!g || running) return;
    const req = buildShipRequest(project);
    setRunning(true);
    setResult(null);
    setLog([]);
    setAgents([]);
    g.plan(req)
      .then((p) => {
        shippingKeys.current = new Set(p.nodes.flatMap((n) => n.ops.filter((o) => o.op !== 'keep' && o.op !== 'retire').map((o) => o.key)));
        return g.ship(req);
      })
      .then((r) => {
        addSpend(r);
        setResult(r);
      }, (e) => setResult({ ok: false, agent: info?.agent ?? 'claude', behaviors: [], rounds: 0, tokens: { input: 0, output: 0 }, error: String(e?.message ?? e).replace(/^Error invoking remote method 'gov:ship': (Error: )?/, '') }))
      .finally(() => {
        shippingKeys.current = new Set();
        setRunning(false);
        g.lock().then(setLock, () => {});
        g.plan(buildShipRequest(project)).then(setPlan, () => {});
      });
  }, [project, running, info, addSpend]);

  const setKey = useCallback(async (key: string) => {
    const g = api();
    if (!g) throw new Error('Saving a key needs the desktop app');
    try {
      setInfo(await g.setKey(key));
    } catch (e) {
      throw new Error(String((e as Error)?.message ?? e).replace(/^Error invoking remote method 'gov:setKey': (Error: )?/, ''));
    }
  }, []);

  const reset = useCallback(() => {
    setResult(null);
    refreshPlan();
  }, [refreshPlan]);

  return { available: !!api(), info, plan, planError, running, agents, log, result, refreshPlan, ship, setKey, reset, spentUsd: spend.usd, spentTokens: { input: spend.input, output: spend.output } };
}
