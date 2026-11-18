'use client';

import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  Coins,
  Cpu,
  Database,
  Flame,
  Gauge,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  Zap,
} from 'lucide-react';
import type {
  BreakerTransitionEvent,
  CircuitBreakerSnapshot,
  CircuitState,
  FinOpsPolicy,
  FinOpsSnapshot,
  ProviderCostBreakdown,
  ProviderId,
  TokenBucketSnapshot,
} from '@/kernel/types';

export interface FinOpsAndBreakerPanelProps {
  finops: FinOpsSnapshot;
  activePolicy: FinOpsPolicy;
  onChangePolicy: (policy: FinOpsPolicy) => void;
  circuitBreakers: CircuitBreakerSnapshot[];
  recentTransitions: BreakerTransitionEvent[];
  tokenBuckets: TokenBucketSnapshot[];
  semanticCacheSize: number;
  onTripBreaker: (provider: ProviderId) => void;
  onResetBreaker: (provider: ProviderId) => void;
  onTestTokenBucket?: (provider: ProviderId) => void;
  onClearCache?: () => void;
}

const PROVIDER_ORDER: readonly ProviderId[] = [
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'groq',
  'ollama',
];

const KNOWN_PROVIDER_SET = new Set<string>(PROVIDER_ORDER);

const PROVIDER_META: Record<
  ProviderId,
  { label: string; short: string; accentClass: string; dotClass: string }
> = {
  anthropic: {
    label: 'Anthropic Claude',
    short: 'ANTHROPIC',
    accentClass: 'text-amber-300',
    dotClass: 'bg-amber-400',
  },
  openai: {
    label: 'OpenAI GPT',
    short: 'OPENAI',
    accentClass: 'text-emerald-300',
    dotClass: 'bg-emerald-400',
  },
  google: {
    label: 'Google Gemini',
    short: 'GOOGLE',
    accentClass: 'text-cyan-300',
    dotClass: 'bg-cyan-400',
  },
  deepseek: {
    label: 'DeepSeek V3/R1',
    short: 'DEEPSEEK',
    accentClass: 'text-indigo-300',
    dotClass: 'bg-indigo-400',
  },
  groq: {
    label: 'Groq LPU',
    short: 'GROQ',
    accentClass: 'text-rose-300',
    dotClass: 'bg-rose-400',
  },
  ollama: {
    label: 'Ollama Local',
    short: 'OLLAMA',
    accentClass: 'text-slate-200',
    dotClass: 'bg-slate-400',
  },
};

const POLICY_OPTIONS: ReadonlyArray<{
  id: FinOpsPolicy;
  label: string;
  hint: string;
}> = [
  { id: 'COST_SAVER', label: 'Cost Saver', hint: 'TokenDiet + Economy/Local' },
  { id: 'BALANCED', label: 'Balanced', hint: 'Optimal Cost / Latency' },
  { id: 'ULTRA_REASONING', label: 'Ultra Reasoning', hint: 'Frontier Quality' },
];

const BREAKER_BADGE_STYLES: Record<
  CircuitState,
  {
    badge: string;
    cardGlow: string;
    dot: string;
    label: string;
  }
> = {
  CLOSED: {
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40',
    cardGlow: 'border-slate-800/90 hover:border-emerald-500/35',
    dot: 'bg-emerald-400',
    label: 'CLOSED',
  },
  HALF_OPEN: {
    badge: 'bg-amber-500/15 text-amber-300 border-amber-400/45',
    cardGlow: 'border-amber-500/40 nexus-glow-amber',
    dot: 'bg-amber-400 animate-pulse',
    label: 'HALF_OPEN',
  },
  OPEN: {
    badge: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
    cardGlow: 'border-rose-500/50 nexus-glow-rose',
    dot: 'bg-rose-500 animate-ping',
    label: 'OPEN',
  },
};

function resolveProviderId(key: string): ProviderId | null {
  const normalized = key.trim().toLowerCase().replace(/^provider:/, '');
  return KNOWN_PROVIDER_SET.has(normalized) ? (normalized as ProviderId) : null;
}

function getProviderDisplay(key: string): {
  label: string;
  short: string;
  dotClass: string;
  accentClass: string;
} {
  const pid = resolveProviderId(key);
  if (pid) {
    return PROVIDER_META[pid];
  }
  return {
    label: key,
    short: key.toUpperCase(),
    dotClass: 'bg-cyan-400',
    accentClass: 'text-cyan-300',
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function formatUsd(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (safe === 0) return '$0.00';
  if (safe < 0.01) return `$${safe.toFixed(4)}`;
  if (safe < 10) return `$${safe.toFixed(3)}`;
  return `$${safe.toFixed(2)}`;
}

function formatTokens(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(2)}M`;
  if (safe >= 1_000) return `${(safe / 1_000).toFixed(1)}K`;
  return `${safe}`;
}

function formatLatency(ms: number): string {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (safe === 0) return '0 ms';
  if (safe < 1) return `${safe.toFixed(2)} ms`;
  if (safe < 1000) return `${Math.round(safe)} ms`;
  return `${(safe / 1000).toFixed(2)} s`;
}

function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function StatePillIcon({ state }: { state: CircuitState }) {
  if (state === 'CLOSED') {
    return <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />;
  }
  if (state === 'HALF_OPEN') {
    return <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />;
  }
  return <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />;
}

export function FinOpsAndBreakerPanel({
  finops,
  activePolicy,
  onChangePolicy,
  circuitBreakers,
  recentTransitions,
  tokenBuckets,
  semanticCacheSize,
  onTripBreaker,
  onResetBreaker,
  onTestTokenBucket,
  onClearCache,
}: FinOpsAndBreakerPanelProps) {
  const cacheHitRatePct = useMemo(() => {
    if (finops.totalRequests > 0) {
      return clamp((finops.cacheHits / finops.totalRequests) * 100, 0, 100);
    }
    return clamp(finops.cacheHitRatePct ?? 0, 0, 100);
  }, [finops.cacheHits, finops.totalRequests, finops.cacheHitRatePct]);

  const tokenSavingsPct = useMemo(() => {
    if (finops.totalRawTokens <= 0) return 0;
    return clamp(
      (finops.totalSavedTokens / finops.totalRawTokens) * 100,
      0,
      100
    );
  }, [finops.totalSavedTokens, finops.totalRawTokens]);

  const budgetRemainingPct = useMemo(() => {
    if (finops.dailyBudgetUsd <= 0) return 0;
    return clamp(
      (finops.remainingBudgetUsd / finops.dailyBudgetUsd) * 100,
      0,
      100
    );
  }, [finops.remainingBudgetUsd, finops.dailyBudgetUsd]);

  const actualSpendRatioPct = useMemo(() => {
    if (finops.totalBaselineUsd <= 0) return 0;
    return clamp(
      (finops.totalSpendUsd / finops.totalBaselineUsd) * 100,
      0,
      100
    );
  }, [finops.totalSpendUsd, finops.totalBaselineUsd]);

  const effectiveSavingsPct = useMemo(() => {
    if (finops.totalBaselineUsd > 0) {
      return clamp(
        (finops.totalSavedUsd / finops.totalBaselineUsd) * 100,
        0,
        100
      );
    }
    return clamp(finops.savingsPct ?? 0, 0, 100);
  }, [finops.totalSavedUsd, finops.totalBaselineUsd, finops.savingsPct]);

  const providerRows = useMemo<ProviderCostBreakdown[]>(() => {
    const map = finops.byProvider ?? ({} as Record<ProviderId, ProviderCostBreakdown>);
    return PROVIDER_ORDER.map((provider) => {
      const existing = map[provider];
      if (existing) return existing;
      return {
        provider,
        requests: 0,
        cacheHits: 0,
        failures: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalCostUsd: 0,
        savedCostUsd: 0,
        avgLatencyMs: 0,
      };
    }).sort(
      (a, b) =>
        b.requests - a.requests ||
        b.totalCostUsd - a.totalCostUsd ||
        PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider)
    );
  }, [finops.byProvider]);

  const sortedBreakers = useMemo(() => {
    return [...circuitBreakers].sort((a, b) => {
      const pa = resolveProviderId(a.key);
      const pb = resolveProviderId(b.key);
      const ia = pa ? PROVIDER_ORDER.indexOf(pa) : 99;
      const ib = pb ? PROVIDER_ORDER.indexOf(pb) : 99;
      return ia - ib || a.key.localeCompare(b.key);
    });
  }, [circuitBreakers]);

  const sortedBuckets = useMemo(() => {
    return [...tokenBuckets].sort((a, b) => {
      const pa = resolveProviderId(a.key);
      const pb = resolveProviderId(b.key);
      const ia = pa ? PROVIDER_ORDER.indexOf(pa) : 99;
      const ib = pb ? PROVIDER_ORDER.indexOf(pb) : 99;
      return ia - ib || a.key.localeCompare(b.key);
    });
  }, [tokenBuckets]);

  const orderedTransitions = useMemo(() => {
    return [...recentTransitions]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 8);
  }, [recentTransitions]);

  const openBreakerCount = useMemo(
    () => sortedBreakers.filter((b) => b.state === 'OPEN').length,
    [sortedBreakers]
  );

  const budgetBarClass =
    budgetRemainingPct > 50
      ? 'from-emerald-400 to-cyan-400'
      : budgetRemainingPct > 20
        ? 'from-amber-400 to-amber-500'
        : 'from-rose-500 to-amber-500';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* =====================================================================
          1. FINOPS EXECUTIVE CARD
      ===================================================================== */}
      <section className="xl:col-span-5 nexus-panel rounded-xl p-4 flex flex-col gap-4 border border-slate-800/90">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/10 border border-cyan-400/30 text-cyan-400">
              <Coins className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
                FinOps &amp; TokenDiet Ledger
              </h2>
              <p className="text-[11px] text-slate-400">
                {finops.totalRequests.toLocaleString()} requests ·{' '}
                {finops.failovers} failovers · {finops.rateLimited} throttled
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-400/30 px-2.5 py-1 text-xs font-mono font-semibold text-emerald-300">
            <TrendingDown className="h-3.5 w-3.5 text-emerald-400" />
            <span className="tabular-nums">
              {effectiveSavingsPct.toFixed(1)}% SAVED
            </span>
          </div>
        </div>

        {/* Policy Switcher */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-slate-400">
            <span className="flex items-center gap-1.5 font-medium">
              <Cpu className="h-3.5 w-3.5 text-indigo-400" />
              Routing &amp; Compression Policy
            </span>
            <span className="font-mono text-cyan-300">{activePolicy}</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-950/90 p-1 border border-slate-800/90">
            {POLICY_OPTIONS.map((option) => {
              const isActive = activePolicy === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => onChangePolicy(option.id)}
                  title={option.hint}
                  className={`rounded-md px-2 py-1.5 text-left transition-all ${
                    isActive
                      ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 border border-cyan-400/45 text-cyan-200 shadow-nexus-cyan'
                      : 'border border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/80'
                  }`}
                >
                  <div className="text-[11px] font-semibold leading-tight">
                    {option.label}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {option.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Raw Unoptimized vs Nexus + TokenDiet Actual USD */}
        <div className="rounded-lg bg-slate-950/80 border border-slate-800/90 p-3 flex flex-col gap-2.5">
          <div className="grid grid-cols-3 gap-2 items-end">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Raw Unoptimized
              </div>
              <div className="text-base font-mono font-semibold text-slate-300 line-through decoration-rose-500/70 tabular-nums">
                {formatUsd(finops.totalBaselineUsd)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-cyan-400">
                Nexus + TokenDiet
              </div>
              <div className="text-lg font-mono font-bold text-cyan-300 tabular-nums">
                {formatUsd(finops.totalSpendUsd)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-emerald-400">
                Net Saved
              </div>
              <div className="text-base font-mono font-bold text-emerald-300 tabular-nums">
                {formatUsd(finops.totalSavedUsd)}
              </div>
            </div>
          </div>

          {/* Cost Compression Bar */}
          <div className="space-y-1">
            <div className="h-2 w-full rounded-full bg-slate-900 border border-slate-800 overflow-hidden flex">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-indigo-500 transition-all duration-300"
                style={{ width: `${actualSpendRatioPct}%` }}
              />
              <div
                className="h-full bg-emerald-400/25 transition-all duration-300"
                style={{
                  width: `${Math.max(0, 100 - actualSpendRatioPct)}%`,
                }}
              />
            </div>
            <div className="flex justify-between text-[10px] font-mono text-slate-400">
              <span>Actual: {actualSpendRatioPct.toFixed(1)}% of baseline</span>
              <span className="text-emerald-300">
                Avoided: {effectiveSavingsPct.toFixed(1)}%
              </span>
            </div>
          </div>
        </div>

        {/* Semantic Cache & Tokens Saved */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 p-2.5 flex flex-col justify-between gap-1.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Sparkles className="h-3 w-3 text-emerald-400" />
                Semantic Cache
              </span>
              {onClearCache && (
                <button
                  type="button"
                  onClick={onClearCache}
                  title="Clear Semantic Cache"
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-300 bg-slate-900 border border-slate-700 hover:border-rose-400/50 hover:text-rose-300 transition-colors"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                  Clear
                </button>
              )}
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-lg font-mono font-bold text-emerald-300 tabular-nums">
                {cacheHitRatePct.toFixed(1)}%
              </span>
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                {finops.cacheHits}/{finops.totalRequests} hits
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
              <span className="inline-flex items-center gap-1">
                <Database className="h-3 w-3 text-cyan-400" />
                {semanticCacheSize} entries
              </span>
              <span className="text-emerald-400/90">$0.00/hit</span>
            </div>
          </div>

          <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 p-2.5 flex flex-col justify-between gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Flame className="h-3 w-3 text-cyan-400" />
                Tokens Saved
              </span>
              <span className="text-[10px] font-mono text-cyan-300 tabular-nums">
                -{tokenSavingsPct.toFixed(1)}%
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-lg font-mono font-bold text-cyan-300 tabular-nums">
                {formatTokens(finops.totalSavedTokens)}
              </span>
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                / {formatTokens(finops.totalRawTokens)} raw
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
              <span>In: {formatTokens(finops.totalInputTokens)}</span>
              <span>Out: {formatTokens(finops.totalOutputTokens)}</span>
            </div>
          </div>
        </div>

        {/* Daily Budget Bar + Latency Percentiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 p-2.5 flex flex-col justify-between gap-1.5">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider">
              <span className="text-slate-400">Daily Budget</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {formatUsd(finops.remainingBudgetUsd)} /{' '}
                {formatUsd(finops.dailyBudgetUsd)}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
              <div
                className={`h-full bg-gradient-to-r ${budgetBarClass} transition-all duration-300`}
                style={{ width: `${budgetRemainingPct}%` }}
              />
            </div>
            <div className="flex justify-between text-[10px] font-mono text-slate-400 tabular-nums">
              <span>{budgetRemainingPct.toFixed(1)}% remaining</span>
              <span>Used {formatUsd(finops.totalSpendUsd)}</span>
            </div>
          </div>

          <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 p-2.5 flex flex-col justify-between gap-1.5">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400">
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3 text-indigo-400" />
                Gateway Latency
              </span>
              <span className="font-mono text-slate-400 tabular-nums">
                n={finops.latencyPercentiles.count}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded bg-slate-900/90 border border-slate-800 px-1.5 py-1">
                <div className="text-[9px] uppercase text-slate-400">P50</div>
                <div className="text-[11px] font-mono font-semibold text-emerald-300 tabular-nums">
                  {formatLatency(finops.latencyPercentiles.p50Ms)}
                </div>
              </div>
              <div className="rounded bg-slate-900/90 border border-slate-800 px-1.5 py-1">
                <div className="text-[9px] uppercase text-slate-400">P95</div>
                <div className="text-[11px] font-mono font-semibold text-cyan-300 tabular-nums">
                  {formatLatency(finops.latencyPercentiles.p95Ms)}
                </div>
              </div>
              <div className="rounded bg-slate-900/90 border border-slate-800 px-1.5 py-1">
                <div className="text-[9px] uppercase text-slate-400">P99</div>
                <div className="text-[11px] font-mono font-semibold text-amber-300 tabular-nums">
                  {formatLatency(finops.latencyPercentiles.p99Ms)}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Compact Provider Cost Breakdown */}
        <div className="rounded-lg bg-slate-950/75 border border-slate-800/90 overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              Provider Cost Breakdown
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              Reqs · Hits · Actual · Saved
            </span>
          </div>
          <div className="divide-y divide-slate-800/60 max-h-48 overflow-y-auto nexus-scrollbar-thin">
            {providerRows.map((row) => {
              const meta = PROVIDER_META[row.provider];
              return (
                <div
                  key={row.provider}
                  className="px-3 py-1.5 grid grid-cols-12 items-center gap-1 text-[11px] hover:bg-slate-900/60 transition-colors"
                >
                  <div className="col-span-4 flex items-center gap-2 min-w-0">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${meta.dotClass}`}
                    />
                    <span
                      className={`font-mono font-semibold truncate ${meta.accentClass}`}
                    >
                      {meta.short}
                    </span>
                  </div>
                  <div className="col-span-2 text-right font-mono text-slate-300 tabular-nums">
                    {row.requests}
                    {row.failures > 0 && (
                      <span className="text-rose-400 ml-1">
                        ({row.failures}!)
                      </span>
                    )}
                  </div>
                  <div className="col-span-2 text-right font-mono text-emerald-300/90 tabular-nums">
                    {row.cacheHits}c
                  </div>
                  <div className="col-span-2 text-right font-mono text-cyan-300 tabular-nums">
                    {formatUsd(row.totalCostUsd)}
                  </div>
                  <div className="col-span-2 text-right font-mono text-emerald-400 tabular-nums">
                    +{formatUsd(row.savedCostUsd)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          2. CIRCUIT BREAKERS LIVE PANEL & 3. TOKEN BUCKET METERS
      ===================================================================== */}
      <div className="xl:col-span-7 flex flex-col gap-4">
        {/* Circuit Breakers Live Panel */}
        <section className="nexus-panel rounded-xl p-4 flex flex-col gap-3.5 border border-slate-800/90">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 border border-indigo-400/35 text-indigo-300">
                <Shield className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
                  Circuit Breakers &amp; Failover Resilience
                </h2>
                <p className="text-[11px] text-slate-400">
                  Real-time CLOSED / HALF_OPEN / OPEN isolation across{' '}
                  {sortedBreakers.length} providers
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-mono font-semibold border ${
                  openBreakerCount > 0
                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/45'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                }`}
              >
                <Activity className="h-3 w-3" />
                {openBreakerCount > 0
                  ? `${openBreakerCount} OPEN`
                  : 'ALL HEALTHY'}
              </span>
            </div>
          </div>

          {sortedBreakers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/60 p-6 text-center text-xs text-slate-400">
              No circuit breaker snapshots registered yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {sortedBreakers.map((breaker) => {
                const style = BREAKER_BADGE_STYLES[breaker.state];
                const display = getProviderDisplay(breaker.key);
                const providerId = resolveProviderId(breaker.key);
                const threshold = Math.max(1, breaker.config.failureThreshold);

                return (
                  <div
                    key={breaker.key}
                    className={`rounded-lg bg-slate-950/85 border p-3 flex flex-col justify-between gap-2.5 transition-all ${style.cardGlow}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-2 w-2 rounded-full shrink-0 ${display.dotClass}`}
                          />
                          <span className="text-xs font-mono font-bold text-slate-100 truncate">
                            {display.short}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {display.label}
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-mono font-semibold shrink-0 ${style.badge}`}
                      >
                        <StatePillIcon state={breaker.state} />
                        {style.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-center rounded bg-slate-900/75 border border-slate-800/80 px-2 py-1.5">
                      <div>
                        <div className="text-[9px] uppercase text-slate-400">
                          Window
                        </div>
                        <div className="text-[11px] font-mono font-semibold text-slate-200 tabular-nums">
                          {breaker.failureCount}/{threshold}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-slate-400">
                          Failures
                        </div>
                        <div
                          className={`text-[11px] font-mono font-semibold tabular-nums ${
                            breaker.totalFailures > 0
                              ? 'text-amber-300'
                              : 'text-slate-300'
                          }`}
                        >
                          {breaker.totalFailures}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-slate-400">
                          Rejected
                        </div>
                        <div
                          className={`text-[11px] font-mono font-semibold tabular-nums ${
                            breaker.totalRejected > 0
                              ? 'text-rose-400'
                              : 'text-slate-300'
                          }`}
                        >
                          {breaker.totalRejected}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                      <span>Calls: {breaker.totalCalls}</span>
                      {breaker.state === 'HALF_OPEN' ? (
                        <span className="text-amber-300">
                          Probes: {breaker.successCount}/
                          {breaker.config.successThreshold}
                        </span>
                      ) : breaker.state === 'OPEN' && breaker.nextAttemptAt ? (
                        <span className="text-rose-300">
                          Retry @ {formatTimestamp(breaker.nextAttemptAt)}
                        </span>
                      ) : (
                        <span className="text-emerald-400/80">Ready</span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <button
                        type="button"
                        disabled={!providerId || breaker.state === 'OPEN'}
                        onClick={() => providerId && onTripBreaker(providerId)}
                        className="inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 hover:border-rose-400/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <ShieldAlert className="h-3 w-3" />
                        Trip Breaker
                      </button>
                      <button
                        type="button"
                        disabled={!providerId}
                        onClick={() => providerId && onResetBreaker(providerId)}
                        className="inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 hover:border-emerald-400/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Reset
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Recent Breaker Transition Ticker */}
          <div className="rounded-lg bg-slate-950/80 border border-slate-800/90 p-2.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Activity className="h-3 w-3 text-cyan-400" />
                Transition Event Ticker
              </span>
              <span className="text-[10px] font-mono text-slate-500">
                Latest {orderedTransitions.length} events
              </span>
            </div>
            {orderedTransitions.length === 0 ? (
              <div className="text-[11px] font-mono text-slate-500 py-1.5 px-1">
                Nominal state — zero circuit state transitions recorded in current
                window.
              </div>
            ) : (
              <div className="space-y-1 max-h-28 overflow-y-auto nexus-scrollbar-thin pr-1">
                {orderedTransitions.map((evt) => (
                  <div
                    key={evt.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-900/75 border border-slate-800/70 px-2 py-1 text-[11px]"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                        {formatTimestamp(evt.timestamp)}
                      </span>
                      <span className="font-mono font-semibold text-cyan-300 uppercase">
                        {evt.key}
                      </span>
                      <span
                        className={`font-mono text-[10px] px-1 rounded ${BREAKER_BADGE_STYLES[evt.fromState].badge}`}
                      >
                        {evt.fromState}
                      </span>
                      <ArrowRight className="h-3 w-3 text-slate-500 shrink-0" />
                      <span
                        className={`font-mono text-[10px] px-1 rounded ${BREAKER_BADGE_STYLES[evt.toState].badge}`}
                      >
                        {evt.toState}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 truncate max-w-[260px]">
                      {evt.reason}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Token Bucket Rate Limiter Meter */}
        <section className="nexus-panel rounded-xl p-4 flex flex-col gap-3 border border-slate-800/90">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 border border-emerald-400/30 text-emerald-300">
                <Gauge className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
                  Token Bucket Rate Limiters
                </h2>
                <p className="text-[11px] text-slate-400">
                  Continuous delta-t refill gauges &amp; burst admission control
                </p>
              </div>
            </div>

            <span className="text-[11px] font-mono text-slate-400">
              {sortedBuckets.length} active buckets
            </span>
          </div>

          {sortedBuckets.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/60 p-5 text-center text-xs text-slate-400">
              No token buckets initialized yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {sortedBuckets.map((bucket) => {
                const display = getProviderDisplay(bucket.key);
                const providerId = resolveProviderId(bucket.key);
                const capacity = Math.max(1, bucket.capacity);
                const remainingPct = clamp(
                  (bucket.tokens / capacity) * 100,
                  0,
                  100
                );
                const utilizationPct = clamp(
                  Number.isFinite(bucket.utilizationPct)
                    ? bucket.utilizationPct
                    : 100 - remainingPct,
                  0,
                  100
                );

                const barColor =
                  remainingPct > 50
                    ? 'from-emerald-400 to-cyan-400'
                    : remainingPct > 20
                      ? 'from-amber-400 to-amber-500'
                      : 'from-rose-500 to-amber-500';

                return (
                  <div
                    key={bucket.key}
                    className="rounded-lg bg-slate-950/85 border border-slate-800/90 p-2.5 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`h-2 w-2 rounded-full shrink-0 ${display.dotClass}`}
                        />
                        <span className="text-xs font-mono font-bold text-slate-100 truncate">
                          {display.short}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-cyan-300 tabular-nums">
                        +{bucket.refillRatePerSec.toFixed(1)}/s
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span className="text-slate-200 font-semibold">
                          {bucket.tokens.toFixed(1)} / {bucket.capacity}
                        </span>
                        <span
                          className={
                            utilizationPct >= 80
                              ? 'text-rose-300'
                              : utilizationPct >= 45
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }
                        >
                          {utilizationPct.toFixed(0)}% used
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                        <div
                          className={`h-full bg-gradient-to-r ${barColor} transition-all duration-300`}
                          style={{ width: `${remainingPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400 tabular-nums">
                      <span>
                        Consumed: {bucket.totalConsumed} · Rej:{' '}
                        <span
                          className={
                            bucket.totalRejected > 0
                              ? 'text-rose-400'
                              : 'text-slate-400'
                          }
                        >
                          {bucket.totalRejected}
                        </span>
                      </span>

                      {onTestTokenBucket && (
                        <button
                          type="button"
                          disabled={!providerId}
                          onClick={() =>
                            providerId && onTestTokenBucket(providerId)
                          }
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-400/35 hover:bg-cyan-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                          <Zap className="h-2.5 w-2.5" />
                          Burst Probe
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default FinOpsAndBreakerPanel;
