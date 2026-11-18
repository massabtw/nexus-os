'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileJson,
  GitBranch,
  Layers,
  Network,
  Play,
  Plus,
  Server,
  Settings2,
  Sparkles,
  Terminal,
  Trash2,
  Workflow,
  X,
} from 'lucide-react';
import type {
  CustomModuleInput,
  CycleDetectionResult,
  DagEdge,
  DagNode,
  DagNodeRole,
  DagPipelineDefinition,
  EcosystemNode,
  EcosystemNodeKind,
  ExecutionWave,
  FinOpsPolicy,
  McpTransport,
  NexusManifest,
  ProviderId,
  VscodeMcpBundle,
} from '@/kernel/types';

export interface DagBuilderModalProps {
  isOpen: boolean;
  initialTab?: 'builder' | 'registry' | 'export';
  onClose: () => void;
  ecosystemNodes: EcosystemNode[];
  pipelines: DagPipelineDefinition[];
  onSaveAndRunPipeline: (pipeline: DagPipelineDefinition) => void;
  onRegisterCustomModule: (input: CustomModuleInput) => void;
  nexusManifest: NexusManifest;
  vscodeMcpBundle: VscodeMcpBundle;
  validateDag?: (nodes: DagNode[], edges: DagEdge[]) => CycleDetectionResult;
}

type ModalTab = 'builder' | 'registry' | 'export';
type EdgeCondition = NonNullable<DagEdge['condition']>;
type ConnectionMode = 'mcp' | 'endpoint' | 'both';

const NODE_ROLES: readonly DagNodeRole[] = [
  'planner',
  'coder',
  'verifier',
  'synthesizer',
  'tool',
  'gateway',
  'custom',
];

const MODULE_KINDS: readonly EcosystemNodeKind[] = [
  'MCP',
  'DATABASE',
  'DIGITAL_TWIN',
  'VERIFIER',
  'OBSERVABILITY',
  'AI_PROVIDER',
];

const MCP_TRANSPORTS: readonly McpTransport[] = [
  'stdio',
  'sse',
  'streamable-http',
  'embedded',
];

const PROVIDERS: readonly ProviderId[] = [
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'groq',
  'ollama',
];

const POLICIES: readonly FinOpsPolicy[] = [
  'COST_SAVER',
  'BALANCED',
  'ULTRA_REASONING',
];

function slugifyId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'node';
}

function makeUniqueNodeId(base: string, existingIds: Set<string>): string {
  const stem = slugifyId(base);
  if (!existingIds.has(stem)) return stem;
  let idx = 2;
  while (existingIds.has(`${stem}-${idx}`)) {
    idx += 1;
  }
  return `${stem}-${idx}`;
}

function makeUniquePipelineId(
  name: string,
  pipelines: DagPipelineDefinition[]
): string {
  const stem = slugifyId(name);
  const existing = new Set(pipelines.map((p) => p.id));
  if (!existing.has(stem)) return stem;
  let idx = 2;
  while (existing.has(`${stem}-${idx}`)) {
    idx += 1;
  }
  return `${stem}-${idx}`;
}

/**
 * Pure Kahn topological sort + DFS cycle-path extraction fallback
 * so the modal works standalone even if `validateDag` prop is omitted.
 */
function fallbackValidateDag(
  nodes: DagNode[],
  edges: DagEdge[]
): CycleDetectionResult {
  const nodeIds = nodes.map((n) => n.id);
  const nodeSet = new Set(nodeIds);
  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const id of nodeIds) {
    adj.set(id, []);
    inDegree.set(id, 0);
  }

  const seenEdges = new Set<string>();
  for (const edge of edges) {
    if (!nodeSet.has(edge.from) || !nodeSet.has(edge.to)) {
      continue;
    }
    if (edge.from === edge.to) {
      return {
        hasCycle: true,
        cyclePath: [edge.from, edge.from],
        topologicalOrder: [],
        unreachableNodes: nodeIds.filter((id) => id !== edge.from),
      };
    }
    const key = `${edge.from}=>${edge.to}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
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
  const visitedInKahn = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    topologicalOrder.push(current);
    visitedInKahn.add(current);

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

  // Extract directed cycle path via 3-color DFS on remaining nodes
  const state = new Map<string, 0 | 1 | 2>();
  for (const id of nodeIds) {
    state.set(id, visitedInKahn.has(id) ? 2 : 0);
  }

  const stack: string[] = [];
  let cyclePath: string[] = [];

  const dfs = (u: string): boolean => {
    state.set(u, 1);
    stack.push(u);

    for (const v of adj.get(u) ?? []) {
      const vState = state.get(v) ?? 0;
      if (vState === 1) {
        const startIdx = stack.indexOf(v);
        cyclePath = [...stack.slice(startIdx), v];
        return true;
      }
      if (vState === 0 && dfs(v)) {
        return true;
      }
    }

    stack.pop();
    state.set(u, 2);
    return false;
  };

  for (const id of nodeIds) {
    if ((state.get(id) ?? 0) === 0) {
      if (dfs(id)) break;
    }
  }

  const unreachableNodes = nodeIds.filter((id) => !visitedInKahn.has(id));

  return {
    hasCycle: true,
    cyclePath,
    topologicalOrder,
    unreachableNodes,
  };
}

function computePreviewWaves(
  nodes: DagNode[],
  edges: DagEdge[]
): ExecutionWave[] {
  if (nodes.length === 0) return [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const node of nodes) {
    adj.set(node.id, []);
    inDegree.set(node.id, 0);
  }

  const seenEdges = new Set<string>();
  for (const edge of edges) {
    if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) continue;
    if (edge.from === edge.to) continue;
    const key = `${edge.from}=>${edge.to}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    adj.get(edge.from)!.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  let currentWave = nodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .map((n) => n.id);

  const waves: ExecutionWave[] = [];
  let waveIndex = 0;

  while (currentWave.length > 0) {
    const estimatedDurationMs = currentWave.reduce((maxMs, id) => {
      const node = nodeMap.get(id);
      const est = node?.simulatedLatencyMs ?? 120;
      return Math.max(maxMs, est);
    }, 0);

    waves.push({
      waveIndex,
      nodeIds: currentWave,
      estimatedDurationMs,
    });

    const nextWave: string[] = [];
    for (const id of currentWave) {
      for (const target of adj.get(id) ?? []) {
        const nextDeg = (inDegree.get(target) ?? 0) - 1;
        inDegree.set(target, nextDeg);
        if (nextDeg === 0) {
          nextWave.push(target);
        }
      }
    }

    currentWave = nextWave;
    waveIndex += 1;
    if (waveIndex > nodes.length + 1) break;
  }

  return waves;
}

function createStarterPipeline(
  ecosystemNodes: EcosystemNode[]
): {
  name: string;
  description: string;
  defaultPolicy: FinOpsPolicy;
  maxConcurrency: number;
  nodes: DagNode[];
  edges: DagEdge[];
} {
  const firstMod = ecosystemNodes[0]?.id;
  const secondMod = ecosystemNodes[1]?.id ?? firstMod;
  return {
    name: 'Custom Sovereign Workflow',
    description:
      'Multi-agent directed acyclic graph with parallel wave execution and FinOps routing.',
    defaultPolicy: 'BALANCED',
    maxConcurrency: 4,
    nodes: [
      {
        id: 'context-planner',
        label: 'Context & Plan',
        role: 'planner',
        moduleId: firstMod,
        policy: 'BALANCED',
        promptTemplate:
          'Analyze incoming engineering task and assemble pruned AST execution plan.',
        simulatedLatencyMs: 95,
        retryPolicy: {
          maxAttempts: 2,
          initialDelayMs: 120,
          backoffMultiplier: 2,
          maxDelayMs: 1200,
        },
      },
      {
        id: 'code-synthesizer',
        label: 'Synthesize & Verify',
        role: 'coder',
        moduleId: secondMod,
        policy: 'ULTRA_REASONING',
        promptTemplate:
          'Generate verified patch and check runtime invariants against ecosystem twin.',
        simulatedLatencyMs: 140,
        retryPolicy: {
          maxAttempts: 2,
          initialDelayMs: 150,
          backoffMultiplier: 2,
          maxDelayMs: 1500,
        },
      },
    ],
    edges: [
      {
        id: 'edge-context-planner-code-synthesizer',
        from: 'context-planner',
        to: 'code-synthesizer',
        condition: 'on_success',
      },
    ],
  };
}

function cloneNodes(nodes: DagNode[]): DagNode[] {
  return nodes.map((n) => ({
    ...n,
    retryPolicy: n.retryPolicy ? { ...n.retryPolicy } : undefined,
    metadata: n.metadata ? { ...n.metadata } : undefined,
  }));
}

function cloneEdges(edges: DagEdge[]): DagEdge[] {
  return edges.map((e) => ({
    ...e,
    dataMapping: e.dataMapping ? { ...e.dataMapping } : undefined,
  }));
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function triggerJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DagBuilderModal({
  isOpen,
  initialTab = 'builder',
  onClose,
  ecosystemNodes,
  pipelines,
  onSaveAndRunPipeline,
  onRegisterCustomModule,
  nexusManifest,
  vscodeMcpBundle,
  validateDag,
}: DagBuilderModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>(initialTab);

  // Sync tab when modal opens or initialTab updates
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // -------------------------------------------------------------------------
  // TAB 1 STATE: DAG Builder & Inspector
  // -------------------------------------------------------------------------
  const initialDraft = useMemo(() => {
    if (pipelines.length > 0) {
      const first = pipelines[0];
      return {
        sourceId: first.id,
        name: `${first.name} (Draft)`,
        description: first.description,
        defaultPolicy: first.defaultPolicy,
        maxConcurrency: first.maxConcurrency ?? 4,
        nodes: cloneNodes(first.nodes),
        edges: cloneEdges(first.edges),
      };
    }
    return {
      sourceId: '',
      ...createStarterPipeline(ecosystemNodes),
    };
    // Intentionally initialize once when mounted; template loader updates explicitly
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    initialDraft.sourceId
  );
  const [draftName, setDraftName] = useState<string>(initialDraft.name);
  const [draftDescription, setDraftDescription] = useState<string>(
    initialDraft.description
  );
  const [draftPolicy, setDraftPolicy] = useState<FinOpsPolicy>(
    initialDraft.defaultPolicy
  );
  const [draftMaxConcurrency, setDraftMaxConcurrency] = useState<number>(
    initialDraft.maxConcurrency
  );
  const [draftNodes, setDraftNodes] = useState<DagNode[]>(initialDraft.nodes);
  const [draftEdges, setDraftEdges] = useState<DagEdge[]>(initialDraft.edges);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialDraft.nodes[0]?.id ?? null
  );
  const [nodeIdDraft, setNodeIdDraft] = useState<string>(
    initialDraft.nodes[0]?.id ?? ''
  );
  const [nodeIdError, setNodeIdError] = useState<string | null>(null);

  // Edge creator controls
  const [newEdgeFrom, setNewEdgeFrom] = useState<string>(
    initialDraft.nodes[0]?.id ?? ''
  );
  const [newEdgeTo, setNewEdgeTo] = useState<string>(
    initialDraft.nodes[1]?.id ?? initialDraft.nodes[0]?.id ?? ''
  );
  const [newEdgeCondition, setNewEdgeCondition] =
    useState<EdgeCondition>('on_success');

  // Keep edge selector dropdowns valid when nodes change
  useEffect(() => {
    const ids = new Set(draftNodes.map((n) => n.id));
    if (draftNodes.length === 0) {
      setNewEdgeFrom('');
      setNewEdgeTo('');
      setSelectedNodeId(null);
      return;
    }
    if (!selectedNodeId || !ids.has(selectedNodeId)) {
      setSelectedNodeId(draftNodes[0].id);
    }
    if (!ids.has(newEdgeFrom)) {
      setNewEdgeFrom(draftNodes[0].id);
    }
    if (!ids.has(newEdgeTo)) {
      setNewEdgeTo(draftNodes[1]?.id ?? draftNodes[0].id);
    }
  }, [draftNodes, newEdgeFrom, newEdgeTo, selectedNodeId]);

  const loadPresetPipeline = (presetId: string) => {
    const found = pipelines.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedPresetId(found.id);
    setDraftName(`${found.name} (Custom)`);
    setDraftDescription(found.description);
    setDraftPolicy(found.defaultPolicy);
    setDraftMaxConcurrency(found.maxConcurrency ?? 4);
    const clonedNodes = cloneNodes(found.nodes);
    const clonedEdges = cloneEdges(found.edges);
    setDraftNodes(clonedNodes);
    setDraftEdges(clonedEdges);
    setSelectedNodeId(clonedNodes[0]?.id ?? null);
    setNewEdgeFrom(clonedNodes[0]?.id ?? '');
    setNewEdgeTo(clonedNodes[1]?.id ?? clonedNodes[0]?.id ?? '');
  };

  const resetToBlankPipeline = () => {
    const starter = createStarterPipeline(ecosystemNodes);
    setSelectedPresetId('');
    setDraftName(starter.name);
    setDraftDescription(starter.description);
    setDraftPolicy(starter.defaultPolicy);
    setDraftMaxConcurrency(starter.maxConcurrency);
    setDraftNodes(starter.nodes);
    setDraftEdges(starter.edges);
    setSelectedNodeId(starter.nodes[0]?.id ?? null);
    setNewEdgeFrom(starter.nodes[0]?.id ?? '');
    setNewEdgeTo(starter.nodes[1]?.id ?? '');
  };

  const cycleResult = useMemo<CycleDetectionResult>(() => {
    const validator = validateDag ?? fallbackValidateDag;
    return validator(draftNodes, draftEdges);
  }, [validateDag, draftNodes, draftEdges]);

  const cycleEdgeSet = useMemo(() => {
    const set = new Set<string>();
    const path = cycleResult.cyclePath;
    if (!cycleResult.hasCycle || path.length < 2) return set;
    for (let i = 0; i < path.length - 1; i += 1) {
      set.add(`${path[i]}=>${path[i + 1]}`);
    }
    return set;
  }, [cycleResult]);

  const previewWaves = useMemo<ExecutionWave[]>(() => {
    if (cycleResult.hasCycle) return [];
    return computePreviewWaves(draftNodes, draftEdges);
  }, [cycleResult.hasCycle, draftNodes, draftEdges]);

  const nodeLabelMap = useMemo(() => {
    return new Map(draftNodes.map((n) => [n.id, n.label || n.id]));
  }, [draftNodes]);

  const selectedNode = useMemo(
    () => draftNodes.find((n) => n.id === selectedNodeId) ?? null,
    [draftNodes, selectedNodeId]
  );

  useEffect(() => {
    setNodeIdDraft(selectedNode?.id ?? '');
    setNodeIdError(null);
  }, [selectedNode?.id]);

  const commitNodeIdChange = () => {
    if (!selectedNode) return;
    const cleanedId = slugifyId(nodeIdDraft);
    if (cleanedId === selectedNode.id) {
      setNodeIdDraft(selectedNode.id);
      setNodeIdError(null);
      return;
    }
    const conflict = draftNodes.some(
      (n) => n.id !== selectedNode.id && n.id === cleanedId
    );
    if (conflict) {
      setNodeIdError(`Node ID "${cleanedId}" is already in use.`);
      return;
    }
    setNodeIdError(null);
    handleUpdateSelectedNode({ id: cleanedId });
  };

  const handleAddNode = () => {
    const existingIds = new Set(draftNodes.map((n) => n.id));
    const idx = draftNodes.length + 1;
    const id = makeUniqueNodeId(`agent-step-${idx}`, existingIds);
    const defaultMod = ecosystemNodes[0]?.id;
    const newNode: DagNode = {
      id,
      label: `Agent Step ${idx}`,
      role: 'tool',
      moduleId: defaultMod,
      promptTemplate: 'Execute delegated subtask and emit structured telemetry.',
      simulatedLatencyMs: 110,
      retryPolicy: {
        maxAttempts: 2,
        initialDelayMs: 100,
        backoffMultiplier: 2,
        maxDelayMs: 1000,
      },
    };
    setDraftNodes((prev) => [...prev, newNode]);
    setSelectedNodeId(id);
    if (draftNodes.length > 0) {
      setNewEdgeFrom(draftNodes[draftNodes.length - 1].id);
      setNewEdgeTo(id);
    }
  };

  const handleDeleteNode = (nodeId: string) => {
    setDraftNodes((prev) => prev.filter((n) => n.id !== nodeId));
    setDraftEdges((prev) =>
      prev.filter((e) => e.from !== nodeId && e.to !== nodeId)
    );
  };

  const handleUpdateSelectedNode = (patch: Partial<DagNode>) => {
    if (!selectedNode) return;
    const targetId = selectedNode.id;

    if (patch.id !== undefined && patch.id !== targetId) {
      const cleanedId = slugifyId(patch.id);
      const conflict = draftNodes.some(
        (n) => n.id !== targetId && n.id === cleanedId
      );
      if (conflict) return;

      setDraftNodes((prev) =>
        prev.map((n) => (n.id === targetId ? { ...n, ...patch, id: cleanedId } : n))
      );
      setDraftEdges((prev) =>
        prev.map((e) => ({
          ...e,
          from: e.from === targetId ? cleanedId : e.from,
          to: e.to === targetId ? cleanedId : e.to,
        }))
      );
      setSelectedNodeId(cleanedId);
      return;
    }

    setDraftNodes((prev) =>
      prev.map((n) => (n.id === targetId ? { ...n, ...patch } : n))
    );
  };

  const handleAddEdge = () => {
    if (!newEdgeFrom || !newEdgeTo) return;
    const exists = draftEdges.some(
      (e) =>
        e.from === newEdgeFrom &&
        e.to === newEdgeTo &&
        (e.condition ?? 'on_success') === newEdgeCondition
    );
    if (exists) return;
    const edge: DagEdge = {
      id: `edge-${newEdgeFrom}-${newEdgeTo}-${Date.now()}`,
      from: newEdgeFrom,
      to: newEdgeTo,
      condition: newEdgeCondition,
    };
    setDraftEdges((prev) => [...prev, edge]);
  };

  const handleRemoveEdge = (index: number) => {
    setDraftEdges((prev) => prev.filter((_, idx) => idx !== index));
  };

  const canSaveAndExecute =
    !cycleResult.hasCycle &&
    draftNodes.length > 0 &&
    draftName.trim().length > 0;

  const handleSaveAndRun = () => {
    if (!canSaveAndExecute) return;
    const uniqueId = makeUniquePipelineId(draftName, pipelines);
    const pipeline: DagPipelineDefinition = {
      id: uniqueId,
      name: draftName.trim(),
      description:
        draftDescription.trim() ||
        'Custom user-authored DAG workflow in Nexus Sovereign OS.',
      nodes: cloneNodes(draftNodes),
      edges: cloneEdges(draftEdges),
      defaultPolicy: draftPolicy,
      maxConcurrency: Math.max(1, Math.min(16, draftMaxConcurrency || 4)),
      createdAt: Date.now(),
    };
    onSaveAndRunPipeline(pipeline);
    onClose();
  };

  // -------------------------------------------------------------------------
  // TAB 2 STATE: Register Custom Module
  // -------------------------------------------------------------------------
  const [modName, setModName] = useState<string>('');
  const [modKind, setModKind] = useState<EcosystemNodeKind>('MCP');
  const [modVersion, setModVersion] = useState<string>('1.0.0');
  const [modDescription, setModDescription] = useState<string>('');
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('mcp');
  const [modEndpoint, setModEndpoint] = useState<string>(
    'http://127.0.0.1:4300'
  );
  const [modPort, setModPort] = useState<string>('4300');
  const [mcpTransport, setMcpTransport] = useState<McpTransport>('stdio');
  const [mcpCommand, setMcpCommand] = useState<string>('npx');
  const [mcpArgsText, setMcpArgsText] = useState<string>(
    '-y @nexus/custom-mcp-server'
  );
  const [mcpCwd, setMcpCwd] = useState<string>('');
  const [capabilityDraft, setCapabilityDraft] = useState<string>('');
  const [modCapabilities, setModCapabilities] = useState<string[]>([
    'telemetry-probe',
    'context-enrichment',
  ]);
  const [modStackText, setModStackText] = useState<string>(
    'TypeScript, Node.js, MCP'
  );
  const [modRepoUrl, setModRepoUrl] = useState<string>('');
  const [modDependencies, setModDependencies] = useState<string[]>([]);
  const [registryError, setRegistryError] = useState<string | null>(null);
  const [registeredBanner, setRegisteredBanner] = useState<string | null>(null);

  const handleKindChange = (nextKind: EcosystemNodeKind) => {
    setModKind(nextKind);
    if (nextKind === 'MCP' && connectionMode === 'endpoint') {
      setConnectionMode('mcp');
    } else if (nextKind !== 'MCP' && connectionMode === 'mcp') {
      setConnectionMode('endpoint');
    }
  };

  const handleAddCapability = () => {
    const parts = capabilityDraft
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (parts.length === 0) return;
    setModCapabilities((prev) => {
      const next = [...prev];
      for (const part of parts) {
        if (!next.includes(part)) next.push(part);
      }
      return next;
    });
    setCapabilityDraft('');
  };

  const handleToggleDependency = (nodeId: string) => {
    setModDependencies((prev) =>
      prev.includes(nodeId)
        ? prev.filter((id) => id !== nodeId)
        : [...prev, nodeId]
    );
  };

  const handleRegisterSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setRegistryError(null);
    setRegisteredBanner(null);

    const trimmedName = modName.trim();
    const trimmedDesc = modDescription.trim();
    if (!trimmedName) {
      setRegistryError('Module name is required.');
      return;
    }
    if (!trimmedDesc) {
      setRegistryError('Module description is required.');
      return;
    }

    const pendingCaps = capabilityDraft
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const mergedCaps = Array.from(
      new Set([...modCapabilities, ...pendingCaps])
    );
    if (mergedCaps.length === 0) {
      setRegistryError('Add at least one capability tag.');
      return;
    }

    const includeEndpoint =
      connectionMode === 'endpoint' || connectionMode === 'both';
    const includeMcp = connectionMode === 'mcp' || connectionMode === 'both';

    const parsedPort =
      includeEndpoint && modPort.trim().length > 0
        ? Number.parseInt(modPort.trim(), 10)
        : undefined;
    if (
      includeEndpoint &&
      parsedPort !== undefined &&
      (!Number.isFinite(parsedPort) || parsedPort <= 0 || parsedPort > 65535)
    ) {
      setRegistryError('Port must be a valid integer between 1 and 65535.');
      return;
    }

    if (includeMcp && !mcpCommand.trim()) {
      setRegistryError('MCP command is required when MCP transport is enabled.');
      return;
    }

    const parsedArgs = mcpArgsText
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const parsedStack = modStackText
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const input: CustomModuleInput = {
      name: trimmedName,
      kind: modKind,
      version: modVersion.trim() || '1.0.0',
      description: trimmedDesc,
      capabilities: mergedCaps,
      stack: parsedStack.length > 0 ? parsedStack : ['TypeScript'],
      ...(modRepoUrl.trim() ? { repoUrl: modRepoUrl.trim() } : {}),
      ...(includeEndpoint && modEndpoint.trim()
        ? { endpoint: modEndpoint.trim() }
        : {}),
      ...(includeEndpoint && parsedPort !== undefined ? { port: parsedPort } : {}),
      ...(includeMcp
        ? {
            mcpSpec: {
              transport: mcpTransport,
              command: mcpCommand.trim(),
              args: parsedArgs,
              ...(mcpCwd.trim() ? { cwd: mcpCwd.trim() } : {}),
            },
          }
        : {}),
      dependencies: [...modDependencies],
    };

    onRegisterCustomModule(input);
    setRegisteredBanner(
      `Registered "${trimmedName}" (${modKind}) live into the Ecosystem Telemetry Mesh.`
    );
    setModName('');
    setModDescription('');
    setCapabilityDraft('');
    setModDependencies([]);
  };

  // -------------------------------------------------------------------------
  // TAB 3 STATE: Export Sovereign Config
  // -------------------------------------------------------------------------
  const [copiedTarget, setCopiedTarget] = useState<'nexus' | 'vscode' | null>(
    null
  );

  const nexusJson = useMemo(
    () => JSON.stringify(nexusManifest, null, 2),
    [nexusManifest]
  );
  const vscodeJson = useMemo(
    () => JSON.stringify(vscodeMcpBundle, null, 2),
    [vscodeMcpBundle]
  );

  const handleCopyJson = async (target: 'nexus' | 'vscode', text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedTarget(target);
      setTimeout(() => {
        setCopiedTarget((prev) => (prev === target ? null : prev));
      }, 2000);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Nexus DAG Studio, Registry & Sovereign Export"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-6xl max-h-[92vh] flex flex-col rounded-xl bg-slate-900/95 border border-cyan-500/35 shadow-2xl overflow-hidden nexus-glow-border">
        {/* =================================================================
            MODAL HEADER & TAB NAVIGATION
        ================================================================= */}
        <header className="flex flex-col gap-3 border-b border-slate-800/90 bg-slate-950/80 px-4 sm:px-5 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500/20 to-indigo-500/25 border border-cyan-400/40 text-cyan-300">
                <Workflow className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold tracking-wide text-slate-100 truncate">
                  Nexus Sovereign Control Studio
                </h2>
                <p className="text-[11px] text-slate-400 truncate">
                  Compose acyclic multi-agent DAGs, hot-register ecosystem
                  modules, and export sovereign manifests
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="rounded-lg p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 border border-transparent hover:border-slate-700 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="flex flex-wrap gap-1.5" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'builder'}
              onClick={() => setActiveTab('builder')}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all border ${
                activeTab === 'builder'
                  ? 'bg-cyan-500/15 text-cyan-200 border-cyan-400/50 shadow-nexus-cyan'
                  : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              DAG Builder &amp; Inspector
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'registry'}
              onClick={() => setActiveTab('registry')}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all border ${
                activeTab === 'registry'
                  ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/50 shadow-nexus-indigo'
                  : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              Register Custom Module
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'export'}
              onClick={() => setActiveTab('export')}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all border ${
                activeTab === 'export'
                  ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/45 shadow-nexus-emerald'
                  : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
              }`}
            >
              <FileJson className="h-3.5 w-3.5" />
              Export Sovereign Config
            </button>
          </nav>
        </header>

        {/* =================================================================
            MODAL BODY
        ================================================================= */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-950/60">
          {/* ---------------------------------------------------------------
              TAB 1: DAG BUILDER & INSPECTOR
          --------------------------------------------------------------- */}
          {activeTab === 'builder' && (
            <div className="flex flex-col gap-4">
              {/* Preset Loader & Pipeline Config */}
              <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3.5 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Template:
                    </span>
                    <select
                      aria-label="Load preset DAG pipeline"
                      value={selectedPresetId}
                      onChange={(e) => loadPresetPipeline(e.target.value)}
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                    >
                      <option value="" disabled>
                        Select preset pipeline...
                      </option>
                      {pipelines.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.nodes.length} nodes)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={resetToBlankPipeline}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium bg-slate-950 border border-slate-700 text-slate-300 hover:text-cyan-200 hover:border-cyan-400/50 transition-colors"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
                      New Starter DAG
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
                    <span>{draftNodes.length} nodes</span>
                    <span>·</span>
                    <span>{draftEdges.length} edges</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                  <label className="md:col-span-4 flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Pipeline Name
                    </span>
                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      placeholder="e.g. Zero-Downtime Release DAG"
                      className="rounded-lg bg-slate-950 border border-slate-700/90 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                    />
                  </label>
                  <label className="md:col-span-4 flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Description
                    </span>
                    <input
                      type="text"
                      value={draftDescription}
                      onChange={(e) => setDraftDescription(e.target.value)}
                      placeholder="Pipeline objective..."
                      className="rounded-lg bg-slate-950 border border-slate-700/90 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                    />
                  </label>
                  <label className="md:col-span-2 flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Default Policy
                    </span>
                    <select
                      value={draftPolicy}
                      onChange={(e) =>
                        setDraftPolicy(e.target.value as FinOpsPolicy)
                      }
                      className="rounded-lg bg-slate-950 border border-slate-700/90 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                    >
                      {POLICIES.map((pol) => (
                        <option key={pol} value={pol}>
                          {pol}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="md:col-span-2 flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Max Concurrency
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={draftMaxConcurrency}
                      onChange={(e) =>
                        setDraftMaxConcurrency(
                          Math.max(1, Number.parseInt(e.target.value || '1', 10))
                        )
                      }
                      className="rounded-lg bg-slate-950 border border-slate-700/90 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                    />
                  </label>
                </div>
              </div>

              {/* Live Cycle Detection Banner OR Parallel Waves Preview */}
              {cycleResult.hasCycle ? (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-950/50 border border-rose-500/60 nexus-glow-rose p-3.5 flex flex-col gap-2"
                >
                  <div className="flex items-center gap-2 text-rose-300 font-semibold text-xs uppercase tracking-wider">
                    <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                    Cycle Detected — Execution Blocked by Kahn Topological
                    Guard
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
                    <span className="text-rose-200/80 mr-1">Cycle Path:</span>
                    {cycleResult.cyclePath.length > 0 ? (
                      cycleResult.cyclePath.map((nodeId, idx) => (
                        <React.Fragment key={`${nodeId}-${idx}`}>
                          <span className="rounded bg-rose-500/20 border border-rose-400/50 px-2 py-0.5 text-rose-200 font-semibold">
                            {nodeLabelMap.get(nodeId) ?? nodeId}{' '}
                            <span className="text-rose-300/75 text-[10px]">
                              ({nodeId})
                            </span>
                          </span>
                          {idx < cycleResult.cyclePath.length - 1 && (
                            <ArrowRight className="h-3.5 w-3.5 text-rose-400" />
                          )}
                        </React.Fragment>
                      ))
                    ) : (
                      <span className="text-rose-200">
                        Cyclic dependency detected in graph edges.
                      </span>
                    )}
                  </div>
                  {cycleResult.unreachableNodes &&
                    cycleResult.unreachableNodes.length > 0 && (
                      <div className="text-[11px] font-mono text-rose-300/85">
                        Blocked / unreachable nodes:{' '}
                        {cycleResult.unreachableNodes.join(', ')}
                      </div>
                    )}
                </div>
              ) : draftNodes.length === 0 ? (
                <div className="rounded-xl bg-amber-950/35 border border-amber-500/45 p-3 text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                  Add at least one DAG node to preview parallel execution waves
                  and run the pipeline.
                </div>
              ) : (
                <div className="rounded-xl bg-slate-900/80 border border-emerald-500/35 p-3.5 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      <span>
                        Acyclic DAG Verified · {previewWaves.length} Parallel
                        Execution{' '}
                        {previewWaves.length === 1 ? 'Wave' : 'Waves'}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      Est. Critical Path:{' '}
                      <span className="text-cyan-300 font-semibold">
                        {previewWaves.reduce(
                          (acc, w) => acc + w.estimatedDurationMs,
                          0
                        )}{' '}
                        ms
                      </span>
                    </span>
                  </div>

                  <div className="flex items-stretch gap-2 overflow-x-auto pb-1 nexus-scrollbar-thin">
                    {previewWaves.map((wave, idx) => (
                      <React.Fragment key={wave.waveIndex}>
                        <div className="min-w-[175px] rounded-lg bg-slate-950/90 border border-slate-800 p-2 flex flex-col gap-1.5 shrink-0">
                          <div className="flex items-center justify-between text-[10px] font-mono uppercase">
                            <span className="text-cyan-300 font-bold">
                              Wave {wave.waveIndex}
                            </span>
                            <span className="text-slate-400">
                              {wave.nodeIds.length > 1
                                ? `Parallel ×${wave.nodeIds.length}`
                                : 'Sequential'}{' '}
                              · ~{wave.estimatedDurationMs}ms
                            </span>
                          </div>
                          <div className="flex flex-col gap-1">
                            {wave.nodeIds.map((nid) => {
                              const nodeObj = draftNodes.find(
                                (n) => n.id === nid
                              );
                              return (
                                <button
                                  key={nid}
                                  type="button"
                                  onClick={() => setSelectedNodeId(nid)}
                                  className={`text-left rounded px-2 py-1 border text-[11px] transition-colors ${
                                    selectedNodeId === nid
                                      ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200'
                                      : 'bg-slate-900/90 border-slate-800 text-slate-200 hover:border-slate-700'
                                  }`}
                                >
                                  <div className="font-medium truncate">
                                    {nodeObj?.label ?? nid}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-400 truncate">
                                    {nodeObj?.role ?? 'node'}
                                    {nodeObj?.moduleId
                                      ? ` · ${nodeObj.moduleId}`
                                      : ''}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {idx < previewWaves.length - 1 && (
                          <div className="flex items-center justify-center shrink-0 text-cyan-500/60">
                            <ArrowRight className="h-4 w-4" />
                          </div>
                        )}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              )}

              {/* 2-Column Main Editor: Nodes + Edges (Left) | Node Inspector (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left Column: Nodes & Directed Edges */}
                <div className="lg:col-span-6 flex flex-col gap-4">
                  {/* Nodes List */}
                  <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3.5 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-cyan-400" />
                        DAG Nodes ({draftNodes.length})
                      </h3>
                      <button
                        type="button"
                        onClick={handleAddNode}
                        className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold bg-cyan-500/15 text-cyan-200 border border-cyan-400/40 hover:bg-cyan-500/25 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Node
                      </button>
                    </div>

                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1 nexus-scrollbar-thin">
                      {draftNodes.map((node) => {
                        const isSelected = node.id === selectedNodeId;
                        const inCycle = cycleResult.cyclePath.includes(node.id);
                        return (
                          <div
                            key={node.id}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-all ${
                              inCycle
                                ? 'bg-rose-950/35 border-rose-500/60'
                                : isSelected
                                  ? 'bg-cyan-500/10 border-cyan-400/50'
                                  : 'bg-slate-950/80 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedNodeId(node.id)}
                              className="flex-1 min-w-0 text-left"
                            >
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-slate-100 truncate">
                                  {node.label}
                                </span>
                                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono uppercase text-cyan-300">
                                  {node.role}
                                </span>
                                {node.simulateFailure && (
                                  <span className="rounded bg-rose-500/20 border border-rose-500/40 px-1.5 py-0.5 text-[10px] font-mono text-rose-300">
                                    FAULT
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-mono text-slate-400 truncate">
                                id:{node.id}
                                {node.moduleId ? ` · mod:${node.moduleId}` : ''}
                                {node.policy ? ` · ${node.policy}` : ''}
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDeleteNode(node.id)}
                              aria-label={`Remove node ${node.label}`}
                              className="rounded p-1 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Directed Edges Manager */}
                  <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3.5 flex flex-col gap-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                      <Network className="h-3.5 w-3.5 text-indigo-400" />
                      Directed Edges ({draftEdges.length})
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center">
                      <select
                        aria-label="Edge source node"
                        value={newEdgeFrom}
                        onChange={(e) => setNewEdgeFrom(e.target.value)}
                        disabled={draftNodes.length === 0}
                        className="sm:col-span-4 rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                      >
                        {draftNodes.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.label} ({n.id})
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Edge target node"
                        value={newEdgeTo}
                        onChange={(e) => setNewEdgeTo(e.target.value)}
                        disabled={draftNodes.length === 0}
                        className="sm:col-span-4 rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                      >
                        {draftNodes.map((n) => (
                          <option key={n.id} value={n.id}>
                            → {n.label} ({n.id})
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Edge condition"
                        value={newEdgeCondition}
                        onChange={(e) =>
                          setNewEdgeCondition(e.target.value as EdgeCondition)
                        }
                        className="sm:col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-1.5 py-1.5 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-cyan-400"
                      >
                        <option value="on_success">on_success</option>
                        <option value="always">always</option>
                        <option value="on_failure">on_failure</option>
                      </select>

                      <button
                        type="button"
                        onClick={handleAddEdge}
                        disabled={!newEdgeFrom || !newEdgeTo}
                        className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-400/45 hover:bg-indigo-500/30 disabled:opacity-40 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Edge
                      </button>
                    </div>

                    <div className="space-y-1 max-h-44 overflow-y-auto pr-1 nexus-scrollbar-thin">
                      {draftEdges.length === 0 ? (
                        <div className="text-[11px] text-slate-500 font-mono py-2">
                          No directed edges yet — all nodes will run in parallel
                          Wave 0.
                        </div>
                      ) : (
                        draftEdges.map((edge, idx) => {
                          const isCyclicEdge = cycleEdgeSet.has(
                            `${edge.from}=>${edge.to}`
                          );
                          return (
                            <div
                              key={edge.id ?? `${edge.from}-${edge.to}-${idx}`}
                              className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px] font-mono ${
                                isCyclicEdge
                                  ? 'bg-rose-950/45 border-rose-500/60 text-rose-200'
                                  : 'bg-slate-950/80 border-slate-800 text-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 truncate">
                                <span className="text-cyan-300 truncate">
                                  {nodeLabelMap.get(edge.from) ?? edge.from}
                                </span>
                                <ArrowRight className="h-3 w-3 text-slate-500 shrink-0" />
                                <span className="text-indigo-300 truncate">
                                  {nodeLabelMap.get(edge.to) ?? edge.to}
                                </span>
                                <span className="rounded bg-slate-900 border border-slate-800 px-1.5 py-0.5 text-[9px] text-slate-400">
                                  {edge.condition ?? 'on_success'}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveEdge(idx)}
                                aria-label={`Remove edge ${edge.from} to ${edge.to}`}
                                className="rounded p-0.5 text-slate-500 hover:text-rose-400 transition-colors shrink-0"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>

                {/* Right Column: Selected Node Inspector */}
                <div className="lg:col-span-6 rounded-xl bg-slate-900/80 border border-slate-800 p-3.5 flex flex-col gap-3">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                      <Settings2 className="h-3.5 w-3.5 text-cyan-400" />
                      Node Inspector
                    </h3>
                    {selectedNode && (
                      <span className="text-[11px] font-mono text-cyan-300">
                        {selectedNode.id}
                      </span>
                    )}
                  </div>

                  {!selectedNode ? (
                    <div className="flex-1 flex items-center justify-center text-xs text-slate-500 py-12">
                      Select or add a node on the left to inspect and configure
                      it.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            Node Label
                          </span>
                          <input
                            type="text"
                            value={selectedNode.label}
                            onChange={(e) =>
                              handleUpdateSelectedNode({
                                label: e.target.value,
                              })
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                          />
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            Node ID (unique)
                          </span>
                          <input
                            type="text"
                            value={nodeIdDraft}
                            onChange={(e) => {
                              setNodeIdDraft(e.target.value);
                              if (nodeIdError) setNodeIdError(null);
                            }}
                            onBlur={commitNodeIdChange}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitNodeIdChange();
                              }
                            }}
                            className={`rounded-lg bg-slate-950 border px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none ${
                              nodeIdError
                                ? 'border-rose-500 focus:border-rose-400'
                                : 'border-slate-700 focus:border-cyan-400'
                            }`}
                          />
                          {nodeIdError && (
                            <span className="text-[10px] text-rose-400">
                              {nodeIdError}
                            </span>
                          )}
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            Agent Role
                          </span>
                          <select
                            value={selectedNode.role}
                            onChange={(e) =>
                              handleUpdateSelectedNode({
                                role: e.target.value as DagNodeRole,
                              })
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                          >
                            {NODE_ROLES.map((role) => (
                              <option key={role} value={role}>
                                {role}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            Ecosystem Module Target
                          </span>
                          <select
                            value={selectedNode.moduleId ?? ''}
                            onChange={(e) =>
                              handleUpdateSelectedNode({
                                moduleId: e.target.value || undefined,
                              })
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
                          >
                            <option value="">Gateway Direct (No Module)</option>
                            {ecosystemNodes.map((mod) => (
                              <option key={mod.id} value={mod.id}>
                                {mod.name} ({mod.kind})
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            Preferred Provider
                          </span>
                          <select
                            value={selectedNode.provider ?? ''}
                            onChange={(e) =>
                              handleUpdateSelectedNode({
                                provider: e.target.value
                                  ? (e.target.value as ProviderId)
                                  : undefined,
                              })
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                          >
                            <option value="">Auto (FinOps Gateway)</option>
                            {PROVIDERS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            Node FinOps Policy Override
                          </span>
                          <select
                            value={selectedNode.policy ?? ''}
                            onChange={(e) =>
                              handleUpdateSelectedNode({
                                policy: e.target.value
                                  ? (e.target.value as FinOpsPolicy)
                                  : undefined,
                              })
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                          >
                            <option value="">
                              Inherit ({draftPolicy})
                            </option>
                            {POLICIES.map((pol) => (
                              <option key={pol} value={pol}>
                                {pol}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          Prompt Template
                        </span>
                        <textarea
                          rows={4}
                          value={selectedNode.promptTemplate}
                          onChange={(e) =>
                            handleUpdateSelectedNode({
                              promptTemplate: e.target.value,
                            })
                          }
                          placeholder="Instruction template for this DAG node..."
                          className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400 resize-y"
                        />
                      </label>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            Est. Latency (ms)
                          </span>
                          <input
                            type="number"
                            min={5}
                            max={10000}
                            value={selectedNode.simulatedLatencyMs ?? 120}
                            onChange={(e) =>
                              handleUpdateSelectedNode({
                                simulatedLatencyMs: Math.max(
                                  5,
                                  Number.parseInt(e.target.value || '120', 10)
                                ),
                              })
                            }
                            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                          />
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase tracking-wider text-slate-400">
                            Retry Max Attempts
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={5}
                            value={selectedNode.retryPolicy?.maxAttempts ?? 2}
                            onChange={(e) => {
                              const attempts = Math.max(
                                1,
                                Math.min(
                                  5,
                                  Number.parseInt(e.target.value || '2', 10)
                                )
                              );
                              handleUpdateSelectedNode({
                                retryPolicy: {
                                  maxAttempts: attempts,
                                  initialDelayMs:
                                    selectedNode.retryPolicy?.initialDelayMs ??
                                    120,
                                  backoffMultiplier:
                                    selectedNode.retryPolicy
                                      ?.backoffMultiplier ?? 2,
                                  maxDelayMs:
                                    selectedNode.retryPolicy?.maxDelayMs ??
                                    1500,
                                },
                              });
                            }}
                            className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                          />
                        </label>

                        <label className="flex items-center gap-2 pt-4 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedNode.simulateFailure)}
                            onChange={(e) =>
                              handleUpdateSelectedNode({
                                simulateFailure: e.target.checked,
                              })
                            }
                            className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-rose-500 focus:ring-rose-500"
                          />
                          <span className="text-xs text-slate-300">
                            Inject Fault
                          </span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ---------------------------------------------------------------
              TAB 2: REGISTER CUSTOM MODULE
          --------------------------------------------------------------- */}
          {activeTab === 'registry' && (
            <form
              onSubmit={handleRegisterSubmit}
              className="grid grid-cols-1 lg:grid-cols-12 gap-4"
            >
              <div className="lg:col-span-7 rounded-xl bg-slate-900/80 border border-slate-800 p-4 flex flex-col gap-3.5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-4 w-4 text-indigo-400" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
                      Custom Sovereign Module Specification
                    </h3>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    Hot-registers into Mesh
                  </span>
                </div>

                {registryError && (
                  <div className="rounded-lg bg-rose-950/50 border border-rose-500/60 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                    {registryError}
                  </div>
                )}

                {registeredBanner && (
                  <div className="rounded-lg bg-emerald-950/50 border border-emerald-500/50 px-3 py-2 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      {registeredBanner}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('builder')}
                      className="rounded px-2 py-0.5 text-[11px] font-semibold bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30"
                    >
                      Use in DAG Builder →
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <label className="sm:col-span-5 flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Module Name *
                    </span>
                    <input
                      type="text"
                      value={modName}
                      onChange={(e) => setModName(e.target.value)}
                      placeholder="e.g. Sentinel Vector Guard"
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-400"
                    />
                  </label>

                  <label className="sm:col-span-4 flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Module Kind *
                    </span>
                    <select
                      value={modKind}
                      onChange={(e) =>
                        handleKindChange(e.target.value as EcosystemNodeKind)
                      }
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-400"
                    >
                      {MODULE_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {kind}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="sm:col-span-3 flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Version
                    </span>
                    <input
                      type="text"
                      value={modVersion}
                      onChange={(e) => setModVersion(e.target.value)}
                      placeholder="1.0.0"
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-400"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">
                    Description *
                  </span>
                  <textarea
                    rows={2}
                    value={modDescription}
                    onChange={(e) => setModDescription(e.target.value)}
                    placeholder="Describe runtime capabilities, protocol behavior, and telemetry role..."
                    className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-400"
                  />
                </label>

                {/* Connection / Transport Mode */}
                <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-3 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <Terminal className="h-3.5 w-3.5 text-cyan-400" />
                      Transport &amp; Endpoint Binding
                    </span>
                    <div className="inline-flex rounded-lg bg-slate-900 border border-slate-800 p-0.5 text-[11px]">
                      {(
                        [
                          { id: 'mcp', label: 'MCP Command' },
                          { id: 'endpoint', label: 'HTTP / Port' },
                          { id: 'both', label: 'Both' },
                        ] as const
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setConnectionMode(mode.id)}
                          className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                            connectionMode === mode.id
                              ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/40'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(connectionMode === 'endpoint' ||
                    connectionMode === 'both') && (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <label className="sm:col-span-8 flex flex-col gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          Endpoint URL
                        </span>
                        <input
                          type="text"
                          value={modEndpoint}
                          onChange={(e) => setModEndpoint(e.target.value)}
                          placeholder="http://127.0.0.1:4300"
                          className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                        />
                      </label>
                      <label className="sm:col-span-4 flex flex-col gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          Port
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={65535}
                          value={modPort}
                          onChange={(e) => setModPort(e.target.value)}
                          placeholder="4300"
                          className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                        />
                      </label>
                    </div>
                  )}

                  {(connectionMode === 'mcp' || connectionMode === 'both') && (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <label className="sm:col-span-3 flex flex-col gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          Transport
                        </span>
                        <select
                          value={mcpTransport}
                          onChange={(e) =>
                            setMcpTransport(e.target.value as McpTransport)
                          }
                          className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                        >
                          {MCP_TRANSPORTS.map((tr) => (
                            <option key={tr} value={tr}>
                              {tr}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="sm:col-span-3 flex flex-col gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          Command *
                        </span>
                        <input
                          type="text"
                          value={mcpCommand}
                          onChange={(e) => setMcpCommand(e.target.value)}
                          placeholder="npx / node / python"
                          className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                        />
                      </label>
                      <label className="sm:col-span-6 flex flex-col gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          Args (space or comma separated)
                        </span>
                        <input
                          type="text"
                          value={mcpArgsText}
                          onChange={(e) => setMcpArgsText(e.target.value)}
                          placeholder="-y @org/mcp-server --stdio"
                          className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                        />
                      </label>
                      <label className="sm:col-span-12 flex flex-col gap-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          Working Directory (optional cwd)
                        </span>
                        <input
                          type="text"
                          value={mcpCwd}
                          onChange={(e) => setMcpCwd(e.target.value)}
                          placeholder="e.g. C:\workspace\custom-mcp"
                          className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-400"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Capabilities & Stack */}
                <div className="flex flex-col gap-2">
                  <span className="text-[10px] uppercase tracking-wider text-slate-400">
                    Capabilities *
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={capabilityDraft}
                      onChange={(e) => setCapabilityDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCapability();
                        }
                      }}
                      placeholder="Add capability tag (Enter or comma-separated)..."
                      className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-400"
                    />
                    <button
                      type="button"
                      onClick={handleAddCapability}
                      className="rounded-lg px-3 py-1.5 text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-200 hover:border-cyan-400/50"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {modCapabilities.map((cap) => (
                      <span
                        key={cap}
                        className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-400/35 px-2.5 py-0.5 text-[11px] font-mono text-cyan-200"
                      >
                        {cap}
                        <button
                          type="button"
                          aria-label={`Remove capability ${cap}`}
                          onClick={() =>
                            setModCapabilities((prev) =>
                              prev.filter((c) => c !== cap)
                            )
                          }
                          className="text-cyan-300/70 hover:text-rose-300"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Stack Tags (comma-separated)
                    </span>
                    <input
                      type="text"
                      value={modStackText}
                      onChange={(e) => setModStackText(e.target.value)}
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-400"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Repository URL (optional)
                    </span>
                    <input
                      type="url"
                      value={modRepoUrl}
                      onChange={(e) => setModRepoUrl(e.target.value)}
                      placeholder="https://github.com/..."
                      className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-400"
                    />
                  </label>
                </div>

                <div className="pt-1 flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold bg-gradient-to-r from-indigo-500 to-cyan-500 text-slate-950 hover:from-indigo-400 hover:to-cyan-400 shadow-nexus-cyan transition-all"
                  >
                    <Plus className="h-4 w-4" />
                    Register Module to Ecosystem Mesh
                  </button>
                </div>
              </div>

              {/* Right Column: Dependencies Selector & Live Mesh Roster */}
              <div className="lg:col-span-5 rounded-xl bg-slate-900/80 border border-slate-800 p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
                    <Network className="h-4 w-4 text-cyan-400" />
                    Ecosystem Dependencies ({modDependencies.length})
                  </h3>
                  <span className="text-[10px] font-mono text-slate-400">
                    {ecosystemNodes.length} active nodes
                  </span>
                </div>

                <p className="text-[11px] text-slate-400">
                  Select existing sovereign modules this component depends on.
                  Links render immediately on the 60fps Ecosystem Mesh.
                </p>

                <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1 nexus-scrollbar-thin">
                  {ecosystemNodes.map((node) => {
                    const checked = modDependencies.includes(node.id);
                    return (
                      <label
                        key={node.id}
                        className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition-colors ${
                          checked
                            ? 'bg-indigo-500/15 border-indigo-400/50'
                            : 'bg-slate-950/75 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleDependency(node.id)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-950 text-cyan-400 focus:ring-cyan-400"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-100 truncate">
                              {node.name}
                            </span>
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-mono text-cyan-300 shrink-0">
                              {node.kind}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {node.id} · v{node.version} · {node.status}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </form>
          )}

          {/* ---------------------------------------------------------------
              TAB 3: EXPORT SOVEREIGN CONFIG
          --------------------------------------------------------------- */}
          {activeTab === 'export' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* .nexus.json Card */}
              <div className="rounded-xl bg-slate-900/85 border border-slate-800 p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                      <FileJson className="h-4 w-4" />
                      .nexus.json (Sovereign Manifest)
                    </h3>
                    <p className="text-[11px] font-mono text-slate-400">
                      v{nexusManifest.schemaVersion} ·{' '}
                      {nexusManifest.modules.length} modules ·{' '}
                      {nexusManifest.pipelines.length} pipelines
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyJson('nexus', nexusJson)}
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium bg-slate-950 border border-slate-700 text-slate-200 hover:border-cyan-400/50 transition-colors"
                    >
                      {copiedTarget === 'nexus' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-cyan-400" />
                          Copy
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerJsonDownload('.nexus.json', nexusJson)
                      }
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold bg-cyan-500/15 border border-cyan-400/45 text-cyan-200 hover:bg-cyan-500/25 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  </div>
                </div>

                <pre className="rounded-lg bg-slate-950 border border-slate-800/90 p-3 text-[11px] font-mono text-slate-200 overflow-auto max-h-[420px] nexus-scrollbar-thin leading-relaxed">
                  {nexusJson}
                </pre>
              </div>

              {/* vscode-mcp-bundle.json Card */}
              <div className="rounded-xl bg-slate-900/85 border border-slate-800 p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                      <Terminal className="h-4 w-4" />
                      vscode-mcp-bundle.json (IDE Bundle)
                    </h3>
                    <p className="text-[11px] font-mono text-slate-400">
                      {Object.keys(vscodeMcpBundle.servers).length} MCP servers ·{' '}
                      {vscodeMcpBundle.inputs?.length ?? 0} prompt inputs
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyJson('vscode', vscodeJson)}
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium bg-slate-950 border border-slate-700 text-slate-200 hover:border-emerald-400/50 transition-colors"
                    >
                      {copiedTarget === 'vscode' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-emerald-400" />
                          Copy
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerJsonDownload(
                          'vscode-mcp-bundle.json',
                          vscodeJson
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold bg-emerald-500/15 border border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/25 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  </div>
                </div>

                <pre className="rounded-lg bg-slate-950 border border-slate-800/90 p-3 text-[11px] font-mono text-slate-200 overflow-auto max-h-[420px] nexus-scrollbar-thin leading-relaxed">
                  {vscodeJson}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* =================================================================
            MODAL FOOTER
        ================================================================= */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/90 bg-slate-950/90 px-4 sm:px-5 py-3">
          <div className="text-[11px] font-mono text-slate-400">
            {activeTab === 'builder' ? (
              cycleResult.hasCycle ? (
                <span className="text-rose-300">
                  Resolve cycle before executing pipeline
                </span>
              ) : (
                <span className="text-emerald-300">
                  Ready · {draftNodes.length} nodes · {draftEdges.length} edges
                  · {previewWaves.length} parallel waves
                </span>
              )
            ) : activeTab === 'registry' ? (
              <span>
                Registered modules synchronize immediately with Ecosystem Mesh
                &amp; `.nexus.json`
              </span>
            ) : (
              <span>
                Portable sovereign configuration ready for VS Code &amp; CLI
                orchestrators
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3.5 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 text-slate-300 hover:text-slate-100 hover:border-slate-600 transition-colors"
            >
              Close
            </button>

            {activeTab === 'builder' && (
              <button
                type="button"
                disabled={!canSaveAndExecute}
                onClick={handleSaveAndRun}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950 hover:from-cyan-300 hover:to-indigo-400 disabled:opacity-40 disabled:cursor-not-allowed shadow-nexus-cyan transition-all"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Save &amp; Execute Pipeline
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}

export default DagBuilderModal;
