'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  Clock,
  Coins,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  Flame,
  GitBranch,
  Layers,
  Network,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
  Workflow,
  Zap,
} from 'lucide-react';
import { DagBuilderModal } from '@/components/DagBuilderModal';
import { EcosystemMeshCanvas } from '@/components/EcosystemMeshCanvas';
import { FinOpsAndBreakerPanel } from '@/components/FinOpsAndBreakerPanel';
import { TraceFlamegraphCanvas } from '@/components/TraceFlamegraphCanvas';
import { createControlPlane, type NexusControlPlane } from '@/kernel/controlPlane';
import type {
  CircuitBreakerSnapshot,
  ControlPlaneTelemetrySnapshot,
  CustomModuleInput,
  DagExecutionResult,
  DagNodeExecutionResult,
  DagPipelineDefinition,
  EcosystemNode,
  EcosystemNodeKind,
  FinOpsPolicy,
  GatewayDecision,
  GatewayTaskType,
  NexusManifest,
  OtelSpan,
  ProviderId,
  TokenConsumeResult,
  TraceWaterfall,
  VscodeMcpBundle,
} from '@/kernel/types';

type ModalTab = 'builder' | 'registry' | 'export';

const QUICK_PROMPT_PRESETS: ReadonlyArray<{
  label: string;
  prompt: string;
  taskType: GatewayTaskType;
}> = [
  {
    label: 'Query A: Optimize SQL Index',
    prompt:
      'Optimize SQL database query index latency and verify execution plan performance',
    taskType: 'coding',
  },
  {
    label: 'Query B: Equivalent Paraphrase (Cache Hit)',
    prompt:
      'Tune SQL database statement index latency and audit execution plan performance',
    taskType: 'coding',
  },
  {
    label: 'Verify Zero-Trust Auth Invariant',
    prompt:
      'Verify zero-trust JWT authentication invariants and check middleware replay defense',
    taskType: 'verification',
  },
  {
    label: 'Dapper Async Migration Spec',
    prompt:
      'Generate async Dapper repository with parameterized PostgreSQL migration rollback safety',
    taskType: 'coding',
  },
];

const TASK_TYPES: readonly GatewayTaskType[] = [
  'coding',
  'reasoning',
  'verification',
  'tool_use',
  'summarization',
  'chat',
];

const KNOWN_PROVIDERS: ReadonlySet<string> = new Set<ProviderId>([
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'groq',
  'ollama',
]);

function formatUsd(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (safe === 0) return '$0.00';
  if (safe < 0.01) return `$${safe.toFixed(4)}`;
  if (safe < 10) return `$${safe.toFixed(3)}`;
  return `$${safe.toFixed(2)}`;
}

function formatLatency(ms: number): string {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (safe === 0) return '0 ms';
  if (safe < 1) return `${safe.toFixed(2)} ms`;
  if (safe < 1000) return `${Math.round(safe)} ms`;
  return `${(safe / 1000).toFixed(2)} s`;
}

function computeSystemHealthPct(
  nodes: EcosystemNode[],
  breakers: CircuitBreakerSnapshot[]
): number {
  const nodeScores = nodes.map((n) => {
    if (n.status === 'ONLINE') return 100;
    if (n.status === 'DEGRADED' || n.status === 'INITIALIZING') return 55;
    return 0;
  });
  const breakerScores = breakers.map((b) => {
    if (b.state === 'CLOSED') return 100;
    if (b.state === 'HALF_OPEN') return 55;
    return 10;
  });
  const all: number[] = [...nodeScores, ...breakerScores];
  if (all.length === 0) return 100;
  const avg = all.reduce((sum, score) => sum + score, 0) / all.length;
  return Math.round(avg);
}

function kindBadgeStyle(kind: EcosystemNodeKind): string {
  switch (kind) {
    case 'MCP':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-400/35';
    case 'DATABASE':
      return 'bg-indigo-500/15 text-indigo-300 border-indigo-400/35';
    case 'DIGITAL_TWIN':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35';
    case 'VERIFIER':
      return 'bg-amber-500/15 text-amber-300 border-amber-400/35';
    case 'OBSERVABILITY':
      return 'bg-rose-500/15 text-rose-300 border-rose-400/35';
    case 'AI_PROVIDER':
      return 'bg-slate-700/40 text-slate-200 border-slate-600/60';
    default:
      return 'bg-slate-800 text-slate-300 border-slate-700';
  }
}

function nodeStatusDot(status: EcosystemNode['status']): string {
  switch (status) {
    case 'ONLINE':
      return 'bg-emerald-400';
    case 'DEGRADED':
    case 'INITIALIZING':
      return 'bg-amber-400 animate-pulse';
    case 'OFFLINE':
      return 'bg-rose-500';
    default:
      return 'bg-slate-400';
  }
}

function executionStatusBadge(status: DagNodeExecutionResult['status']): string {
  switch (status) {
    case 'COMPLETED':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40';
    case 'CACHED':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-400/45';
    case 'RETRYING':
    case 'RUNNING':
      return 'bg-amber-500/15 text-amber-300 border-amber-400/45';
    case 'FAILED':
      return 'bg-rose-500/20 text-rose-300 border-rose-500/50';
    default:
      return 'bg-slate-800 text-slate-300 border-slate-700';
  }
}

export default function NexusControlPlanePage() {
  const controlPlaneRef = useRef<NexusControlPlane | null>(null);
  const waveResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [snapshot, setSnapshot] =
    useState<ControlPlaneTelemetrySnapshot | null>(null);
  const [pipelines, setPipelines] = useState<DagPipelineDefinition[]>([]);
  const [selectedPipelineId, setSelectedPipelineId] = useState<string>(
    'autonomous-feature-release'
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeWaveIndex, setActiveWaveIndex] = useState<number | null>(null);
  const [activeExecution, setActiveExecution] =
    useState<DagExecutionResult | null>(null);
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [executionError, setExecutionError] = useState<string | null>(null);

  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [selectedSpan, setSelectedSpan] = useState<OtelSpan | null>(null);

  const [nexusManifest, setNexusManifest] = useState<NexusManifest | null>(null);
  const [vscodeMcpBundle, setVscodeMcpBundle] =
    useState<VscodeMcpBundle | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [modalTab, setModalTab] = useState<ModalTab>('builder');

  // Module registry search filter
  const [moduleFilter, setModuleFilter] = useState<string>('');

  // Quick Semantic Gateway query strip state
  const [gatewayPrompt, setGatewayPrompt] = useState<string>(
    QUICK_PROMPT_PRESETS[0].prompt
  );
  const [gatewayTaskType, setGatewayTaskType] =
    useState<GatewayTaskType>('coding');
  const [isRoutingQuery, setIsRoutingQuery] = useState<boolean>(false);
  const [lastDecision, setLastDecision] = useState<GatewayDecision | null>(null);

  // Token bucket burst probe feedback
  const [lastBucketProbe, setLastBucketProbe] = useState<{
    provider: ProviderId;
    result: TokenConsumeResult;
  } | null>(null);

  const syncControlPlaneState = useCallback(
    (opts?: {
      preferredTraceId?: string;
      preferredExecution?: DagExecutionResult;
    }) => {
      const cp = controlPlaneRef.current;
      if (!cp) return;

      const nextSnap = cp.getSnapshot();
      setSnapshot(nextSnap);
      setPipelines(cp.getPipelines());
      setNexusManifest(cp.exportNexusManifest());
      setVscodeMcpBundle(cp.exportVscodeMcpBundle());

      if (opts?.preferredExecution) {
        setActiveExecution(opts.preferredExecution);
      } else if (nextSnap.recentExecutions.length > 0) {
        setActiveExecution((prev) => prev ?? nextSnap.recentExecutions[0]);
      }

      if (opts?.preferredTraceId) {
        setSelectedTraceId(opts.preferredTraceId);
      } else if (nextSnap.recentTraces.length > 0) {
        setSelectedTraceId((prev) =>
          prev && nextSnap.recentTraces.some((t) => t.traceId === prev)
            ? prev
            : nextSnap.recentTraces[0].traceId
        );
      }
    },
    []
  );

  // Client-only boot of NexusControlPlane + idempotent seedInitialTelemetry()
  useEffect(() => {
    let mounted = true;
    const cp = createControlPlane({ activePolicy: 'BALANCED' });
    controlPlaneRef.current = cp;

    void cp.seedInitialTelemetry().then((initialSnap) => {
      if (!mounted) return;
      setSnapshot(initialSnap);
      const initialPipelines = cp.getPipelines();
      setPipelines(initialPipelines);
      if (initialPipelines.length > 0) {
        setSelectedPipelineId(initialPipelines[0].id);
      }
      if (initialSnap.ecosystemNodes.length > 0) {
        setSelectedNodeId(initialSnap.ecosystemNodes[0].id);
      }
      if (initialSnap.recentExecutions.length > 0) {
        setActiveExecution(initialSnap.recentExecutions[0]);
      }
      if (initialSnap.recentTraces.length > 0) {
        setSelectedTraceId(initialSnap.recentTraces[0].traceId);
        const firstWaterfall = initialSnap.recentTraces[0];
        const rootSpan =
          firstWaterfall.spans.find(
            (s) => s.spanId === firstWaterfall.rootSpanId
          ) ?? firstWaterfall.spans[0];
        setSelectedSpan(rootSpan ?? null);
      }
      setNexusManifest(cp.exportNexusManifest());
      setVscodeMcpBundle(cp.exportVscodeMcpBundle());
    });

    const heartbeat = setInterval(() => {
      if (!mounted) return;
      const currentCp = controlPlaneRef.current;
      if (!currentCp) return;
      setSnapshot(currentCp.getSnapshot());
    }, 1000);

    return () => {
      mounted = false;
      clearInterval(heartbeat);
      if (waveResetTimerRef.current) {
        clearTimeout(waveResetTimerRef.current);
      }
    };
  }, []);

  const selectedPipeline = useMemo(
    () => pipelines.find((p) => p.id === selectedPipelineId) ?? pipelines[0] ?? null,
    [pipelines, selectedPipelineId]
  );

  const activeWaterfall = useMemo<TraceWaterfall | null>(() => {
    if (!snapshot || snapshot.recentTraces.length === 0) return null;
    if (selectedTraceId) {
      const found = snapshot.recentTraces.find(
        (t) => t.traceId === selectedTraceId
      );
      if (found) return found;
    }
    return snapshot.recentTraces[0];
  }, [snapshot, selectedTraceId]);

  // Keep selectedSpan in sync when trace changes
  useEffect(() => {
    if (!activeWaterfall) {
      setSelectedSpan(null);
      return;
    }
    setSelectedSpan((prev) => {
      if (prev && activeWaterfall.spans.some((s) => s.spanId === prev.spanId)) {
        return prev;
      }
      return (
        activeWaterfall.spans.find(
          (s) => s.spanId === activeWaterfall.rootSpanId
        ) ??
        activeWaterfall.spans[0] ??
        null
      );
    });
  }, [activeWaterfall]);

  const filteredModules = useMemo(() => {
    if (!snapshot) return [];
    const q = moduleFilter.trim().toLowerCase();
    if (!q) return snapshot.ecosystemNodes;
    return snapshot.ecosystemNodes.filter(
      (n) =>
        n.name.toLowerCase().includes(q) ||
        n.id.toLowerCase().includes(q) ||
        n.kind.toLowerCase().includes(q) ||
        n.capabilities.some((c) => c.toLowerCase().includes(q))
    );
  }, [snapshot, moduleFilter]);

  const selectedEcosystemNode = useMemo<EcosystemNode | null>(() => {
    if (!snapshot || !selectedNodeId) return null;
    return (
      snapshot.ecosystemNodes.find(
        (n) => n.id === selectedNodeId || n.slug === selectedNodeId
      ) ?? null
    );
  }, [snapshot, selectedNodeId]);

  const selectedProviderKey = useMemo<ProviderId | null>(() => {
    if (!selectedNodeId) return null;
    const norm = selectedNodeId
      .trim()
      .toLowerCase()
      .replace(/^(provider|llm|breaker|gateway)[:\-_]/, '');
    return KNOWN_PROVIDERS.has(norm) ? (norm as ProviderId) : null;
  }, [selectedNodeId]);

  const selectedProviderBreaker = useMemo(() => {
    if (!snapshot || !selectedProviderKey) return null;
    return (
      snapshot.circuitBreakers.find(
        (b) => b.key.toLowerCase() === selectedProviderKey
      ) ?? null
    );
  }, [snapshot, selectedProviderKey]);

  const executePipelineById = useCallback(
    async (pipelineId: string) => {
      const cp = controlPlaneRef.current;
      if (!cp || isExecuting) return;

      if (waveResetTimerRef.current) {
        clearTimeout(waveResetTimerRef.current);
        waveResetTimerRef.current = null;
      }

      setIsExecuting(true);
      setExecutionError(null);
      setActiveWaveIndex(0);

      try {
        const result = await cp.executePipeline(pipelineId, {
          fastMode: false,
          onWaveStart: (waveIndex) => {
            setActiveWaveIndex(waveIndex);
            setSnapshot(cp.getSnapshot());
          },
          onNodeComplete: () => {
            setSnapshot(cp.getSnapshot());
          },
        });

        syncControlPlaneState({
          preferredTraceId: result.traceId,
          preferredExecution: result,
        });

        waveResetTimerRef.current = setTimeout(() => {
          setActiveWaveIndex(null);
        }, 650);
      } catch (err) {
        setExecutionError(
          err instanceof Error ? err.message : 'Pipeline execution failed'
        );
        setActiveWaveIndex(null);
        syncControlPlaneState();
      } finally {
        setIsExecuting(false);
      }
    },
    [isExecuting, syncControlPlaneState]
  );

  const handleSaveAndRunPipeline = useCallback(
    (pipeline: DagPipelineDefinition) => {
      const cp = controlPlaneRef.current;
      if (!cp) return;
      cp.addPipeline(pipeline);
      setPipelines(cp.getPipelines());
      setSelectedPipelineId(pipeline.id);
      setNexusManifest(cp.exportNexusManifest());
      void executePipelineById(pipeline.id);
    },
    [executePipelineById]
  );

  const handleRegisterCustomModule = useCallback(
    (input: CustomModuleInput) => {
      const cp = controlPlaneRef.current;
      if (!cp) return;
      const registered = cp.registerCustomModule(input);
      syncControlPlaneState();
      setSelectedNodeId(registered.id);
    },
    [syncControlPlaneState]
  );

  const handleRunGatewayQuery = useCallback(
    async (promptOverride?: string, taskOverride?: GatewayTaskType) => {
      const cp = controlPlaneRef.current;
      if (!cp || isRoutingQuery) return;
      const promptToSend = (promptOverride ?? gatewayPrompt).trim();
      if (!promptToSend) return;

      setIsRoutingQuery(true);
      try {
        const decision = await cp.runGatewayQuery({
          prompt: promptToSend,
          taskType: taskOverride ?? gatewayTaskType,
          policy: cp.getActivePolicy(),
        });
        setLastDecision(decision);
        syncControlPlaneState({ preferredTraceId: decision.traceId });
      } finally {
        setIsRoutingQuery(false);
      }
    },
    [gatewayPrompt, gatewayTaskType, isRoutingQuery, syncControlPlaneState]
  );

  const openModalOnTab = (tab: ModalTab) => {
    setModalTab(tab);
    setModalOpen(true);
  };

  // SSR / Pre-hydration clean dark command-center shell (prevents hydration mismatch)
  if (!snapshot || !nexusManifest || !vscodeMcpBundle) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6">
        <div className="nexus-panel nexus-glow-border rounded-2xl p-8 max-w-md w-full flex flex-col items-center text-center gap-4">
          <div className="h-12 w-12 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 animate-pulse">
            <Cpu className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-wider uppercase text-slate-100">
              Nexus Sovereign OS
            </h1>
            <p className="mt-1 text-xs font-mono text-cyan-300">
              Bootstrapping Control Plane, Ecosystem Mesh &amp; OTel Telemetry...
            </p>
          </div>
        </div>
      </main>
    );
  }

  const totalNodes = snapshot.ecosystemNodes.length;
  const onlineNodes = snapshot.ecosystemNodes.filter(
    (n) => n.status === 'ONLINE'
  ).length;
  const healthPct = computeSystemHealthPct(
    snapshot.ecosystemNodes,
    snapshot.circuitBreakers
  );

  const orderedNodeResults = activeExecution
    ? Object.values(activeExecution.nodeResults).sort(
        (a, b) => a.waveIndex - b.waveIndex || a.startedAt - b.startedAt
      )
    : [];

  return (
    <div className="min-h-screen flex flex-col gap-4 p-3 sm:p-4 lg:p-5 max-w-[1920px] mx-auto">
      {/* =====================================================================
          TOPBAR: COMMAND CENTER HEADER, TELEMETRY KPIs & PIPELINE CONTROLS
      ===================================================================== */}
      <header className="nexus-panel nexus-glow-border rounded-xl px-4 py-3 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Brand Identity */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500/25 via-indigo-500/20 to-slate-900 border border-cyan-400/45 shadow-nexus-cyan">
              <Network className="h-5 w-5 text-cyan-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold tracking-wider uppercase text-slate-100">
                  Nexus Sovereign OS
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  CONTROL PLANE LIVE
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Multi-Agent DAG Orchestrator · FinOps Semantic Gateway · 60fps
                Ecosystem Mesh
              </p>
            </div>
          </div>

          {/* Executive KPI Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-lg bg-slate-950/90 border border-slate-800 px-3 py-1.5 flex items-center gap-2">
              <ShieldCheck
                className={`h-4 w-4 ${
                  healthPct >= 85
                    ? 'text-emerald-400'
                    : healthPct >= 60
                      ? 'text-amber-400'
                      : 'text-rose-400'
                }`}
              />
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-400">
                  System Health
                </div>
                <div className="text-xs font-mono font-bold text-slate-100 tabular-nums">
                  {healthPct}%
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-slate-950/90 border border-slate-800 px-3 py-1.5 flex items-center gap-2">
              <Server className="h-4 w-4 text-cyan-400" />
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-400">
                  Active Nodes
                </div>
                <div className="text-xs font-mono font-bold text-cyan-300 tabular-nums">
                  {onlineNodes} / {totalNodes}
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-slate-950/90 border border-slate-800 px-3 py-1.5 flex items-center gap-2">
              <Coins className="h-4 w-4 text-emerald-400" />
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-400">
                  Saved USD
                </div>
                <div className="text-xs font-mono font-bold text-emerald-300 tabular-nums">
                  {formatUsd(snapshot.finops.totalSavedUsd)} (
                  {snapshot.finops.savingsPct.toFixed(1)}%)
                </div>
              </div>
            </div>

            <div className="rounded-lg bg-slate-950/90 border border-slate-800 px-3 py-1.5 flex items-center gap-2">
              <Clock className="h-4 w-4 text-indigo-400" />
              <div>
                <div className="text-[9px] uppercase tracking-wider text-slate-400">
                  P95 Latency
                </div>
                <div className="text-xs font-mono font-bold text-indigo-300 tabular-nums">
                  {formatLatency(snapshot.finops.latencyPercentiles.p95Ms)}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Action & Pipeline Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-800/80 pt-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <label
              htmlFor="pipeline-selector"
              className="text-[11px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5"
            >
              <Workflow className="h-3.5 w-3.5 text-cyan-400" />
              Pipeline:
            </label>
            <select
              id="pipeline-selector"
              value={selectedPipelineId}
              onChange={(e) => setSelectedPipelineId(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-700/90 px-3 py-1.5 text-xs font-medium text-slate-100 focus:outline-none focus:border-cyan-400 max-w-md w-full sm:w-auto"
            >
              {pipelines.map((pipeline) => (
                <option key={pipeline.id} value={pipeline.id}>
                  {pipeline.name} ({pipeline.nodes.length} nodes)
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={isExecuting || !selectedPipeline}
              onClick={() =>
                selectedPipeline && void executePipelineById(selectedPipeline.id)
              }
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950 hover:from-cyan-300 hover:to-indigo-400 disabled:opacity-50 disabled:cursor-not-allowed shadow-nexus-cyan transition-all"
            >
              {isExecuting ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Executing Wave{' '}
                  {activeWaveIndex !== null ? activeWaveIndex + 1 : '...'}
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Execute DAG Pipeline
                </>
              )}
            </button>

            {executionError && (
              <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 border border-rose-500/45 px-2.5 py-1 text-[11px] text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                {executionError}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openModalOnTab('builder')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold bg-slate-950/90 border border-cyan-400/40 text-cyan-200 hover:bg-cyan-500/15 transition-colors"
            >
              <GitBranch className="h-3.5 w-3.5 text-cyan-400" />
              DAG Builder
            </button>
            <button
              type="button"
              onClick={() => openModalOnTab('registry')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold bg-slate-950/90 border border-indigo-400/40 text-indigo-200 hover:bg-indigo-500/15 transition-colors"
            >
              <Plus className="h-3.5 w-3.5 text-indigo-400" />
              Register Module
            </button>
            <button
              type="button"
              onClick={() => openModalOnTab('export')}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold bg-slate-950/90 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/15 transition-colors"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              Export Unified MCP Config
            </button>
          </div>
        </div>
      </header>

      {/* =====================================================================
          MAIN WORKSPACE: LEFT REGISTRY | CENTER 60FPS MESH + GATEWAY | RIGHT FEED
      ===================================================================== */}
      <div className="grid grid-cols-1 2xl:grid-cols-12 gap-4 items-stretch">
        {/* LEFT SIDEBAR: Ecosystem Module Registry & Selected Node Inspector */}
        <aside className="2xl:col-span-3 nexus-panel rounded-xl p-3.5 flex flex-col gap-3 border border-slate-800/90">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
            <div className="flex items-center gap-2">
              <Box className="h-4 w-4 text-cyan-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
                Ecosystem Module Registry
              </h2>
            </div>
            <span className="rounded-full bg-slate-900 border border-slate-700 px-2 py-0.5 text-[10px] font-mono text-cyan-300">
              {snapshot.ecosystemNodes.length} modules
            </span>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              placeholder="Filter modules, kinds, capabilities..."
              className="w-full rounded-lg bg-slate-950/90 border border-slate-800 pl-8 pr-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/70"
            />
          </div>

          <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1 nexus-scrollbar-thin">
            {filteredModules.map((mod) => {
              const isSelected =
                selectedNodeId === mod.id || selectedNodeId === mod.slug;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => setSelectedNodeId(mod.id)}
                  className={`w-full text-left rounded-lg border px-2.5 py-2 transition-all ${
                    isSelected
                      ? 'bg-cyan-500/12 border-cyan-400/55 shadow-nexus-cyan'
                      : 'bg-slate-950/75 border-slate-800/90 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${nodeStatusDot(
                          mod.status
                        )}`}
                      />
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {mod.name}
                      </span>
                    </div>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[9px] font-mono font-semibold shrink-0 ${kindBadgeStyle(
                        mod.kind
                      )}`}
                    >
                      {mod.kind}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                    <span className="truncate">
                      {mod.port
                        ? `:${mod.port}`
                        : mod.mcpSpec
                          ? `${mod.mcpSpec.transport}:${mod.mcpSpec.command}`
                          : mod.category}
                    </span>
                    <span>
                      {mod.latencyMs.toFixed(0)}ms ·{' '}
                      {mod.throughputRps.toFixed(1)} rps
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Node / Provider Inspector Card */}
          <div className="mt-auto rounded-lg bg-slate-950/85 border border-slate-800/90 p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5" />
                Active Mesh Inspector
              </span>
              {selectedEcosystemNode ? (
                <span className="text-[10px] font-mono text-slate-400">
                  v{selectedEcosystemNode.version}
                </span>
              ) : selectedProviderBreaker ? (
                <span className="text-[10px] font-mono text-indigo-300 uppercase">
                  PROVIDER:{selectedProviderBreaker.key}
                </span>
              ) : null}
            </div>

            {selectedEcosystemNode ? (
              <div className="flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-100 truncate">
                    {selectedEcosystemNode.name}
                  </span>
                  {selectedEcosystemNode.repoUrl && (
                    <a
                      href={selectedEcosystemNode.repoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-cyan-400 hover:underline shrink-0"
                    >
                      Repo
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                </div>

                <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-3">
                  {selectedEcosystemNode.description}
                </p>

                {selectedEcosystemNode.mcpSpec && (
                  <div className="rounded bg-slate-900 border border-slate-800 px-2 py-1.5 font-mono text-[10px] text-emerald-300 truncate">
                    <Terminal className="h-3 w-3 inline mr-1.5 text-emerald-400" />
                    {selectedEcosystemNode.mcpSpec.command}{' '}
                    {selectedEcosystemNode.mcpSpec.args.join(' ')}
                  </div>
                )}

                {selectedEcosystemNode.endpoint && (
                  <div className="rounded bg-slate-900 border border-slate-800 px-2 py-1 font-mono text-[10px] text-cyan-300 truncate">
                    Endpoint: {selectedEcosystemNode.endpoint}
                  </div>
                )}

                <div className="flex flex-wrap gap-1">
                  {selectedEcosystemNode.capabilities.slice(0, 5).map((cap) => (
                    <span
                      key={cap}
                      className="rounded bg-slate-900 border border-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-300"
                    >
                      {cap}
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-1.5 pt-1 text-center font-mono text-[10px]">
                  <div className="rounded bg-slate-900/90 border border-slate-800 p-1">
                    <div className="text-[9px] text-slate-500">LATENCY</div>
                    <div className="text-cyan-300 font-semibold">
                      {selectedEcosystemNode.latencyMs.toFixed(1)}ms
                    </div>
                  </div>
                  <div className="rounded bg-slate-900/90 border border-slate-800 p-1">
                    <div className="text-[9px] text-slate-500">THROUGHPUT</div>
                    <div className="text-emerald-300 font-semibold">
                      {selectedEcosystemNode.throughputRps.toFixed(1)} rps
                    </div>
                  </div>
                  <div className="rounded bg-slate-900/90 border border-slate-800 p-1">
                    <div className="text-[9px] text-slate-500">ERR RATE</div>
                    <div className="text-slate-200 font-semibold">
                      {(selectedEcosystemNode.errorRate * 100).toFixed(1)}%
                    </div>
                  </div>
                </div>
              </div>
            ) : selectedProviderBreaker ? (
              <div className="flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-slate-100 uppercase">
                    {selectedProviderBreaker.key} LLM Provider
                  </span>
                  <span className="rounded bg-slate-900 border border-slate-700 px-2 py-0.5 text-[10px] font-mono text-cyan-300">
                    {selectedProviderBreaker.state}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
                  <div className="rounded bg-slate-900 border border-slate-800 p-1.5">
                    <div className="text-[9px] text-slate-500">CALLS</div>
                    <div className="text-slate-200 font-semibold">
                      {selectedProviderBreaker.totalCalls}
                    </div>
                  </div>
                  <div className="rounded bg-slate-900 border border-slate-800 p-1.5">
                    <div className="text-[9px] text-slate-500">FAILS</div>
                    <div className="text-amber-300 font-semibold">
                      {selectedProviderBreaker.totalFailures}
                    </div>
                  </div>
                  <div className="rounded bg-slate-900 border border-slate-800 p-1.5">
                    <div className="text-[9px] text-slate-500">REJECTED</div>
                    <div className="text-rose-300 font-semibold">
                      {selectedProviderBreaker.totalRejected}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 py-3">
                Click any ecosystem satellite or provider node on the 60fps Mesh
                or Registry list to inspect telemetry.
              </p>
            )}
          </div>
        </aside>

        {/* CENTER STAGE: 60FPS ECOSYSTEM MESH CANVAS + SEMANTIC GATEWAY STRIP */}
        <section className="2xl:col-span-6 flex flex-col gap-3">
          <div className="h-[460px] lg:h-[510px] w-full">
            <EcosystemMeshCanvas
              nodes={snapshot.ecosystemNodes}
              circuitBreakers={snapshot.circuitBreakers}
              activePipeline={selectedPipeline}
              activeExecution={activeExecution}
              activeWaveIndex={activeWaveIndex}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
            />
          </div>

          {/* Interactive Semantic Gateway Quick-Query Strip */}
          <div className="nexus-panel rounded-xl p-3 border border-slate-800/90 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-100">
                  Semantic Gateway Quick-Query
                </span>
                <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                  128-D Cosine Similarity ≥ 0.92 → $0.00 Hit
                </span>
              </div>

              <div className="flex flex-wrap gap-1">
                {QUICK_PROMPT_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setGatewayPrompt(preset.prompt);
                      setGatewayTaskType(preset.taskType);
                      void handleRunGatewayQuery(preset.prompt, preset.taskType);
                    }}
                    className="rounded-md bg-slate-950 border border-slate-800 px-2 py-0.5 text-[10px] font-mono text-cyan-300 hover:border-cyan-400/50 hover:bg-cyan-500/10 transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleRunGatewayQuery();
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={gatewayPrompt}
                onChange={(e) => setGatewayPrompt(e.target.value)}
                placeholder="Enter prompt or send equivalent paraphrase to verify Semantic Cache hit..."
                className="flex-1 rounded-lg bg-slate-950 border border-slate-700/90 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <select
                aria-label="Gateway task type"
                value={gatewayTaskType}
                onChange={(e) =>
                  setGatewayTaskType(e.target.value as GatewayTaskType)
                }
                className="rounded-lg bg-slate-950 border border-slate-700/90 px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-cyan-400"
              >
                {TASK_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={isRoutingQuery || !gatewayPrompt.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold bg-emerald-500/20 border border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-45 transition-colors shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                {isRoutingQuery ? 'Routing...' : 'Route Query'}
              </button>
            </form>

            {lastDecision && (
              <div className="rounded-lg bg-slate-950/90 border border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                      lastDecision.outcome === 'SEMANTIC_CACHE_HIT'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/45'
                        : lastDecision.outcome === 'FAILOVER_ROUTED'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-400/45'
                          : lastDecision.outcome === 'RATE_LIMITED' ||
                              lastDecision.outcome === 'BUDGET_EXCEEDED'
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                            : 'bg-cyan-500/15 text-cyan-300 border-cyan-400/45'
                    }`}
                  >
                    {lastDecision.outcome}
                  </span>
                  <span className="text-slate-200">
                    {lastDecision.selectedProvider}/{lastDecision.selectedModelId}
                  </span>
                  {lastDecision.cacheSimilarity !== undefined && (
                    <span className="text-emerald-300">
                      sim={(lastDecision.cacheSimilarity * 100).toFixed(1)}%
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 tabular-nums">
                  <span className="text-cyan-300">
                    {formatLatency(lastDecision.latencyMs)}
                  </span>
                  <span className="text-slate-200">
                    Cost: {formatUsd(lastDecision.actualCostUsd)}
                  </span>
                  <span className="text-emerald-300">
                    Saved: {formatUsd(lastDecision.savedCostUsd)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT SIDEBAR: Recent DAG Execution & Node Output Feed */}
        <aside className="2xl:col-span-3 nexus-panel rounded-xl p-3.5 flex flex-col gap-3 border border-slate-800/90">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-indigo-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
                Execution &amp; Output Feed
              </h2>
            </div>
            {snapshot.recentExecutions.length > 1 && (
              <select
                aria-label="Select recent DAG execution"
                value={activeExecution?.executionId ?? ''}
                onChange={(e) => {
                  const found = snapshot.recentExecutions.find(
                    (ex) => ex.executionId === e.target.value
                  );
                  if (found) {
                    setActiveExecution(found);
                    setSelectedTraceId(found.traceId);
                  }
                }}
                className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-[10px] font-mono text-slate-200 max-w-[140px]"
              >
                {snapshot.recentExecutions.map((ex) => (
                  <option key={ex.executionId} value={ex.executionId}>
                    {ex.pipelineName.slice(0, 22)} ({ex.status})
                  </option>
                ))}
              </select>
            )}
          </div>

          {!activeExecution ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-slate-500 p-6">
              <Layers className="h-6 w-6 text-slate-600 mb-2" />
              Execute a DAG pipeline to inspect wave-by-wave agent outputs and
              failover logs.
            </div>
          ) : (
            <>
              <div className="rounded-lg bg-slate-950/85 border border-slate-800 p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100 truncate">
                    {activeExecution.pipelineName}
                  </span>
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[9px] font-mono font-bold shrink-0 ${
                      activeExecution.status === 'COMPLETED'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
                        : activeExecution.status === 'PARTIAL_SUCCESS'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-400/45'
                          : 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                    }`}
                  >
                    {activeExecution.status}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1 text-center font-mono text-[10px]">
                  <div className="rounded bg-slate-900 border border-slate-800 py-1">
                    <div className="text-[8px] text-slate-500">WAVES</div>
                    <div className="text-cyan-300 font-semibold">
                      {activeExecution.waves.length}
                    </div>
                  </div>
                  <div className="rounded bg-slate-900 border border-slate-800 py-1">
                    <div className="text-[8px] text-slate-500">DURATION</div>
                    <div className="text-slate-200 font-semibold">
                      {formatLatency(activeExecution.totalDurationMs)}
                    </div>
                  </div>
                  <div className="rounded bg-slate-900 border border-slate-800 py-1">
                    <div className="text-[8px] text-slate-500">CACHED</div>
                    <div className="text-emerald-300 font-semibold">
                      {activeExecution.cacheHits}
                    </div>
                  </div>
                  <div className="rounded bg-slate-900 border border-slate-800 py-1">
                    <div className="text-[8px] text-slate-500">SAVED</div>
                    <div className="text-emerald-300 font-semibold">
                      {formatUsd(activeExecution.totalSavedCostUsd)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 max-h-[385px] overflow-y-auto pr-1 nexus-scrollbar-thin">
                {orderedNodeResults.map((res) => (
                  <div
                    key={res.nodeId}
                    className="rounded-lg bg-slate-950/80 border border-slate-800/90 p-2.5 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="rounded bg-slate-900 border border-slate-700 px-1.5 py-0.5 text-[9px] font-mono text-cyan-300 shrink-0">
                          W{res.waveIndex + 1}
                        </span>
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {res.label}
                        </span>
                      </div>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9px] font-mono font-semibold shrink-0 ${executionStatusBadge(
                          res.status
                        )}`}
                      >
                        {res.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono text-slate-400 tabular-nums">
                      <span className="truncate">
                        {res.provider ?? 'gateway'}
                        {res.modelId ? `/${res.modelId}` : ''}
                        {res.attempts > 1 ? ` · ${res.attempts} tries` : ''}
                      </span>
                      <span>
                        {formatLatency(res.durationMs)} ·{' '}
                        {formatUsd(res.costUsd)}
                      </span>
                    </div>

                    {(res.output || res.error) && (
                      <p
                        className={`text-[11px] font-mono rounded px-2 py-1 border line-clamp-2 ${
                          res.error
                            ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                            : 'bg-slate-900/80 border-slate-800 text-slate-300'
                        }`}
                      >
                        {res.error ?? res.output}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </aside>
      </div>

      {/* =====================================================================
          MIDDLE SECTION: FINOPS LEDGER, CIRCUIT BREAKERS & TOKEN BUCKETS
      ===================================================================== */}
      <div className="flex flex-col gap-2">
        {lastBucketProbe && (
          <div className="rounded-lg bg-slate-900/90 border border-cyan-500/35 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <span className="flex items-center gap-2 text-cyan-200">
              <Zap className="h-3.5 w-3.5 text-cyan-400" />
              Burst Probe on{' '}
              <strong className="uppercase">{lastBucketProbe.provider}</strong>{' '}
              ({lastBucketProbe.result.requested} tokens):{' '}
              <span
                className={
                  lastBucketProbe.result.allowed
                    ? 'text-emerald-300 font-bold'
                    : 'text-rose-300 font-bold'
                }
              >
                {lastBucketProbe.result.allowed ? 'ALLOWED' : 'RATE LIMITED'}
              </span>
            </span>
            <span className="text-slate-400 tabular-nums">
              Remaining: {lastBucketProbe.result.remainingTokens.toFixed(1)} /{' '}
              {lastBucketProbe.result.snapshot.capacity}
              {!lastBucketProbe.result.allowed
                ? ` · Retry after ${Math.ceil(lastBucketProbe.result.retryAfterMs)}ms`
                : ''}
            </span>
          </div>
        )}

        <FinOpsAndBreakerPanel
          finops={snapshot.finops}
          activePolicy={snapshot.activePolicy}
          onChangePolicy={(policy: FinOpsPolicy) => {
            const cp = controlPlaneRef.current;
            if (!cp) return;
            cp.setActivePolicy(policy);
            syncControlPlaneState();
          }}
          circuitBreakers={snapshot.circuitBreakers}
          recentTransitions={snapshot.recentBreakerTransitions}
          tokenBuckets={snapshot.tokenBuckets}
          semanticCacheSize={snapshot.semanticCacheSize}
          onTripBreaker={(provider: ProviderId) => {
            const cp = controlPlaneRef.current;
            if (!cp) return;
            cp.tripBreaker(provider, 'Manual operator breaker trip');
            syncControlPlaneState();
          }}
          onResetBreaker={(provider: ProviderId) => {
            const cp = controlPlaneRef.current;
            if (!cp) return;
            cp.resetBreaker(provider);
            syncControlPlaneState();
          }}
          onTestTokenBucket={(provider: ProviderId) => {
            const cp = controlPlaneRef.current;
            if (!cp) return;
            const result = cp.testTokenBucket(provider, 3);
            setLastBucketProbe({ provider, result });
            syncControlPlaneState();
          }}
          onClearCache={() => {
            const cp = controlPlaneRef.current;
            if (!cp) return;
            cp.clearSemanticCache();
            syncControlPlaneState();
          }}
        />
      </div>

      {/* =====================================================================
          BOTTOM SECTION: OPENTELEMETRY FLAMEGRAPH WATERFALL & SPAN INSPECTOR
      ===================================================================== */}
      <section className="nexus-panel rounded-xl p-4 flex flex-col gap-3 border border-slate-800/90">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 border border-amber-400/30 text-amber-300">
              <Flame className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
                OpenTelemetry Trace Waterfall &amp; Critical Path Flamegraph
              </h2>
              <p className="text-[11px] text-slate-400">
                Microsecond span hierarchy, zero-cost semantic cache tags, and
                longest-path DP critical spans
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="trace-selector"
              className="text-[11px] font-mono uppercase text-slate-400"
            >
              Trace:
            </label>
            <select
              id="trace-selector"
              value={activeWaterfall?.traceId ?? ''}
              onChange={(e) => setSelectedTraceId(e.target.value)}
              className="rounded-lg bg-slate-950 border border-slate-700/90 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400 max-w-sm"
            >
              {snapshot.recentTraces.length === 0 ? (
                <option value="">No traces recorded</option>
              ) : (
                snapshot.recentTraces.map((trace) => {
                  const root =
                    trace.spans.find((s) => s.spanId === trace.rootSpanId) ??
                    trace.spans[0];
                  return (
                    <option key={trace.traceId} value={trace.traceId}>
                      {trace.traceId.slice(0, 12)} ·{' '}
                      {root?.name ?? 'trace'} ({trace.spans.length} spans,{' '}
                      {formatLatency(trace.totalDurationMs)})
                    </option>
                  );
                })
              )}
            </select>

            {activeWaterfall && (
              <div className="flex items-center gap-1.5 text-[10px] font-mono">
                <span className="rounded bg-slate-950 border border-slate-800 px-2 py-1 text-cyan-300">
                  {activeWaterfall.spans.length} spans
                </span>
                <span className="rounded bg-slate-950 border border-slate-800 px-2 py-1 text-amber-300">
                  {activeWaterfall.criticalPathSpanIds.length} critical
                </span>
                {activeWaterfall.cachedCount > 0 && (
                  <span className="rounded bg-emerald-950/60 border border-emerald-400/40 px-2 py-1 text-emerald-300">
                    {activeWaterfall.cachedCount} cached
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="h-[300px] lg:h-[340px] w-full">
          <TraceFlamegraphCanvas
            waterfall={activeWaterfall}
            selectedSpanId={selectedSpan?.spanId ?? null}
            onSelectSpan={setSelectedSpan}
          />
        </div>

        {/* Selected OTel Span Inspector Bar */}
        <div className="rounded-lg bg-slate-950/90 border border-slate-800/90 px-3.5 py-2.5 flex flex-col gap-2">
          {!selectedSpan ? (
            <div className="text-[11px] font-mono text-slate-400 flex items-center gap-2">
              <Activity className="h-3.5 w-3.5 text-cyan-400" />
              Click any span bar in the OpenTelemetry Flamegraph above to
              inspect traceId, spanId, parentSpanId, microsecond timings, and
              span attributes.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-cyan-300">
                    {selectedSpan.name}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="text-indigo-300">
                    {selectedSpan.serviceName}
                  </span>
                  <span className="rounded bg-slate-900 border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-200">
                    {selectedSpan.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300 tabular-nums">
                  <span>
                    traceId:{' '}
                    <strong className="text-slate-100">
                      {selectedSpan.traceId}
                    </strong>
                  </span>
                  <span>
                    spanId:{' '}
                    <strong className="text-cyan-300">
                      {selectedSpan.spanId}
                    </strong>
                  </span>
                  <span>
                    parentSpanId:{' '}
                    <strong className="text-indigo-300">
                      {selectedSpan.parentSpanId ?? 'ROOT'}
                    </strong>
                  </span>
                  <span>
                    startTimeUs:{' '}
                    <strong className="text-slate-100">
                      {Math.round(selectedSpan.startTimeUs).toLocaleString()} µs
                    </strong>
                  </span>
                  <span>
                    durationUs:{' '}
                    <strong className="text-emerald-300">
                      {Math.round(selectedSpan.durationUs).toLocaleString()} µs
                    </strong>
                  </span>
                </div>
              </div>

              {Object.keys(selectedSpan.attributes).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800/70">
                  {Object.entries(selectedSpan.attributes).map(([key, val]) => (
                    <span
                      key={key}
                      className="rounded bg-slate-900 border border-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-300"
                    >
                      <span className="text-slate-500">{key}=</span>
                      <span className="text-cyan-200">{String(val)}</span>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* =====================================================================
          MODAL: DAG BUILDER, CUSTOM MODULE REGISTRY & SOVEREIGN CONFIG EXPORT
      ===================================================================== */}
      <DagBuilderModal
        isOpen={modalOpen}
        initialTab={modalTab}
        onClose={() => setModalOpen(false)}
        ecosystemNodes={snapshot.ecosystemNodes}
        pipelines={pipelines}
        onSaveAndRunPipeline={handleSaveAndRunPipeline}
        onRegisterCustomModule={handleRegisterCustomModule}
        nexusManifest={nexusManifest}
        vscodeMcpBundle={vscodeMcpBundle}
        validateDag={(nodes, edges) => {
          const cp = controlPlaneRef.current;
          return cp
            ? cp.validateDag(nodes, edges)
            : { hasCycle: false, cyclePath: [], topologicalOrder: [] };
        }}
      />
    </div>
  );
}
