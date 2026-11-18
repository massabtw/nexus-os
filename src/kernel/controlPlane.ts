/**
 * Nexus OS Sovereign AI Control Plane — Unified Kernel Facade
 *
 * Pure TypeScript kernel module (zero Node built-in imports; safe for Next.js
 * client bundles and `npx tsx` execution) unifying:
 * - EcosystemRegistry (8 built-in modules, custom registration, manifest & VS Code MCP exporters)
 * - ResilienceGateway (Circuit Breakers, Token Buckets, 128-D Semantic Cache, FinOps Policy Routing)
 * - FinOpsLedger (cost, baseline savings, AST token diet accounting, P50/P95/P99 metrics)
 * - OtelTraceAggregator (nested trace spans, critical-path flamegraph waterfalls)
 * - DagOrchestrator (Kahn cycle check, wave planning, concurrent DAG execution)
 */

import {
  DagOrchestrator,
  type DagExecuteOptions,
  type PlannedWavesResult,
} from './dagOrchestrator';
import { EcosystemRegistry } from './ecosystemRegistry';
import { FinOpsLedger, OtelTraceAggregator } from './finopsAndTelemetry';
import {
  ResilienceGateway,
  type ResilienceGatewayOptions,
} from './resilienceGateway';
import type {
  CircuitBreakerSnapshot,
  ControlPlaneTelemetrySnapshot,
  CustomModuleInput,
  CycleDetectionResult,
  DagEdge,
  DagExecutionResult,
  DagNode,
  DagPipelineDefinition,
  EcosystemNode,
  FinOpsPolicy,
  GatewayDecision,
  GatewayRequest,
  NexusManifest,
  OtelSpanStatus,
  ProviderId,
  TokenConsumeResult,
  VscodeMcpBundle,
} from './types';

// ============================================================================
// Configuration & Request Types
// ============================================================================

export interface NexusControlPlaneOptions {
  activePolicy?: FinOpsPolicy;
  dailyBudgetUsd?: number;
  nowFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
  gatewayOptions?: Omit<ResilienceGatewayOptions, 'nowFn'>;
  maxRecentExecutions?: number;
  maxRecentTraces?: number;
}

export type GatewayQueryInput = Omit<GatewayRequest, 'policy'> & {
  policy?: FinOpsPolicy;
};

export interface ControlPlaneExecuteOptions extends DagExecuteOptions {
  policyOverride?: FinOpsPolicy;
}

// ============================================================================
// NexusControlPlane
// ============================================================================

export class NexusControlPlane {
  public readonly registry: EcosystemRegistry;
  public readonly gateway: ResilienceGateway;
  public readonly ledger: FinOpsLedger;
  public readonly tracer: OtelTraceAggregator;
  public readonly orchestrator: DagOrchestrator;

  private readonly nowFn: () => number;
  private readonly startedAt: number;
  private readonly maxRecentExecutions: number;
  private readonly maxRecentTraces: number;

  private activePolicy: FinOpsPolicy;
  private recentExecutions: DagExecutionResult[] = [];
  private hasSeeded = false;

  constructor(options: NexusControlPlaneOptions = {}) {
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.startedAt = this.nowFn();
    this.activePolicy = options.activePolicy ?? 'BALANCED';
    this.maxRecentExecutions = Math.max(1, options.maxRecentExecutions ?? 25);
    this.maxRecentTraces = Math.max(1, options.maxRecentTraces ?? 15);

    this.registry = new EcosystemRegistry(undefined, undefined, this.nowFn);
    this.ledger = new FinOpsLedger({
      dailyBudgetUsd: options.dailyBudgetUsd ?? 250,
      nowFn: this.nowFn,
    });
    this.gateway = new ResilienceGateway({
      ...(options.gatewayOptions ?? {}),
      nowFn: this.nowFn,
      budgetRemainingFn:
        options.gatewayOptions?.budgetRemainingFn ??
        (() => this.ledger.getRemainingBudget()),
    });
    this.tracer = new OtelTraceAggregator({
      nowFn: this.nowFn,
    });
    this.orchestrator = new DagOrchestrator({
      gateway: this.gateway,
      ledger: this.ledger,
      tracer: this.tracer,
      registry: this.registry,
      nowFn: this.nowFn,
      sleepFn: options.sleepFn,
    });
  }

  public getRegistry(): EcosystemRegistry {
    return this.registry;
  }

  public getGateway(): ResilienceGateway {
    return this.gateway;
  }

  public getLedger(): FinOpsLedger {
    return this.ledger;
  }

  public getTracer(): OtelTraceAggregator {
    return this.tracer;
  }

  public getOrchestrator(): DagOrchestrator {
    return this.orchestrator;
  }

  /**
   * Returns a complete live telemetry snapshot across all Nexus OS subsystems.
   */
  public getSnapshot(): ControlPlaneTelemetrySnapshot {
    const now = this.nowFn();
    const uptimeSec = Math.max(0, Math.floor((now - this.startedAt) / 1000));
    return {
      timestamp: now,
      uptimeSec,
      activePolicy: this.activePolicy,
      ecosystemNodes: this.registry.getNodes(),
      circuitBreakers: this.gateway.getBreakerSnapshots(now),
      recentBreakerTransitions: this.gateway.getBreakerTransitions().slice(-40),
      tokenBuckets: this.gateway.getBucketSnapshots(now),
      models: this.gateway.getModels(),
      finops: this.ledger.getSnapshot(),
      semanticCacheSize: this.gateway.getCacheEntries().length,
      recentTraces: this.tracer.getRecentWaterfalls(this.maxRecentTraces),
      recentExecutions: [...this.recentExecutions],
    };
  }

  // --------------------------------------------------------------------------
  // DAG Pipelines & Orchestration
  // --------------------------------------------------------------------------

  public getPipelines(): DagPipelineDefinition[] {
    return this.registry.getPipelines();
  }

  public getPipeline(id: string): DagPipelineDefinition | undefined {
    return this.registry.getPipeline(id);
  }

  public addPipeline(pipeline: DagPipelineDefinition): DagPipelineDefinition {
    return this.registry.addPipeline(pipeline);
  }

  public validateDag(nodes: DagNode[], edges: DagEdge[]): CycleDetectionResult {
    return this.orchestrator.detectCycles(nodes, edges);
  }

  public planDagWaves(
    pipeline: Pick<DagPipelineDefinition, 'nodes' | 'edges'>
  ): PlannedWavesResult {
    return this.orchestrator.planWaves(pipeline);
  }

  public async executePipeline(
    pipelineOrId: string | DagPipelineDefinition,
    options: ControlPlaneExecuteOptions = {}
  ): Promise<DagExecutionResult> {
    const basePipeline =
      typeof pipelineOrId === 'string'
        ? this.registry.getPipeline(pipelineOrId)
        : pipelineOrId;

    if (!basePipeline) {
      throw new Error(`Unknown DAG pipeline: "${String(pipelineOrId)}"`);
    }

    const effectivePipeline: DagPipelineDefinition = options.policyOverride
      ? {
          ...basePipeline,
          defaultPolicy: options.policyOverride,
          nodes: basePipeline.nodes.map((node) => ({
            ...node,
            policy: options.policyOverride,
          })),
        }
      : basePipeline;

    const result = await this.orchestrator.execute(effectivePipeline, options);
    this.recentExecutions = [result, ...this.recentExecutions].slice(
      0,
      this.maxRecentExecutions
    );
    return result;
  }

  // --------------------------------------------------------------------------
  // FinOps Gateway, Circuit Breakers & Token Buckets
  // --------------------------------------------------------------------------

  public async runGatewayQuery(request: GatewayQueryInput): Promise<GatewayDecision> {
    const policy = request.policy ?? this.activePolicy;
    const traceId = request.traceId ?? this.tracer.generateTraceId();
    const startMs = this.nowFn();

    const span = this.tracer.startSpan({
      traceId,
      name: 'gateway.route',
      serviceName: 'nexus-finops-gateway',
      kind: 'CLIENT',
      startTimeMs: startMs,
      attributes: {
        'finops.policy': policy,
        ...(request.taskType ? { 'gateway.task_type': request.taskType } : {}),
        ...(request.preferredProvider
          ? { 'gateway.preferred_provider': request.preferredProvider }
          : {}),
      },
    });

    const decision = await this.gateway.route({
      ...request,
      policy,
      traceId,
    });

    this.ledger.recordDecision(decision);

    const isRejected =
      decision.outcome === 'RATE_LIMITED' ||
      decision.outcome === 'BUDGET_EXCEEDED';
    const spanStatus: OtelSpanStatus = decision.cacheHit
      ? 'CACHED'
      : isRejected
      ? 'ERROR'
      : 'OK';

    this.tracer.finishSpan(span.spanId, {
      status: spanStatus,
      ...(isRejected ? { statusMessage: decision.reason } : {}),
      durationMs: Math.max(0.05, decision.latencyMs),
      attributes: {
        'llm.provider': decision.selectedProvider,
        'llm.model': decision.selectedModelId,
        'routing.outcome': decision.outcome,
        'cache.hit': decision.cacheHit,
        'finops.cost_usd': decision.actualCostUsd,
        'finops.saved_usd': decision.savedCostUsd,
        'finops.input_tokens': decision.inputTokens,
        'finops.output_tokens': decision.outputTokens,
      },
    });

    return decision;
  }

  public getActivePolicy(): FinOpsPolicy {
    return this.activePolicy;
  }

  public setActivePolicy(policy: FinOpsPolicy): FinOpsPolicy {
    this.activePolicy = policy;
    return this.activePolicy;
  }

  public tripBreaker(provider: ProviderId, reason?: string): CircuitBreakerSnapshot {
    return this.gateway.tripBreaker(provider, reason);
  }

  public resetBreaker(provider: ProviderId): CircuitBreakerSnapshot {
    return this.gateway.resetBreaker(provider);
  }

  public testTokenBucket(provider: ProviderId, tokens = 1): TokenConsumeResult {
    return this.gateway.getBucket(provider).consume(tokens);
  }

  public clearSemanticCache(): void {
    this.gateway.clearCache();
  }

  public resetLedger(): void {
    this.ledger.reset();
    this.tracer.clear();
    this.recentExecutions = [];
    this.hasSeeded = false;
  }

  public resetAll(): void {
    this.gateway.resetAll();
    this.resetLedger();
  }

  // --------------------------------------------------------------------------
  // Ecosystem Registry & Sovereign Exports
  // --------------------------------------------------------------------------

  public getEcosystemNodes(): EcosystemNode[] {
    return this.registry.getNodes();
  }

  public registerCustomModule(input: CustomModuleInput): EcosystemNode {
    return this.registry.registerModule(input);
  }

  public exportNexusManifest(): NexusManifest {
    return this.registry.exportNexusManifest({
      activePolicy: this.activePolicy,
      models: this.gateway.getModels(),
    });
  }

  public exportVscodeMcpBundle(): VscodeMcpBundle {
    return this.registry.exportVscodeMcpBundle();
  }

  /**
   * Idempotently seeds initial baseline telemetry (one fast-mode feature-release DAG run
   * plus a semantic cache warm + hit pair) so the UI cockpit opens with live metrics and
   * a full multi-wave OpenTelemetry flamegraph without polluting fresh test instances.
   */
  public async seedInitialTelemetry(): Promise<ControlPlaneTelemetrySnapshot> {
    if (this.hasSeeded) {
      return this.getSnapshot();
    }
    this.hasSeeded = true;

    await this.executePipeline('autonomous-feature-release', { fastMode: true });
    await this.runGatewayQuery({
      prompt: 'Optimize SQL database query index latency and verify execution plan performance',
      taskType: 'coding',
      policy: 'COST_SAVER',
    });
    await this.runGatewayQuery({
      prompt: 'Tune SQL database statement index latency and audit execution plan performance',
      taskType: 'coding',
      policy: 'COST_SAVER',
    });

    return this.getSnapshot();
  }
}

export function createControlPlane(
  options?: NexusControlPlaneOptions
): NexusControlPlane {
  return new NexusControlPlane(options);
}
