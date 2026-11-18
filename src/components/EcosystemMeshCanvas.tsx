'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Cpu,
  Layers,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type {
  CircuitBreakerSnapshot,
  CircuitState,
  DagExecutionResult,
  DagNode,
  DagNodeExecutionResult,
  DagNodeExecutionStatus,
  DagPipelineDefinition,
  EcosystemNode,
  EcosystemNodeKind,
  EcosystemNodeStatus,
  ExecutionWave,
  ProviderId,
} from '@/kernel/types';

export interface EcosystemMeshCanvasProps {
  nodes: EcosystemNode[];
  circuitBreakers: CircuitBreakerSnapshot[];
  activePipeline?: DagPipelineDefinition | null;
  activeExecution?: DagExecutionResult | null;
  activeWaveIndex?: number | null;
  selectedNodeId?: string | null;
  onSelectNode?: (nodeId: string | null) => void;
  className?: string;
}

interface VisualNode {
  id: string;
  selectId: string;
  label: string;
  kindLabel: string;
  group: 'ECOSYSTEM' | 'PROVIDER';
  kind: EcosystemNodeKind;
  status: EcosystemNodeStatus;
  breaker?: CircuitBreakerSnapshot;
  ecosystemNode?: EcosystemNode;
  providerKey?: string;
  x: number;
  y: number;
  radius: number;
  latencyMs: number;
  throughputRps: number;
  errorRate: number;
  dagStatus?: DagNodeExecutionStatus;
  dagWaveIndex?: number;
  isInActiveWave: boolean;
  dagRole?: string;
  dagModelId?: string;
}

interface FailoverRoute {
  from: VisualNode;
  to: VisualNode;
  controlX: number;
  controlY: number;
}

interface DagEdgeLink {
  from: VisualNode;
  to: VisualNode;
  isActive: boolean;
  isCompleted: boolean;
}

interface LayoutSnapshot {
  width: number;
  height: number;
  cx: number;
  cy: number;
  hubRadius: number;
  visualNodes: VisualNode[];
  failovers: FailoverRoute[];
  dagEdges: DagEdgeLink[];
  depEdges: Array<{ from: VisualNode; to: VisualNode }>;
  totalWaves: number;
  activeWave: ExecutionWave | null;
}

interface HoverInfo {
  node: VisualNode;
  x: number;
  y: number;
}

const PROVIDER_LABELS: Record<string, string> = {
  anthropic: 'ANTHROPIC',
  openai: 'OPENAI',
  google: 'GOOGLE GEMINI',
  deepseek: 'DEEPSEEK',
  groq: 'GROQ LPU',
  ollama: 'OLLAMA LOCAL',
};

const PROVIDER_FALLBACK_ORDER: ProviderId[] = [
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'groq',
  'ollama',
];

const KIND_LABELS: Record<EcosystemNodeKind, string> = {
  MCP: 'MCP',
  DATABASE: 'DATABASE',
  DIGITAL_TWIN: 'TWIN',
  VERIFIER: 'VERIFIER',
  OBSERVABILITY: 'OTEL',
  AI_PROVIDER: 'LLM',
};

const STATUS_COLORS = {
  cyan: '#22d3ee',
  indigo: '#6366f1',
  emerald: '#34d399',
  amber: '#fbbf24',
  rose: '#f43f5e',
  slate950: '#020617',
  slate900: '#0f172a',
  slate800: '#1e293b',
  slate700: '#334155',
  slate400: '#94a3b8',
  slate200: '#e2e8f0',
};

function normalizeKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(provider|llm|breaker|gateway)[:\-_]/, '')
    .replace(/[^a-z0-9]+/g, '');
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function computeTopologicalWaves(pipeline: DagPipelineDefinition): ExecutionWave[] {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  const nodeMap = new Map<string, DagNode>();

  for (const node of pipeline.nodes) {
    inDegree.set(node.id, 0);
    adj.set(node.id, []);
    nodeMap.set(node.id, node);
  }

  for (const edge of pipeline.edges) {
    if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) continue;
    adj.get(edge.from)!.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  let currentWave: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) currentWave.push(id);
  }

  const waves: ExecutionWave[] = [];
  const visited = new Set<string>();
  let waveIndex = 0;

  while (currentWave.length > 0) {
    let maxEst = 120;
    for (const id of currentWave) {
      visited.add(id);
      const n = nodeMap.get(id);
      if (n?.simulatedLatencyMs) {
        maxEst = Math.max(maxEst, n.simulatedLatencyMs);
      }
    }
    waves.push({
      waveIndex,
      nodeIds: currentWave,
      estimatedDurationMs: maxEst,
    });

    const nextWave: string[] = [];
    for (const id of currentWave) {
      for (const nxt of adj.get(id) ?? []) {
        const nextDeg = (inDegree.get(nxt) ?? 0) - 1;
        inDegree.set(nxt, nextDeg);
        if (nextDeg === 0 && !visited.has(nxt)) {
          nextWave.push(nxt);
        }
      }
    }
    currentWave = nextWave;
    waveIndex += 1;
  }

  return waves;
}

function evalQuadBezier(
  p0x: number,
  p0y: number,
  cpx: number,
  cpy: number,
  p1x: number,
  p1y: number,
  t: number
): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * p0x + 2 * mt * t * cpx + t * t * p1x,
    y: mt * mt * p0y + 2 * mt * t * cpy + t * t * p1y,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawShieldBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  state: 'CLOSED' | 'HALF_OPEN' | 'OPEN',
  pulse: number
): void {
  const s = 7.5;
  ctx.save();
  ctx.translate(x, y);

  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s * 0.85, -s * 0.55);
  ctx.lineTo(s * 0.78, s * 0.35);
  ctx.quadraticCurveTo(0, s * 1.05, 0, s * 1.1);
  ctx.quadraticCurveTo(0, s * 1.05, -s * 0.78, s * 0.35);
  ctx.lineTo(-s * 0.85, -s * 0.55);
  ctx.closePath();

  if (state === 'CLOSED') {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.94)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = STATUS_COLORS.emerald;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-3.2, 0.2);
    ctx.lineTo(-0.8, 2.7);
    ctx.lineTo(3.6, -2.4);
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = STATUS_COLORS.emerald;
    ctx.stroke();
  } else if (state === 'HALF_OPEN') {
    ctx.fillStyle = 'rgba(2, 6, 23, 0.94)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = STATUS_COLORS.amber;
    ctx.globalAlpha = 0.7 + 0.3 * pulse;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0.2, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = STATUS_COLORS.amber;
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(30, 10, 20, 0.96)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = STATUS_COLORS.rose;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-3.2, -3.2);
    ctx.lineTo(3.2, 3.2);
    ctx.moveTo(3.2, -3.2);
    ctx.lineTo(-3.2, 3.2);
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.strokeStyle = STATUS_COLORS.rose;
    ctx.stroke();
  }

  ctx.restore();
}

function getEffectiveBreakerState(node: VisualNode): CircuitState {
  if (node.breaker) return node.breaker.state;
  if (node.status === 'OFFLINE') return 'OPEN';
  if (node.status === 'DEGRADED' || node.status === 'INITIALIZING') return 'HALF_OPEN';
  return 'CLOSED';
}

function isVisualNodeSelected(selectedId: string | null, vn: VisualNode): boolean {
  if (!selectedId) return false;
  if (selectedId === vn.selectId || selectedId === vn.id) return true;
  if (vn.providerKey && normalizeKey(selectedId) === vn.providerKey) return true;
  return false;
}

function getEdgeControlPoint(
  cx: number,
  cy: number,
  nx: number,
  ny: number,
  group: 'ECOSYSTEM' | 'PROVIDER',
  indexOffset: number
): { cpx: number; cpy: number } {
  const mx = (cx + nx) * 0.5;
  const my = (cy + ny) * 0.5;
  const dx = nx - cx;
  const dy = ny - cy;
  const len = Math.max(1, Math.hypot(dx, dy));
  const perpX = -dy / len;
  const perpY = dx / len;
  const dir = group === 'ECOSYSTEM' ? -1 : 1;
  const bend = (18 + (indexOffset % 3) * 8) * dir * (ny < cy ? -1 : 1);
  return {
    cpx: mx + perpX * bend,
    cpy: my + perpY * bend,
  };
}

function buildLayout(
  width: number,
  height: number,
  nodes: EcosystemNode[],
  circuitBreakers: CircuitBreakerSnapshot[],
  activePipeline?: DagPipelineDefinition | null,
  activeExecution?: DagExecutionResult | null,
  activeWaveIndex?: number | null
): LayoutSnapshot {
  const cx = Math.round(width * 0.49);
  const cy = Math.round(height * 0.53);
  const hubRadius = clamp(Math.min(width, height) * 0.095, 36, 54);

  const satelliteNodes = nodes.filter((n) => n.kind !== 'AI_PROVIDER');
  const providerEcoNodes = nodes.filter((n) => n.kind === 'AI_PROVIDER');

  const providerEcoMap = new Map<string, EcosystemNode>();
  for (const pNode of providerEcoNodes) {
    providerEcoMap.set(normalizeKey(pNode.id), pNode);
    providerEcoMap.set(normalizeKey(pNode.slug), pNode);
    providerEcoMap.set(normalizeKey(pNode.name), pNode);
  }

  const waves: ExecutionWave[] =
    activeExecution?.waves?.length
      ? activeExecution.waves
      : activePipeline
        ? computeTopologicalWaves(activePipeline)
        : [];

  const resolvedWaveIndex =
    activeWaveIndex !== undefined && activeWaveIndex !== null
      ? activeWaveIndex
      : null;

  const activeWave =
    resolvedWaveIndex !== null
      ? waves.find((w) => w.waveIndex === resolvedWaveIndex) ?? null
      : null;

  const activeWaveDagNodeIds = new Set<string>(activeWave?.nodeIds ?? []);

  // Build maps of DAG execution/pipeline relevance by moduleId and provider
  const dagResultByVisualKey = new Map<string, DagNodeExecutionResult>();
  const dagNodeByVisualKey = new Map<string, DagNode>();
  const activeVisualKeys = new Set<string>();

  const shouldReplaceDagResult = (
    existing: DagNodeExecutionResult | undefined,
    candidate: DagNodeExecutionResult,
    candidateInWave: boolean
  ): boolean => {
    if (!existing) return true;
    if (candidateInWave) return true;
    const priority = (s: DagNodeExecutionStatus): number => {
      if (s === 'RUNNING' || s === 'RETRYING') return 4;
      if (s === 'FAILED') return 3;
      if (s === 'COMPLETED' || s === 'CACHED') return 2;
      return 1;
    };
    return priority(candidate.status) >= priority(existing.status);
  };

  if (activePipeline) {
    for (const dNode of activePipeline.nodes) {
      const execRes = activeExecution?.nodeResults?.[dNode.id];
      const inWave =
        activeWaveDagNodeIds.has(dNode.id) ||
        execRes?.status === 'RUNNING' ||
        execRes?.status === 'RETRYING';

      const keysToAttach: string[] = [];
      if (dNode.moduleId) keysToAttach.push(normalizeKey(dNode.moduleId));
      keysToAttach.push(normalizeKey(dNode.id));
      const resolvedProvider = execRes?.provider ?? dNode.provider;
      if (resolvedProvider) keysToAttach.push(normalizeKey(resolvedProvider));

      for (const k of keysToAttach) {
        if (!dagNodeByVisualKey.has(k) || inWave) {
          dagNodeByVisualKey.set(k, dNode);
        }
        if (execRes && shouldReplaceDagResult(dagResultByVisualKey.get(k), execRes, inWave)) {
          dagResultByVisualKey.set(k, execRes);
        }
        if (inWave) activeVisualKeys.add(k);
      }
    }
  } else if (activeExecution) {
    for (const execRes of Object.values(activeExecution.nodeResults)) {
      const inWave =
        activeWaveDagNodeIds.has(execRes.nodeId) ||
        execRes.status === 'RUNNING' ||
        execRes.status === 'RETRYING';
      const keys = [normalizeKey(execRes.nodeId)];
      if (execRes.provider) keys.push(normalizeKey(execRes.provider));
      for (const k of keys) {
        if (shouldReplaceDagResult(dagResultByVisualKey.get(k), execRes, inWave)) {
          dagResultByVisualKey.set(k, execRes);
        }
        if (inWave) activeVisualKeys.add(k);
      }
    }
  }

  const visualNodes: VisualNode[] = [];
  const padX = clamp(width * 0.115, 76, 122);
  const topSafeY = 74;
  const bottomSafeY = 66;
  const satRx = Math.max(110, Math.min(width * 0.4, cx - padX));
  const satRy = Math.max(95, Math.min(height * 0.42, Math.min(cy - topSafeY, height - cy - bottomSafeY)));

  const satCount = satelliteNodes.length;
  satelliteNodes.forEach((node, idx) => {
    const startAngle = Math.PI * 1.47;
    const endAngle = Math.PI * 0.53;
    const t = satCount <= 1 ? 0.5 : idx / (satCount - 1);
    const angle = startAngle - t * (startAngle - endAngle);
    const radialTier = satCount >= 6 ? (idx % 2 === 0 ? 1.02 : 0.77) : 1.0;

    const x = clamp(cx + Math.cos(angle) * satRx * radialTier, padX, width - padX);
    const y = clamp(cy + Math.sin(angle) * satRy * radialTier, topSafeY, height - bottomSafeY);

    const kId = normalizeKey(node.id);
    const kSlug = normalizeKey(node.slug);
    const matchedExec = dagResultByVisualKey.get(kId) ?? dagResultByVisualKey.get(kSlug);
    const matchedDag = dagNodeByVisualKey.get(kId) ?? dagNodeByVisualKey.get(kSlug);
    const isInActiveWave = activeVisualKeys.has(kId) || activeVisualKeys.has(kSlug);

    visualNodes.push({
      id: node.id,
      selectId: node.id,
      label: node.name,
      kindLabel: KIND_LABELS[node.kind],
      group: 'ECOSYSTEM',
      kind: node.kind,
      status: node.status,
      ecosystemNode: node,
      x,
      y,
      radius: clamp(Math.min(width, height) * 0.038, 17, 23),
      latencyMs: node.latencyMs,
      throughputRps: node.throughputRps,
      errorRate: node.errorRate,
      dagStatus: matchedExec?.status,
      dagWaveIndex: matchedExec?.waveIndex,
      isInActiveWave,
      dagRole: matchedDag?.role,
      dagModelId: matchedExec?.modelId ?? matchedDag?.modelId,
    });
  });

  // Build provider nodes from circuitBreakers + any unmatched AI_PROVIDER nodes
  interface ProviderEntry {
    key: string;
    normKey: string;
    breaker?: CircuitBreakerSnapshot;
    ecoNode?: EcosystemNode;
  }

  const providerEntries: ProviderEntry[] = [];
  const usedEcoIds = new Set<string>();

  for (const breaker of circuitBreakers) {
    const norm = normalizeKey(breaker.key);
    const matchedEco = providerEcoMap.get(norm);
    if (matchedEco) usedEcoIds.add(matchedEco.id);
    providerEntries.push({
      key: breaker.key,
      normKey: norm,
      breaker,
      ecoNode: matchedEco,
    });
  }

  for (const pNode of providerEcoNodes) {
    if (usedEcoIds.has(pNode.id)) continue;
    providerEntries.push({
      key: pNode.id,
      normKey: normalizeKey(pNode.id),
      ecoNode: pNode,
    });
  }

  const provRx = Math.max(110, Math.min(width * 0.36, width - cx - padX));
  const provRy = Math.max(90, Math.min(height * 0.39, Math.min(cy - topSafeY, height - cy - bottomSafeY)));
  const provCount = providerEntries.length;

  providerEntries.forEach((entry, idx) => {
    const startAngle = -Math.PI * 0.42;
    const endAngle = Math.PI * 0.42;
    const t = provCount <= 1 ? 0.5 : idx / (provCount - 1);
    const angle = startAngle + t * (endAngle - startAngle);
    const radialTier = provCount >= 5 ? (idx % 2 === 0 ? 1.02 : 0.77) : 1.0;

    const x = clamp(cx + Math.cos(angle) * provRx * radialTier, padX, width - padX);
    const y = clamp(cy + Math.sin(angle) * provRy * radialTier, topSafeY, height - bottomSafeY);

    const bState = entry.breaker?.state;
    const derivedStatus: EcosystemNodeStatus =
      entry.ecoNode?.status ??
      (bState === 'OPEN' ? 'OFFLINE' : bState === 'HALF_OPEN' ? 'DEGRADED' : 'ONLINE');

    const matchedExec = dagResultByVisualKey.get(entry.normKey);
    const matchedDag = dagNodeByVisualKey.get(entry.normKey);
    const isInActiveWave = activeVisualKeys.has(entry.normKey);

    const displayName =
      entry.ecoNode?.name ??
      PROVIDER_LABELS[entry.normKey] ??
      entry.key.toUpperCase();

    const defaultLatency =
      entry.normKey === 'groq'
        ? 110
        : entry.normKey === 'ollama'
          ? 95
          : entry.normKey === 'deepseek'
            ? 240
            : entry.normKey === 'google'
              ? 280
              : 340;

    visualNodes.push({
      id: `provider:${entry.normKey}`,
      selectId: entry.ecoNode?.id ?? entry.key,
      label: displayName,
      kindLabel: 'PROVIDER',
      group: 'PROVIDER',
      kind: 'AI_PROVIDER',
      status: derivedStatus,
      breaker: entry.breaker,
      ecosystemNode: entry.ecoNode,
      providerKey: entry.normKey,
      x,
      y,
      radius: clamp(Math.min(width, height) * 0.036, 16, 22),
      latencyMs: entry.ecoNode?.latencyMs ?? (bState === 'OPEN' ? 0 : defaultLatency),
      throughputRps:
        entry.ecoNode?.throughputRps ??
        (entry.breaker ? Math.max(0, Number((entry.breaker.totalCalls * 0.6).toFixed(1))) : 0),
      errorRate:
        entry.ecoNode?.errorRate ??
        (entry.breaker && entry.breaker.totalCalls > 0
          ? entry.breaker.totalFailures / entry.breaker.totalCalls
          : 0),
      dagStatus: matchedExec?.status,
      dagWaveIndex: matchedExec?.waveIndex,
      isInActiveWave,
      dagRole: matchedDag?.role,
      dagModelId: matchedExec?.modelId ?? matchedDag?.modelId,
    });
  });

  // Lookup helpers for edges
  const visualByKey = new Map<string, VisualNode>();
  for (const vn of visualNodes) {
    visualByKey.set(normalizeKey(vn.id), vn);
    visualByKey.set(normalizeKey(vn.selectId), vn);
    if (vn.ecosystemNode) {
      visualByKey.set(normalizeKey(vn.ecosystemNode.id), vn);
      visualByKey.set(normalizeKey(vn.ecosystemNode.slug), vn);
      visualByKey.set(normalizeKey(vn.ecosystemNode.name), vn);
    }
    if (vn.providerKey) {
      visualByKey.set(vn.providerKey, vn);
    }
  }

  // Ecosystem static dependency edges
  const depEdges: Array<{ from: VisualNode; to: VisualNode }> = [];
  for (const vn of visualNodes) {
    if (!vn.ecosystemNode?.dependencies?.length) continue;
    for (const dep of vn.ecosystemNode.dependencies) {
      const target = visualByKey.get(normalizeKey(dep));
      if (target && target.id !== vn.id) {
        depEdges.push({ from: target, to: vn });
      }
    }
  }

  // Active DAG pipeline dependency edges
  const dagEdges: DagEdgeLink[] = [];
  if (activePipeline) {
    const dagNodeMap = new Map<string, DagNode>(activePipeline.nodes.map((n) => [n.id, n]));
    for (const edge of activePipeline.edges) {
      const srcDag = dagNodeMap.get(edge.from);
      const dstDag = dagNodeMap.get(edge.to);
      if (!srcDag || !dstDag) continue;

      const srcExec = activeExecution?.nodeResults?.[srcDag.id];
      const dstExec = activeExecution?.nodeResults?.[dstDag.id];

      const srcVis =
        (srcDag.moduleId ? visualByKey.get(normalizeKey(srcDag.moduleId)) : undefined) ??
        visualByKey.get(normalizeKey(srcDag.id)) ??
        (srcExec?.provider || srcDag.provider
          ? visualByKey.get(normalizeKey((srcExec?.provider ?? srcDag.provider)!))
          : undefined);

      const dstVis =
        (dstDag.moduleId ? visualByKey.get(normalizeKey(dstDag.moduleId)) : undefined) ??
        visualByKey.get(normalizeKey(dstDag.id)) ??
        (dstExec?.provider || dstDag.provider
          ? visualByKey.get(normalizeKey((dstExec?.provider ?? dstDag.provider)!))
          : undefined);

      if (!srcVis || !dstVis || srcVis.id === dstVis.id) continue;

      const isActive =
        dstVis.isInActiveWave ||
        srcVis.isInActiveWave ||
        dstExec?.status === 'RUNNING' ||
        dstExec?.status === 'RETRYING';
      const isCompleted =
        (srcExec?.status === 'COMPLETED' || srcExec?.status === 'CACHED') &&
        (dstExec?.status === 'COMPLETED' || dstExec?.status === 'CACHED');

      dagEdges.push({
        from: srcVis,
        to: dstVis,
        isActive,
        isCompleted,
      });
    }
  }

  // Compute Failover Reroute Arcs for every OPEN / OFFLINE provider node
  const providerVisuals = visualNodes.filter((v) => v.group === 'PROVIDER');
  const healthyProviders = providerVisuals.filter(
    (v) => getEffectiveBreakerState(v) !== 'OPEN'
  );

  // Check if activeExecution explicitly logged a FAILOVER_ROUTED healthy target
  const executionFailoverTargets = new Set<string>();
  if (activeExecution) {
    for (const nr of Object.values(activeExecution.nodeResults)) {
      if (nr.outcome === 'FAILOVER_ROUTED' && nr.provider) {
        executionFailoverTargets.add(normalizeKey(nr.provider));
      }
    }
  }

  const failovers: FailoverRoute[] = [];
  for (const tripped of providerVisuals) {
    if (getEffectiveBreakerState(tripped) !== 'OPEN') continue;
    if (healthyProviders.length === 0) continue;

    // Prefer CLOSED provider, then HALF_OPEN; prefer execution failover target if available
    const sortedCandidates = [...healthyProviders].sort((a, b) => {
      const aClosed = getEffectiveBreakerState(a) === 'CLOSED' ? 0 : 1;
      const bClosed = getEffectiveBreakerState(b) === 'CLOSED' ? 0 : 1;
      if (aClosed !== bClosed) return aClosed - bClosed;

      const aExecHit = executionFailoverTargets.has(a.providerKey ?? '') ? 0 : 1;
      const bExecHit = executionFailoverTargets.has(b.providerKey ?? '') ? 0 : 1;
      if (aExecHit !== bExecHit) return aExecHit - bExecHit;

      const aIdx = PROVIDER_FALLBACK_ORDER.indexOf((a.providerKey ?? '') as ProviderId);
      const bIdx = PROVIDER_FALLBACK_ORDER.indexOf((b.providerKey ?? '') as ProviderId);
      const aRank = aIdx === -1 ? 99 : aIdx;
      const bRank = bIdx === -1 ? 99 : bIdx;
      if (aRank !== bRank) return aRank - bRank;

      return Math.hypot(a.x - tripped.x, a.y - tripped.y) -
        Math.hypot(b.x - tripped.x, b.y - tripped.y);
    });

    const target = sortedCandidates[0];
    if (!target) continue;

    // Curve failover arc gracefully outward to the right of the provider arc
    const mx = (tripped.x + target.x) * 0.5;
    const my = (tripped.y + target.y) * 0.5;
    const outDx = mx - cx;
    const outDy = my - cy;
    const outLen = Math.max(1, Math.hypot(outDx, outDy));
    const pushOut = clamp(Math.hypot(target.x - tripped.x, target.y - tripped.y) * 0.36, 46, 86);
    const controlX = clamp(mx + (outDx / outLen) * pushOut, 30, width - 26);
    const controlY = clamp(my + (outDy / outLen) * pushOut, 34, height - 30);

    failovers.push({
      from: tripped,
      to: target,
      controlX,
      controlY,
    });
  }

  return {
    width,
    height,
    cx,
    cy,
    hubRadius,
    visualNodes,
    failovers,
    dagEdges,
    depEdges,
    totalWaves: waves.length,
    activeWave,
  };
}

export function EcosystemMeshCanvas({
  nodes,
  circuitBreakers,
  activePipeline = null,
  activeExecution = null,
  activeWaveIndex = null,
  selectedNodeId = null,
  onSelectNode,
  className = '',
}: EcosystemMeshCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 900,
    height: 520,
  });
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [fpsDisplay, setFpsDisplay] = useState<number>(60);

  const hoveredIdRef = useRef<string | null>(null);
  const mouseRef = useRef<{ x: number; y: number } | null>(null);
  const selectedIdRef = useRef<string | null>(selectedNodeId);
  selectedIdRef.current = selectedNodeId;

  const layout = useMemo(
    () =>
      buildLayout(
        size.width,
        size.height,
        nodes,
        circuitBreakers,
        activePipeline,
        activeExecution,
        activeWaveIndex
      ),
    [size.width, size.height, nodes, circuitBreakers, activePipeline, activeExecution, activeWaveIndex]
  );

  const layoutRef = useRef<LayoutSnapshot>(layout);
  layoutRef.current = layout;

  const activeMetaRef = useRef({
    hasExecution: Boolean(activeExecution),
    hasPipeline: Boolean(activePipeline),
    policy: activePipeline?.defaultPolicy ?? null,
    executionStatus: activeExecution?.status ?? null,
    activeWaveIndex,
  });
  activeMetaRef.current = {
    hasExecution: Boolean(activeExecution),
    hasPipeline: Boolean(activePipeline),
    policy: activePipeline?.defaultPolicy ?? null,
    executionStatus: activeExecution?.status ?? null,
    activeWaveIndex,
  };

  // Observe container dimensions for crisp HiDPI rendering
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width));
      const h = Math.max(320, Math.round(rect.height));
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Re-evaluate hover node when layout updates while mouse is stationary
  useEffect(() => {
    const m = mouseRef.current;
    if (!m) return;
    let found: VisualNode | null = null;
    for (const vn of layout.visualNodes) {
      if (Math.hypot(m.x - vn.x, m.y - vn.y) <= vn.radius + 14) {
        found = vn;
        break;
      }
    }
    if (!found) {
      if (hoveredIdRef.current !== null) {
        hoveredIdRef.current = null;
        setHoverInfo(null);
      }
    } else {
      hoveredIdRef.current = found.id;
      setHoverInfo({ node: found, x: found.x, y: found.y });
    }
  }, [layout]);

  // 60fps requestAnimationFrame loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let fpsFrames = 0;
    let fpsWindowStart = performance.now();
    const hoverAlphaMap = new Map<string, number>();

    const render = (now: number) => {
      fpsFrames += 1;
      if (now - fpsWindowStart >= 1000) {
        const measured = clamp(Math.round((fpsFrames * 1000) / (now - fpsWindowStart)), 1, 144);
        setFpsDisplay(measured);
        fpsFrames = 0;
        fpsWindowStart = now;
      }

      const snap = layoutRef.current;
      const meta = activeMetaRef.current;
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.round(snap.width * dpr);
      const targetH = Math.round(snap.height * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const tSec = now * 0.001;
      const pulse = 0.5 + 0.5 * Math.sin(tSec * 3.4);
      const fastPulse = 0.5 + 0.5 * Math.sin(tSec * 6.0);

      // 1. Deep slate-950 backdrop + ambient hub radial aura
      ctx.fillStyle = STATUS_COLORS.slate950;
      ctx.fillRect(0, 0, snap.width, snap.height);

      const bgGlow = ctx.createRadialGradient(
        snap.cx,
        snap.cy,
        10,
        snap.cx,
        snap.cy,
        Math.max(snap.width, snap.height) * 0.58
      );
      bgGlow.addColorStop(0, 'rgba(99, 102, 241, 0.14)');
      bgGlow.addColorStop(0.45, 'rgba(34, 211, 238, 0.045)');
      bgGlow.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, snap.width, snap.height);

      // 2. Subtle tactical command-center grid
      const gridStep = 40;
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.36)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = (snap.cx % gridStep); gx < snap.width; gx += gridStep) {
        ctx.moveTo(gx + 0.5, 0);
        ctx.lineTo(gx + 0.5, snap.height);
      }
      for (let gy = (snap.cy % gridStep); gy < snap.height; gy += gridStep) {
        ctx.moveTo(0, gy + 0.5);
        ctx.lineTo(snap.width, gy + 0.5);
      }
      ctx.stroke();

      // 3. Concentric radar range rings + smooth rotating radar sweep
      const maxRadarR = Math.min(snap.width, snap.height) * 0.44;
      for (let ring = 1; ring <= 3; ring += 1) {
        const rr = (maxRadarR * ring) / 3;
        ctx.beginPath();
        ctx.arc(snap.cx, snap.cy, rr, 0, Math.PI * 2);
        ctx.strokeStyle =
          ring === 2
            ? 'rgba(99, 102, 241, 0.13)'
            : 'rgba(34, 211, 238, 0.09)';
        ctx.setLineDash(ring === 2 ? [4, 7] : []);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Rotating radar sweep sector
      const sweepAngle = (tSec * 0.55) % (Math.PI * 2);
      ctx.save();
      ctx.translate(snap.cx, snap.cy);
      ctx.rotate(sweepAngle);
      const sweepGrad = ctx.createRadialGradient(0, 0, snap.hubRadius, 0, 0, maxRadarR);
      sweepGrad.addColorStop(0, 'rgba(34, 211, 238, 0.12)');
      sweepGrad.addColorStop(1, 'rgba(34, 211, 238, 0.0)');
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, maxRadarR, -0.34, 0);
      ctx.closePath();
      ctx.fillStyle = sweepGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(snap.hubRadius, 0);
      ctx.lineTo(maxRadarR, 0);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();

      // 4. Subtle ecosystem inter-module dependency arcs
      const currentSelected = selectedIdRef.current;
      const currentHovered = hoveredIdRef.current;
      for (const dep of snap.depEdges) {
        const emphasized =
          currentHovered === dep.from.id ||
          currentHovered === dep.to.id ||
          isVisualNodeSelected(currentSelected, dep.from) ||
          isVisualNodeSelected(currentSelected, dep.to);
        const mx = (dep.from.x + dep.to.x) * 0.5 - 24;
        const my = (dep.from.y + dep.to.y) * 0.5;
        ctx.beginPath();
        ctx.moveTo(dep.from.x, dep.from.y);
        ctx.quadraticCurveTo(mx, my, dep.to.x, dep.to.y);
        ctx.strokeStyle = emphasized
          ? 'rgba(34, 211, 238, 0.42)'
          : 'rgba(100, 116, 139, 0.16)';
        ctx.lineWidth = emphasized ? 1.4 : 1;
        ctx.setLineDash([3, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 5. Radial Kernel -> Node Bezier Energy Links & Telemetry Packets
      snap.visualNodes.forEach((vn, idx) => {
        const bState = getEffectiveBreakerState(vn);
        const { cpx, cpy } = getEdgeControlPoint(
          snap.cx,
          snap.cy,
          vn.x,
          vn.y,
          vn.group,
          idx
        );

        const isSelected = isVisualNodeSelected(currentSelected, vn);
        const isHovered = currentHovered === vn.id;

        if (bState === 'OPEN') {
          // Severed dashed crimson route
          ctx.beginPath();
          ctx.moveTo(snap.cx, snap.cy);
          ctx.quadraticCurveTo(cpx, cpy, vn.x, vn.y);
          ctx.strokeStyle = 'rgba(244, 63, 94, 0.62)';
          ctx.lineWidth = 1.7;
          ctx.setLineDash([6, 6]);
          ctx.lineDashOffset = -tSec * 16;
          ctx.stroke();
          ctx.setLineDash([]);

          // Circuit break marker at t=0.55
          const brk = evalQuadBezier(snap.cx, snap.cy, cpx, cpy, vn.x, vn.y, 0.55);
          ctx.save();
          ctx.translate(brk.x, brk.y);
          ctx.beginPath();
          ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
          ctx.fillStyle = '#020617';
          ctx.fill();
          ctx.strokeStyle = STATUS_COLORS.rose;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-3.2, -3.2);
          ctx.lineTo(3.2, 3.2);
          ctx.moveTo(3.2, -3.2);
          ctx.lineTo(-3.2, 3.2);
          ctx.stroke();
          ctx.restore();
          return;
        }

        // Healthy or Half-Open edge
        const isWaveActive = vn.isInActiveWave;
        let edgeStroke =
          vn.group === 'PROVIDER'
            ? 'rgba(52, 211, 153, 0.34)'
            : 'rgba(99, 102, 241, 0.30)';
        let lineW = 1.35;

        if (bState === 'HALF_OPEN') {
          edgeStroke = `rgba(251, 191, 36, ${0.42 + 0.3 * pulse})`;
          lineW = 1.8;
        } else if (isWaveActive) {
          edgeStroke = 'rgba(34, 211, 238, 0.85)';
          lineW = 2.4;
        } else if (isSelected || isHovered) {
          edgeStroke = 'rgba(34, 211, 238, 0.72)';
          lineW = 2.0;
        } else if (vn.dagStatus === 'COMPLETED' || vn.dagStatus === 'CACHED') {
          edgeStroke = 'rgba(52, 211, 153, 0.55)';
          lineW = 1.7;
        }

        if (isWaveActive || isSelected) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(snap.cx, snap.cy);
          ctx.quadraticCurveTo(cpx, cpy, vn.x, vn.y);
          ctx.strokeStyle = 'rgba(34, 211, 238, 0.16)';
          ctx.lineWidth = 6.5;
          ctx.stroke();
          ctx.restore();
        }

        ctx.beginPath();
        ctx.moveTo(snap.cx, snap.cy);
        ctx.quadraticCurveTo(cpx, cpy, vn.x, vn.y);
        ctx.strokeStyle = edgeStroke;
        ctx.lineWidth = lineW;
        if (bState === 'HALF_OPEN') {
          ctx.setLineDash([7, 5]);
          ctx.lineDashOffset = -tSec * 24;
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // Animated telemetry packets flowing smoothly along Bezier edge
        const packetCount = isWaveActive ? 2 : 1;
        const speed = isWaveActive ? 0.72 : bState === 'HALF_OPEN' ? 0.42 : 0.27;
        const packetColor =
          bState === 'HALF_OPEN'
            ? STATUS_COLORS.amber
            : isWaveActive
              ? STATUS_COLORS.cyan
              : vn.group === 'PROVIDER'
                ? STATUS_COLORS.emerald
                : STATUS_COLORS.indigo;

        for (let p = 0; p < packetCount; p += 1) {
          const ptT = ((tSec * speed + idx * 0.17 + p * 0.5) % 1 + 1) % 1;
          // Skip edges with zero traffic unless active/half-open/provider
          const pt = evalQuadBezier(snap.cx, snap.cy, cpx, cpy, vn.x, vn.y, ptT);
          const tailT = Math.max(0, ptT - (isWaveActive ? 0.09 : 0.055));
          const tail = evalQuadBezier(snap.cx, snap.cy, cpx, cpy, vn.x, vn.y, tailT);

          ctx.beginPath();
          ctx.moveTo(tail.x, tail.y);
          ctx.lineTo(pt.x, pt.y);
          ctx.strokeStyle = packetColor;
          ctx.lineWidth = isWaveActive ? 3.2 : 2.1;
          ctx.lineCap = 'round';
          ctx.globalAlpha = isWaveActive ? 0.95 : 0.65;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(pt.x, pt.y, isWaveActive ? 3.6 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.shadowColor = packetColor;
          ctx.shadowBlur = isWaveActive ? 12 : 7;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.globalAlpha = 1;
        }
      });

      // 6. Active DAG Dependency Edges & Flowing Inter-Node Wave Packets
      snap.dagEdges.forEach((de, idx) => {
        const mx = (de.from.x + de.to.x) * 0.5;
        const my = (de.from.y + de.to.y) * 0.5;
        const dx = de.to.x - de.from.x;
        const dy = de.to.y - de.from.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const cpx = mx + (-dy / len) * 28;
        const cpy = my + (dx / len) * 28;

        ctx.beginPath();
        ctx.moveTo(de.from.x, de.from.y);
        ctx.quadraticCurveTo(cpx, cpy, de.to.x, de.to.y);
        ctx.strokeStyle = de.isActive
          ? 'rgba(34, 211, 238, 0.92)'
          : de.isCompleted
            ? 'rgba(52, 211, 153, 0.72)'
            : 'rgba(99, 102, 241, 0.5)';
        ctx.lineWidth = de.isActive ? 2.4 : 1.6;
        ctx.stroke();

        if (de.isActive || meta.hasExecution) {
          const pT = ((tSec * (de.isActive ? 0.85 : 0.45) + idx * 0.23) % 1 + 1) % 1;
          const pt = evalQuadBezier(de.from.x, de.from.y, cpx, cpy, de.to.x, de.to.y, pT);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, de.isActive ? 3.8 : 2.6, 0, Math.PI * 2);
          ctx.fillStyle = de.isActive ? STATUS_COLORS.cyan : STATUS_COLORS.emerald;
          ctx.shadowColor = de.isActive ? STATUS_COLORS.cyan : STATUS_COLORS.emerald;
          ctx.shadowBlur = 11;
          ctx.fill();
          ctx.shadowBlur = 0;
        }
      });

      // 7. Bright Animated Failover Reroute Arcs (OPEN provider -> healthy secondary provider)
      snap.failovers.forEach((fo, idx) => {
        const { from, to, controlX, controlY } = fo;

        // Soft outer failover aura
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.quadraticCurveTo(controlX, controlY, to.x, to.y);
        ctx.strokeStyle = `rgba(251, 191, 36, ${0.22 + 0.14 * fastPulse})`;
        ctx.lineWidth = 7.5;
        ctx.stroke();

        // Crisp glowing gradient arc from Amber -> Emerald/Cyan
        const arcGrad = ctx.createLinearGradient(from.x, from.y, to.x, to.y);
        arcGrad.addColorStop(0, STATUS_COLORS.rose);
        arcGrad.addColorStop(0.4, STATUS_COLORS.amber);
        arcGrad.addColorStop(1, STATUS_COLORS.emerald);

        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.quadraticCurveTo(controlX, controlY, to.x, to.y);
        ctx.strokeStyle = arcGrad;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([9, 5]);
        ctx.lineDashOffset = -tSec * 46;
        ctx.stroke();
        ctx.setLineDash([]);

        // High-speed failover reroute packets
        for (let k = 0; k < 2; k += 1) {
          const fT = ((tSec * 0.95 + idx * 0.25 + k * 0.5) % 1 + 1) % 1;
          const pt = evalQuadBezier(from.x, from.y, controlX, controlY, to.x, to.y, fT);
          const tailT = Math.max(0, fT - 0.1);
          const tail = evalQuadBezier(from.x, from.y, controlX, controlY, to.x, to.y, tailT);

          ctx.beginPath();
          ctx.moveTo(tail.x, tail.y);
          ctx.lineTo(pt.x, pt.y);
          ctx.strokeStyle = STATUS_COLORS.amber;
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.shadowColor = STATUS_COLORS.amber;
          ctx.shadowBlur = 14;
          ctx.fill();
          ctx.shadowBlur = 0;
        }

        // Apex FAILOVER REROUTE badge
        const apex = evalQuadBezier(from.x, from.y, controlX, controlY, to.x, to.y, 0.5);
        const tag = 'FAILOVER REROUTE';
        ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        const tw = ctx.measureText(tag).width;
        const bw = tw + 12;
        const bh = 16;
        const bx = clamp(apex.x - bw / 2, 8, snap.width - bw - 8);
        const by = clamp(apex.y - bh / 2, 8, snap.height - bh - 8);

        drawRoundedRect(ctx, bx, by, bw, bh, 5);
        ctx.fillStyle = 'rgba(24, 16, 4, 0.92)';
        ctx.fill();
        ctx.strokeStyle = STATUS_COLORS.amber;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = STATUS_COLORS.amber;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, bx + bw / 2, by + bh / 2 + 0.5);
      });

      // 8. Central NEXUS SOVEREIGN KERNEL Rotating Reactor Hub
      const hubBoost = meta.activeWaveIndex !== null && meta.activeWaveIndex !== undefined ? 1 : 0;
      const hubGlowR = snap.hubRadius * (1.75 + 0.18 * pulse + 0.12 * hubBoost);
      const hubGlow = ctx.createRadialGradient(
        snap.cx,
        snap.cy,
        snap.hubRadius * 0.4,
        snap.cx,
        snap.cy,
        hubGlowR
      );
      hubGlow.addColorStop(0, 'rgba(34, 211, 238, 0.28)');
      hubGlow.addColorStop(0.55, 'rgba(99, 102, 241, 0.14)');
      hubGlow.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.beginPath();
      ctx.arc(snap.cx, snap.cy, hubGlowR, 0, Math.PI * 2);
      ctx.fillStyle = hubGlow;
      ctx.fill();

      // Outer segmented reactor ring (clockwise)
      ctx.save();
      ctx.translate(snap.cx, snap.cy);
      ctx.rotate(tSec * 0.45);
      for (let seg = 0; seg < 6; seg += 1) {
        const a0 = (seg * Math.PI) / 3 + 0.09;
        const a1 = ((seg + 1) * Math.PI) / 3 - 0.09;
        ctx.beginPath();
        ctx.arc(0, 0, snap.hubRadius + 10, a0, a1);
        ctx.strokeStyle = seg % 2 === 0 ? STATUS_COLORS.cyan : STATUS_COLORS.indigo;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
      ctx.restore();

      // Inner precision ring (counter-clockwise)
      ctx.save();
      ctx.translate(snap.cx, snap.cy);
      ctx.rotate(-tSec * 0.72);
      ctx.beginPath();
      ctx.arc(0, 0, snap.hubRadius + 4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Core reactor body
      const coreGrad = ctx.createRadialGradient(
        snap.cx - snap.hubRadius * 0.25,
        snap.cy - snap.hubRadius * 0.25,
        4,
        snap.cx,
        snap.cy,
        snap.hubRadius
      );
      coreGrad.addColorStop(0, '#1e293b');
      coreGrad.addColorStop(0.65, '#0f172a');
      coreGrad.addColorStop(1, '#020617');
      ctx.beginPath();
      ctx.arc(snap.cx, snap.cy, snap.hubRadius, 0, Math.PI * 2);
      ctx.fillStyle = coreGrad;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = STATUS_COLORS.cyan;
      ctx.stroke();

      // Hub typography
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
      ctx.fillText('NEXUS', snap.cx, snap.cy - 9);
      ctx.fillStyle = STATUS_COLORS.cyan;
      ctx.font = '700 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText('SOVEREIGN', snap.cx, snap.cy + 3);
      ctx.fillStyle = STATUS_COLORS.indigo;
      ctx.fillText('KERNEL', snap.cx, snap.cy + 13);

      // 9. Satellite & Provider Nodes
      snap.visualNodes.forEach((vn, idx) => {
        const bState = getEffectiveBreakerState(vn);
        const isSelected = isVisualNodeSelected(currentSelected, vn);
        const isHovered = currentHovered === vn.id;

        const targetHover = isHovered ? 1 : 0;
        const prevHover = hoverAlphaMap.get(vn.id) ?? 0;
        const smoothHover = prevHover + (targetHover - prevHover) * 0.22;
        hoverAlphaMap.set(vn.id, smoothHover);

        // Determine primary node accent color
        let accent =
          vn.group === 'PROVIDER' ? STATUS_COLORS.emerald : STATUS_COLORS.indigo;
        if (bState === 'OPEN') {
          accent = STATUS_COLORS.rose;
        } else if (bState === 'HALF_OPEN') {
          accent = STATUS_COLORS.amber;
        } else if (vn.isInActiveWave) {
          accent = STATUS_COLORS.cyan;
        } else if (vn.dagStatus === 'FAILED') {
          accent = STATUS_COLORS.rose;
        } else if (vn.dagStatus === 'RETRYING') {
          accent = STATUS_COLORS.amber;
        } else if (vn.dagStatus === 'COMPLETED' || vn.dagStatus === 'CACHED') {
          accent = STATUS_COLORS.emerald;
        }

        // Active DAG Wave concentric pulsing rings (cyan-400 + indigo-500)
        if (vn.isInActiveWave) {
          const waveR1 = vn.radius + 5 + ((tSec * 22 + idx * 4) % 16);
          const waveAlpha1 = 1 - ((waveR1 - (vn.radius + 5)) / 16);
          ctx.beginPath();
          ctx.arc(vn.x, vn.y, waveR1, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(34, 211, 238, ${(waveAlpha1 * 0.85).toFixed(2)})`;
          ctx.lineWidth = 2;
          ctx.stroke();

          const waveR2 = vn.radius + 5 + (((tSec * 22 + idx * 4) + 8) % 16);
          const waveAlpha2 = 1 - ((waveR2 - (vn.radius + 5)) / 16);
          ctx.beginPath();
          ctx.arc(vn.x, vn.y, waveR2, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(99, 102, 241, ${(waveAlpha2 * 0.78).toFixed(2)})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }

        // HALF_OPEN pulsing amber probe ring
        if (bState === 'HALF_OPEN') {
          ctx.save();
          ctx.translate(vn.x, vn.y);
          ctx.rotate(tSec * 1.9);
          ctx.beginPath();
          ctx.arc(0, 0, vn.radius + 6, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(251, 191, 36, ${0.55 + 0.45 * pulse})`;
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // OPEN / OFFLINE broken & slashed crimson ring
        if (bState === 'OPEN') {
          ctx.save();
          ctx.translate(vn.x, vn.y);
          // Fractured 3-arc ring
          for (let seg = 0; seg < 3; seg += 1) {
            const aStart = seg * ((Math.PI * 2) / 3) + 0.25;
            const aEnd = (seg + 1) * ((Math.PI * 2) / 3) - 0.28;
            ctx.beginPath();
            ctx.arc(0, 0, vn.radius + 6, aStart, aEnd);
            ctx.strokeStyle = `rgba(244, 63, 94, ${0.65 + 0.35 * fastPulse})`;
            ctx.lineWidth = 2.4;
            ctx.stroke();
          }
          // Crimson slash across node ring
          const sl = vn.radius + 7;
          ctx.beginPath();
          ctx.moveTo(-sl * 0.72, sl * 0.72);
          ctx.lineTo(sl * 0.72, -sl * 0.72);
          ctx.strokeStyle = 'rgba(244, 63, 94, 0.88)';
          ctx.lineWidth = 2.1;
          ctx.stroke();
          ctx.restore();
        }

        // Selection reticle brackets
        if (isSelected || smoothHover > 0.05) {
          const retR = vn.radius + 8 + smoothHover * 2;
          ctx.save();
          ctx.translate(vn.x, vn.y);
          ctx.strokeStyle = isSelected
            ? STATUS_COLORS.cyan
            : `rgba(34, 211, 238, ${(smoothHover * 0.75).toFixed(2)})`;
          ctx.lineWidth = isSelected ? 1.8 : 1.3;
          const bLen = 5.5;
          const corners: Array<[number, number, number, number]> = [
            [-retR, -retR, 1, 1],
            [retR, -retR, -1, 1],
            [-retR, retR, 1, -1],
            [retR, retR, -1, -1],
          ];
          for (const [cx0, cy0, dx, dy] of corners) {
            ctx.beginPath();
            ctx.moveTo(cx0 + dx * bLen, cy0);
            ctx.lineTo(cx0, cy0);
            ctx.lineTo(cx0, cy0 + dy * bLen);
            ctx.stroke();
          }
          ctx.restore();
        }

        // Subtle node halo
        if (vn.isInActiveWave || smoothHover > 0.05 || isSelected) {
          ctx.beginPath();
          ctx.arc(vn.x, vn.y, vn.radius + 11, 0, Math.PI * 2);
          ctx.fillStyle =
            bState === 'OPEN'
              ? 'rgba(244, 63, 94, 0.14)'
              : vn.isInActiveWave
                ? 'rgba(34, 211, 238, 0.16)'
                : 'rgba(99, 102, 241, 0.12)';
          ctx.fill();
        }

        // Node body circle
        const nGrad = ctx.createRadialGradient(
          vn.x - vn.radius * 0.3,
          vn.y - vn.radius * 0.3,
          2,
          vn.x,
          vn.y,
          vn.radius
        );
        nGrad.addColorStop(0, bState === 'OPEN' ? '#2a0f18' : '#1e293b');
        nGrad.addColorStop(1, bState === 'OPEN' ? '#13070d' : '#0b1222');

        ctx.beginPath();
        ctx.arc(vn.x, vn.y, vn.radius, 0, Math.PI * 2);
        ctx.fillStyle = nGrad;
        ctx.fill();
        ctx.lineWidth = isSelected || vn.isInActiveWave ? 2.2 : 1.65;
        ctx.strokeStyle = accent;
        ctx.stroke();

        // Inner node kind code / glyph
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
        const innerText =
          vn.group === 'PROVIDER'
            ? (vn.providerKey ?? vn.label).slice(0, 4).toUpperCase()
            : vn.kindLabel.slice(0, 4);
        ctx.fillText(innerText, vn.x, vn.y - 1);

        // Micro status dot / wave indicator inside bottom of circle
        ctx.fillStyle = accent;
        ctx.font = '700 7px ui-monospace, SFMono-Regular, Menlo, monospace';
        const subTag =
          vn.isInActiveWave && snap.activeWave
            ? `W${snap.activeWave.waveIndex + 1}`
            : bState === 'OPEN'
              ? 'TRIP'
              : bState === 'HALF_OPEN'
                ? 'PROBE'
                : 'OK';
        ctx.fillText(subTag, vn.x, vn.y + 8.5);

        // Protective shield badge on top-right rim of node
        drawShieldBadge(
          ctx,
          vn.x + vn.radius * 0.78,
          vn.y - vn.radius * 0.78,
          bState,
          pulse
        );

        // Compact telemetry pill directly below node
        const title = vn.label.length > 18 ? `${vn.label.slice(0, 16)}..` : vn.label;
        const metricStr =
          vn.group === 'PROVIDER' && vn.breaker
            ? `${bState} · ${vn.breaker.totalFailures}err/${vn.breaker.totalCalls}req`
            : `${vn.kindLabel} · ${Math.round(vn.latencyMs)}ms · ${vn.throughputRps.toFixed(0)}rps`;

        ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
        const titleW = ctx.measureText(title).width;
        ctx.font = '500 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        const metricW = ctx.measureText(metricStr).width;

        const pillW = Math.max(titleW, metricW) + 14;
        const pillH = 27;
        const pillX = clamp(vn.x - pillW / 2, 6, snap.width - pillW - 6);
        const pillY = clamp(vn.y + vn.radius + 7, 6, snap.height - pillH - 6);

        drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 6);
        ctx.fillStyle =
          isSelected || isHovered
            ? 'rgba(15, 23, 42, 0.96)'
            : 'rgba(2, 6, 23, 0.86)';
        ctx.fill();
        ctx.lineWidth = isSelected || vn.isInActiveWave ? 1.2 : 1;
        ctx.strokeStyle =
          bState === 'OPEN'
            ? 'rgba(244, 63, 94, 0.65)'
            : isSelected || vn.isInActiveWave
              ? 'rgba(34, 211, 238, 0.7)'
              : 'rgba(30, 41, 59, 0.95)';
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '600 10px ui-sans-serif, system-ui, -apple-system, sans-serif';
        ctx.fillText(title, pillX + pillW / 2, pillY + 3.5);

        ctx.fillStyle =
          bState === 'OPEN'
            ? STATUS_COLORS.rose
            : bState === 'HALF_OPEN'
              ? STATUS_COLORS.amber
              : vn.isInActiveWave
                ? STATUS_COLORS.cyan
                : STATUS_COLORS.slate400;
        ctx.font = '500 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(metricStr, pillX + pillW / 2, pillY + 15.5);
      });

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const hitTestNode = (clientX: number, clientY: number): VisualNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    mouseRef.current = { x, y };

    for (const vn of layout.visualNodes) {
      if (Math.hypot(x - vn.x, y - vn.y) <= vn.radius + 14) {
        return vn;
      }
    }
    return null;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = hitTestNode(e.clientX, e.clientY);
    if (!hit) {
      if (hoveredIdRef.current !== null) {
        hoveredIdRef.current = null;
        setHoverInfo(null);
      }
      return;
    }
    if (hoveredIdRef.current !== hit.id) {
      hoveredIdRef.current = hit.id;
      setHoverInfo({ node: hit, x: hit.x, y: hit.y });
    }
  };

  const handleMouseLeave = () => {
    mouseRef.current = null;
    hoveredIdRef.current = null;
    setHoverInfo(null);
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSelectNode) return;
    const hit = hitTestNode(e.clientX, e.clientY);
    if (hit) {
      onSelectNode(hit.selectId);
    } else {
      onSelectNode(null);
    }
  };

  const openBreakersCount = circuitBreakers.filter((b) => b.state === 'OPEN').length;
  const halfOpenCount = circuitBreakers.filter((b) => b.state === 'HALF_OPEN').length;

  // Smart positioning for floating inspector tooltip inside container bounds
  const tooltipStyle = useMemo((): React.CSSProperties | undefined => {
    if (!hoverInfo) return undefined;
    const cardW = 264;
    const cardH = 196;
    const showRight = hoverInfo.x + cardW + 28 < size.width;
    const left = showRight
      ? hoverInfo.x + hoverInfo.node.radius + 14
      : Math.max(10, hoverInfo.x - cardW - hoverInfo.node.radius - 14);
    const top = clamp(hoverInfo.y - cardH / 2, 10, Math.max(10, size.height - cardH - 10));
    return { left, top, width: cardW };
  }, [hoverInfo, size.width, size.height]);

  const hoveredState = hoverInfo ? getEffectiveBreakerState(hoverInfo.node) : null;

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full min-h-[420px] overflow-hidden rounded-xl border border-slate-800/90 bg-slate-950 select-none ${className}`}
    >
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
        className={`block w-full h-full ${hoverInfo ? 'cursor-pointer' : 'cursor-default'}`}
      />

      {/* Top-Left Command-Center HUD Pill */}
      <div className="pointer-events-none absolute left-3.5 top-3.5 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 rounded-full border border-cyan-400/35 bg-slate-950/90 px-3 py-1 backdrop-blur-md shadow-[0_0_20px_-4px_rgba(34,211,238,0.28)]">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          <span className="font-mono text-[11px] font-semibold tracking-wider text-cyan-400">
            {fpsDisplay} FPS LIVE
          </span>
          <span className="text-slate-700">|</span>
          <span className="font-mono text-[10px] text-slate-300">
            {layout.visualNodes.length} NODES
          </span>
        </div>

        {(layout.activeWave || activePipeline) && (
          <div className="flex items-center gap-1.5 rounded-full border border-indigo-500/45 bg-slate-950/90 px-3 py-1 backdrop-blur-md">
            <Layers className="h-3.5 w-3.5 text-indigo-400" />
            <span className="font-mono text-[11px] font-semibold text-indigo-300">
              {layout.activeWave
                ? `WAVE ${layout.activeWave.waveIndex + 1}/${Math.max(1, layout.totalWaves)}`
                : activePipeline?.name}
            </span>
            {layout.activeWave && (
              <span className="rounded bg-cyan-400/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                {layout.activeWave.nodeIds.length} PARALLEL
              </span>
            )}
          </div>
        )}

        {openBreakersCount > 0 && (
          <div className="flex items-center gap-1.5 rounded-full border border-rose-500/55 bg-rose-950/75 px-3 py-1 backdrop-blur-md">
            <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
            <span className="font-mono text-[11px] font-semibold text-rose-300">
              {openBreakersCount} BREAKER OPEN · FAILOVER ACTIVE
            </span>
          </div>
        )}

        {openBreakersCount === 0 && halfOpenCount > 0 && (
          <div className="flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-950/70 px-3 py-1 backdrop-blur-md">
            <Radio className="h-3.5 w-3.5 text-amber-400" />
            <span className="font-mono text-[11px] font-semibold text-amber-300">
              {halfOpenCount} PROBE HALF-OPEN
            </span>
          </div>
        )}
      </div>

      {/* Bottom-Left Compact Mesh Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3.5 hidden sm:flex items-center gap-3 rounded-lg border border-slate-800/80 bg-slate-950/85 px-3 py-1.5 font-mono text-[10px] text-slate-400 backdrop-blur-md">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          CLOSED / ONLINE
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-400" />
          HALF-OPEN
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-rose-500" />
          OPEN → FAILOVER
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-cyan-400" />
          ACTIVE WAVE
        </span>
      </div>

      {/* Floating Inspector Tooltip on Hover */}
      {hoverInfo && hoveredState && (
        <div
          style={tooltipStyle}
          className="pointer-events-none absolute z-20 rounded-xl border border-slate-700/90 bg-slate-900/95 p-3 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {hoverInfo.node.group === 'PROVIDER' ? (
                  <Cpu className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                ) : (
                  <Activity className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                )}
                <span className="truncate text-xs font-semibold text-slate-100">
                  {hoverInfo.node.label}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                {hoverInfo.node.kindLabel}
                {hoverInfo.node.ecosystemNode?.version
                  ? ` · v${hoverInfo.node.ecosystemNode.version}`
                  : ''}
                {hoverInfo.node.ecosystemNode?.port
                  ? ` · :${hoverInfo.node.ecosystemNode.port}`
                  : ''}
              </div>
            </div>

            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                hoveredState === 'OPEN'
                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-400'
                  : hoveredState === 'HALF_OPEN'
                    ? 'border-amber-400/60 bg-amber-400/15 text-amber-300'
                    : 'border-emerald-400/50 bg-emerald-400/15 text-emerald-300'
              }`}
            >
              {hoveredState === 'OPEN' ? (
                <ShieldAlert className="h-3 w-3" />
              ) : hoveredState === 'HALF_OPEN' ? (
                <Zap className="h-3 w-3" />
              ) : (
                <ShieldCheck className="h-3 w-3" />
              )}
              {hoveredState}
            </span>
          </div>

          {hoverInfo.node.ecosystemNode?.description && (
            <p className="mt-2 line-clamp-2 text-[11px] leading-snug text-slate-300">
              {hoverInfo.node.ecosystemNode.description}
            </p>
          )}

          <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-lg border border-slate-800 bg-slate-950/80 p-2 font-mono text-[10px]">
            <div>
              <div className="text-[9px] text-slate-500">LATENCY</div>
              <div className="text-cyan-300">{Math.round(hoverInfo.node.latencyMs)} ms</div>
            </div>
            <div>
              <div className="text-[9px] text-slate-500">THROUGHPUT</div>
              <div className="text-indigo-300">
                {hoverInfo.node.throughputRps.toFixed(1)} rps
              </div>
            </div>
            <div>
              <div className="text-[9px] text-slate-500">ERR RATE</div>
              <div
                className={
                  hoverInfo.node.errorRate > 0.05 ? 'text-rose-400' : 'text-emerald-400'
                }
              >
                {(hoverInfo.node.errorRate * 100).toFixed(1)}%
              </div>
            </div>
          </div>

          {hoverInfo.node.breaker && (
            <div className="mt-2 flex items-center justify-between rounded-md border border-slate-800/80 bg-slate-950/60 px-2 py-1 font-mono text-[10px] text-slate-300">
              <span>Calls: {hoverInfo.node.breaker.totalCalls}</span>
              <span className="text-rose-400">
                Fail: {hoverInfo.node.breaker.totalFailures}
              </span>
              <span className="text-amber-300">
                Rej: {hoverInfo.node.breaker.totalRejected}
              </span>
            </div>
          )}

          {hoverInfo.node.dagStatus && (
            <div className="mt-2 flex items-center justify-between font-mono text-[10px]">
              <span className="text-slate-400">
                DAG {hoverInfo.node.dagRole ? `(${hoverInfo.node.dagRole})` : 'Node'}
              </span>
              <span className="rounded bg-cyan-400/15 px-1.5 py-0.5 text-cyan-300">
                {hoverInfo.node.dagStatus}
                {hoverInfo.node.dagWaveIndex !== undefined
                  ? ` · W${hoverInfo.node.dagWaveIndex + 1}`
                  : ''}
              </span>
            </div>
          )}

          {hoverInfo.node.ecosystemNode?.capabilities &&
            hoverInfo.node.ecosystemNode.capabilities.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {hoverInfo.node.ecosystemNode.capabilities.slice(0, 3).map((cap) => (
                  <span
                    key={cap}
                    className="rounded border border-slate-700/80 bg-slate-800/70 px-1.5 py-0.5 font-mono text-[9px] text-slate-300"
                  >
                    {cap}
                  </span>
                ))}
              </div>
            )}
        </div>
      )}
    </div>
  );
}

export default EcosystemMeshCanvas;
