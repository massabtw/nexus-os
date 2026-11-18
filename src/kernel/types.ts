/**
 * Nexus OS Sovereign AI Control Plane — Core Kernel Type Contracts
 *
 * Strict, zero-placeholder TypeScript definitions shared across:
 * - Ecosystem Module Registry (MCP servers, DBs, Digital Twins, Verifiers, Observability, AI Providers)
 * - FinOps Semantic Gateway & Vector Similarity Cache
 * - Circuit Breaker & Token Bucket Resilience Primitives
 * - Multi-Agent DAG Orchestrator & Kahn Wave Scheduler
 * - OpenTelemetry Span Collector & Flamegraph Waterfall Builder
 * - FinOps Cost/Latency Ledger & Unified Manifest/MCP Exporters
 */

// ============================================================================
// 1. Ecosystem Modules
// ============================================================================

export type EcosystemNodeKind =
  | 'MCP'
  | 'DATABASE'
  | 'DIGITAL_TWIN'
  | 'VERIFIER'
  | 'OBSERVABILITY'
  | 'AI_PROVIDER';

export type EcosystemNodeStatus =
  | 'ONLINE'
  | 'DEGRADED'
  | 'OFFLINE'
  | 'INITIALIZING';

export type McpTransport = 'stdio' | 'sse' | 'streamable-http' | 'embedded';

export interface McpCommandSpec {
  command: string;
  args: string[];
  env?: Record<string, string>;
  cwd?: string;
  transport: McpTransport;
}

export interface EcosystemNode {
  id: string;
  name: string;
  slug: string;
  kind: EcosystemNodeKind;
  category: string;
  version: string;
  description: string;
  capabilities: string[];
  highlights: string[];
  stack: string[];
  status: EcosystemNodeStatus;
  repoUrl?: string;
  localPath?: string;
  port?: number;
  endpoint?: string;
  mcpSpec?: McpCommandSpec;
  latencyMs: number;
  throughputRps: number;
  errorRate: number;
  uptimeSec: number;
  lastHeartbeatAt: number;
  isBuiltin: boolean;
  dependencies: string[];
  metadata?: Record<string, string | number | boolean>;
}

export interface CustomModuleInput {
  id?: string;
  name: string;
  slug?: string;
  kind: EcosystemNodeKind;
  category?: string;
  version?: string;
  description: string;
  capabilities: string[];
  highlights?: string[];
  stack?: string[];
  repoUrl?: string;
  localPath?: string;
  port?: number;
  endpoint?: string;
  mcpSpec?: McpCommandSpec;
  dependencies?: string[];
  metadata?: Record<string, string | number | boolean>;
}

// ============================================================================
// 2. LLM Providers & FinOps Semantic Gateway
// ============================================================================

export type ProviderId =
  | 'anthropic'
  | 'openai'
  | 'google'
  | 'deepseek'
  | 'groq'
  | 'ollama';

export type FinOpsPolicy = 'COST_SAVER' | 'BALANCED' | 'ULTRA_REASONING';

export type ModelTier = 'ECONOMY' | 'STANDARD' | 'FRONTIER' | 'LOCAL';

export interface ModelProfile {
  id: string;
  provider: ProviderId;
  displayName: string;
  tier: ModelTier;
  contextWindow: number;
  maxOutputTokens: number;
  inputCostPer1kUsd: number;
  outputCostPer1kUsd: number;
  avgLatencyMs: number;
  reasoningScore: number;
  codingScore: number;
  supportsTools: boolean;
  supportsStreaming: boolean;
  rateLimitRpm: number;
  rateLimitTpm: number;
  enabled: boolean;
}

export type RoutingOutcome =
  | 'SEMANTIC_CACHE_HIT'
  | 'PRIMARY_ROUTED'
  | 'FAILOVER_ROUTED'
  | 'RATE_LIMITED'
  | 'BUDGET_EXCEEDED';

export type GatewayTaskType =
  | 'coding'
  | 'reasoning'
  | 'chat'
  | 'verification'
  | 'summarization'
  | 'tool_use';

export interface GatewayRequest {
  requestId?: string;
  traceId?: string;
  prompt: string;
  systemPrompt?: string;
  policy: FinOpsPolicy;
  taskType?: GatewayTaskType;
  preferredProvider?: ProviderId;
  preferredModelId?: string;
  maxLatencyMs?: number;
  maxCostUsd?: number;
  estimatedInputTokens?: number;
  estimatedOutputTokens?: number;
  bypassCache?: boolean;
  cacheSimilarityThreshold?: number;
  requiresTools?: boolean;
  simulateProviderFailures?: ProviderId[];
  metadata?: Record<string, string | number | boolean>;
}

export interface GatewayDecision {
  requestId: string;
  traceId: string;
  outcome: RoutingOutcome;
  policy: FinOpsPolicy;
  selectedProvider: ProviderId;
  selectedModelId: string;
  fallbackChain: string[];
  attemptedModels: string[];
  cacheHit: boolean;
  cacheSimilarity?: number;
  cacheEntryId?: string;
  estimatedCostUsd: number;
  actualCostUsd: number;
  baselineCostUsd: number;
  savedCostUsd: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  reason: string;
  responsePreview?: string;
  timestamp: number;
}

export interface SemanticCacheEntry {
  id: string;
  promptHash: string;
  normalizedPrompt: string;
  embedding: number[];
  modelId: string;
  provider: ProviderId;
  response: string;
  inputTokens: number;
  outputTokens: number;
  originalCostUsd: number;
  hitCount: number;
  createdAt: number;
  lastAccessedAt: number;
  ttlMs: number;
}

// ============================================================================
// 3. Circuit Breaker
// ============================================================================

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerConfig {
  failureThreshold: number;
  successThreshold: number;
  resetTimeoutMs: number;
  cooldownMs?: number;
  halfOpenMaxCalls: number;
  rollingWindowMs?: number;
}

export interface CircuitBreakerSnapshot {
  key: string;
  state: CircuitState;
  failureCount: number;
  successCount: number;
  halfOpenCalls: number;
  totalCalls: number;
  totalFailures: number;
  totalRejected: number;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
  openedAt: number | null;
  nextAttemptAt: number | null;
  config: CircuitBreakerConfig;
}

export interface BreakerTransitionEvent {
  id: string;
  key: string;
  fromState: CircuitState;
  toState: CircuitState;
  reason: string;
  failureCount: number;
  timestamp: number;
}

// ============================================================================
// 4. Token Bucket Rate Limiter
// ============================================================================

export interface TokenBucketConfig {
  capacity: number;
  refillRatePerSec: number;
  refillTokensPerSec?: number;
  initialTokens?: number;
}

export interface TokenBucketSnapshot {
  key: string;
  tokens: number;
  capacity: number;
  refillRatePerSec: number;
  lastRefillAt: number;
  totalConsumed: number;
  totalRejected: number;
  utilizationPct: number;
}

export interface TokenConsumeResult {
  allowed: boolean;
  requested: number;
  remainingTokens: number;
  retryAfterMs: number;
  snapshot: TokenBucketSnapshot;
}

// ============================================================================
// 5. DAG Orchestration
// ============================================================================

export interface RetryPolicy {
  maxAttempts: number;
  initialDelayMs: number;
  backoffMultiplier: number;
  maxDelayMs: number;
  retryableErrors?: string[];
}

export type DagNodeRole =
  | 'planner'
  | 'coder'
  | 'verifier'
  | 'synthesizer'
  | 'tool'
  | 'gateway'
  | 'custom';

export interface DagNode {
  id: string;
  label: string;
  role: DagNodeRole;
  moduleId?: string;
  provider?: ProviderId;
  modelId?: string;
  policy?: FinOpsPolicy;
  promptTemplate: string;
  timeoutMs?: number;
  retryPolicy?: RetryPolicy;
  simulateFailure?: boolean;
  failTimes?: number;
  simulatedLatencyMs?: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface DagEdge {
  id?: string;
  from: string;
  to: string;
  condition?: 'always' | 'on_success' | 'on_failure';
  dataMapping?: Record<string, string>;
}

export interface DagPipelineDefinition {
  id: string;
  name: string;
  description: string;
  nodes: DagNode[];
  edges: DagEdge[];
  defaultPolicy: FinOpsPolicy;
  maxConcurrency?: number;
  createdAt?: number;
}

export interface ExecutionWave {
  waveIndex: number;
  nodeIds: string[];
  estimatedDurationMs: number;
}

export type DagNodeExecutionStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'RETRYING'
  | 'FAILED'
  | 'SKIPPED'
  | 'CACHED';

export interface DagNodeExecutionResult {
  nodeId: string;
  label: string;
  waveIndex: number;
  status: DagNodeExecutionStatus;
  attempts: number;
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  provider?: ProviderId;
  modelId?: string;
  outcome?: RoutingOutcome;
  costUsd: number;
  savedCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  output?: string;
  error?: string;
  spanId: string;
}

export type DagExecutionStatus = 'COMPLETED' | 'PARTIAL_SUCCESS' | 'FAILED';

export interface DagExecutionResult {
  executionId: string;
  pipelineId: string;
  pipelineName: string;
  traceId: string;
  status: DagExecutionStatus;
  waves: ExecutionWave[];
  nodeResults: Record<string, DagNodeExecutionResult>;
  executionOrder: string[];
  startedAt: number;
  finishedAt: number;
  totalDurationMs: number;
  totalCostUsd: number;
  totalSavedCostUsd: number;
  cacheHits: number;
  totalRetries: number;
  waterfall: TraceWaterfall;
}

export interface CycleDetectionResult {
  hasCycle: boolean;
  cyclePath: string[];
  topologicalOrder: string[];
  unreachableNodes?: string[];
}

// ============================================================================
// 6. OpenTelemetry Spans & Flamegraph Waterfall
// ============================================================================

export type OtelSpanStatus = 'OK' | 'ERROR' | 'CACHED' | 'RETRY';

export type OtelSpanKind =
  | 'INTERNAL'
  | 'CLIENT'
  | 'SERVER'
  | 'PRODUCER'
  | 'CONSUMER';

export interface OtelSpanEvent {
  name: string;
  timestamp: number;
  attributes?: Record<string, string | number | boolean>;
}

export interface OtelSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  serviceName: string;
  kind: OtelSpanKind;
  status: OtelSpanStatus;
  statusMessage?: string;
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
  startTimeUs: number;
  durationUs: number;
  attributes: Record<string, string | number | boolean>;
  events: OtelSpanEvent[];
}

export interface FlamegraphBar {
  spanId: string;
  parentSpanId?: string;
  name: string;
  serviceName: string;
  depth: number;
  startOffsetMs: number;
  durationMs: number;
  leftPct: number;
  widthPct: number;
  status: OtelSpanStatus;
  costUsd?: number;
  modelId?: string;
}

export interface TraceWaterfall {
  traceId: string;
  rootSpanId: string;
  startedAtMs: number;
  endedAtMs: number;
  totalDurationMs: number;
  spans: OtelSpan[];
  bars: FlamegraphBar[];
  criticalPathSpanIds: string[];
  errorCount: number;
  cachedCount: number;
}

// ============================================================================
// 7. FinOps Ledger & Percentile Metrics
// ============================================================================

export interface FinOpsLedgerEntry {
  id: string;
  timestamp: number;
  requestId: string;
  traceId: string;
  policy: FinOpsPolicy;
  provider: ProviderId;
  modelId: string;
  outcome: RoutingOutcome;
  inputTokens: number;
  outputTokens: number;
  rawTokens: number;
  savedTokens: number;
  costUsd: number;
  baselineCostUsd: number;
  savedCostUsd: number;
  latencyMs: number;
  cacheHit: boolean;
}

export interface PercentileMetrics {
  count: number;
  minMs: number;
  maxMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
}

export interface ProviderCostBreakdown {
  provider: ProviderId;
  requests: number;
  cacheHits: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  totalCostUsd: number;
  savedCostUsd: number;
  avgLatencyMs: number;
}

export interface FinOpsSnapshot {
  totalRequests: number;
  cacheHits: number;
  cacheHitRatePct: number;
  failovers: number;
  rateLimited: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalRawTokens: number;
  totalSavedTokens: number;
  totalSpendUsd: number;
  totalBaselineUsd: number;
  totalSavedUsd: number;
  dailyBudgetUsd: number;
  remainingBudgetUsd: number;
  savingsPct: number;
  latencyPercentiles: PercentileMetrics;
  byProvider: Record<ProviderId, ProviderCostBreakdown>;
  recentEntries: FinOpsLedgerEntry[];
  generatedAt: number;
}

// ============================================================================
// 8. Control Plane Telemetry Snapshot & Unified Export Manifests
// ============================================================================

export interface ControlPlaneTelemetrySnapshot {
  timestamp: number;
  uptimeSec: number;
  activePolicy: FinOpsPolicy;
  ecosystemNodes: EcosystemNode[];
  circuitBreakers: CircuitBreakerSnapshot[];
  recentBreakerTransitions: BreakerTransitionEvent[];
  tokenBuckets: TokenBucketSnapshot[];
  models: ModelProfile[];
  finops: FinOpsSnapshot;
  semanticCacheSize: number;
  recentTraces: TraceWaterfall[];
  recentExecutions: DagExecutionResult[];
}

export type TelemetrySnapshot = ControlPlaneTelemetrySnapshot;

export interface NexusManifestModule {
  id: string;
  name: string;
  slug: string;
  kind: EcosystemNodeKind;
  version: string;
  status: EcosystemNodeStatus;
  capabilities: string[];
  endpoint?: string;
  mcpSpec?: McpCommandSpec;
  dependencies: string[];
}

export interface NexusManifest {
  schemaVersion: string;
  generatedAt: string;
  controlPlane: {
    name: string;
    version: string;
    activePolicy: FinOpsPolicy;
    nodeCount: number;
  };
  modules: NexusManifestModule[];
  providers: Array<{
    id: string;
    provider: ProviderId;
    displayName: string;
    tier: ModelTier;
    enabled: boolean;
  }>;
  pipelines: Array<{
    id: string;
    name: string;
    nodeCount: number;
    edgeCount: number;
  }>;
}

export interface VscodeMcpServerEntry {
  type: 'stdio' | 'sse' | 'http';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

export interface VscodeMcpBundle {
  $schema?: string;
  servers: Record<string, VscodeMcpServerEntry>;
  inputs?: Array<{
    type: 'promptString';
    id: string;
    description: string;
    password?: boolean;
  }>;
  metadata?: {
    generatedBy: string;
    generatedAt: string;
    includedModules: string[];
  };
}
