<div align="center">

# 🌐 Nexus Sovereign OS (`nexus-os`)

**Sovereign AI Control Plane · FinOps Semantic Gateway · Parallel DAG Workflow Orchestrator · OpenTelemetry 60fps Observability Mesh**

[![Next.js](https://img.shields.io/badge/Next.js-14.2.18-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6.3-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.3.1-149ECA?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3.4.15-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![OpenTelemetry](https://img.shields.io/badge/OpenTelemetry-Waterfall_%26_DP-F5A800?style=for-the-badge&logo=opentelemetry&logoColor=white)](#5-observabilidade-opentelemetry-e-caminho-crítico-em-dp-60fps)
[![Kernel Proofs](https://img.shields.io/badge/Kernel_Proofs-5%2F5_Verificadas-10B981?style=for-the-badge)](#suíte-de-verificação-matemática-test-nexusts)

*Plano de controle soberano em TypeScript puro que unifica orquestração paralela de agentes em DAG, roteamento FinOps com cache semântico 128-D, resiliência por Circuit Breakers / Token Bucket, rastreamento OpenTelemetry em microssegundos e visualização em tempo real a 60fps.*

[Visão Geral](#-visão-geral-executiva) · [Arquitetura](#️-arquitetura-do-sistema) · [Ecossistema (8 Módulos)](#-os-8-unificados-do-ecossistema) · [Pipelines DAG](#-4-pipelines-dag-em-1-clique) · [Pilares & Provas](#-os-5-pilares-matemáticos-e-de-engenharia) · [Quickstart](#-quickstart)

</div>

---

## 🎯 Visão Geral Executiva

O **Nexus Sovereign OS** (`nexus-os`) é o **Control Plane Soberano de IA** desenvolvido para consolidar, orquestrar e observar em uma única malha operacional todo o ecossistema de ferramentas de engenharia de [`massabtw`](https://github.com/massabtw) — desde servidores **MCP** de poda de AST e revisão determinística de PRs até motores de banco de dados **MVCC/HNSW**, simuladores **TLA+/DES**, gêmeos digitais **Cross-Stack / Urbanos** e memória cognitiva **FSRS-4.5**.

Em vez de acoplar agentes diretamente a um único provedor de LLM ou executar fluxos lineares frágeis, o kernel do `nexus-os` (`src/kernel/*`) é escrito em **TypeScript 100% puro** (sem dependências exclusivas de Node.js, executando de forma idêntica no navegador via Next.js App Router e em CLI via `npx tsx`) e entrega quatro subsistemas acoplados:

1. **Orquestrador Paralelo de DAGs (`DagOrchestrator`)** — Ordenação topológica de **Kahn** em $O(V + E)$, detecção determinística de ciclos com extração de caminho exato via **DFS de 3 cores** (`DagCycleError`), particionamento por ondas paralelas (`Promise.all` com semáforo `maxConcurrency`) e *retry* com *backoff* exponencial + *jitter*.
2. **Gateway Semântico e de Resiliência (`ResilienceGateway`)** — Roteamento multi-provedor com **Cache Semântico 128-D** (projeção vetorial L2-normalizada + similaridade do cosseno $\ge 0{,}92$), **Circuit Breakers** (`CLOSED -> OPEN -> HALF_OPEN -> CLOSED`) com *failover* zero-downtime e **Token Bucket Rate Limiters** em tempo contínuo ($\Delta t$) sobre 11 modelos de 6 provedores (`anthropic`, `openai`, `google`, `deepseek`, `groq`, `ollama`).
3. **Motor de Telemetria OpenTelemetry e FinOps (`FinOpsLedger` & `OtelTraceAggregator`)** — Contabilização por requisição e orçamento diário, créditos de poda de tokens via AST (`token-diet-mcp`), percentis exatos (`P50` / `P95` / `P99` por interpolação linear), spans hierárquicos (`dag.execute -> dag.wave -> dag.node`) em microssegundos e cálculo do **caminho crítico por Programação Dinâmica**.
4. **Cockpit Tático 60fps & Exportação Soberana** — Canvas 2D de malha orbital do ecossistema, Flamegraph interativo de traces OTel, construtor visual de DAGs com validação instantânea de ciclos e exportadores portáteis para `.nexus.json` e `vscode-mcp-bundle.json`.

---

## 🏗️ Arquitetura do Sistema

```mermaid
flowchart TB
    subgraph Cockpit["Cockpit Tático 60fps (Next.js 14 App Router + HTML5 2D Canvas)"]
        UI_Mesh["EcosystemMeshCanvas (Malha Orbital 60fps)"]
        UI_FinOps["FinOpsAndBreakerPanel (Políticas, Breakers & Buckets)"]
        UI_Flame["TraceFlamegraphCanvas (Waterfall OTel + Caminho Crítico)"]
        UI_Modal["DagBuilderModal (Construtor DAG, Registro & Exportação)"]
    end

    subgraph Kernel["Sovereign Kernel (src/kernel/ — TypeScript Puro)"]
        CP["NexusControlPlane (Fachada Unificada)"]
        DAG["DagOrchestrator (Kahn Wave Planner + DFS 3 Cores + Retry)"]
        GW["ResilienceGateway (Cache Semântico 128-D + Circuit Breaker + Token Bucket)"]
        FIN["FinOpsLedger (Orçamento, Economia AST/Cache & Percentis P50/P95/P99)"]
        OTEL["OtelTraceAggregator (Spans µs + Longest-Path DP Critical Path)"]
        REG["EcosystemRegistry (8 Módulos + 4 Pipelines + .nexus.json / VS Code MCP)"]
    end

    subgraph Providers["Catálogo Multi-Provedor (11 Modelos / 6 Provedores)"]
        P_ANT["Anthropic (Claude 3.5 Sonnet / Haiku)"]
        P_OAI["OpenAI (GPT-4o / GPT-4o Mini)"]
        P_GOO["Google (Gemini 2.5 Pro / 2.0 Flash)"]
        P_DSK["DeepSeek (R1 / V3 Chat)"]
        P_GRQ["Groq (Llama 3.3 70B / 3.1 8B)"]
        P_OLL["Ollama Local (Qwen 2.5 Coder 32B)"]
    end

    subgraph Eco["Os 8 Unificados do Ecossistema"]
        E1["token-diet-mcp (AST Pruner & Cache SHA-256)"]
        E2["dev-cortex-mcp (Gatekeeper PR, Forge & SQL Surgeon)"]
        E3["aether-db (SlottedPage 4KB, B+Tree, HNSW, MVCC/ARIES)"]
        E4["chronos-multiverse (DES, Raft/2PC, TLA+ & ddmin)"]
        E5["synapse-twin (Blast-Radius BFS & Expand/Contract)"]
        E6["specter-analyzer (Roslyn SPC001-SPC010 & HTTP Replay)"]
        E7["engram-os (FSRS-4.5, BM25 + TF-IDF + PageRank)"]
        E8["tessera-urban (Orleans 8, ZK-NIZK, Kalman & ST-GNN)"]
    end

    Cockpit --> CP
    CP --> DAG
    CP --> GW
    CP --> FIN
    CP --> OTEL
    CP --> REG

    DAG -->|"Ondas Paralelas"| GW
    DAG -->|"Spans dag.execute / wave / node"| OTEL
    DAG -->|"Tráfego & Créditos AST"| REG
    GW -->|"Decisão & Economia"| FIN
    GW -->|"Roteamento / Failover"| Providers
    DAG -->|"Orquestração de Módulos"| Eco
```

---

## 🧩 Os 8 Unificados do Ecossistema

O `EcosystemRegistry` (`src/kernel/ecosystemRegistry.ts`) integra nativamente 8 repositórios especializados, com suporte a aliases (`specter` → `specter-analyzer`, `tessera` → `tessera-urban`), registro dinâmico de novos módulos em tempo de execução e telemetria contínua de latência, RPS e taxa de erro:

| Módulo (`id`) | Repositório | Categoria | Transporte / Porta | Motores Principais e Papel no Ecossistema |
| :--- | :--- | :--- | :--- | :--- |
| **`token-diet-mcp`** | [`massabtw/token-diet-mcp`](https://github.com/massabtw/token-diet-mcp) | `MCP` | **Stdio** (`node dist/index.js`) | **6 ferramentas MCP** (`diet_project_memory`, `diet_read_skeleton`, `diet_read_symbol`, `diet_smart_exec`, `diet_compress_file`, `diet_token_report`). Poda estrutural de AST (`astPruner.ts`) reduzindo **60–90% dos tokens de entrada** em TS/JS/TSX/JSX, C# .NET e Python, cache diferencial SHA-256 (`~/.token-diet/session-cache.json`), `.agent-memory.json` (<150 tokens), filtro de terminal (120s/10MB) e compressor semântico opcional (Groq `llama-3.1-8b-instant`). |
| **`dev-cortex-mcp`** | [`massabtw/dev-cortex-mcp`](https://github.com/massabtw/dev-cortex-mcp) | `MCP` | **Stdio** + Web Studio HTTP `:4321` | **5 motores determinísticos** (`cortex_pr_gatekeeper`, `cortex_polyglot_forge`, `cortex_sql_surgeon`, `cortex_contract_guard`, `cortex_error_autopsy`) para **.NET 8** (C#/Dapper/SQL Server/PostgreSQL) e **TS/Next.js/Zod**. Audita diffs contra 8 riscos corporativos (score 0–100), gera C# Records/Dapper/Zod/DDL, reescreve SQL Non-SARGable com índices compostos, detecta drift `C# <-> TS` e sintetiza testes xUnit/Vitest. |
| **`aether-db`** | [`massabtw/aether-db`](https://github.com/massabtw/aether-db) | `DATABASE` | App / Studio `:3000` | Engine binária `SlottedPage` de **4KB** (`PAGE_SIZE=4096`, `Uint8Array` + `DataView` LE, CRC32 IEEE 802.3, `VACUUM` preservando `slotIndex`), `BufferPoolManager` **LRU-K (K=2)** + `VirtualDisk`, `B+Tree` balanceada (ordem 4..8), índice vetorial **HNSW 32-D** (cosseno/L2/dot), isolamento **MVCC** (`xmin`/`xmax`), recuperação **ARIES WAL** em 3 fases (`Analysis -> Redo -> Undo`, `CLR`) e compilador SQL **CBO + Volcano** (`EXPLAIN ANALYZE`). |
| **`chronos-multiverse`** | [`massabtw/chronos-multiverse`](https://github.com/massabtw/chronos-multiverse) | `VERIFIER` | App / Studio `:3000` | Simulador de Eventos Discretos bit-exato (`DESKernel` MinHeap + `xoshiro256**`/`SplitMix64` + `HybridLogicalClock` + `VectorClock` + `MerkleVerifier` SHA-256) com branching Copy-on-Write (`timeTravelToTick`, `forkBranch`) e cápsulas `.chronos.json` (CRC32). Implementa **Raft** (Pre-Vote, Figure 8, Fencing Tokens, ReadIndex), **Ledger 2PC particionado** (3 shards, WAL, detector DFS Wait-For), **Delta-CRDTs**, provador **TLA+** (6 invariantes incl. linearizabilidade Wing-Gong), shrinker **Zeller `ddmin`** e `MonteCarloHunter`. |
| **`synapse-twin`** | [`massabtw/synapse-twin`](https://github.com/massabtw/synapse-twin) | `DIGITAL_TWIN` | App / Studio `:3000` | Parser multi-stack (`lib/blastEngine.ts`) que ingere DDL PostgreSQL/SQL Server, repositórios/DTOs/controllers C#/.NET Dapper e contratos TS/React em um grafo em camadas (`database -> repository -> api/worker -> frontend`). Simulador direcional **BFS de Blast-Radius** (`0–100`: `BREAKING` / `HIGH_RISK` / `SAFE_ADAPT`) e gerador de playbooks Zero-Downtime **Expand & Contract** em 4 fases (presets `OmniPay Core` 14 nós e `LogiFleet SaaS` 12 nós). |
| **`specter-analyzer`** (`specter`) | [`massabtw/specter`](https://github.com/massabtw/specter) | `OBSERVABILITY` | Daemon `.NET 8` + SignalR `:4400` / Web `:3000` | Verificador estático cross-stack (`SqlParser`, **Roslyn** 4.10.0, `TsEngine`) aplicando **10 regras (`SPC001`–`SPC010`)** entre SQL, Dapper, C# DTOs e TypeScript (incluindo detecção de loops N+1 e ciclos). Motor **Hypergraph Blast-Radius** com **Tarjan SCC**, **PageRank** (`d=0.85`, 40 iterações) e BFS; Wiretap **SQLite WAL + FTS5** e **Replay HTTP Diferencial** com Merkle JSON diffing e teste *t* de Welch (`p < 0.05`) sobre SignalR (`/hubs/specter`). |
| **`engram-os`** | [`massabtw/engram-os`](https://github.com/massabtw/engram-os) | `DATABASE` | App / Studio `:3000` | Memória cognitiva 100% local com agendador **FSRS-4.5** (17 pesos `W[0..16]`, lei de potência `R(t,S)`), **Busca Híbrida** (`hybridSearch.ts`) fundindo **Okapi BM25** ponderado por campo (`k1=1.5, b=0.75`), similaridade de cosseno **TF-IDF** (unigramas radicalizados + 3-gramas) e topologia de grafo (`[[WikiLinks]]`, arestas semânticas `cos > 0.35`, **PageRank** `d=0.85` 25 iterações, BFS bidirecional), ingestão NLP offline e **Feynman Dojo** (`0–100%`). |
| **`tessera-urban`** (`tessera`) | [`massabtw/tessera`](https://github.com/massabtw/tessera) | `DIGITAL_TWIN` | API Orleans `.NET 8` `:5080` / Web `:3000` | Gêmeo digital urbano de filas e ocupação de ônibus em tempo real sobre **Microsoft Orleans 8** (`HexCellGrain`, `PoiQueueGrain`, `TransitVehicleGrain`, `CityGraphGrain`), grade H3-res-9 e MessagePack SignalR (`/hubs/pulse`). Escudo de privacidade/ZK (`Planar Laplace Geo-Indistinguishability` $\epsilon=0{,}025\text{ m}^{-1}$ e provas **NIZK Schnorr NIST P-256**), motor DSP & estocástico (**Radix-2 FFT + HMM**, **Particle Filter Bootstrap** 400 partículas, **Kalman 1D** e **ST-GNN Chebyshev K=2** para +5/+10/+15m) e simulador de 600 agentes. |

---

## ⚡ 4 Pipelines DAG em 1 Clique

O Nexus já embarca **4 pipelines multi-agente acíclicos** prontos para execução no Cockpit (além do **DAG Builder** visual para compor e validar fluxos customizados):

| Pipeline (`id`) | Topologia & Ondas | Concorrência & Política | Fluxo de Execução e Objetivo |
| :--- | :--- | :--- | :--- |
| **`autonomous-feature-release`** | **6 nós · 5 ondas** | `BALANCED` · `maxConcurrency=4` | `engram-os` (busca contexto BM25/PageRank) → `token-diet-mcp` (poda AST) → **onda paralela** `[dev-cortex-mcp + synapse-twin]` (código Dapper/Zod + blast-radius) → `chronos-multiverse` (prova invariantes TLA+) → `aether-db` (commit MVCC + ARIES WAL). |
| **`incident-self-healing`** | **5 nós · 3 ondas** | `BALANCED` · `maxConcurrency=4` | **Onda paralela inicial** `[specter-analyzer (HTTP Replay + SPC001-SPC010) + dev-cortex-mcp (StackTrace Autopsy)]` → Gateway de Failover Resiliente (`anthropic`, *retry* 3x) → **onda paralela de validação** `[chronos-multiverse (ddmin) + synapse-twin (SAFE_ADAPT)]`. |
| **`breaker-outage-stress`** | **8 nós · 4 ondas** | `BALANCED` · `maxConcurrency=4` | Teste de caos: injeta falhas no provedor primário (`anthropic`) com canário + rajada de 3 nós para disparar transição `CLOSED -> OPEN`, roteia ondas paralelas em **failover zero-downtime** (`dev-cortex-mcp` + `synapse-twin`), executa sonda `HALF_OPEN -> CLOSED` (`chronos-multiverse`) e persiste estado restaurado no `aether-db`. |
| **`finops-cache-storm`** | **25 nós · 5 ondas** | `COST_SAVER` · `maxConcurrency=10` | Poda inicial de AST no `token-diet-mcp` (**14.400 tokens podados / 82% de compressão**) seguida por 3 nós *seed* e duas ondas paralelas de 10 nós cada (Waves 2 e 3) com paráfrases semânticas de SQL, Contract Drift e Cache + digest final, demonstrando **>85% de redução de custos FinOps** via hits sub-milissegundo. |

---

## 📦 Exportação Unificada de Configuração MCP & Manifesto

A aba **Export Sovereign Config** no `DagBuilderModal` (e os métodos `exportNexusManifest()` / `exportVscodeMcpBundle()` do `NexusControlPlane`) gera e permite copiar ou baixar dois artefatos portáteis:

- **`.nexus.json` (`NexusManifest`)** — Manifesto soberano contendo `schemaVersion`, política FinOps ativa, todos os módulos registrados (`id`, `kind`, `capabilities`, `endpoint`, `mcpSpec`, `dependencies`), catálogo de provedores habilitados e resumo topológico dos pipelines.
- **`vscode-mcp-bundle.json` (`VscodeMcpBundle`)** — Bundle compatível com `.vscode/mcp.json` seguindo o schema oficial do Model Context Protocol, pronto para conectar os servidores Stdio (`token-diet-mcp` e `dev-cortex-mcp`) e eventuais servidores MCP HTTP/SSE registrados dinamicamente no VS Code ou CLI orchestrators.

<details>
<summary>Exemplo da estrutura exportada em <code>.nexus.json</code> e <code>vscode-mcp-bundle.json</code></summary>

```json
// vscode-mcp-bundle.json (trecho estrutural gerado por exportVscodeMcpBundle)
{
  "$schema": "https://raw.githubusercontent.com/modelcontextprotocol/specification/main/schema/vscode-mcp.json",
  "servers": {
    "token-diet-mcp": {
      "type": "stdio",
      "command": "node",
      "args": [".../token-diet-mcp/dist/index.js"]
    },
    "dev-cortex-mcp": {
      "type": "stdio",
      "command": "node",
      "args": [".../dev-cortex-mcp/dist/index.js"]
    }
  },
  "metadata": {
    "generatedBy": "nexus-os-control-plane",
    "includedModules": ["token-diet-mcp", "dev-cortex-mcp"]
  }
}
```

</details>

---

## 🔬 Os 5 Pilares Matemáticos e de Engenharia

### 1. Orquestração DAG Paralela por Ondas (Ordenação Topológica de Kahn + DFS 3 Cores)
Em `src/kernel/dagOrchestrator.ts`, `detectCycles(nodes, edges)` calcula o grau de entrada (*in-degree*) de cada nó em $O(V + E)$ e remove iterativamente vértices com grau zero.
- Se `topologicalOrder.length < V`, o conjunto residual não visitado contém obrigatoriamente um ciclo; `extractCyclePathDfs` executa uma **DFS com marcação em 3 cores** (`WHITE`, `GRAY`, `BLACK`) para extrair e fechar o ciclo exato (ex.: `A -> B -> D -> A`), disparando `DagCycleError` com a propriedade `cyclePath` antes que qualquer chamada a LLM seja iniciada.
- Para grafos acíclicos, `planWaves()` agrupa todos os vértices cuja fronteira de dependências foi zerada na mesma onda (`ExecutionWave`), executada concorrentemente via `Promise.all` sob semáforo `maxConcurrency`, com propagação de saída entre nós (`{{parentId}}` e `edge.dataMapping`).

### 2. Máquina de Estados Circuit Breaker & Failover Zero-Downtime
Cada provedor mantém uma máquina de estados finita em `CircuitBreaker` (`src/kernel/resilienceGateway.ts`) com parâmetros padrão `failureThreshold = 3`, `rollingWindowMs = 60_000ms`, `cooldownMs = 15_000ms`, `halfOpenMaxCalls = 3` e `successThreshold = 1`:
- **`CLOSED` → `OPEN`**: ao atingir $N$ falhas dentro da janela deslizante, o disjuntor abre e passa a rejeitar chamadas diretas (`CircuitBreakerOpenError`), enquanto o `ResilienceGateway` desvia instantaneamente o tráfego para o próximo candidato saudável ranqueado pela política FinOps (`FAILOVER_ROUTED`), **sem tocar o provedor isolado**.
- **`OPEN` → `HALF_OPEN` → `CLOSED`**: decorrido `cooldownMs`, o circuito libera sondas controladas; ao atingir `successThreshold` sucessos, fecha com zero intervenção manual (ou reabre imediatamente em caso de nova falha).

### 3. Token Bucket Rate Limiter em Tempo Contínuo ($\Delta t$)
O `TokenBucketRateLimiter` evita rajadas acima da cota de cada provedor (`capacity = 60`, `refillRatePerSec = 15` por padrão) calculando a reposição fracionária exata no instante da consulta:

$$\text{tokens}(t) = \min\!\left(C,\; \text{tokens}(t_0) + \frac{t - t_0}{1000} \cdot r\right)$$

Quando a demanda excede o saldo disponível, o algoritmo preserva os tokens atuais, rejeita com precisão e calcula o tempo mínimo de espera determinístico:

$$\text{retryAfterMs} = \left\lceil \frac{\text{requested} - \text{tokens}(t)}{r} \cdot 1000 \right\rceil$$

### 4. Cache Semântico 128-D (Hashing + Projeção Vetorial + Cosseno) & Roteamento FinOps
Antes de acionar qualquer modelo ou consumir tokens do bucket, o `ResilienceGateway` normaliza o texto e gera:
1. **Hash Canônico FNV-1a de 64 bits** (`canonicalPromptHash`) para correspondência exata;
2. **Embedding Semântico Denso de 128 Dimensões L2-normalizado** (`computeSemanticEmbedding`), combinando remoção de stopwords, canonicalização de sinônimos de engenharia, *stemming* de sufixos e *signed feature hashing* (projeção tipo LSH via `fnv1a32` com sinal determinístico) sobre **unigramas** (peso $3{,}0$) e **trigramas de caracteres** (peso $0{,}45$).
3. **Similaridade do Cosseno (`cosineSimilarity`)**: entradas com similaridade $\ge 0{,}92$ (dentro de `cacheTtlMs = 3.600.000ms`, capacidade máxima `512` entradas) retornam **`SEMANTIC_CACHE_HIT`** em **$< 1\text{ ms}$** com custo `$0.00`, creditando a economia integral no `FinOpsLedger`.
4. **Roteamento por Política (`COST_SAVER` | `BALANCED` | `ULTRA_REASONING`)**: `scoreComplexity()` pontua a tarefa em `[0, 100]` considerando tipo da tarefa, uso de ferramentas, volume estimado de tokens e padrões de domínio técnico para ranquear os 11 modelos de `DEFAULT_MODEL_CATALOG`.

### 5. Observabilidade OpenTelemetry e Caminho Crítico em DP (60fps)
O `OtelTraceAggregator` (`src/kernel/finopsAndTelemetry.ts`) gera `traceId` hexadecimais de **128 bits** (32 chars) e `spanId` de **64 bits** (16 chars), registrando `startTimeUs` e `durationUs` em microssegundos para cada execução (`dag.execute` → `dag.wave` → `dag.node`).
- `buildTraceWaterfall()` constrói a árvore hierárquica DFS com coordenadas normalizadas (`leftPct`, `widthPct` em `[0, 100%]`) e executa **Programação Dinâmica de Caminho Mais Longo** (*Longest-Path DP*) sobre subárvores e cadeias de dependências explícitas/temporais entre spans irmãos para destacar exatamente `criticalPathSpanIds` no `TraceFlamegraphCanvas`.
- `computePercentiles()` calcula `minMs`, `maxMs`, `avgMs`, `P50`, `P95` e `P99` via interpolação linear sobre estatísticas de ordem.

---

## 🧪 Suíte de Verificação Matemática (`test-nexus.ts`)

Todas as garantias acima são provadas sem *mocks* superficiais usando `node:assert/strict` na suíte `test-nexus.ts` (`npm run verify`):

| Prova | Invariante Verificado em `test-nexus.ts` |
| :--- | :--- |
| **Prova 1** | **Kahn DAG & Ciclos**: particiona o diamante `A -> [B, C] -> D` em exatamente **3 ondas** `[A] -> [B, C] -> [D]`; injeta `D -> A` e comprova captura via `DagCycleError` com trilha fechada `A -> B -> D -> A` (excluindo nós prefixo acíclicos como `ROOT`). |
| **Prova 2** | **Circuit Breaker FSM**: injeta $N=3$ falhas no provedor primário (`anthropic`), confirma transição `CLOSED -> OPEN`, valida **3 failovers zero-touch** com 0 chamadas ao primário bloqueado, avança o relógio determinístico em `+10001ms` (`OPEN -> HALF_OPEN`) e restaura `CLOSED` na primeira sonda saudável. |
| **Prova 3** | **Token Bucket $\Delta t$**: testa `cap=10, rate=4/s`, drena 100%, valida `retryAfterMs=250ms` no balde vazio, avança exatamente `dt=625ms` provando reposição exata de `2.5` tokens, valida rejeição proporcional (`retryAfterMs=125ms` para déficit de `0.5`) e *clamping* estrito na capacidade máxima. |
| **Prova 4** | **Cache Semântico & FinOps**: garante hashes FNV-1a distintos para consultas parafraseadas, comprova *hit* vetorial com similaridade de cosseno `>= 0.92` (`sim=0.9697`), custo `$0.00`, latência `< 1ms`, créditos no `FinOpsLedger` e ausência de falso positivo em prompt não relacionado. |
| **Prova 5** | **OpenTelemetry & Caminho Crítico**: executa `autonomous-feature-release` end-to-end, valida `traceId` 128-bit, **12 spans** (`1 root + 5 waves + 6 nodes`), consistência `startTimeUs`/`durationUs`, DAG acíclico de `parentSpanId`, barras normalizadas de `TraceWaterfall`, `criticalPathSpanIds` não vazio e integridade dos 8 módulos do `EcosystemRegistry`. |

Saída verificada de `npm run verify`:

```text
> nexus-os@1.0.0 verify
> npx tsx test-nexus.ts

[Proof 1] Kahn DAG Parallelism: 3 waves [A] -> [B, C] -> [D]; cycle D->A caught via DagCycleError (A -> B -> D -> A)
[Proof 2] Circuit Breaker FSM: CLOSED -> OPEN (N=3) -> 3 zero-touch failovers -> HALF_OPEN (+10001ms) -> CLOSED
[Proof 3] Token Bucket Math: cap=10, rate=4/s, dt=625ms refilled 2.5 tokens, empty retryAfterMs=250ms
[Proof 4] Semantic Cache & FinOps: sim=0.9697, hitCost=$0.00, hitLatency=0.05ms, ledgerSaved=$0.000552 (56 tokens)
[Proof 5] OpenTelemetry Trace: traceId=a3896b56fb8ece155b779760c56af38e, spans=12, criticalPath=11 spans, totalDuration=17.25ms
[PASS] ALL 5 NEXUS CONTROL PLANE & DAG ORCHESTRATION PROOFS VERIFIED
```

---

## 🚀 Quickstart

### Pré-requisitos
- **Node.js 18+** (recomendado Node.js 20 LTS) e **npm**

### Instalação, Verificação e Execução

```bash
# 1. Clonar o repositório
git clone https://github.com/massabtw/nexus-os.git
cd nexus-os

# 2. Instalar dependências
npm install

# 3. Executar as 5 provas matemáticas e de sistemas do kernel
npm run verify

# 4. Compilar a aplicação Next.js para produção
npm run build

# 5. Iniciar em modo desenvolvimento (http://localhost:3000)
npm run dev

# Ou iniciar o servidor de produção após o build
npm start
```

| Script | Comando subjacente | Finalidade |
| :--- | :--- | :--- |
| `npm run verify` | `npx tsx test-nexus.ts` | Executa as 5 provas determinísticas com `node:assert/strict` |
| `npm run build` | `next build` | Compila rotas, bundle React/Canvas e checagem de tipos Next.js |
| `npm run dev` | `next dev` | Sobe o Cockpit 60fps com hot-reload em `http://localhost:3000` |
| `npm start` | `next start` | Sobe o servidor Next.js otimizado para produção |

---

## 📁 Estrutura do Projeto

```text
nexus-os/
├── package.json                          # Scripts (dev, build, start, verify) e dependências
├── next.config.mjs                       # Configuração do Next.js 14
├── tailwind.config.ts                    # Paleta tática dark-first e tema do Cockpit
├── tsconfig.json                         # Configuração TypeScript estrita (@/* -> ./src/*)
├── test-nexus.ts                         # Suíte de 5 provas matemáticas e de sistemas do kernel
└── src/
    ├── app/
    │   ├── globals.css                   # Grid tático, scrollbars e utilitários visuais
    │   ├── layout.tsx                    # Metadata e RootLayout dark mode
    │   └── page.tsx                      # Cockpit principal: Control Plane, Registry, Feed & Inspector
    ├── components/
    │   ├── EcosystemMeshCanvas.tsx       # Topologia orbital em HTML5 2D Canvas a 60fps
    │   ├── FinOpsAndBreakerPanel.tsx     # Painel FinOps, Circuit Breakers, Token Buckets & Cache
    │   ├── TraceFlamegraphCanvas.tsx     # Flamegraph OpenTelemetry com caminho crítico em DP
    │   └── DagBuilderModal.tsx           # Construtor DAG visual, Registro customizado e Exportador JSON
    └── kernel/
        ├── types.ts                      # Contratos de tipos do Control Plane, DAG, FinOps e OTel
        ├── ecosystemRegistry.ts          # 8 módulos integrados, 4 pipelines preset e exportadores
        ├── resilienceGateway.ts          # CircuitBreaker, TokenBucket, Cache 128-D e FinOps routing
        ├── finopsAndTelemetry.ts         # FinOpsLedger, percentis P50/P95/P99 e OtelTraceAggregator
        ├── dagOrchestrator.ts            # Ordenação de Kahn, DFS 3 cores, ondas paralelas e retry
        └── controlPlane.ts               # NexusControlPlane (fachada unificada + telemetry seeding)
```

---

## 👤 Autor e Licença

- **Autor:** [`massabtw`](https://github.com/massabtw)
- **Repositório:** [https://github.com/massabtw/nexus-os](https://github.com/massabtw/nexus-os)
- **Projeto:** Uso privado / portfólio de engenharia de sistemas de IA soberana (`"private": true` em `package.json`).
