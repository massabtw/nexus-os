/**
 * Nexus OS Sovereign AI Control Plane — FinOps Ledger & OpenTelemetry Aggregator
 *
 * Pure TypeScript kernel module (zero Node-only imports; runs identically in
 * Next.js client bundles, Edge/SSR routes, and `npx tsx`).
 */

import type {
  FinOpsLedgerEntry,
  FinOpsPolicy,
  FinOpsSnapshot,
  FlamegraphBar,
  GatewayDecision,
  OtelSpan,
  OtelSpanEvent,
  OtelSpanKind,
  OtelSpanStatus,
  PercentileMetrics,
  ProviderCostBreakdown,
  ProviderId,
  TraceWaterfall,
} from './types';

// ============================================================================
// Constants & Numeric Helpers
// ============================================================================

const ALL_PROVIDERS: readonly ProviderId[] = [
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'groq',
  'ollama',
];

const DEFAULT_DAILY_BUDGET_USD = 250;
const DEFAULT_MAX_ENTRIES = 5000;
const DEFAULT_MAX_RECENT_ENTRIES = 100;
const DEFAULT_MAX_TRACES = 200;
const DEFAULT_MAX_SPANS_PER_TRACE = 10_000;
const NANO_PER_USD = 1_000_000_000;

function usdToNano(value: number): bigint {
  if (!Number.isFinite(value) || value <= 0) return 0n;
  return BigInt(Math.round(value * NANO_PER_USD));
}

function nanoToUsd(nano: bigint): number {
  return Number(nano) / NANO_PER_USD;
}

function roundMs(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function roundPct(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function interpolatePercentile(sorted: number[], percentile: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];

  const rank = (percentile / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) {
    return sorted[lower];
  }
  const weight = rank - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

// ============================================================================
// 1. Percentile Metrics
// ============================================================================

/**
 * Computes exact sorted-array latency percentiles (min, max, avg, P50, P95, P99)
 * using linear interpolation between adjacent order statistics.
 */
export function computePercentiles(latenciesMs: number[]): PercentileMetrics {
  const valid: number[] = [];
  for (let i = 0; i < latenciesMs.length; i++) {
    const val = latenciesMs[i];
    if (Number.isFinite(val)) {
      valid.push(val < 0 ? 0 : val);
    }
  }

  if (valid.length === 0) {
    return {
      count: 0,
      minMs: 0,
      maxMs: 0,
      avgMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
    };
  }

  const sorted = [...valid].sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < sorted.length; i++) {
    sum += sorted[i];
  }

  return {
    count: sorted.length,
    minMs: roundMs(sorted[0]),
    maxMs: roundMs(sorted[sorted.length - 1]),
    avgMs: roundMs(sum / sorted.length),
    p50Ms: roundMs(interpolatePercentile(sorted, 50)),
    p95Ms: roundMs(interpolatePercentile(sorted, 95)),
    p99Ms: roundMs(interpolatePercentile(sorted, 99)),
  };
}

// ============================================================================
// 2. FinOps Cost, Token & Budget Ledger
// ============================================================================

export interface FinOpsLedgerOptions {
  dailyBudgetUsd?: number;
  maxEntries?: number;
  maxRecentEntries?: number;
  nowFn?: () => number;
}

interface InternalProviderAccumulator {
  provider: ProviderId;
  requests: number;
  cacheHits: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  totalCostNano: bigint;
  savedCostNano: bigint;
  totalLatencyMs: number;
}

function createProviderAccumulators(): Record<ProviderId, InternalProviderAccumulator> {
  const map = {} as Record<ProviderId, InternalProviderAccumulator>;
  for (const provider of ALL_PROVIDERS) {
    map[provider] = {
      provider,
      requests: 0,
      cacheHits: 0,
      failures: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalCostNano: 0n,
      savedCostNano: 0n,
      totalLatencyMs: 0,
    };
  }
  return map;
}

export class FinOpsLedger {
  private dailyBudgetUsd: number;
  private dailyBudgetNano: bigint;
  private readonly maxEntries: number;
  private readonly maxRecentEntries: number;
  private readonly nowFn: () => number;

  private entries: FinOpsLedgerEntry[] = [];
  private entriesHead = 0;
  private latenciesMs: number[] = [];
  private latenciesHead = 0;
  private entrySeq = 0;

  private totalRequests = 0;
  private cacheHits = 0;
  private failovers = 0;
  private rateLimited = 0;

  private totalInputTokens = 0;
  private totalOutputTokens = 0;
  private totalRawTokens = 0;
  private totalSavedTokens = 0;

  private totalSpendNano = 0n;
  private totalBaselineNano = 0n;
  private totalSavedNano = 0n;

  private byProvider: Record<ProviderId, InternalProviderAccumulator> =
    createProviderAccumulators();

  constructor(optionsOrBudget?: number | FinOpsLedgerOptions) {
    if (typeof optionsOrBudget === 'number') {
      this.dailyBudgetUsd =
        Number.isFinite(optionsOrBudget) && optionsOrBudget >= 0
          ? optionsOrBudget
          : DEFAULT_DAILY_BUDGET_USD;
      this.dailyBudgetNano = usdToNano(this.dailyBudgetUsd);
      this.maxEntries = DEFAULT_MAX_ENTRIES;
      this.maxRecentEntries = DEFAULT_MAX_RECENT_ENTRIES;
      this.nowFn = () => Date.now();
    } else {
      const opts = optionsOrBudget ?? {};
      this.dailyBudgetUsd =
        opts.dailyBudgetUsd !== undefined &&
        Number.isFinite(opts.dailyBudgetUsd) &&
        opts.dailyBudgetUsd >= 0
          ? opts.dailyBudgetUsd
          : DEFAULT_DAILY_BUDGET_USD;
      this.dailyBudgetNano = usdToNano(this.dailyBudgetUsd);
      this.maxEntries =
        opts.maxEntries !== undefined && opts.maxEntries > 0
          ? Math.floor(opts.maxEntries)
          : DEFAULT_MAX_ENTRIES;
      this.maxRecentEntries =
        opts.maxRecentEntries !== undefined && opts.maxRecentEntries > 0
          ? Math.floor(opts.maxRecentEntries)
          : DEFAULT_MAX_RECENT_ENTRIES;
      this.nowFn = opts.nowFn ?? (() => Date.now());
    }
  }

  /**
   * Records a GatewayDecision and optional extra AST-pruned tokens (e.g. from token-diet-mcp)
   * into the FinOps ledger using exact integer nanodollar accumulation (zero float drift).
   */
  public recordDecision(
    decision: GatewayDecision,
    extraSavedTokens = 0
  ): FinOpsLedgerEntry {
    const prunedExtra =
      Number.isFinite(extraSavedTokens) && extraSavedTokens > 0
        ? Math.round(extraSavedTokens)
        : 0;
    const isCacheHit =
      decision.cacheHit || decision.outcome === 'SEMANTIC_CACHE_HIT';
    const isRateLimited = decision.outcome === 'RATE_LIMITED';
    const isBudgetExceeded = decision.outcome === 'BUDGET_EXCEEDED';
    const isBlocked = isRateLimited || isBudgetExceeded;
    const isFailover = decision.outcome === 'FAILOVER_ROUTED';

    const decInput = Math.max(0, Math.round(decision.inputTokens || 0));
    const decOutput = Math.max(0, Math.round(decision.outputTokens || 0));

    let billedInputTokens = 0;
    let billedOutputTokens = 0;
    let savedTokens = prunedExtra;
    let rawTokens = prunedExtra;

    if (isCacheHit) {
      // Cache hit avoids all LLM inference tokens in addition to any pre-call AST pruning.
      billedInputTokens = 0;
      billedOutputTokens = 0;
      savedTokens = decInput + decOutput + prunedExtra;
      rawTokens = savedTokens;
    } else if (isBlocked) {
      billedInputTokens = 0;
      billedOutputTokens = 0;
      savedTokens = prunedExtra;
      rawTokens = prunedExtra;
    } else {
      billedInputTokens = decInput;
      billedOutputTokens = decOutput;
      savedTokens = prunedExtra;
      rawTokens = billedInputTokens + billedOutputTokens + prunedExtra;
    }

    const costNano =
      isCacheHit || isBlocked
        ? 0n
        : usdToNano(
            Math.max(
              0,
              Number.isFinite(decision.actualCostUsd) ? decision.actualCostUsd : 0
            )
          );
    const rawBaselineNano = usdToNano(
      Math.max(
        0,
        Number.isFinite(decision.baselineCostUsd) ? decision.baselineCostUsd : 0
      )
    );
    const rawSavedNano = usdToNano(
      Math.max(
        0,
        Number.isFinite(decision.savedCostUsd) ? decision.savedCostUsd : 0
      )
    );
    const sumCostSaved = costNano + rawSavedNano;
    const baselineNano =
      rawBaselineNano > sumCostSaved ? rawBaselineNano : sumCostSaved;
    const diffNano = baselineNano > costNano ? baselineNano - costNano : 0n;
    const savedNano = rawSavedNano > diffNano ? rawSavedNano : diffNano;
    const latencyMs = Math.max(
      0,
      Number.isFinite(decision.latencyMs) ? decision.latencyMs : 0
    );

    const costUsd = nanoToUsd(costNano);
    const baselineCostUsd = nanoToUsd(baselineNano);
    const savedCostUsd = nanoToUsd(savedNano);

    this.entrySeq += 1;
    const entry: FinOpsLedgerEntry = {
      id: `fin-${this.entrySeq}-${decision.requestId}`,
      timestamp:
        Number.isFinite(decision.timestamp) && decision.timestamp > 0
          ? decision.timestamp
          : this.nowFn(),
      requestId: decision.requestId,
      traceId: decision.traceId,
      policy: decision.policy,
      provider: decision.selectedProvider,
      modelId: decision.selectedModelId,
      outcome: decision.outcome,
      inputTokens: billedInputTokens,
      outputTokens: billedOutputTokens,
      rawTokens,
      savedTokens,
      costUsd,
      baselineCostUsd,
      savedCostUsd,
      latencyMs: roundMs(latencyMs),
      cacheHit: isCacheHit,
    };

    this.totalRequests += 1;
    if (isCacheHit) this.cacheHits += 1;
    if (isFailover) this.failovers += 1;
    if (isBlocked) this.rateLimited += 1;

    this.totalInputTokens += billedInputTokens;
    this.totalOutputTokens += billedOutputTokens;
    this.totalRawTokens += rawTokens;
    this.totalSavedTokens += savedTokens;

    this.totalSpendNano += costNano;
    this.totalBaselineNano += baselineNano;
    this.totalSavedNano += savedNano;

    this.latenciesMs.push(latencyMs);
    if (this.latenciesMs.length - this.latenciesHead > this.maxEntries) {
      this.latenciesHead += 1;
      if (this.latenciesHead >= this.maxEntries) {
        this.latenciesMs = this.latenciesMs.slice(this.latenciesHead);
        this.latenciesHead = 0;
      }
    }

    const providerAcc = this.byProvider[decision.selectedProvider];
    if (providerAcc) {
      providerAcc.requests += 1;
      if (isCacheHit) providerAcc.cacheHits += 1;
      if (isBlocked) providerAcc.failures += 1;
      providerAcc.inputTokens += billedInputTokens;
      providerAcc.outputTokens += billedOutputTokens;
      providerAcc.totalCostNano += costNano;
      providerAcc.savedCostNano += savedNano;
      providerAcc.totalLatencyMs += latencyMs;
    }

    this.entries.push(entry);
    if (this.entries.length - this.entriesHead > this.maxEntries) {
      this.entriesHead += 1;
      if (this.entriesHead >= this.maxEntries) {
        this.entries = this.entries.slice(this.entriesHead);
        this.entriesHead = 0;
      }
    }

    return { ...entry };
  }

  public setDailyBudget(usd: number): void {
    if (!Number.isFinite(usd) || usd < 0) {
      throw new Error(`Invalid daily budget USD: ${usd}`);
    }
    this.dailyBudgetUsd = usd;
    this.dailyBudgetNano = usdToNano(usd);
  }

  public getDailyBudget(): number {
    return this.dailyBudgetUsd;
  }

  public getRemainingBudget(): number {
    const remainingNano =
      this.dailyBudgetNano > this.totalSpendNano
        ? this.dailyBudgetNano - this.totalSpendNano
        : 0n;
    return nanoToUsd(remainingNano);
  }

  public canAfford(estimatedCostUsd: number): boolean {
    if (!Number.isFinite(estimatedCostUsd) || estimatedCostUsd < 0) {
      return false;
    }
    if (this.dailyBudgetNano <= this.totalSpendNano) {
      return false;
    }
    return this.totalSpendNano + usdToNano(estimatedCostUsd) <= this.dailyBudgetNano;
  }

  public getEntries(): FinOpsLedgerEntry[] {
    return this.entries.slice(this.entriesHead).map((entry) => ({ ...entry }));
  }

  public getSnapshot(): FinOpsSnapshot {
    const cacheHitRatePct =
      this.totalRequests > 0
        ? roundPct((this.cacheHits / this.totalRequests) * 100)
        : 0;
    const totalSpendUsd = nanoToUsd(this.totalSpendNano);
    const totalBaselineUsd = nanoToUsd(this.totalBaselineNano);
    const totalSavedUsd = nanoToUsd(this.totalSavedNano);
    const savingsPct =
      totalBaselineUsd > 0
        ? roundPct(clamp((totalSavedUsd / totalBaselineUsd) * 100, 0, 100))
        : 0;
    const remainingBudgetUsd = this.getRemainingBudget();

    const byProvider = {} as Record<ProviderId, ProviderCostBreakdown>;
    for (const provider of ALL_PROVIDERS) {
      const acc = this.byProvider[provider];
      byProvider[provider] = {
        provider: acc.provider,
        requests: acc.requests,
        cacheHits: acc.cacheHits,
        failures: acc.failures,
        inputTokens: acc.inputTokens,
        outputTokens: acc.outputTokens,
        totalCostUsd: nanoToUsd(acc.totalCostNano),
        savedCostUsd: nanoToUsd(acc.savedCostNano),
        avgLatencyMs:
          acc.requests > 0 ? roundMs(acc.totalLatencyMs / acc.requests) : 0,
      };
    }

    const activeEntries = this.entries.slice(this.entriesHead);
    const recentSlice = activeEntries
      .slice(-this.maxRecentEntries)
      .reverse()
      .map((entry) => ({ ...entry }));

    return {
      totalRequests: this.totalRequests,
      cacheHits: this.cacheHits,
      cacheHitRatePct,
      failovers: this.failovers,
      rateLimited: this.rateLimited,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalRawTokens: this.totalRawTokens,
      totalSavedTokens: this.totalSavedTokens,
      totalSpendUsd,
      totalBaselineUsd,
      totalSavedUsd,
      dailyBudgetUsd: nanoToUsd(this.dailyBudgetNano),
      remainingBudgetUsd,
      savingsPct,
      latencyPercentiles: computePercentiles(
        this.latenciesHead > 0
          ? this.latenciesMs.slice(this.latenciesHead)
          : this.latenciesMs
      ),
      byProvider,
      recentEntries: recentSlice,
      generatedAt: this.nowFn(),
    };
  }

  public reset(): void {
    this.entries = [];
    this.entriesHead = 0;
    this.latenciesMs = [];
    this.latenciesHead = 0;
    this.entrySeq = 0;
    this.totalRequests = 0;
    this.cacheHits = 0;
    this.failovers = 0;
    this.rateLimited = 0;
    this.totalInputTokens = 0;
    this.totalOutputTokens = 0;
    this.totalRawTokens = 0;
    this.totalSavedTokens = 0;
    this.totalSpendNano = 0n;
    this.totalBaselineNano = 0n;
    this.totalSavedNano = 0n;
    this.byProvider = createProviderAccumulators();
  }
}

// ============================================================================
// 3. OpenTelemetry Spans & Flamegraph Waterfall Builder
// ============================================================================

function randomHex(byteCount: number, fallbackSeed: number): string {
  const bytes = new Uint8Array(byteCount);
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    // Pure-TS xorshift32 fallback when WebCrypto is unavailable
    let state = (Date.now() ^ (fallbackSeed * 2654435761)) >>> 0;
    if (state === 0) state = 0x9e3779b9;
    for (let i = 0; i < byteCount; i++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      bytes[i] = (state >>> ((i & 3) * 8)) & 0xff;
    }
  }

  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function getNumericAttr(
  attrs: Record<string, string | number | boolean>,
  keys: readonly string[]
): number | undefined {
  for (const key of keys) {
    const val = attrs[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
  }
  return undefined;
}

function getStringAttr(
  attrs: Record<string, string | number | boolean>,
  keys: readonly string[]
): string | undefined {
  for (const key of keys) {
    const val = attrs[key];
    if (typeof val === 'string' && val.length > 0) {
      return val;
    }
  }
  return undefined;
}

function cloneSpan(span: OtelSpan): OtelSpan {
  return {
    ...span,
    attributes: { ...span.attributes },
    events: span.events.map((ev) => ({
      name: ev.name,
      timestamp: ev.timestamp,
      attributes: ev.attributes ? { ...ev.attributes } : undefined,
    })),
  };
}

function parseDependsOn(span: OtelSpan): Set<string> {
  const raw = span.attributes['dag.depends_on'];
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return new Set();
  }
  const deps = new Set<string>();
  const parts = raw.split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.length > 0) {
      deps.add(trimmed);
    }
  }
  return deps;
}

/**
 * Pure flamegraph & critical-path waterfall builder.
 * - Traverses Root -> Children in chronological pre-order to compute `depth`, `leftPct`, `widthPct`.
 * - Computes `criticalPathSpanIds` via longest-path dynamic programming over
 *   hierarchical subtrees and non-overlapping sequential sibling chains.
 */
export function buildTraceWaterfall(
  traceId: string,
  spans: OtelSpan[]
): TraceWaterfall {
  const traceSpans = spans
    .filter((s) => !s.traceId || s.traceId === traceId)
    .map(cloneSpan);

  if (traceSpans.length === 0) {
    return {
      traceId,
      rootSpanId: '',
      startedAtMs: 0,
      endedAtMs: 0,
      totalDurationMs: 0,
      spans: [],
      bars: [],
      criticalPathSpanIds: [],
      errorCount: 0,
      cachedCount: 0,
    };
  }

  const byId = new Map<string, OtelSpan>();
  for (const span of traceSpans) {
    byId.set(span.spanId, span);
  }

  let startedAtMs = Number.POSITIVE_INFINITY;
  let endedAtMs = Number.NEGATIVE_INFINITY;
  let errorCount = 0;
  let cachedCount = 0;

  for (const span of traceSpans) {
    const sStart = Number.isFinite(span.startTimeMs) ? span.startTimeMs : 0;
    const sDur = Number.isFinite(span.durationMs) ? Math.max(0, span.durationMs) : 0;
    const sEnd = Number.isFinite(span.endTimeMs)
      ? Math.max(span.endTimeMs, sStart + sDur)
      : sStart + sDur;
    if (sStart < startedAtMs) startedAtMs = sStart;
    if (sEnd > endedAtMs) endedAtMs = sEnd;
    if (span.status === 'ERROR') errorCount += 1;
    if (span.status === 'CACHED') cachedCount += 1;
  }

  if (!Number.isFinite(startedAtMs)) startedAtMs = 0;
  if (!Number.isFinite(endedAtMs)) endedAtMs = startedAtMs;
  const totalDurationMs = roundMs(Math.max(0, endedAtMs - startedAtMs));

  const childrenByParent = new Map<string, OtelSpan[]>();
  const roots: OtelSpan[] = [];

  for (const span of traceSpans) {
    const parentId = span.parentSpanId;
    if (!parentId || parentId === span.spanId || !byId.has(parentId)) {
      roots.push(span);
    } else {
      const list = childrenByParent.get(parentId);
      if (list) {
        list.push(span);
      } else {
        childrenByParent.set(parentId, [span]);
      }
    }
  }

  const compareSpans = (a: OtelSpan, b: OtelSpan): number => {
    if (a.startTimeMs !== b.startTimeMs) {
      return a.startTimeMs - b.startTimeMs;
    }
    if (a.durationMs !== b.durationMs) {
      return b.durationMs - a.durationMs;
    }
    return a.spanId.localeCompare(b.spanId);
  };

  roots.sort(compareSpans);
  for (const children of childrenByParent.values()) {
    children.sort(compareSpans);
  }

  // Fallback if malformed input formed a pure cycle without an external root
  if (roots.length === 0) {
    const fallbackRoot = [...traceSpans].sort(compareSpans)[0];
    roots.push(fallbackRoot);
  }

  const rootSpanId = roots[0].spanId;

  // 1. Hierarchical pre-order traversal for FlamegraphBars
  const bars: FlamegraphBar[] = [];
  const orderedSpans: OtelSpan[] = [];
  const visited = new Set<string>();

  const visitBar = (span: OtelSpan, depth: number): void => {
    if (visited.has(span.spanId)) return;
    visited.add(span.spanId);
    orderedSpans.push(span);

    const startOffsetMs = roundMs(Math.max(0, span.startTimeMs - startedAtMs));
    const durationMs = roundMs(Math.max(0, span.durationMs));
    const leftPct =
      totalDurationMs > 0
        ? clamp(Math.round((startOffsetMs / totalDurationMs) * 10000) / 100, 0, 100)
        : 0;
    const widthPct =
      totalDurationMs > 0
        ? clamp(
            Math.round((durationMs / totalDurationMs) * 10000) / 100,
            0,
            Math.max(0, 100 - leftPct)
          )
        : 100;

    const costUsd = getNumericAttr(span.attributes, [
      'finops.cost_usd',
      'costUsd',
      'cost_usd',
      'llm.cost_usd',
    ]);
    const modelId = getStringAttr(span.attributes, [
      'llm.model',
      'modelId',
      'model_id',
      'gen_ai.request.model',
    ]);

    bars.push({
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      name: span.name,
      serviceName: span.serviceName,
      depth,
      startOffsetMs,
      durationMs,
      leftPct,
      widthPct,
      status: span.status,
      ...(costUsd !== undefined ? { costUsd } : {}),
      ...(modelId !== undefined ? { modelId } : {}),
    });

    const children = childrenByParent.get(span.spanId);
    if (children) {
      for (const child of children) {
        visitBar(child, depth + 1);
      }
    }
  };

  for (const root of roots) {
    visitBar(root, 0);
  }

  // Catch any disconnected cycle members deterministically
  if (visited.size < traceSpans.length) {
    for (const span of traceSpans) {
      if (!visited.has(span.spanId)) {
        visitBar(span, 0);
      }
    }
  }

  // 2. Longest-Path Dynamic Programming for Critical Path
  // Bottom-up subtree chain score + top-down critical span path reconstruction.
  interface SiblingChainResult {
    totalDurationMs: number;
    chainSpanIds: string[];
  }

  const dpMemo = new Map<string, number>();
  const dpVisited = new Set<string>();

  const solveSiblingChain = (
    siblings: OtelSpan[],
    getWeight: (span: OtelSpan) => number
  ): SiblingChainResult => {
    if (siblings.length === 0) {
      return { totalDurationMs: 0, chainSpanIds: [] };
    }

    const sorted = [...siblings].sort(compareSpans);
    const n = sorted.length;
    const nodeIds = sorted.map((s) =>
      getStringAttr(s.attributes, ['dag.node_id', 'nodeId'])
    );
    const depsList = sorted.map((s) => parseDependsOn(s));
    const weights = sorted.map(getWeight);

    const adj: number[][] = Array.from({ length: n }, () => []);
    const inDeg = new Array<number>(n).fill(0);
    const edgeSet = new Set<number>();

    const addEdge = (fromIdx: number, toIdx: number): void => {
      const key = fromIdx * n + toIdx;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        adj[fromIdx].push(toIdx);
        inDeg[toIdx] += 1;
      }
    };

    // Pass 1: explicit dag.depends_on edges (even when timestamps tie)
    for (let i = 0; i < n; i++) {
      const uNodeId = nodeIds[i];
      if (uNodeId === undefined) continue;
      for (let j = 0; j < n; j++) {
        if (i !== j && depsList[j].has(uNodeId)) {
          addEdge(i, j);
        }
      }
    }

    // Pass 2: non-overlapping sequential temporal edges (only when no reverse explicit edge exists)
    for (let i = 0; i < n; i++) {
      const u = sorted[i];
      const uEnd = Math.max(u.endTimeMs, u.startTimeMs + Math.max(0, u.durationMs));
      if (u.durationMs <= 0) continue;
      for (let j = i + 1; j < n; j++) {
        const v = sorted[j];
        if (v.durationMs <= 0) continue;
        if (uEnd <= v.startTimeMs + 0.001 && !edgeSet.has(j * n + i)) {
          addEdge(i, j);
        }
      }
    }

    // Kahn topological ordering over sibling DAG (gracefully breaks contradictory cycles)
    const queue: number[] = [];
    for (let i = 0; i < n; i++) {
      if (inDeg[i] === 0) queue.push(i);
    }
    const topo: number[] = [];
    const inTopo = new Uint8Array(n);
    let qHead = 0;
    while (qHead < queue.length) {
      const u = queue[qHead++];
      topo.push(u);
      inTopo[u] = 1;
      for (const v of adj[u]) {
        inDeg[v] -= 1;
        if (inDeg[v] === 0) queue.push(v);
      }
    }
    if (topo.length < n) {
      for (let i = 0; i < n; i++) {
        if (!inTopo[i]) topo.push(i);
      }
    }

    const topoPos = new Array<number>(n);
    for (let k = 0; k < n; k++) {
      topoPos[topo[k]] = k;
    }

    const bestDur = new Array<number>(n).fill(0);
    const bestCount = new Array<number>(n).fill(1);
    const bestNext = new Array<number>(n).fill(-1);

    for (let k = n - 1; k >= 0; k--) {
      const u = topo[k];
      bestDur[u] = weights[u];
      bestCount[u] = 1;
      bestNext[u] = -1;

      for (const v of adj[u]) {
        if (topoPos[v] <= topoPos[u]) continue;
        const candDur = weights[u] + bestDur[v];
        const candCount = 1 + bestCount[v];

        if (
          candDur > bestDur[u] + 1e-9 ||
          (Math.abs(candDur - bestDur[u]) <= 1e-9 &&
            candCount < bestCount[u])
        ) {
          bestDur[u] = candDur;
          bestCount[u] = candCount;
          bestNext[u] = v;
        }
      }
    }

    let bestStart = 0;
    for (let i = 1; i < n; i++) {
      if (
        bestDur[i] > bestDur[bestStart] + 1e-9 ||
        (Math.abs(bestDur[i] - bestDur[bestStart]) <= 1e-9 &&
          bestCount[i] < bestCount[bestStart])
      ) {
        bestStart = i;
      }
    }

    const chosenIds: string[] = [];
    let curr = bestStart;
    while (curr !== -1) {
      chosenIds.push(sorted[curr].spanId);
      curr = bestNext[curr];
    }

    return {
      totalDurationMs: bestDur[bestStart],
      chainSpanIds: chosenIds,
    };
  };

  // Compute bottom-up effective span weights (max of span duration or longest child chain)
  const computeSubtreeWeight = (spanId: string): number => {
    const cached = dpMemo.get(spanId);
    if (cached !== undefined) return cached;
    if (dpVisited.has(spanId)) {
      return byId.get(spanId)?.durationMs ?? 0;
    }
    dpVisited.add(spanId);

    const span = byId.get(spanId);
    if (!span) return 0;

    const children = childrenByParent.get(spanId) ?? [];
    for (const child of children) {
      computeSubtreeWeight(child.spanId);
    }

    const childChain = solveSiblingChain(
      children,
      (s) => dpMemo.get(s.spanId) ?? Math.max(0, s.durationMs)
    );
    const effective = Math.max(Math.max(0, span.durationMs), childChain.totalDurationMs);
    dpMemo.set(spanId, effective);
    return effective;
  };

  for (const root of roots) {
    computeSubtreeWeight(root.spanId);
  }

  // Reconstruct full top-down critical path from roots -> critical children -> leaves
  const criticalPathSpanIds: string[] = [];
  const criticalVisited = new Set<string>();

  const collectCriticalBranch = (siblings: OtelSpan[]): void => {
    if (siblings.length === 0) return;

    const chain = solveSiblingChain(
      siblings,
      (s) => dpMemo.get(s.spanId) ?? Math.max(0, s.durationMs)
    );

    for (const spanId of chain.chainSpanIds) {
      if (!criticalVisited.has(spanId)) {
        criticalVisited.add(spanId);
        criticalPathSpanIds.push(spanId);
        const children = childrenByParent.get(spanId);
        if (children && children.length > 0) {
          collectCriticalBranch(children);
        }
      }
    }
  };

  collectCriticalBranch(roots);

  return {
    traceId,
    rootSpanId,
    startedAtMs,
    endedAtMs,
    totalDurationMs,
    spans: orderedSpans,
    bars,
    criticalPathSpanIds,
    errorCount,
    cachedCount,
  };
}

export interface StartSpanInput {
  traceId?: string;
  spanId?: string;
  parentSpanId?: string;
  name: string;
  serviceName?: string;
  kind?: OtelSpanKind;
  startTimeMs?: number;
  attributes?: Record<string, string | number | boolean>;
  events?: OtelSpanEvent[];
}

export interface FinishSpanOptions {
  status?: OtelSpanStatus;
  statusMessage?: string;
  endTimeMs?: number;
  durationMs?: number;
  attributes?: Record<string, string | number | boolean>;
  events?: OtelSpanEvent[];
}

export interface RecordSpanInput {
  traceId?: string;
  spanId?: string;
  parentSpanId?: string;
  name: string;
  serviceName?: string;
  kind?: OtelSpanKind;
  status?: OtelSpanStatus;
  statusMessage?: string;
  startTimeMs?: number;
  endTimeMs?: number;
  durationMs?: number;
  startTimeUs?: number;
  durationUs?: number;
  attributes?: Record<string, string | number | boolean>;
  events?: OtelSpanEvent[];
}

export interface OtelTraceAggregatorOptions {
  maxTraces?: number;
  maxSpansPerTrace?: number;
  nowFn?: () => number;
}

interface ActivePerfAnchor {
  perfStartMs: number;
  explicitStartTimeMs: boolean;
}

export class OtelTraceAggregator {
  private readonly maxTraces: number;
  private readonly maxSpansPerTrace: number;
  private readonly nowFn: () => number;
  private idSeq = 0;

  private traces = new Map<string, OtelSpan[]>();
  private traceOrder: string[] = [];
  private spansById = new Map<string, OtelSpan>();
  private activePerfAnchors = new Map<string, ActivePerfAnchor>();

  constructor(options?: OtelTraceAggregatorOptions) {
    this.maxTraces =
      options?.maxTraces !== undefined && options.maxTraces > 0
        ? Math.floor(options.maxTraces)
        : DEFAULT_MAX_TRACES;
    this.maxSpansPerTrace =
      options?.maxSpansPerTrace !== undefined && options.maxSpansPerTrace > 0
        ? Math.floor(options.maxSpansPerTrace)
        : DEFAULT_MAX_SPANS_PER_TRACE;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  public generateTraceId(): string {
    this.idSeq += 1;
    return randomHex(16, this.idSeq);
  }

  public generateSpanId(): string {
    this.idSeq += 1;
    return randomHex(8, this.idSeq);
  }

  private getPerfNow(): number {
    if (
      typeof performance !== 'undefined' &&
      typeof performance.now === 'function'
    ) {
      return performance.now();
    }
    return this.nowFn();
  }

  private touchTrace(traceId: string, span: OtelSpan): void {
    const existing = this.traces.get(traceId);
    if (existing) {
      existing.push(span);
      if (existing.length > this.maxSpansPerTrace) {
        const evicted = existing.shift();
        if (evicted) {
          this.spansById.delete(evicted.spanId);
          this.activePerfAnchors.delete(evicted.spanId);
        }
      }
    } else {
      this.traces.set(traceId, [span]);
      this.traceOrder.push(traceId);
      while (this.traceOrder.length > this.maxTraces) {
        const evictedTraceId = this.traceOrder.shift();
        if (evictedTraceId) {
          const evictedSpans = this.traces.get(evictedTraceId) ?? [];
          for (const evicted of evictedSpans) {
            this.spansById.delete(evicted.spanId);
            this.activePerfAnchors.delete(evicted.spanId);
          }
          this.traces.delete(evictedTraceId);
        }
      }
    }
    this.spansById.set(span.spanId, span);
  }

  /**
   * Starts a new OpenTelemetry span (supports either an options object or positional args).
   */
  public startSpan(input: StartSpanInput): OtelSpan;
  public startSpan(
    traceId: string,
    name: string,
    options?: Omit<StartSpanInput, 'traceId' | 'name'>
  ): OtelSpan;
  public startSpan(
    inputOrTraceId: StartSpanInput | string,
    maybeName?: string,
    maybeOptions?: Omit<StartSpanInput, 'traceId' | 'name'>
  ): OtelSpan {
    const input: StartSpanInput =
      typeof inputOrTraceId === 'string'
        ? {
            ...(maybeOptions ?? {}),
            traceId: inputOrTraceId,
            name: maybeName ?? 'span',
          }
        : inputOrTraceId;

    const traceId = input.traceId ?? this.generateTraceId();
    const spanId = input.spanId ?? this.generateSpanId();
    const startTimeMs =
      input.startTimeMs !== undefined ? input.startTimeMs : this.nowFn();
    const startTimeUs = Math.round(startTimeMs * 1000);

    const span: OtelSpan = {
      traceId,
      spanId,
      parentSpanId: input.parentSpanId,
      name: input.name,
      serviceName: input.serviceName ?? 'nexus-kernel',
      kind: input.kind ?? 'INTERNAL',
      status: 'OK',
      startTimeMs,
      endTimeMs: startTimeMs,
      durationMs: 0,
      startTimeUs,
      durationUs: 0,
      attributes: input.attributes ? { ...input.attributes } : {},
      events: input.events
        ? input.events.map((ev) => ({
            ...ev,
            attributes: ev.attributes ? { ...ev.attributes } : undefined,
          }))
        : [],
    };

    this.activePerfAnchors.set(spanId, {
      perfStartMs: this.getPerfNow(),
      explicitStartTimeMs: input.startTimeMs !== undefined,
    });
    this.touchTrace(traceId, span);
    return cloneSpan(span);
  }

  /**
   * Completes an active span, computing exact millisecond and microsecond durations.
   */
  public finishSpan(spanId: string, options?: FinishSpanOptions): OtelSpan;
  public finishSpan(
    spanId: string,
    status: OtelSpanStatus,
    attributes?: Record<string, string | number | boolean>
  ): OtelSpan;
  public finishSpan(
    traceId: string,
    spanId: string,
    options?: FinishSpanOptions
  ): OtelSpan;
  public finishSpan(
    first: string,
    second?: FinishSpanOptions | OtelSpanStatus | string,
    third?: Record<string, string | number | boolean> | FinishSpanOptions
  ): OtelSpan {
    let spanId = first;
    let opts: FinishSpanOptions = {};

    if (typeof second === 'string') {
      if (
        second === 'OK' ||
        second === 'ERROR' ||
        second === 'CACHED' ||
        second === 'RETRY'
      ) {
        opts = {
          status: second,
          attributes: third as Record<string, string | number | boolean> | undefined,
        };
      } else {
        spanId = second;
        opts = (third as FinishSpanOptions | undefined) ?? {};
      }
    } else if (second !== undefined) {
      opts = second;
    }

    const span = this.spansById.get(spanId);
    if (!span) {
      throw new Error(`Cannot finish unknown OtelSpan: ${spanId}`);
    }

    const anchor = this.activePerfAnchors.get(spanId);
    this.activePerfAnchors.delete(spanId);

    let durationMs: number;
    let endTimeMs: number;
    let durationUs: number;

    if (opts.durationMs !== undefined && Number.isFinite(opts.durationMs)) {
      durationMs = Math.max(0, roundMs(opts.durationMs));
      endTimeMs = span.startTimeMs + durationMs;
      durationUs = Math.max(0, Math.round(opts.durationMs * 1000));
    } else if (opts.endTimeMs !== undefined && Number.isFinite(opts.endTimeMs)) {
      endTimeMs = Math.max(span.startTimeMs, opts.endTimeMs);
      const rawDiff = Math.max(0, endTimeMs - span.startTimeMs);
      durationMs = roundMs(rawDiff);
      durationUs = Math.max(0, Math.round(rawDiff * 1000));
    } else if (anchor && !anchor.explicitStartTimeMs) {
      const perfElapsed = Math.max(0, this.getPerfNow() - anchor.perfStartMs);
      const wallEnd = this.nowFn();
      const wallElapsed = Math.max(0, wallEnd - span.startTimeMs);
      const effectiveElapsed =
        wallElapsed > perfElapsed + 5 ? wallElapsed : perfElapsed;
      durationMs = roundMs(effectiveElapsed);
      endTimeMs = Math.max(wallEnd, span.startTimeMs + durationMs);
      durationUs = Math.max(0, Math.round(effectiveElapsed * 1000));
    } else {
      const wallEnd = this.nowFn();
      const rawDiff = Math.max(0, wallEnd - span.startTimeMs);
      durationMs = roundMs(rawDiff);
      endTimeMs = Math.max(span.startTimeMs, wallEnd);
      durationUs = Math.max(0, Math.round(rawDiff * 1000));
    }

    span.endTimeMs = endTimeMs;
    span.durationMs = durationMs;
    span.durationUs = durationUs;
    if (opts.status !== undefined) {
      span.status = opts.status;
    }
    if (opts.statusMessage !== undefined) {
      span.statusMessage = opts.statusMessage;
    }
    if (opts.attributes) {
      span.attributes = { ...span.attributes, ...opts.attributes };
    }
    if (opts.events && opts.events.length > 0) {
      for (const ev of opts.events) {
        span.events.push({
          ...ev,
          attributes: ev.attributes ? { ...ev.attributes } : undefined,
        });
      }
    }

    return cloneSpan(span);
  }

  /**
   * Records a completed span directly, synthesizing missing timestamps/IDs cleanly.
   */
  public recordSpan(input: RecordSpanInput): OtelSpan {
    const traceId = input.traceId ?? this.generateTraceId();
    const spanId = input.spanId ?? this.generateSpanId();
    const startTimeMs =
      input.startTimeMs !== undefined && Number.isFinite(input.startTimeMs)
        ? input.startTimeMs
        : this.nowFn();

    let durationMs: number;
    let endTimeMs: number;

    if (input.durationMs !== undefined && Number.isFinite(input.durationMs)) {
      durationMs = Math.max(0, roundMs(input.durationMs));
      endTimeMs =
        input.endTimeMs !== undefined && Number.isFinite(input.endTimeMs)
          ? Math.max(startTimeMs, input.endTimeMs)
          : startTimeMs + durationMs;
    } else if (input.endTimeMs !== undefined && Number.isFinite(input.endTimeMs)) {
      endTimeMs = Math.max(startTimeMs, input.endTimeMs);
      durationMs = roundMs(endTimeMs - startTimeMs);
    } else if (input.durationUs !== undefined && Number.isFinite(input.durationUs)) {
      durationMs = Math.max(0, roundMs(input.durationUs / 1000));
      endTimeMs = startTimeMs + durationMs;
    } else {
      durationMs = 0;
      endTimeMs = startTimeMs;
    }

    const startTimeUs =
      input.startTimeUs !== undefined && Number.isFinite(input.startTimeUs)
        ? Math.round(input.startTimeUs)
        : Math.round(startTimeMs * 1000);
    const durationUs =
      input.durationUs !== undefined && Number.isFinite(input.durationUs)
        ? Math.max(0, Math.round(input.durationUs))
        : Math.max(0, Math.round((endTimeMs - startTimeMs) * 1000));

    const span: OtelSpan = {
      traceId,
      spanId,
      parentSpanId: input.parentSpanId,
      name: input.name,
      serviceName: input.serviceName ?? 'nexus-kernel',
      kind: input.kind ?? 'INTERNAL',
      status: input.status ?? 'OK',
      statusMessage: input.statusMessage,
      startTimeMs,
      endTimeMs,
      durationMs,
      startTimeUs,
      durationUs,
      attributes: input.attributes ? { ...input.attributes } : {},
      events: input.events
        ? input.events.map((ev) => ({
            ...ev,
            attributes: ev.attributes ? { ...ev.attributes } : undefined,
          }))
        : [],
    };

    const existing = this.spansById.get(spanId);
    if (existing) {
      Object.assign(existing, span);
      return cloneSpan(existing);
    }

    this.touchTrace(traceId, span);
    return cloneSpan(span);
  }

  public addEvent(
    spanId: string,
    name: string,
    attributes?: Record<string, string | number | boolean>,
    timestamp?: number
  ): OtelSpan | undefined {
    const span = this.spansById.get(spanId);
    if (!span) return undefined;
    span.events.push({
      name,
      timestamp: timestamp ?? this.nowFn(),
      attributes: attributes ? { ...attributes } : undefined,
    });
    return cloneSpan(span);
  }

  public getSpan(spanId: string): OtelSpan | undefined {
    const span = this.spansById.get(spanId);
    return span ? cloneSpan(span) : undefined;
  }

  public getTraceSpans(traceId: string): OtelSpan[] {
    const list = this.traces.get(traceId);
    return list ? list.map(cloneSpan) : [];
  }

  public getAllTraceIds(): string[] {
    return [...this.traceOrder];
  }

  public buildWaterfall(traceId: string): TraceWaterfall {
    const spans = this.traces.get(traceId) ?? [];
    return buildTraceWaterfall(traceId, spans);
  }

  public getRecentWaterfalls(limit = 10): TraceWaterfall[] {
    const count = Math.max(0, Math.floor(limit));
    if (count === 0) return [];
    const recentIds = this.traceOrder.slice(-count).reverse();
    return recentIds.map((id) => this.buildWaterfall(id));
  }

  public clear(): void {
    this.traces.clear();
    this.traceOrder = [];
    this.spansById.clear();
    this.activePerfAnchors.clear();
  }
}
