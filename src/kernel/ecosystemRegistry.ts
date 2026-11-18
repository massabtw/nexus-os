/**
 * Nexus OS Sovereign AI Control Plane — Ecosystem Registry & Preset DAG Pipelines
 *
 * Pure TypeScript kernel module integrating all 8 sovereign engineering modules,
 * 4 ready-to-run multi-agent DAG pipelines, live node traffic telemetry, and
 * unified NexusManifest / VS Code `.vscode/mcp.json` bundle exporters.
 */

import type {
  CustomModuleInput,
  DagPipelineDefinition,
  EcosystemNode,
  EcosystemNodeStatus,
  FinOpsPolicy,
  ModelProfile,
  ModelTier,
  NexusManifest,
  NexusManifestModule,
  ProviderId,
  VscodeMcpBundle,
  VscodeMcpServerEntry,
} from './types';

// ============================================================================
// Constants & Helpers
// ============================================================================

const INITIAL_BOOT_TIMESTAMP = 1763448000000;

const MODULE_ALIAS_MAP: Record<string, string> = {
  specter: 'specter-analyzer',
  'specter-analyzer': 'specter-analyzer',
  tessera: 'tessera-urban',
  'tessera-urban': 'tessera-urban',
};

const DEFAULT_PROVIDER_SUMMARIES: ReadonlyArray<{
  id: string;
  provider: ProviderId;
  displayName: string;
  tier: ModelTier;
  enabled: boolean;
}> = [
  {
    id: 'claude-sonnet-4',
    provider: 'anthropic',
    displayName: 'Claude Sonnet 4',
    tier: 'FRONTIER',
    enabled: true,
  },
  {
    id: 'gpt-4o',
    provider: 'openai',
    displayName: 'GPT-4o',
    tier: 'FRONTIER',
    enabled: true,
  },
  {
    id: 'gemini-2.5-flash',
    provider: 'google',
    displayName: 'Gemini 2.5 Flash',
    tier: 'STANDARD',
    enabled: true,
  },
  {
    id: 'deepseek-chat',
    provider: 'deepseek',
    displayName: 'DeepSeek V3',
    tier: 'ECONOMY',
    enabled: true,
  },
  {
    id: 'llama-3.3-70b-versatile',
    provider: 'groq',
    displayName: 'Groq Llama 3.3 70B',
    tier: 'ECONOMY',
    enabled: true,
  },
  {
    id: 'qwen2.5-coder:32b',
    provider: 'ollama',
    displayName: 'Ollama Qwen 2.5 Coder 32B',
    tier: 'LOCAL',
    enabled: true,
  },
];

function slugify(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'custom-module';
}

function roundMetric(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function cloneNode(node: EcosystemNode): EcosystemNode {
  return {
    ...node,
    capabilities: [...node.capabilities],
    highlights: [...node.highlights],
    stack: [...node.stack],
    dependencies: [...node.dependencies],
    mcpSpec: node.mcpSpec
      ? {
          ...node.mcpSpec,
          args: [...node.mcpSpec.args],
          env: node.mcpSpec.env ? { ...node.mcpSpec.env } : undefined,
        }
      : undefined,
    metadata: node.metadata ? { ...node.metadata } : undefined,
  };
}

function clonePipeline(pipeline: DagPipelineDefinition): DagPipelineDefinition {
  return {
    ...pipeline,
    nodes: pipeline.nodes.map((node) => ({
      ...node,
      retryPolicy: node.retryPolicy
        ? {
            ...node.retryPolicy,
            retryableErrors: node.retryPolicy.retryableErrors
              ? [...node.retryPolicy.retryableErrors]
              : undefined,
          }
        : undefined,
      metadata: node.metadata ? { ...node.metadata } : undefined,
    })),
    edges: pipeline.edges.map((edge) => ({
      ...edge,
      dataMapping: edge.dataMapping ? { ...edge.dataMapping } : undefined,
    })),
  };
}

// ============================================================================
// 1. Built-in Ecosystem Modules (All 8 Verified Engineering Modules)
// ============================================================================

export const BUILTIN_ECOSYSTEM_MODULES: EcosystemNode[] = [
  {
    id: 'token-diet-mcp',
    name: 'Token Diet MCP',
    slug: 'token-diet-mcp',
    kind: 'MCP',
    category: 'Token Compression & AST Pruning',
    version: '1.0.0',
    description:
      '6-tool Stdio MCP server cutting LLM input tokens 60-90% via AST structural pruning, SHA-256 session diff caching, terminal filtering, and optional semantic compression across TS/JS/TSX/JSX, C# .NET, and Python.',
    capabilities: [
      'diet_project_memory',
      'diet_read_skeleton',
      'diet_read_symbol',
      'diet_smart_exec',
      'diet_compress_file',
      'diet_token_report',
    ],
    highlights: [
      'AST structural pruner (astPruner.ts) cutting input tokens 60-90% across TS/JS/TSX/JSX, C# .NET & Python',
      'SHA-256 session diff cache (~/.token-diet/session-cache.json) + .agent-memory.json (<150 tokens)',
      'Terminal output filter (120s / 10MB guard) & optional semantic compressor (Groq llama-3.1-8b-instant)',
    ],
    stack: [
      'TypeScript (ESM)',
      'Node.js 18+',
      '@modelcontextprotocol/sdk ^1.32.2',
      'commander ^15.1.0',
      'glob ^14.0.6',
      'zod ^4.6.7',
    ],
    status: 'ONLINE',
    repoUrl: 'https://github.com/massabtw/token-diet-mcp',
    localPath: 'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\token-diet-mcp',
    mcpSpec: {
      command: 'node',
      args: [
        'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\token-diet-mcp\\dist\\index.js',
      ],
      cwd: 'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\token-diet-mcp',
      transport: 'stdio',
    },
    latencyMs: 3.4,
    throughputRps: 64,
    errorRate: 0,
    uptimeSec: 3600,
    lastHeartbeatAt: INITIAL_BOOT_TIMESTAMP,
    isBuiltin: true,
    dependencies: [],
    metadata: {
      cli: 'token-diet',
      toolCount: 6,
      avgTokenSavingsPct: 78,
    },
  },
  {
    id: 'dev-cortex-mcp',
    name: 'Dev Cortex MCP',
    slug: 'dev-cortex-mcp',
    kind: 'MCP',
    category: 'Polyglot Engineering & PR Gatekeeper',
    version: '1.0.0',
    description:
      '5 deterministic engineering engines exposed as cortex_* Stdio MCP tools and Web Studio REST API for .NET 8 (C#/Dapper/SQL Server/PostgreSQL) and TypeScript/Next.js/Zod.',
    capabilities: [
      'cortex_pr_gatekeeper',
      'cortex_polyglot_forge',
      'cortex_sql_surgeon',
      'cortex_contract_guard',
      'cortex_error_autopsy',
    ],
    highlights: [
      'PR Gatekeeper auditing diffs across 8 corporate risks (0-100 score) + C#<->TS contract drift detection',
      'Polyglot Forge (C# Records, Dapper Repo, ERP Sanitizer, TS+Zod, DDL) & Non-SARGable SQL Surgeon',
      'StackTrace Error Autopsy with xUnit/Vitest test synthesis & Web Studio REST API on port 4321',
    ],
    stack: [
      'TypeScript (ESM)',
      'Node.js >=20',
      '@modelcontextprotocol/sdk ^1.32.2',
      'commander ^15.1.0',
      'glob ^14.0.6',
      'zod ^4.6.7',
    ],
    status: 'ONLINE',
    repoUrl: 'https://github.com/massabtw/dev-cortex-mcp',
    localPath: 'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\dev-cortex-mcp',
    port: 4321,
    endpoint: 'http://127.0.0.1:4321',
    mcpSpec: {
      command: 'node',
      args: [
        'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\dev-cortex-mcp\\dist\\index.js',
      ],
      cwd: 'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\dev-cortex-mcp',
      transport: 'stdio',
    },
    latencyMs: 6.8,
    throughputRps: 42,
    errorRate: 0,
    uptimeSec: 3600,
    lastHeartbeatAt: INITIAL_BOOT_TIMESTAMP,
    isBuiltin: true,
    dependencies: ['token-diet-mcp'],
    metadata: {
      cli: 'dev-cortex',
      studioPort: 4321,
      toolCount: 5,
    },
  },
  {
    id: 'aether-db',
    name: 'AetherDB Engine',
    slug: 'aether-db',
    kind: 'DATABASE',
    category: 'Storage, Vector & MVCC SQL Engine',
    version: '1.0.0',
    description:
      '4KB binary SlottedPage engine with LRU-K (K=2) BufferPoolManager, B+Tree, 32-D HNSW vector index, MVCC Snapshot Isolation, 3-phase ARIES WAL recovery, and Cost-Based Volcano SQL Compiler.',
    capabilities: [
      'slotted-page-4kb',
      'lru-k-buffer-pool',
      'bplus-tree-index',
      'hnsw-vector-search',
      'mvcc-snapshot-isolation',
      'aries-wal-recovery',
      'cbo-volcano-sql',
    ],
    highlights: [
      '4KB binary SlottedPage (Uint8Array + LE DataView, IEEE 802.3 CRC32, slotIndex-preserving VACUUM) + LRU-K (K=2) BufferPool',
      'Balanced B+Tree (order 4..8) & multi-layer 32-D HNSW vector index (cosine/L2/dot)',
      'MVCC Snapshot Isolation (xmin/xmax) + 3-phase ARIES WAL (Analysis->Redo->Undo, CLR) + Volcano EXPLAIN ANALYZE',
    ],
    stack: [
      'TypeScript 5.6.3',
      'Next.js 14.2.18',
      'React 18.3.1',
      'Tailwind 3.4.15',
      'HTML5 2D Canvas',
    ],
    status: 'ONLINE',
    repoUrl: 'https://github.com/massabtw/aether-db',
    localPath: 'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\aether-db',
    port: 3000,
    endpoint: 'http://127.0.0.1:3000',
    latencyMs: 2.1,
    throughputRps: 128,
    errorRate: 0,
    uptimeSec: 3600,
    lastHeartbeatAt: INITIAL_BOOT_TIMESTAMP,
    isBuiltin: true,
    dependencies: [],
    metadata: {
      pageSizeBytes: 4096,
      vectorDim: 32,
      proofs: 5,
    },
  },
  {
    id: 'chronos-multiverse',
    name: 'Chronos Multiverse',
    slug: 'chronos-multiverse',
    kind: 'VERIFIER',
    category: 'Deterministic Simulation & Formal Prover',
    version: '1.0.0',
    description:
      'Bit-exact Discrete-Event Simulator (DESKernel + xoshiro256**/SplitMix64 + HLC/VectorClocks + SHA-256 MerkleVerifier) with Copy-on-Write time-travel branching, Raft/2PC/Delta-CRDTs, TLA+ prover, and ddmin shrinker.',
    capabilities: [
      'des-kernel-replay',
      'cow-multiverse-fork',
      'raft-2pc-crdt-sim',
      'tla-invariant-prover',
      'wing-gong-linearizability',
      'ddmin-fault-shrinker',
      'monte-carlo-hunter',
    ],
    highlights: [
      'Bit-exact DESKernel (MinHeap, xoshiro256**, HybridLogicalClock, MerkleVerifier) with CoW timeTravelToTick/forkBranch & CRC32 .chronos.json',
      'Raft (Pre-Vote, Figure 8, Fencing Tokens, ReadIndex), Sharded 2PC Ledger (Wait-For DFS) & Delta-CRDTs (OR-Set + PN-Counter)',
      'TLA+ prover (6 invariants incl. Wing-Gong linearizability), Zeller ddmin 1-minimal shrinker & MonteCarloHunter',
    ],
    stack: [
      'TypeScript 5.6.3',
      'Next.js 14.2.18',
      'React 18.3.1',
      'Tailwind 3.4.15',
      'HTML5 2D Canvas',
    ],
    status: 'ONLINE',
    repoUrl: 'https://github.com/massabtw/chronos-multiverse',
    localPath: 'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\chronos-multiverse',
    port: 3000,
    endpoint: 'http://127.0.0.1:3000',
    latencyMs: 14.5,
    throughputRps: 24,
    errorRate: 0,
    uptimeSec: 3600,
    lastHeartbeatAt: INITIAL_BOOT_TIMESTAMP,
    isBuiltin: true,
    dependencies: [],
    metadata: {
      invariants: 6,
      proofs: 7,
    },
  },
  {
    id: 'synapse-twin',
    name: 'Synapse Twin',
    slug: 'synapse-twin',
    kind: 'DIGITAL_TWIN',
    category: 'Cross-Stack Schema Blast-Radius Twin',
    version: '1.0.0',
    description:
      'Multi-stack DDL/C#/TS lineage parser and directional BFS Blast-Radius simulator scoring schema-change deploy risk (0-100) and synthesizing 4-phase Zero-Downtime Expand & Contract playbooks.',
    capabilities: [
      'ddl-csharp-ts-parser',
      'bfs-blast-radius',
      'deploy-risk-scoring',
      'expand-contract-playbook',
    ],
    highlights: [
      'Multi-stack parser (lib/blastEngine.ts) linking PostgreSQL/SQL Server DDL, C#/.NET Dapper repos/DTOs & TS/React contracts',
      'Directional BFS Blast-Radius simulator (rename, change-type, remove, make-non-null) scoring 0-100 (BREAKING/HIGH_RISK/SAFE_ADAPT)',
      'Generates 4-phase Zero-Downtime Expand & Contract .md playbooks with OmniPay Core (14 nodes) & LogiFleet SaaS (12 nodes) presets',
    ],
    stack: [
      'TypeScript 5.6.3',
      'Next.js 14.2.18',
      'React 18.3.1',
      'Tailwind 3.4.15',
      'HTML5 2D Canvas',
    ],
    status: 'ONLINE',
    repoUrl: 'https://github.com/massabtw/synapse-twin',
    localPath: 'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\synapse-twin',
    port: 3000,
    endpoint: 'http://127.0.0.1:3000',
    latencyMs: 8.2,
    throughputRps: 36,
    errorRate: 0,
    uptimeSec: 3600,
    lastHeartbeatAt: INITIAL_BOOT_TIMESTAMP,
    isBuiltin: true,
    dependencies: ['aether-db'],
    metadata: {
      presets: 'OmniPay Core,LogiFleet SaaS',
    },
  },
  {
    id: 'specter-analyzer',
    name: 'Specter Analyzer',
    slug: 'specter',
    kind: 'OBSERVABILITY',
    category: 'Cross-Stack Verifier & HTTP Replay',
    version: '1.0.0',
    description:
      'Cross-stack static verifier (SqlParser + Roslyn + TsEngine, SPC001-SPC010), Hypergraph Blast-Radius engine (Tarjan SCC + PageRank), SQLite FTS5 Wiretap, and Welch t-test differential HTTP Replay.',
    capabilities: [
      'spc001-spc010-audit',
      'hypergraph-blast-radius',
      'tarjan-scc-pagerank',
      'sqlite-fts5-wiretap',
      'differential-http-replay',
      'welch-ttest-regression',
    ],
    highlights: [
      'Cross-stack static verifier (SqlParser, RoslynEngine, TsEngine) enforcing 10 rules (SPC001-SPC010) across SQL<->Dapper<->C#<->TS',
      'Hypergraph Blast-Radius engine with Tarjan SCC, PageRank (d=0.85, 40 iters) & BFS risk scoring (0-100)',
      'SQLite WAL + FTS5 Wiretap & Differential HTTP Replay with SHA-256 Merkle JSON diffing & Welch t-test (p<0.05) over SignalR /hubs/specter',
    ],
    stack: [
      'C# / .NET 8',
      'Roslyn 4.10.0',
      'Dapper 2.1.35',
      'SQLite 8.0.8',
      'SignalR',
      'Next.js 14.2.5',
      'TypeScript 5.5.4',
    ],
    status: 'ONLINE',
    repoUrl: 'https://github.com/massabtw/specter',
    port: 4400,
    endpoint: 'http://127.0.0.1:4400',
    latencyMs: 11.4,
    throughputRps: 32,
    errorRate: 0,
    uptimeSec: 3600,
    lastHeartbeatAt: INITIAL_BOOT_TIMESTAMP,
    isBuiltin: true,
    dependencies: [],
    metadata: {
      alias: 'specter',
      daemonPort: 4400,
      webPort: 3000,
      rules: 'SPC001-SPC010',
      signalrHub: '/hubs/specter',
    },
  },
  {
    id: 'engram-os',
    name: 'Engram OS',
    slug: 'engram-os',
    kind: 'DATABASE',
    category: 'Cognitive Memory & Hybrid Search',
    version: '1.0.0',
    description:
      '100% local FSRS-4.5 cognitive memory engine fusing field-weighted Okapi BM25, TF-IDF cosine similarity, and PageRank neural graph topology with Feynman Dojo active-recall scoring.',
    capabilities: [
      'fsrs-4.5-scheduler',
      'hybrid-bm25-tfidf-search',
      'pagerank-wiki-graph',
      'bidirectional-bfs-path',
      'feynman-dojo-scorer',
      'quick-ingest-nlp',
    ],
    highlights: [
      '100% local FSRS-4.5 spaced repetition scheduler (17 weights W[0..16], power-law R(t,S)) & ForgettingCurveCanvas',
      'Hybrid Search (hybridSearch.ts) fusing Okapi BM25 (k1=1.5, b=0.75), stemmed TF-IDF + 3-gram cosine & PageRank (d=0.85, 25 iters)',
      'Bidirectional BFS shortest path, offline NLP QuickIngestModal & Feynman Dojo active-recall scorer (0-100%)',
    ],
    stack: [
      'TypeScript 5.6.3',
      'Next.js 14.2.18',
      'React 18.3.1',
      'Tailwind 3.4.15',
      'HTML5 2D Canvas',
    ],
    status: 'ONLINE',
    repoUrl: 'https://github.com/massabtw/engram-os',
    localPath: 'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\engram-os',
    port: 3000,
    endpoint: 'http://127.0.0.1:3000',
    latencyMs: 4.3,
    throughputRps: 75,
    errorRate: 0,
    uptimeSec: 3600,
    lastHeartbeatAt: INITIAL_BOOT_TIMESTAMP,
    isBuiltin: true,
    dependencies: [],
    metadata: {
      proofs: 5,
      fsrsWeights: 17,
    },
  },
  {
    id: 'tessera-urban',
    name: 'Tessera Urban Twin',
    slug: 'tessera',
    kind: 'DIGITAL_TWIN',
    category: 'Distributed Urban & Transit Twin',
    version: '1.0.0',
    description:
      'Real-time urban queue & transit occupancy digital twin on Microsoft Orleans 8 with Planar Laplace Geo-Indistinguishability, NIST P-256 Schnorr NIZK proofs, Particle Filters, Kalman dwell inverter, and ST-GNN.',
    capabilities: [
      'orleans-8-grains',
      'geo-indistinguishability',
      'p256-schnorr-nizk',
      'fft-hmm-classifier',
      'bootstrap-particle-filter',
      'kalman-dwell-inverter',
      'chebyshev-st-gnn',
    ],
    highlights: [
      'Microsoft Orleans 8 grains (HexCellGrain, PoiQueueGrain, TransitVehicleGrain, CityGraphGrain) over H3-res-9 grids & SignalR /hubs/pulse',
      'Privacy/ZK shield: Planar Laplace Geo-Indistinguishability (eps=0.025 m^-1) & NIST P-256 Schnorr NIZK proofs with epoch nullifiers',
      'DSP & Stochastic Engine: Radix-2 FFT + HMM, 400-particle Filter, 1D Kalman inverter, Chebyshev K=2 ST-GNN (+5/+10/+15m)',
    ],
    stack: [
      'C# / .NET 8',
      'Microsoft.Orleans 8.2.0',
      'Dapper',
      'MessagePack 2.5.198',
      'SignalR',
      'Next.js 14.2.15',
      'MapLibre GL 4.7.1',
    ],
    status: 'ONLINE',
    repoUrl: 'https://github.com/massabtw/tessera',
    localPath: 'C:\\Users\\55419\\.gemini\\antigravity\\scratch\\tessera',
    port: 5080,
    endpoint: 'http://127.0.0.1:5080',
    latencyMs: 16.0,
    throughputRps: 90,
    errorRate: 0,
    uptimeSec: 3600,
    lastHeartbeatAt: INITIAL_BOOT_TIMESTAMP,
    isBuiltin: true,
    dependencies: [],
    metadata: {
      alias: 'tessera',
      apiPort: 5080,
      webPort: 3000,
      simulatorAgents: 600,
      signalrHub: '/hubs/pulse',
    },
  },
];

// ============================================================================
// 2. Preset Multi-Agent DAG Pipelines (4 Ready-to-Run 1-Click Workloads)
// ============================================================================

function buildFinOpsCacheStormPipeline(): DagPipelineDefinition {
  const sqlSeeds = [
    'Optimize SQL database query index latency and check execution plan performance for order ledger',
    'Tune SQL database query index latency and verify execution plan performance for order ledger',
    'Speedup SQL database statement index latency and audit execution plan performance for order ledger',
    'Please optimize SQL database query index latency and check execution plan performance for order ledger',
    'Optimize database SQL query index latency, verify execution plan performance for order ledger',
    'Tune database SQL statement index latency and check execution plan performance for order ledger',
    'Speedup SQL query database index latency and check execution plan performance for order ledger',
    'Audit execution plan performance and optimize SQL database query index latency for order ledger',
  ];

  const contractSeeds = [
    'Verify TypeScript DTO contract drift and check C# Dapper error handling for payment endpoint',
    'Check TypeScript DTO contract drift and audit C# Dapper exception handling for payment endpoint',
    'Audit TypeScript DTO contract drift and verify C# Dapper failure handling for payment endpoint',
    'Please verify TypeScript DTO contract drift and check C# Dapper error handling for payment endpoint',
    'Verify C# Dapper error handling and check TypeScript DTO contract drift for payment endpoint',
    'Check TypeScript DTO contract drift, verify C# Dapper exception handling for payment endpoint',
    'Audit C# Dapper failure handling and verify TypeScript DTO contract drift for payment endpoint',
    'Verify TypeScript DTO contract drift and audit C# Dapper error handling in payment endpoint',
  ];

  const cacheSeeds = [
    'Build distributed semantic cache layer and generate token compression pipeline for agent memory',
    'Create distributed semantic cache layer and build token compression pipeline for agent memory',
    'Generate distributed semantic memoize layer and create token compression pipeline for agent memory',
    'Please build distributed semantic cache layer and generate token compression pipeline for agent memory',
    'Build distributed semantic memoize layer and generate token compression pipeline for agent memory',
    'Create distributed semantic cache layer, generate token compression pipeline for agent memory',
    'Generate distributed semantic cache layer and build token compression pipeline for agent memory',
  ];

  const nodes: DagPipelineDefinition['nodes'] = [
    {
      id: 'diet-ast-compress',
      label: 'Token-Diet AST Skeleton Compression',
      role: 'tool',
      moduleId: 'token-diet-mcp',
      policy: 'COST_SAVER',
      promptTemplate:
        'Compress monorepo C# Dapper and TypeScript AST skeletons before multi-agent storm',
      simulatedLatencyMs: 8,
      metadata: {
        prunedTokens: 14400,
        astCompressionPct: 82,
        stormPhase: 'AST_PRUNE',
      },
    },
    {
      id: 'storm-seed-sql',
      label: 'Seed SQL Query Optimization',
      role: 'coder',
      moduleId: 'dev-cortex-mcp',
      policy: 'COST_SAVER',
      promptTemplate: sqlSeeds[0],
      simulatedLatencyMs: 12,
      metadata: { prunedTokens: 1200, stormPhase: 'CACHE_WARM' },
    },
    {
      id: 'storm-seed-contract',
      label: 'Seed Contract Drift Check',
      role: 'verifier',
      moduleId: 'specter-analyzer',
      policy: 'COST_SAVER',
      promptTemplate: contractSeeds[0],
      simulatedLatencyMs: 12,
      metadata: { prunedTokens: 1100, stormPhase: 'CACHE_WARM' },
    },
    {
      id: 'storm-seed-cache',
      label: 'Seed Cache Pipeline Synthesis',
      role: 'planner',
      moduleId: 'engram-os',
      policy: 'COST_SAVER',
      promptTemplate: cacheSeeds[0],
      simulatedLatencyMs: 12,
      metadata: { prunedTokens: 1050, stormPhase: 'CACHE_WARM' },
    },
  ];

  const edges: DagPipelineDefinition['edges'] = [
    {
      id: 'e-ast-sql',
      from: 'diet-ast-compress',
      to: 'storm-seed-sql',
      condition: 'on_success',
    },
    {
      id: 'e-ast-contract',
      from: 'diet-ast-compress',
      to: 'storm-seed-contract',
      condition: 'on_success',
    },
    {
      id: 'e-ast-cache',
      from: 'diet-ast-compress',
      to: 'storm-seed-cache',
      condition: 'on_success',
    },
  ];

  // Wave 2 (10 nodes: 4 SQL + 3 Contract + 3 Cache paraphrases)
  // Wave 3 (10 nodes: 3 SQL + 4 Contract + 3 Cache paraphrases)
  const wave2Nodes: Array<{
    id: string;
    label: string;
    moduleId: string;
    seedId: string;
    prompt: string;
  }> = [
    {
      id: 'storm-w2-sql-1',
      label: 'Wave2 SQL Tune #1',
      moduleId: 'dev-cortex-mcp',
      seedId: 'storm-seed-sql',
      prompt: sqlSeeds[1],
    },
    {
      id: 'storm-w2-sql-2',
      label: 'Wave2 SQL Speedup #2',
      moduleId: 'aether-db',
      seedId: 'storm-seed-sql',
      prompt: sqlSeeds[2],
    },
    {
      id: 'storm-w2-sql-3',
      label: 'Wave2 SQL Check #3',
      moduleId: 'dev-cortex-mcp',
      seedId: 'storm-seed-sql',
      prompt: sqlSeeds[3],
    },
    {
      id: 'storm-w2-sql-4',
      label: 'Wave2 SQL Plan #4',
      moduleId: 'aether-db',
      seedId: 'storm-seed-sql',
      prompt: sqlSeeds[4],
    },
    {
      id: 'storm-w2-contract-1',
      label: 'Wave2 Contract Audit #1',
      moduleId: 'specter-analyzer',
      seedId: 'storm-seed-contract',
      prompt: contractSeeds[1],
    },
    {
      id: 'storm-w2-contract-2',
      label: 'Wave2 Contract Verify #2',
      moduleId: 'synapse-twin',
      seedId: 'storm-seed-contract',
      prompt: contractSeeds[2],
    },
    {
      id: 'storm-w2-contract-3',
      label: 'Wave2 Contract Guard #3',
      moduleId: 'dev-cortex-mcp',
      seedId: 'storm-seed-contract',
      prompt: contractSeeds[3],
    },
    {
      id: 'storm-w2-cache-1',
      label: 'Wave2 Cache Create #1',
      moduleId: 'engram-os',
      seedId: 'storm-seed-cache',
      prompt: cacheSeeds[1],
    },
    {
      id: 'storm-w2-cache-2',
      label: 'Wave2 Cache Memoize #2',
      moduleId: 'token-diet-mcp',
      seedId: 'storm-seed-cache',
      prompt: cacheSeeds[2],
    },
    {
      id: 'storm-w2-cache-3',
      label: 'Wave2 Cache Build #3',
      moduleId: 'engram-os',
      seedId: 'storm-seed-cache',
      prompt: cacheSeeds[3],
    },
  ];

  const wave3Nodes: Array<{
    id: string;
    label: string;
    moduleId: string;
    upstreamId: string;
    prompt: string;
  }> = [
    {
      id: 'storm-w3-sql-5',
      label: 'Wave3 SQL Tune #5',
      moduleId: 'aether-db',
      upstreamId: 'storm-w2-sql-1',
      prompt: sqlSeeds[5],
    },
    {
      id: 'storm-w3-sql-6',
      label: 'Wave3 SQL Speedup #6',
      moduleId: 'dev-cortex-mcp',
      upstreamId: 'storm-w2-sql-2',
      prompt: sqlSeeds[6],
    },
    {
      id: 'storm-w3-sql-7',
      label: 'Wave3 SQL Audit #7',
      moduleId: 'aether-db',
      upstreamId: 'storm-w2-sql-3',
      prompt: sqlSeeds[7],
    },
    {
      id: 'storm-w3-contract-4',
      label: 'Wave3 Contract Check #4',
      moduleId: 'synapse-twin',
      upstreamId: 'storm-w2-contract-1',
      prompt: contractSeeds[4],
    },
    {
      id: 'storm-w3-contract-5',
      label: 'Wave3 Contract Verify #5',
      moduleId: 'specter-analyzer',
      upstreamId: 'storm-w2-contract-2',
      prompt: contractSeeds[5],
    },
    {
      id: 'storm-w3-contract-6',
      label: 'Wave3 Contract Audit #6',
      moduleId: 'dev-cortex-mcp',
      upstreamId: 'storm-w2-contract-3',
      prompt: contractSeeds[6],
    },
    {
      id: 'storm-w3-contract-7',
      label: 'Wave3 Contract Drift #7',
      moduleId: 'specter-analyzer',
      upstreamId: 'storm-w2-sql-4',
      prompt: contractSeeds[7],
    },
    {
      id: 'storm-w3-cache-4',
      label: 'Wave3 Cache Memoize #4',
      moduleId: 'token-diet-mcp',
      upstreamId: 'storm-w2-cache-1',
      prompt: cacheSeeds[4],
    },
    {
      id: 'storm-w3-cache-5',
      label: 'Wave3 Cache Generate #5',
      moduleId: 'engram-os',
      upstreamId: 'storm-w2-cache-2',
      prompt: cacheSeeds[5],
    },
    {
      id: 'storm-w3-cache-6',
      label: 'Wave3 Cache Synthesis #6',
      moduleId: 'token-diet-mcp',
      upstreamId: 'storm-w2-cache-3',
      prompt: cacheSeeds[6],
    },
  ];

  for (const w2 of wave2Nodes) {
    nodes.push({
      id: w2.id,
      label: w2.label,
      role: 'gateway',
      moduleId: w2.moduleId,
      policy: 'COST_SAVER',
      promptTemplate: w2.prompt,
      simulatedLatencyMs: 4,
      metadata: { prunedTokens: 1200, stormPhase: 'CACHE_STORM_WAVE_2' },
    });
    edges.push({
      id: `e-${w2.seedId}-${w2.id}`,
      from: w2.seedId,
      to: w2.id,
      condition: 'on_success',
    });
  }

  for (const w3 of wave3Nodes) {
    nodes.push({
      id: w3.id,
      label: w3.label,
      role: 'gateway',
      moduleId: w3.moduleId,
      policy: 'COST_SAVER',
      promptTemplate: w3.prompt,
      simulatedLatencyMs: 4,
      metadata: { prunedTokens: 1200, stormPhase: 'CACHE_STORM_WAVE_3' },
    });
    edges.push({
      id: `e-${w3.upstreamId}-${w3.id}`,
      from: w3.upstreamId,
      to: w3.id,
      condition: 'on_success',
    });
  }

  // Final Wave 4 digest node (brings total to 1 + 3 + 10 + 10 + 1 = 25 nodes)
  nodes.push({
    id: 'storm-finops-digest',
    label: 'FinOps Savings & Token-Diet Ledger Digest',
    role: 'synthesizer',
    moduleId: 'token-diet-mcp',
    policy: 'COST_SAVER',
    promptTemplate:
      'Build distributed semantic cache layer and generate token compression pipeline for agent memory',
    simulatedLatencyMs: 5,
    metadata: { prunedTokens: 1800, stormPhase: 'LEDGER_DIGEST' },
  });

  for (const w3 of wave3Nodes) {
    edges.push({
      id: `e-${w3.id}-digest`,
      from: w3.id,
      to: 'storm-finops-digest',
      condition: 'on_success',
    });
  }

  return {
    id: 'finops-cache-storm',
    name: 'FinOps Semantic Cache & Token-Diet Storm',
    description:
      '25-node multi-wave agent workload combining token-diet-mcp AST compression with semantically equivalent prompts to drive >85% FinOps cost reduction.',
    nodes,
    edges,
    defaultPolicy: 'COST_SAVER',
    maxConcurrency: 10,
    createdAt: INITIAL_BOOT_TIMESTAMP,
  };
}

export const PRESET_DAG_PIPELINES: DagPipelineDefinition[] = [
  {
    id: 'autonomous-feature-release',
    name: 'Autonomous Zero-Downtime Feature Release',
    description:
      'End-to-end feature release workflow: Engram OS context fetch -> Token-Diet AST skeleton -> parallel Dev-Cortex forge + Synapse Twin blast-radius -> Chronos TLA+ invariant proof -> AetherDB MVCC commit.',
    defaultPolicy: 'BALANCED',
    maxConcurrency: 4,
    createdAt: INITIAL_BOOT_TIMESTAMP,
    nodes: [
      {
        id: 'context-fetch',
        label: 'Context Fetch (Engram OS)',
        role: 'planner',
        moduleId: 'engram-os',
        policy: 'COST_SAVER',
        promptTemplate:
          'Retrieve BM25 + PageRank architectural context for zero-downtime ledger migration',
        simulatedLatencyMs: 14,
        metadata: { prunedTokens: 450, stage: 'CONTEXT_FETCH' },
      },
      {
        id: 'ast-skeleton',
        label: 'AST Skeleton Prune (Token-Diet)',
        role: 'tool',
        moduleId: 'token-diet-mcp',
        policy: 'COST_SAVER',
        promptTemplate:
          'Extract AST skeletons and symbol signatures across Dapper repositories and Next.js contracts',
        simulatedLatencyMs: 10,
        metadata: {
          prunedTokens: 2400,
          astCompressionPct: 78,
          stage: 'AST_PRUNING',
        },
      },
      {
        id: 'code-dapper-forge',
        label: 'Code & Dapper Forge + SQL Audit',
        role: 'coder',
        moduleId: 'dev-cortex-mcp',
        policy: 'BALANCED',
        promptTemplate:
          'Generate C# Dapper repository, SARGable SQL migration DDL, and Zod TypeScript contracts with PR risk audit',
        simulatedLatencyMs: 28,
        metadata: { prunedTokens: 850, stage: 'CODE_FORGE' },
      },
      {
        id: 'blast-radius-check',
        label: 'Blast-Radius Check (Synapse Twin)',
        role: 'verifier',
        moduleId: 'synapse-twin',
        policy: 'COST_SAVER',
        promptTemplate:
          'Run directional BFS blast-radius analysis and synthesize 4-phase Expand & Contract migration playbook',
        simulatedLatencyMs: 22,
        metadata: { stage: 'BLAST_RADIUS' },
      },
      {
        id: 'formal-invariant-check',
        label: 'Formal Invariant Check (Chronos)',
        role: 'verifier',
        moduleId: 'chronos-multiverse',
        policy: 'ULTRA_REASONING',
        promptTemplate:
          'Verify Raft/2PC TLA+ safety invariants and Wing-Gong linearizability across CoW multiverse branches',
        simulatedLatencyMs: 32,
        metadata: { stage: 'FORMAL_PROOF' },
      },
      {
        id: 'commit-migration',
        label: 'Commit Migration (AetherDB)',
        role: 'synthesizer',
        moduleId: 'aether-db',
        policy: 'BALANCED',
        promptTemplate:
          'Execute MVCC snapshot migration commit with ARIES WAL durability and B+Tree/HNSW index update',
        simulatedLatencyMs: 16,
        metadata: { stage: 'COMMIT_MIGRATION' },
      },
    ],
    edges: [
      {
        id: 'e-rel-1',
        from: 'context-fetch',
        to: 'ast-skeleton',
        condition: 'on_success',
      },
      {
        id: 'e-rel-2',
        from: 'ast-skeleton',
        to: 'code-dapper-forge',
        condition: 'on_success',
      },
      {
        id: 'e-rel-3',
        from: 'ast-skeleton',
        to: 'blast-radius-check',
        condition: 'on_success',
      },
      {
        id: 'e-rel-4',
        from: 'code-dapper-forge',
        to: 'formal-invariant-check',
        condition: 'on_success',
      },
      {
        id: 'e-rel-5',
        from: 'blast-radius-check',
        to: 'formal-invariant-check',
        condition: 'on_success',
      },
      {
        id: 'e-rel-6',
        from: 'formal-invariant-check',
        to: 'commit-migration',
        condition: 'on_success',
      },
    ],
  },
  {
    id: 'incident-self-healing',
    name: 'Production Incident Self-Healing Pipeline',
    description:
      'Parallel Specter HTTP Replay + Dev-Cortex StackTrace Autopsy -> Resilient Failover Gateway hotfix synthesis -> parallel Chronos & Synapse verification.',
    defaultPolicy: 'BALANCED',
    maxConcurrency: 4,
    createdAt: INITIAL_BOOT_TIMESTAMP,
    nodes: [
      {
        id: 'http-replay-scan',
        label: 'HTTP Replay & Cross-Stack Scan (Specter)',
        role: 'verifier',
        moduleId: 'specter-analyzer',
        policy: 'BALANCED',
        promptTemplate:
          'Run differential HTTP replay with Merkle JSON diffing, Welch t-test regression check, and SPC001-SPC010 cross-stack scan',
        simulatedLatencyMs: 24,
        metadata: { stage: 'DIAGNOSTIC_SCAN' },
      },
      {
        id: 'stacktrace-autopsy',
        label: 'StackTrace Autopsy (Dev-Cortex)',
        role: 'tool',
        moduleId: 'dev-cortex-mcp',
        policy: 'COST_SAVER',
        promptTemplate:
          'Diagnose .NET 8 Dapper SQL exception stacktrace, verify C#<->TS contract drift, and scaffold regression test',
        simulatedLatencyMs: 18,
        metadata: { prunedTokens: 900, stage: 'AUTOPSY' },
      },
      {
        id: 'failover-patch-gateway',
        label: 'Failover Gateway Hotfix Synthesis',
        role: 'gateway',
        provider: 'anthropic',
        policy: 'ULTRA_REASONING',
        promptTemplate:
          'Synthesize deterministic hotfix patch for nullability mismatch and missing composite index via resilient failover gateway',
        simulatedLatencyMs: 30,
        retryPolicy: {
          maxAttempts: 3,
          initialDelayMs: 10,
          backoffMultiplier: 2,
          maxDelayMs: 80,
        },
        metadata: { stage: 'HOTFIX_SYNTHESIS' },
      },
      {
        id: 'hotfix-formal-verify',
        label: 'Hotfix Invariant Check (Chronos)',
        role: 'verifier',
        moduleId: 'chronos-multiverse',
        policy: 'ULTRA_REASONING',
        promptTemplate:
          'Replay failure counterexample under ddmin shrinker and assert zero TLA+ invariant violations',
        simulatedLatencyMs: 22,
        metadata: { stage: 'VERIFY_FORMAL' },
      },
      {
        id: 'hotfix-blast-verify',
        label: 'Hotfix Blast-Radius Check (Synapse Twin)',
        role: 'verifier',
        moduleId: 'synapse-twin',
        policy: 'COST_SAVER',
        promptTemplate:
          'Confirm SAFE_ADAPT blast-radius score across PostgreSQL DDL, C# DTOs, and React frontend contracts',
        simulatedLatencyMs: 16,
        metadata: { stage: 'VERIFY_BLAST' },
      },
    ],
    edges: [
      {
        id: 'e-heal-1',
        from: 'http-replay-scan',
        to: 'failover-patch-gateway',
        condition: 'on_success',
      },
      {
        id: 'e-heal-2',
        from: 'stacktrace-autopsy',
        to: 'failover-patch-gateway',
        condition: 'on_success',
      },
      {
        id: 'e-heal-3',
        from: 'failover-patch-gateway',
        to: 'hotfix-formal-verify',
        condition: 'on_success',
      },
      {
        id: 'e-heal-4',
        from: 'failover-patch-gateway',
        to: 'hotfix-blast-verify',
        condition: 'on_success',
      },
    ],
  },
  {
    id: 'breaker-outage-stress',
    name: 'High-Load Provider Outage & Circuit-Breaker Stress Test',
    description:
      'Multi-wave chaos workload injecting primary provider outage to trip Circuit Breaker OPEN, failover seamlessly across parallel waves, and probe HALF_OPEN -> CLOSED recovery.',
    defaultPolicy: 'BALANCED',
    maxConcurrency: 4,
    createdAt: INITIAL_BOOT_TIMESTAMP,
    nodes: [
      {
        id: 'outage-injector-canary',
        label: 'Primary Provider Fault Canary',
        role: 'gateway',
        provider: 'anthropic',
        policy: 'BALANCED',
        promptTemplate:
          'Inject transient primary provider fault and verify exponential backoff retry + failover',
        simulateFailure: true,
        failTimes: 1,
        simulatedLatencyMs: 12,
        retryPolicy: {
          maxAttempts: 2,
          initialDelayMs: 8,
          backoffMultiplier: 2,
          maxDelayMs: 40,
        },
        metadata: {
          simulateProviderOutage: 'anthropic',
          targetBreaker: 'anthropic',
          phase: 'FAULT_INJECTION',
        },
      },
      {
        id: 'surge-burst-1',
        label: 'Outage Surge Request #1',
        role: 'gateway',
        provider: 'anthropic',
        policy: 'BALANCED',
        promptTemplate:
          'Route high-priority architecture validation under primary provider 503 outage',
        simulatedLatencyMs: 10,
        metadata: {
          simulateProviderOutage: 'anthropic',
          targetBreaker: 'anthropic',
          phase: 'TRIP_OPEN',
        },
      },
      {
        id: 'surge-burst-2',
        label: 'Outage Surge Request #2',
        role: 'gateway',
        provider: 'anthropic',
        policy: 'BALANCED',
        promptTemplate:
          'Route concurrent SQL audit under primary provider timeout outage',
        simulatedLatencyMs: 10,
        metadata: {
          simulateProviderOutage: 'anthropic',
          targetBreaker: 'anthropic',
          phase: 'TRIP_OPEN',
        },
      },
      {
        id: 'surge-burst-3',
        label: 'Outage Surge Request #3',
        role: 'gateway',
        provider: 'anthropic',
        policy: 'BALANCED',
        promptTemplate:
          'Route concurrent contract guard check triggering circuit breaker OPEN state',
        simulatedLatencyMs: 10,
        metadata: {
          simulateProviderOutage: 'anthropic',
          targetBreaker: 'anthropic',
          phase: 'TRIP_OPEN',
        },
      },
      {
        id: 'failover-route-coder',
        label: 'Zero-Downtime Failover Coder',
        role: 'coder',
        moduleId: 'dev-cortex-mcp',
        provider: 'anthropic',
        policy: 'BALANCED',
        promptTemplate:
          'Execute Dapper repository code generation bypassing OPEN anthropic circuit via healthy secondary',
        simulatedLatencyMs: 14,
        metadata: {
          simulateProviderOutage: 'anthropic',
          targetBreaker: 'anthropic',
          phase: 'FAILOVER_ACTIVE',
        },
      },
      {
        id: 'failover-route-twin',
        label: 'Zero-Downtime Failover Twin',
        role: 'verifier',
        moduleId: 'synapse-twin',
        provider: 'anthropic',
        policy: 'COST_SAVER',
        promptTemplate:
          'Run blast-radius verification bypassing OPEN primary circuit via secondary provider',
        simulatedLatencyMs: 14,
        metadata: {
          simulateProviderOutage: 'anthropic',
          targetBreaker: 'anthropic',
          phase: 'FAILOVER_ACTIVE',
        },
      },
      {
        id: 'breaker-half-open-probe',
        label: 'Half-Open -> Closed Recovery Probe',
        role: 'verifier',
        moduleId: 'chronos-multiverse',
        provider: 'anthropic',
        policy: 'BALANCED',
        promptTemplate:
          'Probe primary provider after breaker cooldown window to transition HALF_OPEN -> CLOSED',
        simulatedLatencyMs: 65,
        metadata: {
          targetBreaker: 'anthropic',
          phase: 'HALF_OPEN_PROBE',
          resetBreakerProbe: true,
        },
      },
      {
        id: 'post-recovery-commit',
        label: 'Post-Recovery Steady State Commit',
        role: 'synthesizer',
        moduleId: 'aether-db',
        provider: 'anthropic',
        policy: 'BALANCED',
        promptTemplate:
          'Commit chaos test telemetry and restored CLOSED breaker state to AetherDB ledger',
        simulatedLatencyMs: 12,
        metadata: {
          targetBreaker: 'anthropic',
          phase: 'CLOSED_RESTORED',
        },
      },
    ],
    edges: [
      {
        id: 'e-brk-1',
        from: 'outage-injector-canary',
        to: 'failover-route-coder',
        condition: 'always',
      },
      {
        id: 'e-brk-2',
        from: 'surge-burst-1',
        to: 'failover-route-coder',
        condition: 'on_success',
      },
      {
        id: 'e-brk-3',
        from: 'surge-burst-2',
        to: 'failover-route-twin',
        condition: 'on_success',
      },
      {
        id: 'e-brk-4',
        from: 'surge-burst-3',
        to: 'failover-route-twin',
        condition: 'on_success',
      },
      {
        id: 'e-brk-5',
        from: 'failover-route-coder',
        to: 'breaker-half-open-probe',
        condition: 'on_success',
      },
      {
        id: 'e-brk-6',
        from: 'failover-route-twin',
        to: 'breaker-half-open-probe',
        condition: 'on_success',
      },
      {
        id: 'e-brk-7',
        from: 'breaker-half-open-probe',
        to: 'post-recovery-commit',
        condition: 'on_success',
      },
    ],
  },
  buildFinOpsCacheStormPipeline(),
];

// ============================================================================
// 3. EcosystemRegistry Class
// ============================================================================

export type EcosystemNodePatch = Partial<
  Pick<
    EcosystemNode,
    | 'latencyMs'
    | 'throughputRps'
    | 'errorRate'
    | 'uptimeSec'
    | 'endpoint'
    | 'port'
    | 'version'
    | 'description'
    | 'metadata'
  >
>;

export interface ExportNexusManifestOptions {
  activePolicy?: FinOpsPolicy;
  controlPlaneName?: string;
  controlPlaneVersion?: string;
  schemaVersion?: string;
  models?: ModelProfile[];
  providers?: NexusManifest['providers'];
  includeOffline?: boolean;
}

export interface ExportVscodeMcpBundleOptions {
  includeAllMcp?: boolean;
  schemaUrl?: string;
  generatedBy?: string;
}

interface TrafficStats {
  totalCalls: number;
  totalErrors: number;
  recentTimestamps: number[];
}

export class EcosystemRegistry {
  private readonly nowFn: () => number;
  private nodes: Map<string, EcosystemNode>;
  private aliasIndex: Map<string, string>;
  private trafficStats: Map<string, TrafficStats>;
  private pipelines: DagPipelineDefinition[];

  constructor(
    initialNodes: EcosystemNode[] = BUILTIN_ECOSYSTEM_MODULES,
    initialPipelines: DagPipelineDefinition[] = PRESET_DAG_PIPELINES,
    nowFn: () => number = () => Date.now()
  ) {
    this.nowFn = nowFn;
    this.nodes = new Map();
    this.aliasIndex = new Map();
    this.trafficStats = new Map();

    for (const [alias, targetId] of Object.entries(MODULE_ALIAS_MAP)) {
      this.aliasIndex.set(alias, targetId);
    }

    for (const node of initialNodes) {
      const copy = cloneNode(node);
      this.nodes.set(copy.id, copy);
      this.aliasIndex.set(copy.id, copy.id);
      this.aliasIndex.set(copy.slug, copy.id);
      if (typeof copy.metadata?.alias === 'string') {
        this.aliasIndex.set(copy.metadata.alias, copy.id);
      }
      this.trafficStats.set(copy.id, {
        totalCalls: 0,
        totalErrors: 0,
        recentTimestamps: [],
      });
    }

    this.pipelines = initialPipelines.map(clonePipeline);
  }

  private resolveId(idOrAlias: string): string | undefined {
    if (this.nodes.has(idOrAlias)) {
      return idOrAlias;
    }
    const mapped = this.aliasIndex.get(idOrAlias);
    if (mapped && this.nodes.has(mapped)) {
      return mapped;
    }
    return undefined;
  }

  public getNodes(): EcosystemNode[] {
    return Array.from(this.nodes.values()).map(cloneNode);
  }

  public getNode(id: string): EcosystemNode | undefined {
    const resolved = this.resolveId(id);
    if (!resolved) return undefined;
    const node = this.nodes.get(resolved);
    return node ? cloneNode(node) : undefined;
  }

  public registerModule(input: CustomModuleInput): EcosystemNode {
    const baseSlug = slugify(input.slug ?? input.name);
    let nodeId = input.id ? slugify(input.id) : baseSlug;

    if (input.id && this.nodes.has(nodeId)) {
      throw new Error(`Module with id "${nodeId}" is already registered`);
    }
    if (!input.id && this.nodes.has(nodeId)) {
      let suffix = 2;
      while (this.nodes.has(`${nodeId}-${suffix}`)) {
        suffix += 1;
      }
      nodeId = `${nodeId}-${suffix}`;
    }

    const now = this.nowFn();
    const node: EcosystemNode = {
      id: nodeId,
      name: input.name,
      slug: input.slug ? slugify(input.slug) : nodeId,
      kind: input.kind,
      category: input.category ?? input.kind,
      version: input.version ?? '1.0.0',
      description: input.description,
      capabilities: [...input.capabilities],
      highlights: input.highlights ? [...input.highlights] : [],
      stack: input.stack ? [...input.stack] : ['TypeScript'],
      status: 'ONLINE',
      repoUrl: input.repoUrl,
      localPath: input.localPath,
      port: input.port,
      endpoint:
        input.endpoint ??
        (input.port !== undefined ? `http://127.0.0.1:${input.port}` : undefined),
      mcpSpec: input.mcpSpec
        ? {
            ...input.mcpSpec,
            args: [...input.mcpSpec.args],
            env: input.mcpSpec.env ? { ...input.mcpSpec.env } : undefined,
          }
        : undefined,
      latencyMs: 0,
      throughputRps: 0,
      errorRate: 0,
      uptimeSec: 0,
      lastHeartbeatAt: now,
      isBuiltin: false,
      dependencies: input.dependencies ? [...input.dependencies] : [],
      metadata: input.metadata ? { ...input.metadata } : undefined,
    };

    this.nodes.set(node.id, node);
    this.aliasIndex.set(node.id, node.id);
    if (!this.aliasIndex.has(node.slug)) {
      this.aliasIndex.set(node.slug, node.id);
    }
    this.trafficStats.set(node.id, {
      totalCalls: 0,
      totalErrors: 0,
      recentTimestamps: [],
    });

    return cloneNode(node);
  }

  public updateNodeStatus(
    id: string,
    status: EcosystemNodeStatus,
    patch?: EcosystemNodePatch
  ): EcosystemNode {
    const resolved = this.resolveId(id);
    if (!resolved) {
      throw new Error(`Cannot update unknown ecosystem node: ${id}`);
    }
    const existing = this.nodes.get(resolved)!;
    const updated: EcosystemNode = {
      ...existing,
      ...(patch ?? {}),
      metadata: patch?.metadata
        ? { ...(existing.metadata ?? {}), ...patch.metadata }
        : existing.metadata,
      status,
      lastHeartbeatAt: this.nowFn(),
    };
    this.nodes.set(resolved, updated);
    return cloneNode(updated);
  }

  public recordNodeTraffic(
    id: string,
    latencyMs: number,
    error = false
  ): EcosystemNode {
    const resolved = this.resolveId(id);
    if (!resolved) {
      throw new Error(`Cannot record traffic for unknown ecosystem node: ${id}`);
    }

    const existing = this.nodes.get(resolved)!;
    const stats = this.trafficStats.get(resolved) ?? {
      totalCalls: 0,
      totalErrors: 0,
      recentTimestamps: [],
    };
    const now = this.nowFn();
    const safeLatency =
      Number.isFinite(latencyMs) && latencyMs >= 0 ? latencyMs : 0;

    stats.totalCalls += 1;
    if (error) {
      stats.totalErrors += 1;
    }

    // Track bounded rolling 10-second RPS window
    stats.recentTimestamps.push(now);
    const windowStart = now - 10_000;
    let trimIdx = 0;
    while (
      trimIdx < stats.recentTimestamps.length &&
      stats.recentTimestamps[trimIdx] < windowStart
    ) {
      trimIdx += 1;
    }
    if (trimIdx > 0) {
      stats.recentTimestamps = stats.recentTimestamps.slice(trimIdx);
    }
    if (stats.recentTimestamps.length > 2000) {
      stats.recentTimestamps = stats.recentTimestamps.slice(-2000);
    }
    this.trafficStats.set(resolved, stats);

    const nextLatency =
      stats.totalCalls === 1 || existing.latencyMs === 0
        ? roundMetric(safeLatency)
        : roundMetric(existing.latencyMs * 0.7 + safeLatency * 0.3);

    const rollingRps = roundMetric(stats.recentTimestamps.length / 10);
    const nextRps =
      existing.throughputRps > 0
        ? roundMetric(Math.max(rollingRps, existing.throughputRps * 0.85 + rollingRps * 0.15))
        : rollingRps;
    const nextErrorRate = roundMetric(stats.totalErrors / stats.totalCalls);

    const updated: EcosystemNode = {
      ...existing,
      latencyMs: nextLatency,
      throughputRps: nextRps,
      errorRate: nextErrorRate,
      lastHeartbeatAt: now,
    };

    this.nodes.set(resolved, updated);
    return cloneNode(updated);
  }

  public getPipelines(): DagPipelineDefinition[] {
    return this.pipelines.map(clonePipeline);
  }

  public getPipeline(id: string): DagPipelineDefinition | undefined {
    const found = this.pipelines.find((pipeline) => pipeline.id === id);
    return found ? clonePipeline(found) : undefined;
  }

  public addPipeline(pipeline: DagPipelineDefinition): DagPipelineDefinition {
    if (!pipeline.id || pipeline.id.trim().length === 0) {
      throw new Error('DAG pipeline must define a non-empty id');
    }
    if (!pipeline.name || pipeline.name.trim().length === 0) {
      throw new Error('DAG pipeline must define a non-empty name');
    }
    if (!Array.isArray(pipeline.nodes) || pipeline.nodes.length === 0) {
      throw new Error('DAG pipeline must include at least one node');
    }
    if (this.pipelines.some((existing) => existing.id === pipeline.id)) {
      throw new Error(`DAG pipeline "${pipeline.id}" already exists`);
    }

    const stored = clonePipeline({
      ...pipeline,
      createdAt: pipeline.createdAt ?? this.nowFn(),
    });
    this.pipelines.push(stored);
    return clonePipeline(stored);
  }

  public exportNexusManifest(
    opts: ExportNexusManifestOptions = {}
  ): NexusManifest {
    const includeOffline = opts.includeOffline ?? true;
    const allNodes = this.getNodes().filter(
      (node) => includeOffline || node.status !== 'OFFLINE'
    );

    const modules: NexusManifestModule[] = allNodes.map((node) => ({
      id: node.id,
      name: node.name,
      slug: node.slug,
      kind: node.kind,
      version: node.version,
      status: node.status,
      capabilities: [...node.capabilities],
      ...(node.endpoint !== undefined ? { endpoint: node.endpoint } : {}),
      ...(node.mcpSpec !== undefined ? { mcpSpec: node.mcpSpec } : {}),
      dependencies: [...node.dependencies],
    }));

    const providers: NexusManifest['providers'] = opts.providers
      ? opts.providers.map((p) => ({ ...p }))
      : opts.models
      ? opts.models.map((m) => ({
          id: m.id,
          provider: m.provider,
          displayName: m.displayName,
          tier: m.tier,
          enabled: m.enabled,
        }))
      : DEFAULT_PROVIDER_SUMMARIES.map((p) => ({ ...p }));

    return {
      schemaVersion: opts.schemaVersion ?? '1.0.0',
      generatedAt: new Date(this.nowFn()).toISOString(),
      controlPlane: {
        name: opts.controlPlaneName ?? 'Nexus OS Sovereign AI Control Plane',
        version: opts.controlPlaneVersion ?? '1.0.0',
        activePolicy: opts.activePolicy ?? 'BALANCED',
        nodeCount: modules.length,
      },
      modules,
      providers,
      pipelines: this.pipelines.map((pipeline) => ({
        id: pipeline.id,
        name: pipeline.name,
        nodeCount: pipeline.nodes.length,
        edgeCount: pipeline.edges.length,
      })),
    };
  }

  public exportVscodeMcpBundle(
    opts: ExportVscodeMcpBundleOptions = {}
  ): VscodeMcpBundle {
    const servers: Record<string, VscodeMcpServerEntry> = {};
    const includedModules: string[] = [];
    const includeAllMcp = opts.includeAllMcp ?? true;

    for (const node of this.nodes.values()) {
      if (node.mcpSpec) {
        const spec = node.mcpSpec;
        if (spec.transport === 'stdio') {
          servers[node.id] = {
            type: 'stdio',
            command: spec.command,
            args: [...spec.args],
            ...(spec.env && Object.keys(spec.env).length > 0
              ? { env: { ...spec.env } }
              : {}),
          };
          includedModules.push(node.id);
        } else if (spec.transport === 'sse') {
          servers[node.id] = {
            type: 'sse',
            ...(node.endpoint ? { url: node.endpoint } : {}),
          };
          includedModules.push(node.id);
        } else if (spec.transport === 'streamable-http') {
          servers[node.id] = {
            type: 'http',
            ...(node.endpoint ? { url: node.endpoint } : {}),
          };
          includedModules.push(node.id);
        } else {
          servers[node.id] = spec.command
            ? {
                type: 'stdio',
                command: spec.command,
                args: [...spec.args],
                ...(spec.env && Object.keys(spec.env).length > 0
                  ? { env: { ...spec.env } }
                  : {}),
              }
            : {
                type: 'http',
                ...(node.endpoint ? { url: node.endpoint } : {}),
              };
          includedModules.push(node.id);
        }
      } else if (includeAllMcp && node.kind === 'MCP' && node.endpoint) {
        servers[node.id] = {
          type: 'http',
          url: node.endpoint,
        };
        includedModules.push(node.id);
      }
    }

    return {
      $schema:
        opts.schemaUrl ??
        'https://raw.githubusercontent.com/modelcontextprotocol/specification/main/schema/vscode-mcp.json',
      servers,
      metadata: {
        generatedBy: opts.generatedBy ?? 'nexus-os-control-plane',
        generatedAt: new Date(this.nowFn()).toISOString(),
        includedModules,
      },
    };
  }
}
