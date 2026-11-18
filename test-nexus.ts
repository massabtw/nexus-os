/**
 * Nexus OS Sovereign AI Control Plane — Mathematical & Systems Verification Suite
 *
 * Rigorously proves all 5 core kernel invariants using `node:assert/strict`:
 *   1. Kahn's Topological Sort, Wave Parallelism & Deterministic Cycle Detection
 *   2. Circuit Breaker State Machine (CLOSED -> OPEN -> HALF_OPEN -> CLOSED) & Zero-Downtime Failover
 *   3. Token Bucket Rate Limiter Exact Fractional Delta-t Math
 *   4. 128-D Semantic Vector Cache & FinOps Ledger Cost/Latency Savings
 *   5. End-to-End OpenTelemetry Span Hierarchy, Microsecond Durations & Critical-Path Waterfall
 */

import assert from 'node:assert/strict';

import { NexusControlPlane } from './src/kernel/controlPlane';
import { DagCycleError, DagOrchestrator } from './src/kernel/dagOrchestrator';
import { EcosystemRegistry } from './src/kernel/ecosystemRegistry';
import { FinOpsLedger, OtelTraceAggregator } from './src/kernel/finopsAndTelemetry';
import {
  CircuitBreaker,
  CircuitBreakerOpenError,
  ResilienceGateway,
  TokenBucketRateLimiter,
  canonicalPromptHash,
  computeSemanticEmbedding,
  cosineSimilarity,
} from './src/kernel/resilienceGateway';
import type {
  DagEdge,
  DagNode,
  DagPipelineDefinition,
  ModelProfile,
  ProviderId,
} from './src/kernel/types';

function makeTestNode(id: string, label = `Node ${id}`, simulatedLatencyMs = 10): DagNode {
  return {
    id,
    label,
    role: id === 'A' ? 'planner' : id === 'D' ? 'synthesizer' : 'coder',
    policy: 'COST_SAVER',
    promptTemplate: `Execute deterministic verification task for node ${id}`,
    simulatedLatencyMs,
  };
}

function assertApproxEqual(actual: number, expected: number, tolerance: number, label: string): void {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= tolerance,
    `${label}: expected ${expected} (±${tolerance}), got ${actual} (diff=${diff})`
  );
}

async function runProof1KahnTopologicalSortAndDagParallelism(): Promise<void> {
  let clockMs = 1_763_448_000_000;
  const gateway = new ResilienceGateway({ nowFn: () => clockMs });
  const ledger = new FinOpsLedger({ nowFn: () => clockMs });
  const tracer = new OtelTraceAggregator({ nowFn: () => clockMs });
  const orchestrator = new DagOrchestrator({
    gateway,
    ledger,
    tracer,
    nowFn: () => clockMs,
    sleepFn: async () => undefined,
  });

  // Diamond DAG: A -> B, A -> C, B -> D, C -> D
  const diamondNodes: DagNode[] = [
    makeTestNode('A', 'Root Planner A', 10),
    makeTestNode('B', 'Parallel Worker B', 15),
    makeTestNode('C', 'Parallel Worker C', 18),
    makeTestNode('D', 'Join Synthesizer D', 12),
  ];
  const diamondEdges: DagEdge[] = [
    { id: 'e-ab', from: 'A', to: 'B', condition: 'on_success' },
    { id: 'e-ac', from: 'A', to: 'C', condition: 'on_success' },
    { id: 'e-bd', from: 'B', to: 'D', condition: 'on_success' },
    { id: 'e-cd', from: 'C', to: 'D', condition: 'on_success' },
  ];

  const cycleFreeCheck = orchestrator.detectCycles(diamondNodes, diamondEdges);
  assert.equal(cycleFreeCheck.hasCycle, false, 'Diamond DAG must be acyclic');
  assert.deepEqual(cycleFreeCheck.cyclePath, [], 'Acyclic DAG must report empty cyclePath');
  assert.equal(cycleFreeCheck.topologicalOrder.length, 4);

  const planned = orchestrator.planWaves({ nodes: diamondNodes, edges: diamondEdges });
  assert.equal(planned.waves.length, 3, 'Diamond DAG must partition into exactly 3 waves');
  assert.equal(planned.waves[0].waveIndex, 0);
  assert.deepEqual(planned.waves[0].nodeIds, ['A']);
  assert.equal(planned.waves[1].waveIndex, 1);
  assert.equal(planned.waves[1].nodeIds.length, 2, 'Wave 1 must group B and C together');
  assert.deepEqual([...planned.waves[1].nodeIds].sort(), ['B', 'C']);
  assert.equal(planned.waves[2].waveIndex, 2);
  assert.deepEqual(planned.waves[2].nodeIds, ['D']);

  const pos = new Map(planned.topologicalOrder.map((id, idx) => [id, idx]));
  for (const edge of diamondEdges) {
    assert.ok(
      (pos.get(edge.from) ?? -1) < (pos.get(edge.to) ?? -1),
      `Topological order violated for edge ${edge.from} -> ${edge.to}`
    );
  }

  // Execute diamond DAG and confirm live wave parallelism callbacks match planned waves
  const observedWaves: Array<{ waveIndex: number; nodeIds: string[] }> = [];
  const diamondPipeline: DagPipelineDefinition = {
    id: 'proof-diamond-dag',
    name: 'Proof 1 Diamond DAG',
    description: 'Diamond DAG parallel wave verification',
    nodes: diamondNodes,
    edges: diamondEdges,
    defaultPolicy: 'COST_SAVER',
    maxConcurrency: 4,
  };

  const execResult = await orchestrator.execute(diamondPipeline, {
    fastMode: true,
    onWaveStart: (waveIndex, nodeIds) => {
      observedWaves.push({ waveIndex, nodeIds: [...nodeIds] });
    },
  });

  assert.equal(execResult.status, 'COMPLETED');
  assert.equal(observedWaves.length, 3);
  assert.deepEqual(observedWaves[0], { waveIndex: 0, nodeIds: ['A'] });
  assert.deepEqual([...observedWaves[1].nodeIds].sort(), ['B', 'C']);
  assert.deepEqual(observedWaves[2], { waveIndex: 2, nodeIds: ['D'] });
  assert.equal(execResult.nodeResults['A'].waveIndex, 0);
  assert.equal(execResult.nodeResults['B'].waveIndex, 1);
  assert.equal(execResult.nodeResults['C'].waveIndex, 1);
  assert.equal(execResult.nodeResults['D'].waveIndex, 2);

  // Inject circular edge D -> A and prove deterministic cycle detection & DagCycleError
  const cyclicEdges: DagEdge[] = [
    ...diamondEdges,
    { id: 'e-da-cycle', from: 'D', to: 'A', condition: 'on_success' },
  ];

  const cycleResult = orchestrator.detectCycles(diamondNodes, cyclicEdges);
  assert.equal(cycleResult.hasCycle, true, 'Circular edge D -> A must be detected as cycle');
  assert.ok(cycleResult.cyclePath.length >= 4, 'Cycle path must contain full closed loop');
  assert.equal(
    cycleResult.cyclePath[0],
    cycleResult.cyclePath[cycleResult.cyclePath.length - 1],
    'Cycle path must start and end on the same entry node'
  );
  assert.ok(cycleResult.cyclePath.includes('A'), 'Cycle path must include A');
  assert.ok(cycleResult.cyclePath.includes('D'), 'Cycle path must include D');
  assert.ok(
    cycleResult.cyclePath.includes('B') || cycleResult.cyclePath.includes('C'),
    'Cycle path must traverse B or C between A and D'
  );

  let caughtCycleError: unknown;
  try {
    orchestrator.planWaves({ nodes: diamondNodes, edges: cyclicEdges });
  } catch (err) {
    caughtCycleError = err;
  }
  assert.ok(
    caughtCycleError instanceof DagCycleError,
    'planWaves must throw DagCycleError on cyclic graph'
  );
  assert.equal(caughtCycleError.name, 'DagCycleError');
  assert.ok(caughtCycleError.cyclePath.includes('A'));
  assert.ok(caughtCycleError.cyclePath.includes('D'));
  assert.match(caughtCycleError.message, /\bA\b/);
  assert.match(caughtCycleError.message, /\bD\b/);

  // Also test cycle behind an acyclic root prefix (ROOT -> A -> B -> D -> A)
  const prefixedNodes: DagNode[] = [makeTestNode('ROOT', 'Entry Root'), ...diamondNodes];
  const prefixedEdges: DagEdge[] = [
    { id: 'e-root-a', from: 'ROOT', to: 'A', condition: 'on_success' },
    ...cyclicEdges,
  ];
  const prefixedCycle = orchestrator.detectCycles(prefixedNodes, prefixedEdges);
  assert.equal(prefixedCycle.hasCycle, true);
  assert.deepEqual(prefixedCycle.topologicalOrder, ['ROOT']);
  assert.ok(
    !prefixedCycle.cyclePath.includes('ROOT'),
    'Cycle path must exclude acyclic upstream node ROOT'
  );

  console.log(
    `[Proof 1] Kahn DAG Parallelism: 3 waves [A] -> [B, C] -> [D]; cycle D->A caught via ${caughtCycleError.name} (${caughtCycleError.cyclePath.join(' -> ')})`
  );
}

async function runProof2CircuitBreakerAndFailover(): Promise<void> {
  let clockMs = 1_763_448_100_000;
  const nowFn = () => clockMs;
  const failureThreshold = 3; // N = 3 consecutive failures
  const cooldownMs = 10_000;

  const gateway = new ResilienceGateway({
    nowFn,
    defaultBreakerConfig: {
      failureThreshold,
      successThreshold: 1,
      resetTimeoutMs: cooldownMs,
      cooldownMs,
      halfOpenMaxCalls: 2,
      rollingWindowMs: 60_000,
    },
  });

  const primaryProvider: ProviderId = 'anthropic';
  const breaker = gateway.getBreaker(primaryProvider);
  assert.equal(breaker.getState(clockMs), 'CLOSED');

  const invocationCounts = new Map<ProviderId, number>();
  let primaryOutageActive = true;

  const instrumentedExecutor = async (model: ModelProfile): Promise<string> => {
    invocationCounts.set(model.provider, (invocationCounts.get(model.provider) ?? 0) + 1);
    if (model.provider === primaryProvider && primaryOutageActive) {
      throw new Error(`503 Upstream timeout on ${model.provider}/${model.id}`);
    }
    return `OK from ${model.provider}/${model.id}`;
  };

  // Trigger N = 3 consecutive failures on primary provider ('anthropic')
  for (let i = 1; i <= failureThreshold; i += 1) {
    clockMs += 100;
    const decision = await gateway.route(
      {
        prompt: `Circuit breaker failure injection probe #${i}`,
        policy: 'BALANCED',
        taskType: 'reasoning',
        preferredProvider: primaryProvider,
        bypassCache: true,
      },
      instrumentedExecutor
    );

    assert.equal(decision.outcome, 'FAILOVER_ROUTED', `Call #${i} must fail over cleanly`);
    assert.notEqual(
      decision.selectedProvider,
      primaryProvider,
      `Call #${i} must select healthy secondary provider`
    );
    assert.equal(invocationCounts.get(primaryProvider), i);

    const expectedState = i < failureThreshold ? 'CLOSED' : 'OPEN';
    assert.equal(
      breaker.getState(clockMs),
      expectedState,
      `After failure #${i}, breaker state must be ${expectedState}`
    );
  }

  const openSnap = breaker.getSnapshot(clockMs);
  const openedAt = clockMs;
  assert.equal(openSnap.state, 'OPEN');
  assert.equal(openSnap.failureCount, failureThreshold);
  assert.equal(openSnap.nextAttemptAt, openedAt + cooldownMs);

  const transitionsToOpen = gateway.getBreakerTransitions(primaryProvider);
  assert.equal(transitionsToOpen.length, 1);
  assert.equal(transitionsToOpen[0].fromState, 'CLOSED');
  assert.equal(transitionsToOpen[0].toState, 'OPEN');

  // Verify direct breaker rejection throws CircuitBreakerOpenError without invoking callback
  let directInvoked = false;
  await assert.rejects(
    () =>
      breaker.execute(() => {
        directInvoked = true;
        return 'should-not-run';
      }, clockMs),
    (err: unknown) =>
      err instanceof CircuitBreakerOpenError &&
      err.key === primaryProvider &&
      err.state === 'OPEN'
  );
  assert.equal(directInvoked, false, 'OPEN breaker must reject without running fn');

  // Subsequent gateway calls while OPEN must bypass/never touch tripped primary
  clockMs += 2_500;
  assert.equal(breaker.getState(clockMs), 'OPEN');
  for (let j = 1; j <= 3; j += 1) {
    clockMs += 200;
    const failoverDecision = await gateway.route(
      {
        prompt: `Zero-downtime failover request #${j} during OPEN circuit`,
        policy: 'BALANCED',
        taskType: 'coding',
        preferredProvider: primaryProvider,
        bypassCache: true,
      },
      instrumentedExecutor
    );

    assert.equal(failoverDecision.outcome, 'FAILOVER_ROUTED');
    assert.notEqual(failoverDecision.selectedProvider, primaryProvider);
    assert.ok(
      !failoverDecision.attemptedModels.some((id) => id.includes('claude')),
      'Tripped primary model must not be attempted while breaker is OPEN'
    );
  }
  assert.equal(
    invocationCounts.get(primaryProvider),
    failureThreshold,
    'Tripped primary provider must NOT be invoked while breaker is OPEN'
  );

  // Advance deterministic clock past cooldownMs -> HALF_OPEN
  clockMs = openedAt + cooldownMs + 1;
  assert.equal(
    breaker.getState(clockMs),
    'HALF_OPEN',
    'Advancing clock past cooldownMs must transition OPEN -> HALF_OPEN'
  );

  const transitionsAtHalfOpen = gateway.getBreakerTransitions(primaryProvider);
  assert.equal(transitionsAtHalfOpen.length, 2);
  assert.equal(transitionsAtHalfOpen[1].fromState, 'OPEN');
  assert.equal(transitionsAtHalfOpen[1].toState, 'HALF_OPEN');

  // Restore primary health and send recovery probe -> CLOSED on first success
  primaryOutageActive = false;
  const recoveryDecision = await gateway.route(
    {
      prompt: 'Post-cooldown HALF_OPEN recovery probe for primary provider',
      policy: 'BALANCED',
      taskType: 'reasoning',
      preferredProvider: primaryProvider,
      bypassCache: true,
    },
    instrumentedExecutor
  );

  assert.equal(recoveryDecision.selectedProvider, primaryProvider);
  assert.equal(recoveryDecision.outcome, 'PRIMARY_ROUTED');
  assert.equal(invocationCounts.get(primaryProvider), failureThreshold + 1);

  const recoveredSnap = breaker.getSnapshot(clockMs);
  assert.equal(recoveredSnap.state, 'CLOSED');
  assert.equal(recoveredSnap.failureCount, 0);

  const fullTransitions = gateway.getBreakerTransitions(primaryProvider);
  assert.deepEqual(
    fullTransitions.map((t) => `${t.fromState}->${t.toState}`),
    ['CLOSED->OPEN', 'OPEN->HALF_OPEN', 'HALF_OPEN->CLOSED']
  );

  console.log(
    `[Proof 2] Circuit Breaker FSM: CLOSED -> OPEN (N=${failureThreshold}) -> 3 zero-touch failovers -> HALF_OPEN (+${cooldownMs + 1}ms) -> CLOSED`
  );
}

async function runProof3TokenBucketRateLimiterMath(): Promise<void> {
  let clockMs = 1_763_448_200_000;
  const capacity = 10;
  const refillTokensPerSec = 4;

  const bucket = new TokenBucketRateLimiter(
    'proof-rate-limiter',
    {
      capacity,
      refillRatePerSec: refillTokensPerSec,
      refillTokensPerSec,
    },
    () => clockMs
  );

  assert.equal(bucket.getSnapshot(clockMs).tokens, capacity);

  // Drain capacity completely
  const drainFirst = bucket.consume(6, clockMs);
  assert.equal(drainFirst.allowed, true);
  assert.equal(drainFirst.remainingTokens, 4);
  assert.equal(drainFirst.retryAfterMs, 0);

  const drainRest = bucket.consume(4, clockMs);
  assert.equal(drainRest.allowed, true);
  assert.equal(drainRest.remainingTokens, 0);
  assert.equal(drainRest.retryAfterMs, 0);
  assert.equal(bucket.getSnapshot(clockMs).utilizationPct, 100);

  // Assert immediate block when empty
  const blocked = bucket.consume(1, clockMs);
  assert.equal(blocked.allowed, false, 'Empty bucket must immediately reject consumption');
  assert.equal(blocked.remainingTokens, 0);
  assert.equal(
    blocked.retryAfterMs,
    Math.ceil((1 / refillTokensPerSec) * 1000),
    'retryAfterMs must equal exact deficit/rate in ms (250ms)'
  );

  // Advance deterministic clock by dt = 625ms -> exact fractional refill = (625/1000)*4 = 2.5 tokens
  const dtMs = 625;
  const expectedRefill = (dtMs / 1000) * refillTokensPerSec;
  clockMs += dtMs;

  const refilledSnap = bucket.getSnapshot(clockMs);
  assertApproxEqual(
    refilledSnap.tokens,
    expectedRefill,
    1e-9,
    'Fractional refill after dt=625ms'
  );

  // Requesting 3 tokens (> 2.5 available) must be denied with exact retryAfterMs for 0.5 deficit
  const overConsume = bucket.consume(3, clockMs);
  assert.equal(overConsume.allowed, false);
  assertApproxEqual(overConsume.remainingTokens, 2.5, 1e-9, 'Tokens preserved on rejection');
  assert.equal(
    overConsume.retryAfterMs,
    Math.ceil((0.5 / refillTokensPerSec) * 1000),
    'Deficit of 0.5 tokens at 4 tok/s must require 125ms'
  );

  // Exact proportional consumption of the 2.5 refilled tokens (2 + 0.5)
  const takeTwo = bucket.consume(2, clockMs);
  assert.equal(takeTwo.allowed, true);
  assertApproxEqual(takeTwo.remainingTokens, 0.5, 1e-9, 'Remaining after consuming 2 of 2.5');
  assert.equal(takeTwo.retryAfterMs, 0);

  const takeHalf = bucket.consume(0.5, clockMs);
  assert.equal(takeHalf.allowed, true);
  assertApproxEqual(takeHalf.remainingTokens, 0, 1e-9, 'Remaining after consuming final 0.5');
  assert.equal(takeHalf.retryAfterMs, 0);

  // Empty again -> immediate block
  const blockedAgain = bucket.consume(1, clockMs);
  assert.equal(blockedAgain.allowed, false);
  assert.equal(blockedAgain.retryAfterMs, 250);

  // Verify capacity clamping when dt exceeds full recharge time (dt = 10_000ms -> +40 clamped to 10)
  clockMs += 10_000;
  const cappedSnap = bucket.getSnapshot(clockMs);
  assert.equal(cappedSnap.tokens, capacity, 'Bucket refill must clamp strictly at capacity');

  console.log(
    `[Proof 3] Token Bucket Math: cap=${capacity}, rate=${refillTokensPerSec}/s, dt=${dtMs}ms refilled ${expectedRefill} tokens, empty retryAfterMs=${blocked.retryAfterMs}ms`
  );
}

async function runProof4SemanticCacheAndFinOpsSavings(): Promise<void> {
  let clockMs = 1_763_448_300_000;
  const controlPlane = new NexusControlPlane({
    activePolicy: 'BALANCED',
    dailyBudgetUsd: 100,
    nowFn: () => clockMs,
  });

  const query1 =
    'Optimize SQL database query index latency and check execution plan performance for order ledger';
  const query2 =
    'Please tune SQL database statement index latency and audit execution plan performance for the order ledger table';
  const unrelatedQuery =
    'Synthesize NIST P-256 Schnorr zero-knowledge proof for urban transit telemetry grains';

  assert.notEqual(
    canonicalPromptHash(query1),
    canonicalPromptHash(query2),
    'Paraphrased queries must have distinct canonical hashes to prove semantic vector matching'
  );

  const vec1 = computeSemanticEmbedding(query1);
  const vec2 = computeSemanticEmbedding(query2);
  const vecUnrelated = computeSemanticEmbedding(unrelatedQuery);
  const precomputedSim = cosineSimilarity(vec1, vec2);
  const unrelatedSim = cosineSimilarity(vec1, vecUnrelated);
  assert.ok(
    precomputedSim >= 0.92 && precomputedSim < 1.0,
    `Expected non-identical semantic cosine similarity in [0.92, 1.0), got ${precomputedSim}`
  );
  assert.ok(
    unrelatedSim < 0.92,
    `Expected unrelated query cosine similarity < 0.92, got ${unrelatedSim}`
  );

  const decision1 = await controlPlane.runGatewayQuery({
    prompt: query1,
    policy: 'BALANCED',
    taskType: 'coding',
  });

  assert.equal(decision1.cacheHit, false);
  assert.equal(decision1.outcome, 'PRIMARY_ROUTED');
  assert.ok(decision1.actualCostUsd > 0, 'First query must incur non-zero LLM cost');

  clockMs += 50;
  const decision2 = await controlPlane.runGatewayQuery({
    prompt: query2,
    policy: 'BALANCED',
    taskType: 'coding',
  });

  assert.equal(decision2.outcome, 'SEMANTIC_CACHE_HIT');
  assert.equal(decision2.cacheHit, true);
  assert.ok(
    decision2.cacheSimilarity !== undefined &&
      decision2.cacheSimilarity >= 0.92 &&
      decision2.cacheSimilarity < 1.0,
    `Expected cacheSimilarity in [0.92, 1.0), got ${decision2.cacheSimilarity}`
  );
  assert.equal(decision2.actualCostUsd, 0, 'Semantic cache hit cost must be $0');
  assert.equal(decision2.estimatedCostUsd, 0, 'Semantic cache hit estimated cost must be $0');
  assert.ok(
    decision2.latencyMs < 5 && decision2.latencyMs < 1,
    `Semantic cache hit must be sub-ms (<5ms), got ${decision2.latencyMs}ms`
  );
  assertApproxEqual(
    decision2.savedCostUsd,
    decision1.actualCostUsd,
    1e-9,
    'Cache hit savedCostUsd must equal avoided primary query cost'
  );

  const ledgerSnapshot = controlPlane.getLedger().getSnapshot();
  const ledgerEntries = controlPlane.getLedger().getEntries();
  assert.equal(ledgerEntries.length, 2);
  assert.equal(ledgerEntries[1].cacheHit, true);
  assert.equal(ledgerEntries[1].costUsd, 0);
  assertApproxEqual(
    ledgerEntries[1].savedCostUsd,
    decision1.actualCostUsd,
    1e-9,
    'FinOpsLedger entry[1] savedCostUsd'
  );
  assert.equal(ledgerSnapshot.totalRequests, 2);
  assert.equal(ledgerSnapshot.cacheHits, 1);
  assert.equal(ledgerSnapshot.cacheHitRatePct, 50);
  assertApproxEqual(
    ledgerSnapshot.totalSpendUsd,
    decision1.actualCostUsd,
    1e-9,
    'Total spend must not increase on cache hit'
  );
  assert.ok(
    ledgerSnapshot.totalSavedUsd >= decision1.actualCostUsd,
    'FinOpsLedger must record real accumulated cost savings'
  );
  assert.ok(
    ledgerSnapshot.totalSavedTokens >= decision1.inputTokens + decision1.outputTokens,
    'FinOpsLedger must credit avoided inference tokens on semantic cache hit'
  );

  // Confirm unrelated query does NOT false-hit the semantic cache
  clockMs += 50;
  const decision3 = await controlPlane.runGatewayQuery({
    prompt: unrelatedQuery,
    policy: 'BALANCED',
    taskType: 'reasoning',
  });
  assert.equal(decision3.cacheHit, false, 'Dissimilar prompt must miss semantic cache');
  assert.equal(decision3.outcome, 'PRIMARY_ROUTED');

  console.log(
    `[Proof 4] Semantic Cache & FinOps: sim=${decision2.cacheSimilarity}, hitCost=$${decision2.actualCostUsd.toFixed(2)}, hitLatency=${decision2.latencyMs}ms, ledgerSaved=$${ledgerSnapshot.totalSavedUsd.toFixed(6)} (${ledgerSnapshot.totalSavedTokens} tokens)`
  );
}

async function runProof5EndToEndOpenTelemetryTracing(): Promise<void> {
  const controlPlane = new NexusControlPlane({
    activePolicy: 'BALANCED',
    dailyBudgetUsd: 250,
  });

  const pipeline = controlPlane.getPipeline('autonomous-feature-release');
  assert.ok(pipeline, 'Preset pipeline "autonomous-feature-release" must exist');

  const execResult = await controlPlane.executePipeline('autonomous-feature-release', {
    fastMode: true,
  });

  assert.equal(execResult.status, 'COMPLETED');
  assert.equal(execResult.waves.length, 5, 'autonomous-feature-release must schedule 5 waves');
  assert.equal(
    Object.keys(execResult.nodeResults).length,
    pipeline.nodes.length,
    'All 6 pipeline nodes must execute'
  );
  assert.match(execResult.traceId, /^[0-9a-f]{32}$/, 'traceId must be 128-bit OTel hex string');

  const spans = controlPlane.getTracer().getTraceSpans(execResult.traceId);
  // 1 root span + 5 wave spans + 6 node spans = 12 spans
  assert.equal(spans.length, 12, `Expected 12 spans (1 root + 5 waves + 6 nodes), got ${spans.length}`);

  const spanIds = new Set(spans.map((s) => s.spanId));
  assert.equal(spanIds.size, spans.length, 'All spanIds within trace must be unique');

  const rootSpans = spans.filter((s) => !s.parentSpanId);
  assert.equal(rootSpans.length, 1, 'Trace must have exactly 1 root span');
  const rootSpan = rootSpans[0];

  for (const span of spans) {
    assert.equal(
      span.traceId,
      execResult.traceId,
      `Span ${span.name} (${span.spanId}) must share identical traceId`
    );
    assert.ok(
      span.durationUs > 0,
      `Span ${span.name} must have durationUs > 0 (got ${span.durationUs})`
    );
    assert.ok(
      span.durationMs > 0,
      `Span ${span.name} must have durationMs > 0 (got ${span.durationMs})`
    );
    assert.ok(
      span.endTimeMs > span.startTimeMs,
      `Span ${span.name} endTimeMs must exceed startTimeMs`
    );
    assert.equal(
      span.startTimeUs,
      Math.round(span.startTimeMs * 1000),
      `Span ${span.name} startTimeUs must match startTimeMs * 1000`
    );
    assert.ok(
      Math.abs(span.durationUs - Math.round(span.durationMs * 1000)) <= 1,
      `Span ${span.name} durationUs (${span.durationUs}) must stay consistent with durationMs (${span.durationMs})`
    );

    if (span.spanId !== rootSpan.spanId) {
      assert.ok(
        typeof span.parentSpanId === 'string' && span.parentSpanId.length > 0,
        `Non-root span ${span.name} must define parentSpanId`
      );
      assert.notEqual(
        span.parentSpanId,
        span.spanId,
        `Span ${span.name} must not parent itself`
      );
      assert.ok(
        spanIds.has(span.parentSpanId),
        `Span ${span.name} parentSpanId (${span.parentSpanId}) must point to existing span in same trace`
      );
    }
  }

  // Verify parent hierarchy has no cycles
  const spanById = new Map(spans.map((s) => [s.spanId, s]));
  for (const span of spans) {
    const ancestors = new Set<string>();
    let current = span;
    while (current.parentSpanId) {
      assert.ok(!ancestors.has(current.spanId), 'Span parent chain must be acyclic');
      ancestors.add(current.spanId);
      const parent = spanById.get(current.parentSpanId);
      assert.ok(parent, 'Parent span must resolve');
      current = parent;
    }
    assert.equal(current.spanId, rootSpan.spanId, 'Every span must trace back to rootSpan');
  }

  const waterfall = execResult.waterfall;
  assert.equal(waterfall.traceId, execResult.traceId);
  assert.equal(waterfall.rootSpanId, rootSpan.spanId);
  assert.ok(waterfall.totalDurationMs > 0);
  assert.equal(waterfall.spans.length, spans.length);
  assert.equal(waterfall.bars.length, spans.length);
  assert.equal(waterfall.errorCount, 0);

  for (const bar of waterfall.bars) {
    assert.ok(spanIds.has(bar.spanId));
    assert.ok(bar.depth >= 0);
    assert.ok(bar.leftPct >= 0 && bar.leftPct <= 100);
    assert.ok(bar.widthPct >= 0 && bar.widthPct <= 100);
    assert.ok(bar.leftPct + bar.widthPct <= 100.001);
  }

  assert.ok(
    waterfall.criticalPathSpanIds.length >= 3,
    `TraceWaterfall must compute non-empty criticalPathSpanIds (got ${waterfall.criticalPathSpanIds.length})`
  );
  assert.equal(
    waterfall.criticalPathSpanIds[0],
    waterfall.rootSpanId,
    'Critical path must start at rootSpanId'
  );
  for (const critSpanId of waterfall.criticalPathSpanIds) {
    assert.ok(
      spanIds.has(critSpanId),
      `criticalPathSpanId ${critSpanId} must exist in trace spans`
    );
  }

  // Confirm EcosystemRegistry export integrity alongside the full pipeline execution
  const registry = new EcosystemRegistry();
  assert.equal(registry.getNodes().length, 8);
  assert.equal(registry.exportNexusManifest().modules.length, 8);

  console.log(
    `[Proof 5] OpenTelemetry Trace: traceId=${execResult.traceId}, spans=${spans.length}, criticalPath=${waterfall.criticalPathSpanIds.length} spans, totalDuration=${waterfall.totalDurationMs}ms`
  );
}

async function main(): Promise<void> {
  await runProof1KahnTopologicalSortAndDagParallelism();
  await runProof2CircuitBreakerAndFailover();
  await runProof3TokenBucketRateLimiterMath();
  await runProof4SemanticCacheAndFinOpsSavings();
  await runProof5EndToEndOpenTelemetryTracing();
  console.log('[PASS] ALL 5 NEXUS CONTROL PLANE & DAG ORCHESTRATION PROOFS VERIFIED');
}

main().catch((err) => {
  console.error('[FAIL] Nexus verification suite encountered an error:', err);
  process.exit(1);
});
