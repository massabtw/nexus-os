/**
 * Nexus OS Sovereign AI Control Plane — Multi-Agent DAG Orchestrator
 *
 * Pure TypeScript kernel module (zero Node built-in imports; safe for Next.js
 * client bundles and `npx tsx` execution):
 * - Kahn's Topological Sort cycle detection + exact cycle-path extraction via DFS
 * - Topological-level parallel ExecutionWave planner (longest upstream depth)
 * - Concurrent wave execution with `maxConcurrency` semaphore & AbortSignal support
 * - Exponential backoff + bounded jitter retry engine honoring `failTimes` / `simulateFailure`
 * - Upstream parent output propagation (`{{parentId}}` & `edge.dataMapping` + context summary)
 * - Hierarchical OpenTelemetry spans (`dag.execute` -> `dag.wave` -> `dag.node`) with >= 1us durations
 * - ResilienceGateway routing, FinOpsLedger accounting (incl. token-diet AST pruning), and EcosystemRegistry updates
 */

import type { EcosystemRegistry } from './ecosystemRegistry';
import type { FinOpsLedger, OtelTraceAggregator } from './finopsAndTelemetry';
import { canonicalPromptHash, type ResilienceGateway } from './resilienceGateway';
import type {
  CycleDetectionResult,
  DagEdge,
  DagExecutionResult,
  DagExecutionStatus,
  DagNode,
  DagNodeExecutionResult,
  DagNodeExecutionStatus,
  DagNodeRole,
  DagPipelineDefinition,
  ExecutionWave,
  GatewayDecision,
  GatewayRequest,
  GatewayTaskType,
  ModelProfile,
  OtelSpanStatus,
  ProviderId,
  RetryPolicy,
} from './types';

// ============================================================================
// Errors & Option Interfaces
// ============================================================================

export class DagCycleError extends Error {
  public readonly cyclePath: string[];

  constructor(cyclePath: string[], message?: string) {
    const formattedPath = cyclePath.length > 0 ? cyclePath.join(' -> ') : 'unknown';
    super(message ?? `Cycle detected in DAG: ${formattedPath}`);
    this.name = 'DagCycleError';
    this.cyclePath = [...cyclePath];
    Object.setPrototypeOf(this, DagCycleError.prototype);
  }
}

export interface DagOrchestratorOptions {
  gateway: ResilienceGateway;
  ledger: FinOpsLedger;
  tracer: OtelTraceAggregator;
  registry?: EcosystemRegistry;
  nowFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
}

export interface DagExecuteOptions {
  fastMode?: boolean;
  onWaveStart?: (waveIndex: number, nodeIds: string[]) => void;
  onNodeComplete?: (result: DagNodeExecutionResult) => void;
  signal?: AbortSignal;
}

export interface PlannedWavesResult {
  waves: ExecutionWave[];
  topologicalOrder: string[];
}

// ============================================================================
// Constants & Pure Helpers
// ============================================================================

const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  initialDelayMs: 12,
  backoffMultiplier: 2,
  maxDelayMs: 200,
};

const KNOWN_PROVIDERS: ReadonlySet<string> = new Set<ProviderId>([
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'groq',
  'ollama',
]);

function roundMs(value: number): number {
  return Math.max(0.001, Math.round(value * 1000) / 1000);
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getPerfNow(fallbackNow: () => number): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return fallbackNow();
}

function inferTaskType(role: DagNodeRole): GatewayTaskType {
  switch (role) {
    case 'coder':
      return 'coding';
    case 'verifier':
      return 'verification';
    case 'planner':
    case 'gateway':
      return 'reasoning';
    case 'synthesizer':
      return 'summarization';
    case 'tool':
      return 'tool_use';
    default:
      return 'coding';
  }
}

function parseSimulatedFailureProviders(node: DagNode): ProviderId[] | undefined {
  const raw = node.metadata?.simulateProviderOutage;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = raw
      .split(',')
      .map((part) => part.trim())
      .filter((part): part is ProviderId => KNOWN_PROVIDERS.has(part));
    if (parsed.length > 0) {
      return parsed;
    }
  }
  if (raw === true && node.provider) {
    return [node.provider];
  }
  return undefined;
}

function resolveTargetBreakerProvider(node: DagNode): ProviderId | undefined {
  const metaTarget = node.metadata?.targetBreaker;
  if (typeof metaTarget === 'string' && KNOWN_PROVIDERS.has(metaTarget)) {
    return metaTarget as ProviderId;
  }
  return node.provider;
}

function computeRetryDelayMs(policy: RetryPolicy, attempt: number): number {
  const exp = policy.initialDelayMs * Math.pow(policy.backoffMultiplier, Math.max(0, attempt - 1));
  const capped = Math.min(policy.maxDelayMs, Math.max(0, exp));
  if (capped <= 0) {
    return 0;
  }
  // Equal-floor jitter [0.65, 1.0] preserves monotonic growth across >=2x backoff while avoiding thundering herds.
  const jittered = capped * (0.65 + Math.random() * 0.35);
  return Math.max(1, Math.round(jittered * 100) / 100);
}

function computeExtraSavedTokens(
  node: DagNode,
  decision: GatewayDecision,
  promptLength: number
): number {
  const explicitPruned = node.metadata?.prunedTokens;
  if (typeof explicitPruned === 'number' && Number.isFinite(explicitPruned) && explicitPruned > 0) {
    return Math.round(explicitPruned);
  }
  if (node.moduleId === 'token-diet-mcp') {
    const pctRaw = node.metadata?.astCompressionPct;
    const pct =
      typeof pctRaw === 'number' && Number.isFinite(pctRaw)
        ? Math.max(20, Math.min(90, pctRaw))
        : 75;
    const compressedTokens =
      decision.inputTokens > 0 ? decision.inputTokens : Math.max(32, Math.ceil(promptLength / 4));
    return Math.max(250, Math.round(compressedTokens * (pct / (100 - pct))));
  }
  return 0;
}

function createAbortError(): Error {
  const err = new Error('DAG execution aborted by AbortSignal');
  err.name = 'AbortError';
  return err;
}

// ============================================================================
// DagOrchestrator
// ============================================================================

export class DagOrchestrator {
  private readonly gateway: ResilienceGateway;
  private readonly ledger: FinOpsLedger;
  private readonly tracer: OtelTraceAggregator;
  private readonly registry?: EcosystemRegistry;
  private readonly nowFn: () => number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private executionSeq = 0;

  constructor(options: DagOrchestratorOptions) {
    this.gateway = options.gateway;
    this.ledger = options.ledger;
    this.tracer = options.tracer;
    this.registry = options.registry;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.sleepFn = options.sleepFn ?? defaultSleep;
  }

  /**
   * Runs Kahn's Topological Sort over `nodes` and `edges`.
   * If visited count < nodes.length, extracts the exact cycle path via 3-color DFS
   * over unvisited nodes.
   */
  public detectCycles(nodes: DagNode[], edges: DagEdge[]): CycleDetectionResult {
    const nodeIds: string[] = [];
    const nodeSet = new Set<string>();
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    const seenEdges = new Set<string>();

    for (const node of nodes) {
      if (!nodeSet.has(node.id)) {
        nodeSet.add(node.id);
        nodeIds.push(node.id);
        inDegree.set(node.id, 0);
        adj.set(node.id, []);
      }
    }

    for (const edge of edges) {
      if (!nodeSet.has(edge.from) || !nodeSet.has(edge.to)) {
        continue;
      }
      const edgeKey = `${edge.from}\u0000${edge.to}`;
      if (seenEdges.has(edgeKey)) {
        continue;
      }
      seenEdges.add(edgeKey);
      adj.get(edge.from)!.push(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    }

    const queue: string[] = [];
    for (const id of nodeIds) {
      if ((inDegree.get(id) ?? 0) === 0) {
        queue.push(id);
      }
    }

    const topologicalOrder: string[] = [];
    const visited = new Set<string>();
    let head = 0;

    while (head < queue.length) {
      const current = queue[head];
      head += 1;
      visited.add(current);
      topologicalOrder.push(current);

      for (const next of adj.get(current) ?? []) {
        const nextDeg = (inDegree.get(next) ?? 0) - 1;
        inDegree.set(next, nextDeg);
        if (nextDeg === 0) {
          queue.push(next);
        }
      }
    }

    if (topologicalOrder.length === nodeIds.length) {
      return {
        hasCycle: false,
        cyclePath: [],
        topologicalOrder,
        unreachableNodes: [],
      };
    }

    const unvisited = nodeIds.filter((id) => !visited.has(id));
    const unvisitedSet = new Set<string>(unvisited);
    const cyclePath = this.extractCyclePathDfs(unvisited, unvisitedSet, adj);

    return {
      hasCycle: true,
      cyclePath,
      topologicalOrder,
      unreachableNodes: unvisited,
    };
  }

  /**
   * Validates acyclicity (throwing `DagCycleError` deterministically if cyclic)
   * and partitions nodes into parallel `ExecutionWave[]` via Kahn wave peeling
   * (equivalent to longest upstream topological depth).
   */
  public planWaves(
    pipeline: Pick<DagPipelineDefinition, 'nodes' | 'edges'>
  ): PlannedWavesResult {
    const cycleResult = this.detectCycles(pipeline.nodes, pipeline.edges);
    if (cycleResult.hasCycle) {
      throw new DagCycleError(cycleResult.cyclePath);
    }

    if (pipeline.nodes.length === 0) {
      return { waves: [], topologicalOrder: [] };
    }

    const nodeMap = new Map<string, DagNode>();
    const nodeIds: string[] = [];
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    const seenEdges = new Set<string>();

    for (const node of pipeline.nodes) {
      if (!nodeMap.has(node.id)) {
        nodeMap.set(node.id, node);
        nodeIds.push(node.id);
        inDegree.set(node.id, 0);
        adj.set(node.id, []);
      }
    }

    for (const edge of pipeline.edges) {
      if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) {
        continue;
      }
      const edgeKey = `${edge.from}\u0000${edge.to}`;
      if (seenEdges.has(edgeKey)) {
        continue;
      }
      seenEdges.add(edgeKey);
      adj.get(edge.from)!.push(edge.to);
      inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
    }

    let currentWaveIds: string[] = [];
    for (const id of nodeIds) {
      if ((inDegree.get(id) ?? 0) === 0) {
        currentWaveIds.push(id);
      }
    }

    const waves: ExecutionWave[] = [];
    const topologicalOrder: string[] = [];
    let waveIndex = 0;

    while (currentWaveIds.length > 0) {
      let maxEstimatedMs = 1;
      for (const id of currentWaveIds) {
        topologicalOrder.push(id);
        const est = nodeMap.get(id)?.simulatedLatencyMs ?? 15;
        if (est > maxEstimatedMs) {
          maxEstimatedMs = est;
        }
      }

      waves.push({
        waveIndex,
        nodeIds: [...currentWaveIds],
        estimatedDurationMs: maxEstimatedMs,
      });

      const nextWaveIds: string[] = [];
      for (const id of currentWaveIds) {
        for (const nextId of adj.get(id) ?? []) {
          const remaining = (inDegree.get(nextId) ?? 0) - 1;
          inDegree.set(nextId, remaining);
          if (remaining === 0) {
            nextWaveIds.push(nextId);
          }
        }
      }

      currentWaveIds = nextWaveIds;
      waveIndex += 1;
    }

    return { waves, topologicalOrder };
  }

  /**
   * Executes a multi-agent DAG pipeline wave-by-wave with concurrent Promise.all scheduling,
   * retry backoff+jitter, upstream output propagation, ResilienceGateway routing, FinOpsLedger
   * accounting, and nested OpenTelemetry span waterfall collection.
   */
  public async execute(
    pipeline: DagPipelineDefinition,
    options: DagExecuteOptions = {}
  ): Promise<DagExecutionResult> {
    const { waves } = this.planWaves(pipeline);

    if (options.signal?.aborted) {
      throw createAbortError();
    }

    const fastMode = options.fastMode ?? false;
    this.executionSeq += 1;
    const execStartMs = this.nowFn();
    const executionId = `exec_${execStartMs.toString(36)}_${this.executionSeq}`;
    const traceId = this.tracer.generateTraceId();

    const nodeMap = new Map<string, DagNode>();
    for (const node of pipeline.nodes) {
      nodeMap.set(node.id, node);
    }

    const incomingEdgesByTarget = new Map<string, DagEdge[]>();
    for (const edge of pipeline.edges) {
      if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) {
        continue;
      }
      const list = incomingEdgesByTarget.get(edge.to);
      if (list) {
        list.push(edge);
      } else {
        incomingEdgesByTarget.set(edge.to, [edge]);
      }
    }

    const rootSpan = this.tracer.startSpan({
      traceId,
      name: `dag.execute:${pipeline.id}`,
      serviceName: 'nexus-dag-orchestrator',
      kind: 'INTERNAL',
      startTimeMs: execStartMs,
      attributes: {
        'dag.execution_id': executionId,
        'dag.pipeline_id': pipeline.id,
        'dag.pipeline_name': pipeline.name,
        'dag.wave_count': waves.length,
        'dag.node_count': pipeline.nodes.length,
        'dag.fast_mode': fastMode,
      },
    });

    const nodeResults: Record<string, DagNodeExecutionResult> = {};
    const executionOrder: string[] = [];
    const upstreamOutputs: Record<string, string> = {};
    const cachedFullOutputs = new Map<string, string>();

    let totalCostUsd = 0;
    let totalSavedCostUsd = 0;
    let cacheHits = 0;
    let totalRetries = 0;
    let abortedMidRun = false;
    let cursorMs = execStartMs;

    for (const wave of waves) {
      if (options.signal?.aborted) {
        abortedMidRun = true;
      }

      const waveStartMs = Math.max(this.nowFn(), cursorMs);
      const waveSpan = this.tracer.startSpan({
        traceId,
        parentSpanId: rootSpan.spanId,
        name: `dag.wave:${wave.waveIndex}`,
        serviceName: 'nexus-wave-scheduler',
        kind: 'INTERNAL',
        startTimeMs: waveStartMs,
        attributes: {
          'dag.pipeline_id': pipeline.id,
          'dag.wave_index': wave.waveIndex,
          'dag.wave_size': wave.nodeIds.length,
        },
      });

      if (abortedMidRun) {
        let skippedEndMs = waveStartMs;
        for (const nodeId of wave.nodeIds) {
          const node = nodeMap.get(nodeId)!;
          const skipped = this.recordSkippedNode({
            node,
            waveIndex: wave.waveIndex,
            traceId,
            parentSpanId: waveSpan.spanId,
            startTimeMs: waveStartMs,
            parents: this.getUniqueParentIds(incomingEdgesByTarget.get(nodeId)),
            reason: 'Execution aborted by AbortSignal',
          });
          nodeResults[nodeId] = skipped;
          executionOrder.push(nodeId);
          options.onNodeComplete?.(skipped);
          skippedEndMs = Math.max(skippedEndMs, skipped.finishedAt);
        }

        const waveDur = roundMs(Math.max(0.05, skippedEndMs - waveStartMs));
        this.tracer.finishSpan(waveSpan.spanId, {
          status: 'ERROR',
          statusMessage: 'Aborted by AbortSignal',
          durationMs: waveDur,
          attributes: { 'dag.aborted': true },
        });
        cursorMs = waveStartMs + waveDur;
        continue;
      }

      options.onWaveStart?.(wave.waveIndex, [...wave.nodeIds]);

      const waveConcurrency =
        pipeline.maxConcurrency !== undefined &&
        Number.isFinite(pipeline.maxConcurrency) &&
        pipeline.maxConcurrency > 0
          ? Math.min(Math.floor(pipeline.maxConcurrency), wave.nodeIds.length)
          : wave.nodeIds.length;

      const waveNodeOutputs = await this.runWithConcurrency(
        wave.nodeIds,
        waveConcurrency,
        async (nodeId): Promise<DagNodeExecutionResult> => {
          const node = nodeMap.get(nodeId)!;
          const incomingEdges = incomingEdgesByTarget.get(nodeId) ?? [];
          const parentIds = this.getUniqueParentIds(incomingEdges);

          const skipReason = this.checkIncomingEdgeConditions(
            incomingEdges,
            nodeResults,
            options.signal
          );
          if (skipReason !== null) {
            const skipped = this.recordSkippedNode({
              node,
              waveIndex: wave.waveIndex,
              traceId,
              parentSpanId: waveSpan.spanId,
              startTimeMs: Math.max(this.nowFn(), waveStartMs),
              parents: parentIds,
              reason: skipReason,
            });
            options.onNodeComplete?.(skipped);
            return skipped;
          }

          const result = await this.executeSingleNode({
            node,
            pipeline,
            waveIndex: wave.waveIndex,
            waveStartMs,
            traceId,
            waveSpanId: waveSpan.spanId,
            incomingEdges,
            parentIds,
            upstreamOutputs,
            cachedFullOutputs,
            fastMode,
            signal: options.signal,
          });
          options.onNodeComplete?.(result);
          return result;
        }
      );

      let waveHadFailure = false;
      let maxWaveEndMs = waveStartMs + 0.05;

      for (const res of waveNodeOutputs) {
        nodeResults[res.nodeId] = res;
        executionOrder.push(res.nodeId);

        totalCostUsd += res.costUsd;
        totalSavedCostUsd += res.savedCostUsd;
        if (res.status === 'CACHED') {
          cacheHits += 1;
        }
        if (res.attempts > 1) {
          totalRetries += res.attempts - 1;
        }
        if (res.status === 'FAILED') {
          waveHadFailure = true;
        }
        if (res.output !== undefined) {
          upstreamOutputs[res.nodeId] = res.output;
        }
        if (res.finishedAt > maxWaveEndMs) {
          maxWaveEndMs = res.finishedAt;
        }
      }

      const waveDurationMs = roundMs(Math.max(0.05, maxWaveEndMs - waveStartMs, this.nowFn() - waveStartMs));
      this.tracer.finishSpan(waveSpan.spanId, {
        status: waveHadFailure ? 'ERROR' : 'OK',
        durationMs: waveDurationMs,
        attributes: {
          'dag.wave_completed_nodes': waveNodeOutputs.length,
        },
      });
      cursorMs = waveStartMs + waveDurationMs;
    }

    const execEndMs = Math.max(execStartMs + 0.05, cursorMs, this.nowFn());
    const totalDurationMs = roundMs(execEndMs - execStartMs);
    const overallStatus = this.computeExecutionStatus(
      pipeline.nodes,
      pipeline.edges,
      nodeResults,
      abortedMidRun
    );

    this.tracer.finishSpan(rootSpan.spanId, {
      status: overallStatus === 'FAILED' ? 'ERROR' : 'OK',
      durationMs: totalDurationMs,
      attributes: {
        'dag.status': overallStatus,
        'finops.total_cost_usd': Math.round(totalCostUsd * 1_000_000) / 1_000_000,
        'finops.total_saved_usd': Math.round(totalSavedCostUsd * 1_000_000) / 1_000_000,
        'finops.cache_hits': cacheHits,
        'dag.total_retries': totalRetries,
      },
    });

    const waterfall = this.tracer.buildWaterfall(traceId);

    return {
      executionId,
      pipelineId: pipeline.id,
      pipelineName: pipeline.name,
      traceId,
      status: overallStatus,
      waves,
      nodeResults,
      executionOrder,
      startedAt: execStartMs,
      finishedAt: execStartMs + totalDurationMs,
      totalDurationMs,
      totalCostUsd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
      totalSavedCostUsd: Math.round(totalSavedCostUsd * 1_000_000) / 1_000_000,
      cacheHits,
      totalRetries,
      waterfall,
    };
  }

  // ==========================================================================
  // Internal Execution & Graph Helpers
  // ==========================================================================

  private extractCyclePathDfs(
    unvisited: string[],
    unvisitedSet: Set<string>,
    adj: Map<string, string[]>
  ): string[] {
    // 0 = unvisited, 1 = visiting (on current recursion stack), 2 = finished
    const state = new Map<string, 0 | 1 | 2>();
    for (const id of unvisited) {
      state.set(id, 0);
    }

    const stack: string[] = [];

    const dfs = (nodeId: string): string[] | null => {
      state.set(nodeId, 1);
      stack.push(nodeId);

      for (const next of adj.get(nodeId) ?? []) {
        if (!unvisitedSet.has(next)) {
          continue;
        }
        const nextState = state.get(next) ?? 0;
        if (nextState === 1) {
          const cycleStart = stack.indexOf(next);
          if (cycleStart >= 0) {
            return [...stack.slice(cycleStart), next];
          }
          return [next, next];
        }
        if (nextState === 0) {
          const found = dfs(next);
          if (found) {
            return found;
          }
        }
      }

      stack.pop();
      state.set(nodeId, 2);
      return null;
    };

    for (const id of unvisited) {
      if (state.get(id) === 0) {
        const cycle = dfs(id);
        if (cycle) {
          return cycle;
        }
      }
    }

    return unvisited.length > 0 ? [unvisited[0], unvisited[0]] : [];
  }

  private getUniqueParentIds(edges: DagEdge[] | undefined): string[] {
    if (!edges || edges.length === 0) {
      return [];
    }
    const seen = new Set<string>();
    const parents: string[] = [];
    for (const edge of edges) {
      if (!seen.has(edge.from)) {
        seen.add(edge.from);
        parents.push(edge.from);
      }
    }
    return parents;
  }

  private checkIncomingEdgeConditions(
    incomingEdges: DagEdge[],
    nodeResults: Record<string, DagNodeExecutionResult>,
    signal?: AbortSignal
  ): string | null {
    if (signal?.aborted) {
      return 'Execution aborted by AbortSignal';
    }
    if (incomingEdges.length === 0) {
      return null;
    }

    for (const edge of incomingEdges) {
      const parentRes = nodeResults[edge.from];
      if (!parentRes) {
        return `Missing upstream result for "${edge.from}"`;
      }
      const cond = edge.condition ?? 'on_success';
      if (cond === 'always') {
        continue;
      }
      if (cond === 'on_success') {
        if (parentRes.status !== 'COMPLETED' && parentRes.status !== 'CACHED') {
          return `Upstream dependency "${edge.from}" did not succeed (status=${parentRes.status})`;
        }
      } else if (cond === 'on_failure') {
        if (parentRes.status !== 'FAILED') {
          return `Condition on_failure skipped because "${edge.from}" had status=${parentRes.status}`;
        }
      }
    }

    return null;
  }

  private async runWithConcurrency<T, R>(
    items: readonly T[],
    concurrency: number,
    worker: (item: T) => Promise<R>
  ): Promise<R[]> {
    if (items.length === 0) {
      return [];
    }
    const results = new Array<R>(items.length);
    const limit = Math.max(1, Math.min(concurrency, items.length));
    let cursor = 0;

    const runners = Array.from({ length: limit }, async () => {
      while (cursor < items.length) {
        const idx = cursor;
        cursor += 1;
        results[idx] = await worker(items[idx]);
      }
    });

    await Promise.all(runners);
    return results;
  }

  private buildNodePrompts(
    node: DagNode,
    incomingEdges: DagEdge[],
    parentIds: string[],
    upstreamOutputs: Record<string, string>
  ): { prompt: string; systemPrompt?: string } {
    const templateVars = new Map<string, string>();
    const parentSnippets: string[] = [];

    for (const parentId of parentIds) {
      const val = Object.hasOwn(upstreamOutputs, parentId)
        ? upstreamOutputs[parentId]
        : undefined;
      if (val !== undefined) {
        templateVars.set(parentId, val);
        parentSnippets.push(`${parentId}: ${val.slice(0, 180)}`);
      }
    }

    for (const edge of incomingEdges) {
      const parentVal = Object.hasOwn(upstreamOutputs, edge.from)
        ? upstreamOutputs[edge.from]
        : undefined;
      if (parentVal !== undefined && edge.dataMapping) {
        for (const targetVar of Object.keys(edge.dataMapping)) {
          templateVars.set(targetVar, parentVal);
        }
      }
    }

    if (parentSnippets.length > 0) {
      templateVars.set('upstream', parentSnippets.join(' | '));
    }

    // Interpolate explicit {{var}} placeholders only so unparameterized prompts keep exact semantic cache affinity.
    const prompt = node.promptTemplate.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, key) => {
      const val = templateVars.get(key);
      return val !== undefined ? val : match;
    });

    const systemPrompt =
      parentSnippets.length > 0
        ? `Upstream DAG context (${parentSnippets.length} parent${
            parentSnippets.length === 1 ? '' : 's'
          }): ${parentSnippets.join(' ; ')}`
        : undefined;

    return { prompt, systemPrompt };
  }

  private recordSkippedNode(params: {
    node: DagNode;
    waveIndex: number;
    traceId: string;
    parentSpanId: string;
    startTimeMs: number;
    parents: string[];
    reason: string;
  }): DagNodeExecutionResult {
    const durationMs = 0.05;
    const span = this.tracer.recordSpan({
      traceId: params.traceId,
      parentSpanId: params.parentSpanId,
      name: `dag.node:${params.node.id}`,
      serviceName: params.node.moduleId ?? params.node.provider ?? 'nexus-agent-node',
      kind: 'CLIENT',
      status: 'OK',
      statusMessage: params.reason,
      startTimeMs: params.startTimeMs,
      durationMs,
      durationUs: 50,
      attributes: {
        'dag.node_id': params.node.id,
        'dag.wave_index': params.waveIndex,
        'dag.node_status': 'SKIPPED',
        'dag.skipped': true,
        ...(params.parents.length > 0 ? { 'dag.depends_on': params.parents.join(',') } : {}),
      },
    });

    return {
      nodeId: params.node.id,
      label: params.node.label,
      waveIndex: params.waveIndex,
      status: 'SKIPPED',
      attempts: 0,
      startedAt: params.startTimeMs,
      finishedAt: params.startTimeMs + durationMs,
      durationMs,
      provider: params.node.provider,
      modelId: params.node.modelId,
      costUsd: 0,
      savedCostUsd: 0,
      inputTokens: 0,
      outputTokens: 0,
      error: params.reason,
      spanId: span.spanId,
    };
  }

  private async executeSingleNode(params: {
    node: DagNode;
    pipeline: DagPipelineDefinition;
    waveIndex: number;
    waveStartMs: number;
    traceId: string;
    waveSpanId: string;
    incomingEdges: DagEdge[];
    parentIds: string[];
    upstreamOutputs: Record<string, string>;
    cachedFullOutputs: Map<string, string>;
    fastMode: boolean;
    signal?: AbortSignal;
  }): Promise<DagNodeExecutionResult> {
    const { node, pipeline, waveIndex, waveStartMs, traceId, waveSpanId, fastMode } = params;
    const nodeStartMs = Math.max(this.nowFn(), waveStartMs);
    const perfStart = getPerfNow(this.nowFn);

    const nodeSpan = this.tracer.startSpan({
      traceId,
      parentSpanId: waveSpanId,
      name: `dag.node:${node.id}`,
      serviceName: node.moduleId ?? node.provider ?? 'nexus-agent-node',
      kind: 'CLIENT',
      startTimeMs: nodeStartMs,
      attributes: {
        'dag.pipeline_id': pipeline.id,
        'dag.node_id': node.id,
        'dag.node_label': node.label,
        'dag.wave_index': waveIndex,
        'dag.role': node.role,
        ...(node.moduleId ? { 'dag.module_id': node.moduleId } : {}),
        ...(params.parentIds.length > 0 ? { 'dag.depends_on': params.parentIds.join(',') } : {}),
      },
    });

    const retryPolicy: RetryPolicy = node.retryPolicy
      ? {
          maxAttempts: Math.max(1, Math.floor(node.retryPolicy.maxAttempts)),
          initialDelayMs: Math.max(0, node.retryPolicy.initialDelayMs),
          backoffMultiplier: Math.max(1, node.retryPolicy.backoffMultiplier),
          maxDelayMs: Math.max(0, node.retryPolicy.maxDelayMs),
          retryableErrors: node.retryPolicy.retryableErrors,
        }
      : { ...DEFAULT_RETRY_POLICY };

    const { prompt, systemPrompt } = this.buildNodePrompts(
      node,
      params.incomingEdges,
      params.parentIds,
      params.upstreamOutputs
    );

    const isRecoveryProbe = node.metadata?.resetBreakerProbe === true;
    const targetBreakerProvider = resolveTargetBreakerProvider(node);
    const simulateProviderFailures = parseSimulatedFailureProviders(node);
    const bypassCache =
      node.metadata?.bypassCache === true ||
      Boolean(simulateProviderFailures?.length) ||
      isRecoveryProbe;

    // If this node is a post-cooldown recovery probe, transition OPEN -> HALF_OPEN before probing
    // so live watchers observe HALF_OPEN while the probe executes, then close cleanly upon probe pass.
    let scheduledProbeAt: number | null = null;
    if (isRecoveryProbe && targetBreakerProvider) {
      const breaker = this.gateway.getBreaker(targetBreakerProvider);
      const snap = breaker.getSnapshot(this.nowFn());
      if (snap.state === 'OPEN' && snap.nextAttemptAt !== null) {
        if (snap.nextAttemptAt <= this.nowFn()) {
          breaker.getState(this.nowFn());
        } else {
          scheduledProbeAt = snap.nextAttemptAt;
          breaker.getState(scheduledProbeAt);
        }
      }
    }

    let attempts = 0;
    let lastError = '';
    let finalDecision: GatewayDecision | null = null;
    let capturedOutput = '';

    for (let attempt = 1; attempt <= retryPolicy.maxAttempts; attempt += 1) {
      if (params.signal?.aborted) {
        lastError = 'Execution aborted by AbortSignal';
        break;
      }
      attempts = attempt;

      try {
        let attemptOutput = '';
        const runAttempt = async (): Promise<GatewayDecision> => {
          if (!fastMode && node.simulatedLatencyMs && node.simulatedLatencyMs > 0) {
            await this.sleepWithAbort(node.simulatedLatencyMs, params.signal);
          }

          if (params.signal?.aborted) {
            throw createAbortError();
          }

          const shouldInjectNodeFailure =
            typeof node.failTimes === 'number'
              ? attempt <= node.failTimes || (node.failTimes <= 0 && node.simulateFailure === true)
              : node.simulateFailure === true;

          if (shouldInjectNodeFailure) {
            throw new Error(
              `Simulated node failure on "${node.id}" (attempt ${attempt}/${retryPolicy.maxAttempts})`
            );
          }

          // Complete synthetic HALF_OPEN -> CLOSED transition at monotonic probe timestamp before routing
          if (isRecoveryProbe && targetBreakerProvider && scheduledProbeAt !== null) {
            const breaker = this.gateway.getBreaker(targetBreakerProvider);
            let probeTick = scheduledProbeAt + 1;
            const maxSteps = breaker.getSnapshot(probeTick).config.successThreshold + 5;
            for (let step = 0; step < maxSteps && breaker.getState(probeTick) !== 'CLOSED'; step += 1) {
              breaker.recordSuccess(probeTick);
              probeTick += 1;
            }
            scheduledProbeAt = null;
          }

          const routeRequest: GatewayRequest = {
            traceId,
            prompt,
            systemPrompt,
            policy: node.policy ?? pipeline.defaultPolicy,
            taskType: inferTaskType(node.role),
            preferredProvider: node.provider,
            preferredModelId: node.modelId,
            bypassCache,
            simulateProviderFailures,
            metadata: {
              pipelineId: pipeline.id,
              nodeId: node.id,
              role: node.role,
              ...(node.moduleId ? { moduleId: node.moduleId } : {}),
              ...(node.metadata ?? {}),
            },
          };

          return await this.gateway.route(routeRequest, (model: ModelProfile) => {
            const moduleTag = node.moduleId ? ` via ${node.moduleId}` : '';
            attemptOutput = `[${model.provider}/${model.id}${moduleTag}] ${node.label} completed (wave=${waveIndex}, attempt=${attempt})`;
            return attemptOutput;
          });
        };

        const attemptPromise = runAttempt();
        const decision =
          node.timeoutMs && node.timeoutMs > 0
            ? await this.withTimeout(attemptPromise, node.timeoutMs, node.id)
            : await attemptPromise;

        if (decision.outcome === 'BUDGET_EXCEEDED') {
          lastError = decision.reason;
          finalDecision = decision;
          break;
        }

        if (decision.outcome === 'RATE_LIMITED') {
          lastError = decision.reason;
          finalDecision = decision;
          if (
            attempt < retryPolicy.maxAttempts &&
            this.isRetryableError(lastError, retryPolicy) &&
            !params.signal?.aborted
          ) {
            const delayMs = computeRetryDelayMs(retryPolicy, attempt);
            this.tracer.addEvent(nodeSpan.spanId, 'retry.rate_limited', {
              attempt,
              maxAttempts: retryPolicy.maxAttempts,
              backoffDelayMs: delayMs,
              reason: decision.reason,
            });
            await this.sleepWithAbort(fastMode ? Math.min(2, delayMs) : delayMs, params.signal);
            continue;
          }
          break;
        }

        finalDecision = decision;
        if (decision.cacheHit) {
          const cachedFull = decision.cacheEntryId
            ? params.cachedFullOutputs.get(decision.cacheEntryId)
            : undefined;
          capturedOutput =
            cachedFull ??
            decision.responsePreview ??
            `[${decision.selectedProvider}/${decision.selectedModelId}] Semantic cache hit`;
        } else {
          capturedOutput =
            attemptOutput ||
            decision.responsePreview ||
            `[${decision.selectedProvider}/${decision.selectedModelId}] ${node.label} completed`;
          if (decision.cacheEntryId) {
            params.cachedFullOutputs.set(decision.cacheEntryId, capturedOutput);
          } else {
            const promptHash = canonicalPromptHash(prompt);
            const matchedEntry = this.gateway
              .getCacheEntries()
              .find((entry) => entry.promptHash === promptHash);
            if (matchedEntry) {
              params.cachedFullOutputs.set(matchedEntry.id, capturedOutput);
            }
          }
        }

        lastError = '';
        break;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        lastError = message;

        const canRetry =
          attempt < retryPolicy.maxAttempts &&
          this.isRetryableError(message, retryPolicy) &&
          !params.signal?.aborted;

        if (canRetry) {
          const delayMs = computeRetryDelayMs(retryPolicy, attempt);
          this.tracer.addEvent(nodeSpan.spanId, 'retry.scheduled', {
            attempt,
            maxAttempts: retryPolicy.maxAttempts,
            backoffDelayMs: delayMs,
            error: message,
          });
          try {
            await this.sleepWithAbort(fastMode ? Math.min(2, delayMs) : delayMs, params.signal);
          } catch (abortErr) {
            lastError = abortErr instanceof Error ? abortErr.message : String(abortErr);
            break;
          }
          continue;
        }
        break;
      }
    }

    const perfElapsedMs = Math.max(0, getPerfNow(this.nowFn) - perfStart);
    const wallElapsedMs = Math.max(0, this.nowFn() - nodeStartMs);
    const measuredMs = Math.max(perfElapsedMs, wallElapsedMs);

    const succeeded =
      finalDecision !== null &&
      finalDecision.outcome !== 'RATE_LIMITED' &&
      finalDecision.outcome !== 'BUDGET_EXCEEDED' &&
      lastError === '';
    const isCached = Boolean(finalDecision?.cacheHit && succeeded);

    let spanDurationMs: number;
    if (isCached) {
      spanDurationMs = roundMs(Math.max(0.05, Math.min(0.5, measuredMs > 0.05 ? measuredMs : 0.12)));
    } else if (fastMode) {
      const simHint = node.simulatedLatencyMs ? Math.min(node.simulatedLatencyMs, 8) : 1.5;
      spanDurationMs = roundMs(Math.max(0.25, measuredMs > 0.25 ? measuredMs : simHint));
    } else if (!succeeded) {
      spanDurationMs = roundMs(Math.max(0.5, measuredMs));
    } else {
      spanDurationMs = roundMs(Math.max(0.5, measuredMs, node.simulatedLatencyMs ?? 0));
    }

    const nodeStatus: DagNodeExecutionStatus = !succeeded
      ? 'FAILED'
      : isCached
      ? 'CACHED'
      : 'COMPLETED';

    const spanStatus: OtelSpanStatus = !succeeded
      ? 'ERROR'
      : isCached
      ? 'CACHED'
      : attempts > 1
      ? 'RETRY'
      : 'OK';

    let extraSavedTokens = 0;
    if (finalDecision) {
      extraSavedTokens = computeExtraSavedTokens(node, finalDecision, prompt.length);
      this.ledger.recordDecision(finalDecision, extraSavedTokens);
    }

    if (this.registry && node.moduleId && this.registry.getNode(node.moduleId)) {
      this.registry.recordNodeTraffic(node.moduleId, spanDurationMs, !succeeded);
    }

    this.tracer.finishSpan(nodeSpan.spanId, {
      status: spanStatus,
      ...(succeeded ? {} : { statusMessage: lastError || 'Node execution failed' }),
      durationMs: spanDurationMs,
      attributes: {
        'dag.node_status': nodeStatus,
        'dag.attempts': attempts,
        'cache.hit': isCached,
        ...(finalDecision
          ? {
              'llm.provider': finalDecision.selectedProvider,
              'llm.model': finalDecision.selectedModelId,
              'routing.outcome': finalDecision.outcome,
              'finops.cost_usd': finalDecision.actualCostUsd,
              'finops.saved_usd': finalDecision.savedCostUsd,
              'finops.input_tokens': finalDecision.inputTokens,
              'finops.output_tokens': finalDecision.outputTokens,
              'finops.pruned_tokens': extraSavedTokens,
            }
          : {}),
      },
    });

    return {
      nodeId: node.id,
      label: node.label,
      waveIndex,
      status: nodeStatus,
      attempts,
      startedAt: nodeStartMs,
      finishedAt: nodeStartMs + spanDurationMs,
      durationMs: spanDurationMs,
      provider: finalDecision?.selectedProvider ?? node.provider,
      modelId: finalDecision?.selectedModelId ?? node.modelId,
      outcome: finalDecision?.outcome,
      costUsd: finalDecision?.actualCostUsd ?? 0,
      savedCostUsd: finalDecision?.savedCostUsd ?? 0,
      inputTokens: finalDecision?.inputTokens ?? 0,
      outputTokens: finalDecision?.outputTokens ?? 0,
      output: succeeded ? capturedOutput : undefined,
      error: succeeded ? undefined : lastError || 'Node execution failed',
      spanId: nodeSpan.spanId,
    };
  }

  private isRetryableError(message: string, policy: RetryPolicy): boolean {
    if (!policy.retryableErrors || policy.retryableErrors.length === 0) {
      return true;
    }
    const lower = message.toLowerCase();
    return policy.retryableErrors.some((pattern) => lower.includes(pattern.toLowerCase()));
  }

  private async sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw createAbortError();
    }
    if (ms <= 0) {
      return;
    }
    if (!signal) {
      await this.sleepFn(ms);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (!settled) {
          settled = true;
          signal.removeEventListener('abort', onAbort);
          reject(createAbortError());
        }
      };
      signal.addEventListener('abort', onAbort, { once: true });
      void this.sleepFn(ms).then(
        () => {
          if (!settled) {
            settled = true;
            signal.removeEventListener('abort', onAbort);
            resolve();
          }
        },
        (err) => {
          if (!settled) {
            settled = true;
            signal.removeEventListener('abort', onAbort);
            reject(err);
          }
        }
      );
    });
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, nodeId: string): Promise<T> {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timerId = setTimeout(() => {
            reject(new Error(`Node "${nodeId}" exceeded timeout of ${timeoutMs}ms`));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timerId !== undefined) {
        clearTimeout(timerId);
      }
    }
  }

  private computeExecutionStatus(
    nodes: DagNode[],
    edges: DagEdge[],
    nodeResults: Record<string, DagNodeExecutionResult>,
    abortedMidRun: boolean
  ): DagExecutionStatus {
    if (abortedMidRun) {
      const anySuccess = Object.values(nodeResults).some(
        (r) => r.status === 'COMPLETED' || r.status === 'CACHED'
      );
      return anySuccess ? 'PARTIAL_SUCCESS' : 'FAILED';
    }

    const incomingByTarget = new Map<string, DagEdge[]>();
    for (const edge of edges) {
      const list = incomingByTarget.get(edge.to);
      if (list) {
        list.push(edge);
      } else {
        incomingByTarget.set(edge.to, [edge]);
      }
    }

    const expectedSkipMemo = new Map<string, boolean>();
    const isExpectedCompensationSkip = (nodeId: string, visiting = new Set<string>()): boolean => {
      const cached = expectedSkipMemo.get(nodeId);
      if (cached !== undefined) return cached;
      if (visiting.has(nodeId)) return false;
      visiting.add(nodeId);

      const res = Object.hasOwn(nodeResults, nodeId) ? nodeResults[nodeId] : undefined;
      if (!res || res.status !== 'SKIPPED') {
        expectedSkipMemo.set(nodeId, false);
        return false;
      }

      const incoming = incomingByTarget.get(nodeId) ?? [];
      if (incoming.length === 0) {
        expectedSkipMemo.set(nodeId, false);
        return false;
      }

      const allGatedByOnFailure = incoming.every((e) => {
        const cond = e.condition ?? 'on_success';
        const parentRes = Object.hasOwn(nodeResults, e.from) ? nodeResults[e.from] : undefined;
        if (!parentRes) return false;
        if (cond === 'on_failure' && parentRes.status !== 'FAILED') {
          return true;
        }
        if (cond !== 'always' && parentRes.status === 'SKIPPED') {
          return isExpectedCompensationSkip(e.from, visiting);
        }
        return false;
      });

      expectedSkipMemo.set(nodeId, allGatedByOnFailure);
      return allGatedByOnFailure;
    };

    let completedCount = 0;
    let failedCount = 0;
    let unexpectedSkipCount = 0;

    for (const node of nodes) {
      const res = Object.hasOwn(nodeResults, node.id) ? nodeResults[node.id] : undefined;
      if (!res) {
        unexpectedSkipCount += 1;
        continue;
      }
      if (res.status === 'COMPLETED' || res.status === 'CACHED') {
        completedCount += 1;
      } else if (res.status === 'FAILED') {
        failedCount += 1;
      } else if (res.status === 'SKIPPED') {
        if (!isExpectedCompensationSkip(node.id)) {
          unexpectedSkipCount += 1;
        }
      }
    }

    if (failedCount === 0 && unexpectedSkipCount === 0) {
      return 'COMPLETED';
    }
    if (completedCount > 0) {
      return 'PARTIAL_SUCCESS';
    }
    return 'FAILED';
  }
}
