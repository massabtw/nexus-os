/**
 * Nexus OS Sovereign AI Control Plane — Resilience Gateway & Semantic Cache Engine
 *
 * 100% Pure TypeScript (zero Node built-in imports; safe for Next.js client bundles & tsx):
 * - CircuitBreaker state machine (CLOSED -> OPEN -> HALF_OPEN -> CLOSED) with rolling window & cooldown
 * - TokenBucketRateLimiter with exact continuous delta-t refill
 * - Pure-TS 64-bit FNV-1a canonical hashing & 128-dim synonym/trigram semantic embeddings
 * - DEFAULT_MODEL_CATALOG across anthropic, openai, google, deepseek, groq, ollama
 * - ResilienceGateway (alias SemanticGateway) with FinOps policy routing & zero-downtime failover
 */

import type {
  BreakerTransitionEvent,
  CircuitBreakerConfig,
  CircuitBreakerSnapshot,
  CircuitState,
  FinOpsPolicy,
  GatewayDecision,
  GatewayRequest,
  ModelProfile,
  ProviderId,
  RoutingOutcome,
  SemanticCacheEntry,
  TokenBucketConfig,
  TokenBucketSnapshot,
  TokenConsumeResult,
} from './types';

// ============================================================================
// Pure-TS Utilities (Deterministic Hashing, IDs, Text Normalization)
// ============================================================================

const FNV1A_OFFSET_64 = 0xcbf29ce484222325n;
const FNV1A_PRIME_64 = 0x00000100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

const FNV1A_OFFSET_32 = 0x811c9dc5;
const FNV1A_PRIME_32 = 0x01000193;

const EMBEDDING_DIMS = 128;

let monotonicIdSeq = 0;

function generateId(prefix: string, now: number): string {
  monotonicIdSeq += 1;
  const rand = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .padStart(4, '0');
  return `${prefix}_${now.toString(36)}_${monotonicIdSeq.toString(36)}_${rand}`;
}

function encodeUtf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0xd800 || code >= 0xe000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      i += 1;
      const next = i < input.length ? input.charCodeAt(i) : 0;
      const cp = 0x10000 + (((code & 0x3ff) << 10) | (next & 0x3ff));
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function fnv1a32(input: string, seed = FNV1A_OFFSET_32): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, FNV1A_PRIME_32) >>> 0;
    const hi = (input.charCodeAt(i) >>> 8) & 0xff;
    if (hi !== 0) {
      hash ^= hi;
      hash = Math.imul(hash, FNV1A_PRIME_32) >>> 0;
    }
  }
  return hash >>> 0;
}

/**
 * Computes a deterministic 64-bit FNV-1a hexadecimal digest over canonicalized prompt text.
 */
export function canonicalPromptHash(text: string): string {
  const canonical = text.trim().toLowerCase().replace(/\s+/g, ' ');
  const bytes = encodeUtf8Bytes(canonical);
  let hash = FNV1A_OFFSET_64;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * FNV1A_PRIME_64) & MASK_64;
  }
  return hash.toString(16).padStart(16, '0');
}

// ============================================================================
// Pure-TS Semantic Embedding & Cosine Similarity Engine
// ============================================================================

const STOPWORDS = new Set<string>([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'must', 'shall', 'can', 'of', 'in', 'to',
  'for', 'with', 'on', 'at', 'from', 'by', 'about', 'as', 'into',
  'through', 'during', 'before', 'after', 'above', 'below', 'between',
  'out', 'off', 'over', 'under', 'again', 'further', 'then', 'once',
  'here', 'there', 'when', 'where', 'why', 'how', 'all', 'any', 'both',
  'each', 'few', 'more', 'most', 'other', 'some', 'such', 'only', 'own',
  'same', 'so', 'than', 'too', 'very', 'just', 'please', 'help', 'me',
  'tell', 'give', 'show', 'need', 'want', 'using', 'use', 'used', 'this',
  'that', 'these', 'those', 'it', 'its', 'we', 'our', 'you', 'your',
  'i', 'my', 'they', 'their', 'and', 'or', 'but', 'if', 'while',
  'across', 'against', 'make', 'sure', 'also', 'well', 'via', 'way',
  'best', 'approach', 'steps', 'step', 'procedure', 'method', 'currently',
  'actually', 'really', 'basically', 'inside', 'within', 'give', 'take',
]);

const PHRASE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bspeed\s+up\b/g, 'optimize'],
  [/\bfast(?:er)?\s+up\b/g, 'optimize'],
  [/\bsql\s+server\b/g, 'sqlserver'],
  [/\bpostgres(?:ql)?\b/g, 'postgres'],
  [/\brest(?:ful)?\s+(?:api|endpoint)s?\b/g, 'api endpoint'],
  [/\bunit\s+tests?\b/g, 'unittest'],
  [/\bzero[\s-]+downtime\b/g, 'zerodowntime'],
  [/\bno[\s-]+downtime\b/g, 'zerodowntime'],
  [/\bcircuit[\s-]+breakers?\b/g, 'circuitbreaker'],
  [/\brate[\s-]+limit(?:er|ing|s)?\b/g, 'ratelimit'],
  [/\bsemantic[\s-]+(?:cach(?:e|ing)|memoiz(?:e|ing|ation))\b/g, 'semantic cache'],
  [/\bblast[\s-]+radius\b/g, 'blastradius'],
  [/\bstack[\s-]+traces?\b/g, 'stacktrace'],
  [/\btoken[\s-]+buckets?\b/g, 'tokenbucket'],
  [/\b(?:jwt|oauth|bearer|access|auth)\s+tokens?\b/g, 'auth'],
  [/\btoken\s+(?:verif(?:y|ication)|validat(?:e|ion)|expir(?:y|ation))\b/g, 'auth verify'],
  [/\bc\s*#(?=\s|$|[.,!?;:])/g, 'dotnet'],
  [/\bcsharp\b/g, 'dotnet'],
  [/(^|\s)\.net\b/g, '$1dotnet'],
  [/\b(?:high|bad|poor)\s+latency\b/g, 'slow'],
];

const SYNONYM_GROUPS: Record<string, string[]> = {
  optimize: [
    'optimize', 'optimiz', 'tune', 'tun', 'tuning', 'speedup', 'accelerate',
    'accelerat', 'faster', 'streamline', 'streamlin', 'boost', 'improve',
    'improv', 'refactor', 'efficiency', 'efficient', 'perf', 'performance',
  ],
  slow: ['slow', 'sluggish', 'lagging', 'lag', 'bottleneck', 'latency'],
  query: ['query', 'queri', 'queries', 'statement', 'statements'],
  verify: [
    'check', 'verify', 'verifi', 'verification', 'audit', 'inspect',
    'validate', 'validat', 'validation', 'review', 'lint', 'scan',
  ],
  analyze: [
    'analyze', 'analys', 'analyse', 'diagnose', 'diagnos', 'autopsy',
    'investigate', 'investigat', 'debug', 'troubleshoot', 'profile', 'profil',
  ],
  error: [
    'error', 'errors', 'exception', 'exceptions', 'failure', 'failures',
    'fail', 'fault', 'faults', 'crash', 'crashes', 'bug', 'bugs',
    'defect', 'defects', 'incident', 'incidents', 'issue', 'issues',
  ],
  cache: [
    'cache', 'cach', 'caching', 'cached', 'memoize', 'memoiz',
    'memoization', 'memoisation',
  ],
  create: [
    'build', 'create', 'creat', 'generate', 'generat', 'write', 'writ',
    'implement', 'scaffold', 'construct', 'forge', 'develop', 'author',
  ],
  fix: [
    'fix', 'repair', 'resolve', 'resolv', 'patch', 'remediate', 'remediat',
    'heal', 'mitigate', 'mitigat',
  ],
  explain: [
    'explain', 'describe', 'describ', 'summarize', 'summariz', 'summary',
    'overview', 'clarify', 'clarifi', 'outline', 'walkthrough', 'detail',
  ],
  deploy: [
    'deploy', 'deployment', 'release', 'releas', 'rollout', 'ship', 'publish',
  ],
  rollback: ['rollback', 'revert', 'downgrade', 'undo'],
  telemetry: [
    'monitor', 'observe', 'observ', 'observability', 'telemetry', 'trace',
    'trac', 'tracing', 'metric', 'metrics', 'otel', 'opentelemetry',
  ],
  failover: [
    'failover', 'fallback', 'reroute', 'rerout', 'resilience', 'resilient',
    'recover', 'recoveri', 'recovery',
  ],
  finops: [
    'cost', 'costs', 'pricing', 'price', 'spend', 'spending', 'budget',
    'finops', 'expense', 'billing', 'savings', 'save',
  ],
  user: [
    'user', 'users', 'customer', 'customers', 'client', 'clients',
    'account', 'accounts',
  ],
  service: [
    'service', 'services', 'microservice', 'microservices', 'daemon',
    'worker', 'workers', 'backend',
  ],
  api: ['api', 'apis', 'endpoint', 'endpoints', 'route', 'routes'],
  repo: ['repo', 'repos', 'repository', 'repositories', 'codebase'],
  auth: [
    'auth', 'authenticate', 'authenticat', 'authentication', 'authorize',
    'authoriz', 'authorization', 'login', 'jwt', 'oauth', 'credential',
  ],
  compress: [
    'compress', 'compression', 'prune', 'prun', 'pruning', 'compact',
    'shrink', 'reduce', 'reduc', 'diet', 'trim',
  ],
  pipeline: [
    'pipeline', 'pipelines', 'dag', 'workflow', 'workflows', 'orchestrate',
    'orchestrat', 'orchestration', 'topology',
  ],
  kubernetes: ['kubernetes', 'k8s', 'pod', 'pods', 'helm'],
  typescript: ['typescript', 'ts', 'tsx'],
  javascript: ['javascript', 'js', 'jsx'],
  dotnet: ['dotnet', 'csharp', 'aspnet'],
  database: ['database', 'databases', 'db', 'dbs'],
  remove: ['delete', 'delet', 'remove', 'remov', 'drop', 'purge', 'clear'],
  update: ['update', 'updat', 'modify', 'modifi', 'edit', 'change', 'alter'],
  fetch: ['fetch', 'retrieve', 'retriev', 'lookup', 'load', 'read'],
  work: ['work', 'works', 'operate', 'operat', 'operates', 'behave', 'behav', 'function'],
  security: ['security', 'secure', 'vulnerability', 'vulnerabilities', 'vuln', 'injection'],
};

const SYNONYM_LOOKUP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [canonical, variants] of Object.entries(SYNONYM_GROUPS)) {
    map.set(canonical, canonical);
    for (const variant of variants) {
      map.set(variant, canonical);
    }
  }
  return map;
})();

function stemToken(token: string): string {
  if (token.length <= 4) {
    return token;
  }
  let word = token;
  if (word.endsWith('ational') && word.length > 8) {
    word = `${word.slice(0, -5)}e`;
  } else if (word.endsWith('ization') && word.length > 8) {
    word = `${word.slice(0, -5)}e`;
  } else if (word.endsWith('fulness') && word.length > 8) {
    word = word.slice(0, -4);
  } else if (word.endsWith('iveness') && word.length > 8) {
    word = word.slice(0, -4);
  } else if (word.endsWith('ities') && word.length > 6) {
    word = `${word.slice(0, -3)}y`;
  } else if (word.endsWith('ies') && word.length > 5) {
    word = `${word.slice(0, -3)}y`;
  } else if (word.endsWith('ied') && word.length > 5) {
    word = `${word.slice(0, -3)}y`;
  } else if (word.endsWith('ation') && word.length > 7) {
    word = word.slice(0, -5);
  } else if (word.endsWith('ment') && word.length > 7) {
    word = word.slice(0, -4);
  } else if (word.endsWith('ness') && word.length > 7) {
    word = word.slice(0, -4);
  } else if (word.endsWith('ings') && word.length > 6) {
    word = word.slice(0, -4);
  } else if (word.endsWith('ing') && word.length > 5) {
    word = word.slice(0, -3);
  } else if ((word.endsWith('able') || word.endsWith('ible')) && word.length > 7) {
    word = word.slice(0, -4);
  } else if (word.endsWith('ed') && word.length > 5) {
    word = word.slice(0, -2);
  } else if (word.endsWith('ly') && word.length > 5) {
    word = word.slice(0, -2);
  } else if (
    (word.endsWith('shes') ||
      word.endsWith('ches') ||
      word.endsWith('xes') ||
      word.endsWith('zes') ||
      word.endsWith('ses')) &&
    word.length > 5
  ) {
    word = word.slice(0, -2);
  } else if (
    word.endsWith('s') &&
    !word.endsWith('ss') &&
    !word.endsWith('us') &&
    !word.endsWith('is') &&
    word.length > 4
  ) {
    word = word.slice(0, -1);
  }
  return word;
}

function normalizePromptText(text: string): string {
  let normalized = text.toLowerCase();
  for (const [pattern, replacement] of PHRASE_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }
  normalized = normalized.replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
  return normalized;
}

function extractCanonicalTokens(text: string): string[] {
  const normalized = normalizePromptText(text);
  if (!normalized) {
    return [];
  }
  const rawTokens = normalized.split(' ');
  const result: string[] = [];

  for (const raw of rawTokens) {
    if (!raw || STOPWORDS.has(raw)) {
      continue;
    }
    const directSyn = SYNONYM_LOOKUP.get(raw);
    if (directSyn) {
      result.push(directSyn);
      continue;
    }
    const stemmed = stemToken(raw);
    if (STOPWORDS.has(stemmed)) {
      continue;
    }
    const stemmedSyn = SYNONYM_LOOKUP.get(stemmed);
    result.push(stemmedSyn ?? stemmed);
  }

  return result;
}

/**
 * Computes a deterministic 128-dimensional L2-normalized semantic embedding vector
 * using lowercase/punctuation normalization, engineering synonym canonicalization,
 * suffix stemming, and signed feature hashing over unigrams and overlapping 3-char trigrams.
 */
export function computeSemanticEmbedding(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIMS).fill(0);
  const tokens = extractCanonicalTokens(text);

  if (tokens.length === 0) {
    return vec;
  }

  const termCounts = new Map<string, number>();
  for (const token of tokens) {
    termCounts.set(token, (termCounts.get(token) ?? 0) + 1);
  }

  const addFeature = (feature: string, weight: number): void => {
    const h1 = fnv1a32(feature, 0x811c9dc5);
    const h2 = fnv1a32(feature, 0x9e3779b9);
    const bucket = h1 & (EMBEDDING_DIMS - 1);
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vec[bucket] += sign * weight;
  };

  for (const [token, count] of termCounts.entries()) {
    const tfWeight = 1 + 0.15 * Math.log(count);
    addFeature(`u:${token}`, 3.0 * tfWeight);

    const padded = `^${token}$`;
    if (padded.length < 3) {
      addFeature(`t:${padded}`, 0.45 * tfWeight);
    } else {
      for (let i = 0; i <= padded.length - 3; i += 1) {
        const trigram = padded.slice(i, i + 3);
        addFeature(`t:${trigram}`, 0.45 * tfWeight);
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < EMBEDDING_DIMS; i += 1) {
    normSq += vec[i] * vec[i];
  }
  if (normSq === 0) {
    return vec;
  }

  const invNorm = 1 / Math.sqrt(normSq);
  for (let i = 0; i < EMBEDDING_DIMS; i += 1) {
    vec[i] *= invNorm;
  }

  return vec;
}

function isZeroVector(vec: number[]): boolean {
  for (let i = 0; i < vec.length; i += 1) {
    if (vec[i] !== 0) {
      return false;
    }
  }
  return true;
}

/**
 * Computes cosine similarity in [-1, 1] between two numeric embedding vectors.
 * Rejects vector dimension mismatches and non-finite components.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new RangeError(
      `Vector dimension mismatch: cannot compute cosine similarity for lengths ${a.length} and ${b.length}`
    );
  }
  if (a.length === 0) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = a[i];
    const vb = b[i];
    if (!Number.isFinite(va) || !Number.isFinite(vb)) {
      throw new RangeError(`Non-finite embedding value at index ${i}`);
    }
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) {
    return 0;
  }
  const sim = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  return Math.max(-1, Math.min(1, sim));
}

// ============================================================================
// 1. CircuitBreaker
// ============================================================================

export class CircuitBreakerOpenError extends Error {
  public readonly key: string;
  public readonly state: CircuitState;
  public readonly nextAttemptAt: number | null;

  constructor(key: string, state: CircuitState, nextAttemptAt: number | null) {
    super(
      `CircuitBreaker "${key}" rejected execution (state=${state}${
        nextAttemptAt !== null ? `, nextAttemptAt=${nextAttemptAt}` : ''
      })`
    );
    this.name = 'CircuitBreakerOpenError';
    this.key = key;
    this.state = state;
    this.nextAttemptAt = nextAttemptAt;
  }
}

const DEFAULT_BREAKER_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 3,
  successThreshold: 1,
  resetTimeoutMs: 15_000,
  cooldownMs: 15_000,
  halfOpenMaxCalls: 3,
  rollingWindowMs: 60_000,
};

export class CircuitBreaker {
  public readonly key: string;
  private config: CircuitBreakerConfig;
  private nowFn: () => number;

  private state: CircuitState = 'CLOSED';
  private failureTimestamps: number[] = [];
  private failureCount = 0;
  private successCount = 0;
  private halfOpenCalls = 0;
  private inFlightHalfOpen = 0;

  private totalCalls = 0;
  private totalFailures = 0;
  private totalRejected = 0;
  private lastFailureAt: number | null = null;
  private lastSuccessAt: number | null = null;
  private openedAt: number | null = null;

  private transitions: BreakerTransitionEvent[] = [];

  constructor(
    key: string,
    config?: Partial<CircuitBreakerConfig>,
    nowFn?: () => number
  ) {
    this.key = key;
    this.nowFn = nowFn ?? (() => Date.now());
    const effectiveCooldownMs = Math.max(
      0,
      config?.cooldownMs ?? config?.resetTimeoutMs ?? DEFAULT_BREAKER_CONFIG.resetTimeoutMs
    );
    this.config = {
      failureThreshold: Math.max(
        1,
        Math.floor(config?.failureThreshold ?? DEFAULT_BREAKER_CONFIG.failureThreshold)
      ),
      successThreshold: Math.max(
        1,
        Math.floor(config?.successThreshold ?? DEFAULT_BREAKER_CONFIG.successThreshold)
      ),
      resetTimeoutMs: effectiveCooldownMs,
      cooldownMs: effectiveCooldownMs,
      halfOpenMaxCalls: Math.max(
        1,
        Math.floor(config?.halfOpenMaxCalls ?? DEFAULT_BREAKER_CONFIG.halfOpenMaxCalls)
      ),
      rollingWindowMs: Math.max(
        0,
        config?.rollingWindowMs ?? DEFAULT_BREAKER_CONFIG.rollingWindowMs ?? 60_000
      ),
    };
  }

  public setNowFn(nowFn: () => number): void {
    this.nowFn = nowFn;
  }

  private getEffectiveCooldownMs(): number {
    return this.config.cooldownMs ?? this.config.resetTimeoutMs;
  }

  private pruneFailures(now: number): void {
    const windowMs = this.config.rollingWindowMs ?? 0;
    if (windowMs <= 0) {
      const cap = Math.max(this.config.failureThreshold, 256);
      if (this.failureTimestamps.length > cap) {
        this.failureTimestamps = this.failureTimestamps.slice(-cap);
      }
      return;
    }
    const cutoff = now - windowMs;
    if (this.failureTimestamps.length > 0 && this.failureTimestamps[0] < cutoff) {
      this.failureTimestamps = this.failureTimestamps.filter((ts) => ts >= cutoff);
    }
  }

  private recordTransition(
    fromState: CircuitState,
    toState: CircuitState,
    reason: string,
    failureCount: number,
    timestamp: number
  ): void {
    if (fromState === toState) {
      return;
    }
    this.transitions.push({
      id: generateId('brk', timestamp),
      key: this.key,
      fromState,
      toState,
      reason,
      failureCount,
      timestamp,
    });
    if (this.transitions.length > 500) {
      this.transitions = this.transitions.slice(-500);
    }
  }

  private advanceState(now: number): void {
    if (this.state === 'OPEN' && this.openedAt !== null) {
      const elapsed = now - this.openedAt;
      if (elapsed >= this.getEffectiveCooldownMs()) {
        const prev = this.state;
        this.state = 'HALF_OPEN';
        this.successCount = 0;
        this.halfOpenCalls = 0;
        this.inFlightHalfOpen = 0;
        this.failureTimestamps = [];
        this.failureCount = 0;
        this.recordTransition(
          prev,
          'HALF_OPEN',
          `Cooldown (${this.getEffectiveCooldownMs()}ms) elapsed; probing recovery`,
          0,
          now
        );
      }
    } else if (this.state === 'CLOSED') {
      this.pruneFailures(now);
      this.failureCount = this.failureTimestamps.length;
    }
  }

  public getState(nowMs?: number): CircuitState {
    const now = nowMs ?? this.nowFn();
    this.advanceState(now);
    return this.state;
  }

  public canExecute(nowMs?: number): boolean {
    const now = nowMs ?? this.nowFn();
    this.advanceState(now);
    if (this.state === 'CLOSED') {
      return true;
    }
    if (this.state === 'HALF_OPEN') {
      return this.inFlightHalfOpen < this.config.halfOpenMaxCalls;
    }
    return false;
  }

  public recordSuccess(nowMs?: number): CircuitBreakerSnapshot {
    return this.recordSuccessInternal(nowMs, false);
  }

  private recordSuccessInternal(
    nowMs: number | undefined,
    fromExecute: boolean
  ): CircuitBreakerSnapshot {
    const now = nowMs ?? this.nowFn();
    this.advanceState(now);
    this.totalCalls += 1;
    this.lastSuccessAt = now;

    if (this.state === 'HALF_OPEN') {
      if (!fromExecute) {
        this.halfOpenCalls += 1;
      }
      this.successCount += 1;
      if (this.successCount >= this.config.successThreshold) {
        this.state = 'CLOSED';
        this.failureTimestamps = [];
        this.failureCount = 0;
        this.successCount = 0;
        this.halfOpenCalls = 0;
        this.inFlightHalfOpen = 0;
        this.openedAt = null;
        this.recordTransition(
          'HALF_OPEN',
          'CLOSED',
          `Probe threshold met (${this.config.successThreshold} success)`,
          0,
          now
        );
      }
    } else if (this.state === 'CLOSED') {
      this.pruneFailures(now);
      this.failureCount = this.failureTimestamps.length;
    }

    return this.buildSnapshot();
  }

  public recordFailure(reason = 'Operation failed', nowMs?: number): CircuitBreakerSnapshot {
    return this.recordFailureInternal(reason, nowMs, false);
  }

  private recordFailureInternal(
    reason: string,
    nowMs: number | undefined,
    fromExecute: boolean
  ): CircuitBreakerSnapshot {
    const now = nowMs ?? this.nowFn();
    this.advanceState(now);
    this.totalCalls += 1;
    this.totalFailures += 1;
    this.lastFailureAt = now;

    if (this.state === 'HALF_OPEN') {
      if (!fromExecute) {
        this.halfOpenCalls += 1;
      }
      this.state = 'OPEN';
      this.openedAt = now;
      this.successCount = 0;
      this.halfOpenCalls = 0;
      this.inFlightHalfOpen = 0;
      this.failureTimestamps = [now];
      this.failureCount = 1;
      this.recordTransition('HALF_OPEN', 'OPEN', reason, 1, now);
    } else if (this.state === 'OPEN') {
      this.openedAt = now;
      this.failureTimestamps.push(now);
      this.pruneFailures(now);
      this.failureCount = this.failureTimestamps.length;
    } else {
      this.failureTimestamps.push(now);
      this.pruneFailures(now);
      this.failureCount = this.failureTimestamps.length;
      if (this.failureCount >= this.config.failureThreshold) {
        this.state = 'OPEN';
        this.openedAt = now;
        this.successCount = 0;
        this.halfOpenCalls = 0;
        this.inFlightHalfOpen = 0;
        this.recordTransition('CLOSED', 'OPEN', reason, this.failureCount, now);
      }
    }

    return this.buildSnapshot();
  }

  public async execute<T>(fn: () => Promise<T> | T, nowMs?: number): Promise<T> {
    const startNow = nowMs ?? this.nowFn();
    this.advanceState(startNow);

    if (this.state === 'OPEN') {
      this.totalRejected += 1;
      const nextAttemptAt =
        this.openedAt !== null ? this.openedAt + this.getEffectiveCooldownMs() : null;
      throw new CircuitBreakerOpenError(this.key, this.state, nextAttemptAt);
    }

    let acquiredHalfOpen = false;
    if (this.state === 'HALF_OPEN') {
      if (this.inFlightHalfOpen >= this.config.halfOpenMaxCalls) {
        this.totalRejected += 1;
        throw new CircuitBreakerOpenError(this.key, this.state, startNow);
      }
      this.inFlightHalfOpen += 1;
      this.halfOpenCalls += 1;
      acquiredHalfOpen = true;
    }

    try {
      const result = await fn();
      const endNow = nowMs !== undefined ? nowMs : this.nowFn();
      if (acquiredHalfOpen) {
        this.inFlightHalfOpen = Math.max(0, this.inFlightHalfOpen - 1);
      }
      this.recordSuccessInternal(endNow, true);
      return result;
    } catch (err) {
      const endNow = nowMs !== undefined ? nowMs : this.nowFn();
      if (acquiredHalfOpen) {
        this.inFlightHalfOpen = Math.max(0, this.inFlightHalfOpen - 1);
      }
      const message = err instanceof Error ? err.message : String(err);
      this.recordFailureInternal(message, endNow, true);
      throw err;
    }
  }

  public trip(reason = 'Manual circuit trip', nowMs?: number): CircuitBreakerSnapshot {
    const now = nowMs ?? this.nowFn();
    this.advanceState(now);
    const prev = this.state;
    this.state = 'OPEN';
    this.openedAt = now;
    this.successCount = 0;
    this.halfOpenCalls = 0;
    this.inFlightHalfOpen = 0;
    this.failureCount = Math.max(this.failureCount, this.config.failureThreshold);
    if (prev !== 'OPEN') {
      this.recordTransition(prev, 'OPEN', reason, this.failureCount, now);
    }
    return this.buildSnapshot();
  }

  public reset(nowMs?: number): CircuitBreakerSnapshot {
    const now = nowMs ?? this.nowFn();
    const prev = this.state;
    this.state = 'CLOSED';
    this.failureTimestamps = [];
    this.failureCount = 0;
    this.successCount = 0;
    this.halfOpenCalls = 0;
    this.inFlightHalfOpen = 0;
    this.openedAt = null;
    if (prev !== 'CLOSED') {
      this.recordTransition(prev, 'CLOSED', 'Manual circuit reset', 0, now);
    }
    return this.buildSnapshot();
  }

  public getSnapshot(nowMs?: number): CircuitBreakerSnapshot {
    const now = nowMs ?? this.nowFn();
    this.advanceState(now);
    return this.buildSnapshot();
  }

  public getTransitions(): BreakerTransitionEvent[] {
    return this.transitions.map((t) => ({ ...t }));
  }

  private buildSnapshot(): CircuitBreakerSnapshot {
    const nextAttemptAt =
      this.state === 'OPEN' && this.openedAt !== null
        ? this.openedAt + this.getEffectiveCooldownMs()
        : null;
    return {
      key: this.key,
      state: this.state,
      failureCount: this.failureCount,
      successCount: this.successCount,
      halfOpenCalls: this.halfOpenCalls,
      totalCalls: this.totalCalls,
      totalFailures: this.totalFailures,
      totalRejected: this.totalRejected,
      lastFailureAt: this.lastFailureAt,
      lastSuccessAt: this.lastSuccessAt,
      openedAt: this.openedAt,
      nextAttemptAt,
      config: { ...this.config },
    };
  }
}

// ============================================================================
// 2. TokenBucketRateLimiter
// ============================================================================

export class TokenBucketRateLimiter {
  public readonly key: string;
  private readonly capacity: number;
  private readonly effectiveRate: number;
  private readonly initialTokens: number;
  private nowFn: () => number;

  private tokens: number;
  private lastRefillAt: number;
  private totalConsumed = 0;
  private totalRejected = 0;

  constructor(
    key: string,
    config: TokenBucketConfig,
    nowFn?: () => number
  ) {
    this.key = key;
    this.nowFn = nowFn ?? (() => Date.now());
    const capRaw = Number.isFinite(config.capacity) ? config.capacity : 0;
    const rateRaw = config.refillTokensPerSec ?? config.refillRatePerSec;
    const rateFinite = Number.isFinite(rateRaw) ? rateRaw : 0;
    this.capacity = Math.max(0, capRaw);
    this.effectiveRate = Math.max(0, rateFinite);
    this.initialTokens =
      config.initialTokens !== undefined && Number.isFinite(config.initialTokens)
        ? Math.min(this.capacity, Math.max(0, config.initialTokens))
        : this.capacity;
    this.tokens = this.initialTokens;
    this.lastRefillAt = this.nowFn();
  }

  public setNowFn(nowFn: () => number): void {
    this.nowFn = nowFn;
  }

  public refill(nowMs?: number): TokenBucketSnapshot {
    const now = nowMs ?? this.nowFn();
    if (now > this.lastRefillAt) {
      const elapsedMs = now - this.lastRefillAt;
      const added = (elapsedMs / 1000) * this.effectiveRate;
      this.tokens = Math.min(this.capacity, this.tokens + added);
      this.lastRefillAt = now;
    }
    return this.buildSnapshot();
  }

  public consume(tokens = 1, nowMs?: number): TokenConsumeResult {
    if (Number.isNaN(tokens) || tokens < 0) {
      throw new RangeError(
        `TokenBucketRateLimiter "${this.key}" requires a non-negative finite token count, got ${tokens}`
      );
    }
    const now = nowMs ?? this.nowFn();
    this.refill(now);

    if (!Number.isFinite(tokens)) {
      this.totalRejected += 1;
      return {
        allowed: false,
        requested: tokens,
        remainingTokens: this.tokens,
        retryAfterMs: 60_000,
        snapshot: this.buildSnapshot(),
      };
    }

    const requested = tokens;
    if (requested > this.capacity || this.tokens + 1e-9 < requested) {
      this.totalRejected += 1;
      const deficit = Math.max(0, requested - this.tokens);
      const retryAfterMs =
        this.effectiveRate > 0 ? Math.ceil((deficit / this.effectiveRate) * 1000) : 60_000;
      return {
        allowed: false,
        requested,
        remainingTokens: this.tokens,
        retryAfterMs,
        snapshot: this.buildSnapshot(),
      };
    }

    this.tokens = Math.max(0, Math.min(this.capacity, this.tokens - requested));
    this.totalConsumed += requested;
    return {
      allowed: true,
      requested,
      remainingTokens: this.tokens,
      retryAfterMs: 0,
      snapshot: this.buildSnapshot(),
    };
  }

  public getSnapshot(nowMs?: number): TokenBucketSnapshot {
    return this.refill(nowMs);
  }

  public reset(nowMs?: number): TokenBucketSnapshot {
    const now = nowMs ?? this.nowFn();
    this.tokens = this.initialTokens;
    this.lastRefillAt = now;
    return this.buildSnapshot();
  }

  private buildSnapshot(): TokenBucketSnapshot {
    const utilizationPct =
      this.capacity > 0
        ? Math.max(
            0,
            Math.min(
              100,
              Math.round(((this.capacity - this.tokens) / this.capacity) * 10000) / 100
            )
          )
        : 0;
    return {
      key: this.key,
      tokens: this.tokens,
      capacity: this.capacity,
      refillRatePerSec: this.effectiveRate,
      lastRefillAt: this.lastRefillAt,
      totalConsumed: this.totalConsumed,
      totalRejected: this.totalRejected,
      utilizationPct,
    };
  }
}

// ============================================================================
// 3. Default LLM Model Catalog
// ============================================================================

export const DEFAULT_MODEL_CATALOG: ModelProfile[] = [
  {
    id: 'claude-3-5-sonnet-20241022',
    provider: 'anthropic',
    displayName: 'Claude 3.5 Sonnet',
    tier: 'FRONTIER',
    contextWindow: 200_000,
    maxOutputTokens: 8192,
    inputCostPer1kUsd: 0.003,
    outputCostPer1kUsd: 0.015,
    avgLatencyMs: 820,
    reasoningScore: 95,
    codingScore: 97,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 1000,
    rateLimitTpm: 400_000,
    enabled: true,
  },
  {
    id: 'claude-3-5-haiku-20241022',
    provider: 'anthropic',
    displayName: 'Claude 3.5 Haiku',
    tier: 'ECONOMY',
    contextWindow: 200_000,
    maxOutputTokens: 8192,
    inputCostPer1kUsd: 0.0008,
    outputCostPer1kUsd: 0.004,
    avgLatencyMs: 360,
    reasoningScore: 83,
    codingScore: 85,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 2000,
    rateLimitTpm: 600_000,
    enabled: true,
  },
  {
    id: 'gpt-4o',
    provider: 'openai',
    displayName: 'GPT-4o',
    tier: 'FRONTIER',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    inputCostPer1kUsd: 0.0025,
    outputCostPer1kUsd: 0.01,
    avgLatencyMs: 760,
    reasoningScore: 93,
    codingScore: 92,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 1500,
    rateLimitTpm: 500_000,
    enabled: true,
  },
  {
    id: 'gpt-4o-mini',
    provider: 'openai',
    displayName: 'GPT-4o Mini',
    tier: 'ECONOMY',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    inputCostPer1kUsd: 0.00015,
    outputCostPer1kUsd: 0.0006,
    avgLatencyMs: 320,
    reasoningScore: 80,
    codingScore: 81,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 4000,
    rateLimitTpm: 1_500_000,
    enabled: true,
  },
  {
    id: 'gemini-2.5-pro',
    provider: 'google',
    displayName: 'Gemini 2.5 Pro',
    tier: 'FRONTIER',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    inputCostPer1kUsd: 0.00125,
    outputCostPer1kUsd: 0.01,
    avgLatencyMs: 740,
    reasoningScore: 94,
    codingScore: 93,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 1500,
    rateLimitTpm: 1_000_000,
    enabled: true,
  },
  {
    id: 'gemini-2.0-flash',
    provider: 'google',
    displayName: 'Gemini 2.0 Flash',
    tier: 'ECONOMY',
    contextWindow: 1_000_000,
    maxOutputTokens: 8192,
    inputCostPer1kUsd: 0.0001,
    outputCostPer1kUsd: 0.0004,
    avgLatencyMs: 240,
    reasoningScore: 82,
    codingScore: 81,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 4000,
    rateLimitTpm: 2_000_000,
    enabled: true,
  },
  {
    id: 'deepseek-r1',
    provider: 'deepseek',
    displayName: 'DeepSeek R1',
    tier: 'FRONTIER',
    contextWindow: 128_000,
    maxOutputTokens: 8192,
    inputCostPer1kUsd: 0.00055,
    outputCostPer1kUsd: 0.00219,
    avgLatencyMs: 960,
    reasoningScore: 95,
    codingScore: 93,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 1000,
    rateLimitTpm: 500_000,
    enabled: true,
  },
  {
    id: 'deepseek-chat',
    provider: 'deepseek',
    displayName: 'DeepSeek V3 Chat',
    tier: 'STANDARD',
    contextWindow: 128_000,
    maxOutputTokens: 8192,
    inputCostPer1kUsd: 0.00027,
    outputCostPer1kUsd: 0.0011,
    avgLatencyMs: 490,
    reasoningScore: 87,
    codingScore: 90,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 2000,
    rateLimitTpm: 800_000,
    enabled: true,
  },
  {
    id: 'llama-3.3-70b-versatile',
    provider: 'groq',
    displayName: 'Groq Llama 3.3 70B',
    tier: 'STANDARD',
    contextWindow: 128_000,
    maxOutputTokens: 32_768,
    inputCostPer1kUsd: 0.00059,
    outputCostPer1kUsd: 0.00079,
    avgLatencyMs: 135,
    reasoningScore: 84,
    codingScore: 84,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 3000,
    rateLimitTpm: 600_000,
    enabled: true,
  },
  {
    id: 'llama-3.1-8b-instant',
    provider: 'groq',
    displayName: 'Groq Llama 3.1 8B Instant',
    tier: 'ECONOMY',
    contextWindow: 128_000,
    maxOutputTokens: 8192,
    inputCostPer1kUsd: 0.00005,
    outputCostPer1kUsd: 0.00008,
    avgLatencyMs: 75,
    reasoningScore: 73,
    codingScore: 73,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 6000,
    rateLimitTpm: 1_200_000,
    enabled: true,
  },
  {
    id: 'qwen2.5-coder:32b',
    provider: 'ollama',
    displayName: 'Ollama Qwen 2.5 Coder 32B (Local)',
    tier: 'LOCAL',
    contextWindow: 32_768,
    maxOutputTokens: 4096,
    inputCostPer1kUsd: 0,
    outputCostPer1kUsd: 0,
    avgLatencyMs: 620,
    reasoningScore: 84,
    codingScore: 88,
    supportsTools: true,
    supportsStreaming: true,
    rateLimitRpm: 120,
    rateLimitTpm: 120_000,
    enabled: true,
  },
];

const ALL_PROVIDERS: ProviderId[] = [
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'groq',
  'ollama',
];

// ============================================================================
// 4. Complexity Scorer & ResilienceGateway
// ============================================================================

const COMPLEXITY_PATTERNS: RegExp[] = [
  /\b(architect|architecture|distributed|consensus|raft|paxos|byzantine)\b/i,
  /\b(tla\+|invariant|linearizab|formal|proof|verify|verification)\b/i,
  /\b(sql|dapper|migration|schema|mvcc|wal|recovery|deadlock|index)\b/i,
  /\b(blast[\s-]?radius|expand[\s-]?and[\s-]?contract|zero[\s-]?downtime|failover)\b/i,
  /\b(concurrency|race[\s-]?condition|async|mutex|lock|atomic|thread)\b/i,
  /\b(security|vulnerability|injection|cryptograph|zero[\s-]?knowledge|schnorr)\b/i,
  /\b(dag|topological|critical[\s-]?path|schedule|orchestrat|telemetry|otel)\b/i,
];

/**
 * Computes a normalized task complexity score in [0, 100] from request characteristics.
 */
export function scoreComplexity(request: GatewayRequest): number {
  let score = 15;

  switch (request.taskType) {
    case 'reasoning':
    case 'verification':
      score += 28;
      break;
    case 'coding':
    case 'tool_use':
      score += 22;
      break;
    case 'summarization':
    case 'chat':
      score += 8;
      break;
    default:
      score += 12;
      break;
  }

  if (request.requiresTools) {
    score += 10;
  }

  const combined = `${request.systemPrompt ?? ''}\n${request.prompt}`;
  const estTokens =
    request.estimatedInputTokens ?? Math.max(1, Math.ceil(combined.length / 4));

  if (estTokens >= 4000) {
    score += 25;
  } else if (estTokens >= 1500) {
    score += 18;
  } else if (estTokens >= 500) {
    score += 10;
  } else if (estTokens >= 150) {
    score += 5;
  }

  let domainHits = 0;
  for (const pattern of COMPLEXITY_PATTERNS) {
    if (pattern.test(combined)) {
      domainHits += 1;
    }
  }
  score += Math.min(25, domainHits * 5);

  if (/```/.test(combined) || /\n\s*\d+\./.test(combined)) {
    score += 6;
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

export interface ResilienceGatewayOptions {
  nowFn?: () => number;
  models?: ModelProfile[];
  defaultBreakerConfig?: Partial<CircuitBreakerConfig>;
  defaultBucketConfig?: Partial<TokenBucketConfig>;
  cacheSimilarityThreshold?: number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  budgetRemainingFn?: () => number;
  onDecision?: (decision: GatewayDecision) => void;
}

export class ResilienceGateway {
  private nowFn: () => number;
  private models: ModelProfile[];
  private readonly defaultBreakerConfig: Partial<CircuitBreakerConfig>;
  private readonly defaultBucketConfig: TokenBucketConfig;
  private readonly cacheSimilarityThreshold: number;
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries: number;
  private budgetRemainingFn?: () => number;
  private readonly onDecision?: (decision: GatewayDecision) => void;

  private readonly breakers = new Map<string, CircuitBreaker>();
  private readonly buckets = new Map<string, TokenBucketRateLimiter>();
  private cache: SemanticCacheEntry[] = [];

  constructor(options: ResilienceGatewayOptions = {}) {
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.models = (options.models ?? DEFAULT_MODEL_CATALOG).map((m) => ({ ...m }));
    this.defaultBreakerConfig = {
      failureThreshold: 3,
      successThreshold: 1,
      resetTimeoutMs: 15_000,
      cooldownMs: 15_000,
      halfOpenMaxCalls: 3,
      rollingWindowMs: 60_000,
      ...options.defaultBreakerConfig,
    };
    this.defaultBucketConfig = {
      capacity: options.defaultBucketConfig?.capacity ?? 60,
      refillRatePerSec:
        options.defaultBucketConfig?.refillTokensPerSec ??
        options.defaultBucketConfig?.refillRatePerSec ??
        15,
      refillTokensPerSec: options.defaultBucketConfig?.refillTokensPerSec,
      initialTokens: options.defaultBucketConfig?.initialTokens,
    };
    this.cacheSimilarityThreshold = options.cacheSimilarityThreshold ?? 0.92;
    this.cacheTtlMs = options.cacheTtlMs ?? 3_600_000;
    this.maxCacheEntries = Math.max(16, options.maxCacheEntries ?? 512);
    this.budgetRemainingFn = options.budgetRemainingFn;
    this.onDecision = options.onDecision;

    const providers = new Set<ProviderId>(ALL_PROVIDERS);
    for (const model of this.models) {
      providers.add(model.provider);
    }
    for (const provider of providers) {
      this.getBreaker(provider);
      this.getBucket(provider);
    }
  }

  public setNowFn(nowFn: () => number): void {
    this.nowFn = nowFn;
    for (const breaker of this.breakers.values()) {
      breaker.setNowFn(nowFn);
    }
    for (const bucket of this.buckets.values()) {
      bucket.setNowFn(nowFn);
    }
  }

  public setBudgetRemainingFn(fn?: () => number): void {
    this.budgetRemainingFn = fn;
  }

  public getBreaker(provider: ProviderId | string): CircuitBreaker {
    let breaker = this.breakers.get(provider);
    if (!breaker) {
      breaker = new CircuitBreaker(provider, this.defaultBreakerConfig, this.nowFn);
      this.breakers.set(provider, breaker);
    }
    return breaker;
  }

  public getBreakerSnapshots(nowMs?: number): CircuitBreakerSnapshot[] {
    const snapshots: CircuitBreakerSnapshot[] = [];
    for (const breaker of this.breakers.values()) {
      snapshots.push(breaker.getSnapshot(nowMs));
    }
    return snapshots;
  }

  public tripBreaker(
    provider: ProviderId | string,
    reason = 'Manual circuit breaker trip',
    nowMs?: number
  ): CircuitBreakerSnapshot {
    return this.getBreaker(provider).trip(reason, nowMs);
  }

  public resetBreaker(
    provider: ProviderId | string,
    nowMs?: number
  ): CircuitBreakerSnapshot {
    return this.getBreaker(provider).reset(nowMs);
  }

  public getBreakerTransitions(
    provider?: ProviderId | string
  ): BreakerTransitionEvent[] {
    if (provider) {
      return this.getBreaker(provider).getTransitions();
    }
    const all: BreakerTransitionEvent[] = [];
    for (const breaker of this.breakers.values()) {
      all.push(...breaker.getTransitions());
    }
    all.sort((a, b) => a.timestamp - b.timestamp);
    return all;
  }

  public getBucket(provider: ProviderId | string): TokenBucketRateLimiter {
    let bucket = this.buckets.get(provider);
    if (!bucket) {
      bucket = new TokenBucketRateLimiter(
        provider,
        this.defaultBucketConfig,
        this.nowFn
      );
      this.buckets.set(provider, bucket);
    }
    return bucket;
  }

  public getBucketSnapshots(nowMs?: number): TokenBucketSnapshot[] {
    const snapshots: TokenBucketSnapshot[] = [];
    for (const bucket of this.buckets.values()) {
      snapshots.push(bucket.getSnapshot(nowMs));
    }
    return snapshots;
  }

  public getCacheEntries(): SemanticCacheEntry[] {
    const now = this.nowFn();
    this.pruneExpiredCache(now);
    return this.cache.map((entry) => ({
      ...entry,
      embedding: [...entry.embedding],
    }));
  }

  public clearCache(): void {
    this.cache = [];
  }

  public getModels(): ModelProfile[] {
    return this.models.map((m) => ({ ...m }));
  }

  public setModelEnabled(modelId: string, enabled: boolean): boolean {
    const model = this.models.find((m) => m.id === modelId);
    if (!model) {
      return false;
    }
    model.enabled = enabled;
    return true;
  }

  public registerModel(model: ModelProfile): void {
    const idx = this.models.findIndex((m) => m.id === model.id);
    if (idx >= 0) {
      this.models[idx] = { ...model };
    } else {
      this.models.push({ ...model });
    }
    this.getBreaker(model.provider);
    this.getBucket(model.provider);
  }

  public scoreComplexity(request: GatewayRequest): number {
    return scoreComplexity(request);
  }

  public selectModels(
    request: GatewayRequest,
    complexity = scoreComplexity(request)
  ): ModelProfile[] {
    const now = this.nowFn();
    const { inputTokens, outputTokens } = this.estimateTokens(request);

    const eligible = this.models.filter((model) => {
      if (!model.enabled) {
        return false;
      }
      if (request.requiresTools && !model.supportsTools) {
        return false;
      }
      if (
        request.maxLatencyMs !== undefined &&
        model.avgLatencyMs > request.maxLatencyMs
      ) {
        return false;
      }
      if (request.maxCostUsd !== undefined) {
        const estCost = this.computeModelCost(model, inputTokens, outputTokens);
        if (estCost > request.maxCostUsd) {
          return false;
        }
      }
      const breaker = this.getBreaker(model.provider);
      const state = breaker.getState(now);
      if (state === 'OPEN') {
        return false;
      }
      if (state === 'HALF_OPEN' && !breaker.canExecute(now)) {
        return false;
      }
      return true;
    });

    const scored = eligible.map((model) => ({
      model,
      score: this.scoreCandidateModel(model, request, complexity),
    }));

    scored.sort((a, b) => b.score - a.score);
    return scored.map((item) => ({ ...item.model }));
  }

  public async route(
    request: GatewayRequest,
    executor?: (model: ModelProfile, attempt: number) => Promise<string> | string
  ): Promise<GatewayDecision> {
    const wallStart = Date.now();
    const now = this.nowFn();
    const requestId = request.requestId ?? generateId('req', now);
    const traceId = request.traceId ?? generateId('tr', now);
    const { inputTokens, outputTokens } = this.estimateTokens(request);
    const rawThreshold =
      request.cacheSimilarityThreshold ?? this.cacheSimilarityThreshold;
    const threshold = Number.isFinite(rawThreshold)
      ? Math.max(0, Math.min(1, rawThreshold))
      : this.cacheSimilarityThreshold;

    const queryEmbedding = computeSemanticEmbedding(request.prompt);
    const hasSignalEmbedding = !isZeroVector(queryEmbedding);

    // Step A: Semantic Cache Check (never match zero-norm embeddings)
    if (!request.bypassCache && hasSignalEmbedding) {
      this.pruneExpiredCache(now);
      const hit = this.findBestCacheMatch(queryEmbedding, threshold);
      if (hit) {
        hit.entry.hitCount += 1;
        hit.entry.lastAccessedAt = now;
        const elapsed = Date.now() - wallStart;
        const cacheLatencyMs = Math.min(0.5, Math.max(0.05, elapsed));

        const cachedDecision: GatewayDecision = {
          requestId,
          traceId,
          outcome: 'SEMANTIC_CACHE_HIT',
          policy: request.policy,
          selectedProvider: hit.entry.provider,
          selectedModelId: hit.entry.modelId,
          fallbackChain: [],
          attemptedModels: [],
          cacheHit: true,
          cacheSimilarity: Math.round(hit.similarity * 10000) / 10000,
          cacheEntryId: hit.entry.id,
          estimatedCostUsd: 0,
          actualCostUsd: 0,
          baselineCostUsd: hit.entry.originalCostUsd,
          savedCostUsd: hit.entry.originalCostUsd,
          latencyMs: cacheLatencyMs,
          inputTokens: hit.entry.inputTokens,
          outputTokens: hit.entry.outputTokens,
          reason: `Semantic cache hit (similarity=${hit.similarity.toFixed(
            3
          )} >= ${threshold.toFixed(2)}) via ${hit.entry.modelId}`,
          responsePreview: hit.entry.response.slice(0, 240),
          timestamp: now,
        };
        this.onDecision?.(cachedDecision);
        return cachedDecision;
      }
    }

    // Step B: Hard Budget Cap Check BEFORE Candidate Selection / Execution
    const remainingBudget = this.budgetRemainingFn
      ? this.budgetRemainingFn()
      : undefined;
    const hasBudgetCap =
      remainingBudget !== undefined && Number.isFinite(remainingBudget);

    if (hasBudgetCap && remainingBudget <= 0) {
      const finishedNow = this.nowFn();
      const budgetDecision: GatewayDecision = {
        requestId,
        traceId,
        outcome: 'BUDGET_EXCEEDED',
        policy: request.policy,
        selectedProvider:
          request.preferredProvider ?? this.models[0]?.provider ?? 'anthropic',
        selectedModelId:
          request.preferredModelId ?? this.models[0]?.id ?? 'unavailable',
        fallbackChain: [],
        attemptedModels: [],
        cacheHit: false,
        estimatedCostUsd: 0,
        actualCostUsd: 0,
        baselineCostUsd: 0,
        savedCostUsd: 0,
        latencyMs: Math.max(0.05, Date.now() - wallStart),
        inputTokens: 0,
        outputTokens: 0,
        reason: `Daily budget cap exhausted (remaining=$${Math.max(
          0,
          remainingBudget
        ).toFixed(6)})`,
        timestamp: finishedNow,
      };
      this.onDecision?.(budgetDecision);
      return budgetDecision;
    }

    // Step C: Task Complexity Scoring & Healthy Budget-Compliant Candidate Ranking
    const complexity = this.scoreComplexity(request);
    const effectiveRequest: GatewayRequest = hasBudgetCap
      ? {
          ...request,
          maxCostUsd:
            request.maxCostUsd !== undefined
              ? Math.min(request.maxCostUsd, remainingBudget)
              : remainingBudget,
        }
      : request;

    const candidates = this.selectModels(effectiveRequest, complexity);
    const fallbackChain = candidates.map((m) => m.id);
    const frontierBaselineCostUsd = this.computeFrontierBaselineCost(
      inputTokens,
      outputTokens
    );

    if (candidates.length === 0 && hasBudgetCap) {
      const unconstrained = this.selectModels(request, complexity);
      if (unconstrained.length > 0) {
        const finishedNow = this.nowFn();
        const budgetDecision: GatewayDecision = {
          requestId,
          traceId,
          outcome: 'BUDGET_EXCEEDED',
          policy: request.policy,
          selectedProvider:
            request.preferredProvider ?? unconstrained[0].provider,
          selectedModelId:
            request.preferredModelId ?? unconstrained[0].id,
          fallbackChain: [],
          attemptedModels: [],
          cacheHit: false,
          estimatedCostUsd: 0,
          actualCostUsd: 0,
          baselineCostUsd: 0,
          savedCostUsd: 0,
          latencyMs: Math.max(0.05, Date.now() - wallStart),
          inputTokens: 0,
          outputTokens: 0,
          reason: `Estimated model cost exceeds remaining daily budget ($${remainingBudget.toFixed(
            6
          )})`,
          timestamp: finishedNow,
        };
        this.onDecision?.(budgetDecision);
        return budgetDecision;
      }
    }

    // Step D: Zero-Downtime Automatic Failover Execution
    const attemptedModels: string[] = [];
    const failureReasons: string[] = [];
    const failedProviders = new Set<ProviderId>();

    for (let i = 0; i < candidates.length; i += 1) {
      const model = candidates[i];
      if (failedProviders.has(model.provider)) {
        continue;
      }

      const breaker = this.getBreaker(model.provider);
      const bucket = this.getBucket(model.provider);

      if (!breaker.canExecute(this.nowFn())) {
        failureReasons.push(
          `${model.provider}/${model.id}: circuit breaker ${breaker.getState(this.nowFn())}`
        );
        failedProviders.add(model.provider);
        continue;
      }

      const consumeRes = bucket.consume(1, this.nowFn());
      if (!consumeRes.allowed) {
        failureReasons.push(
          `${model.provider}/${model.id}: rate-limited (retryAfter=${consumeRes.retryAfterMs}ms)`
        );
        failedProviders.add(model.provider);
        continue;
      }

      const attemptIndex = attemptedModels.length;
      attemptedModels.push(model.id);

      try {
        const output = await breaker.execute(async () => {
          if (request.simulateProviderFailures?.includes(model.provider)) {
            throw new Error(`Simulated provider outage on "${model.provider}"`);
          }
          if (executor) {
            return await executor(model, attemptIndex);
          }
          return `[${model.provider}/${model.id}] Completed ${
            request.taskType ?? 'general'
          } request under ${request.policy} policy (complexity=${complexity}).`;
        });

        // Step E: Success Accounting, Semantic Cache Insertion, Decision Hook
        const finishedNow = this.nowFn();
        const wallElapsed = Date.now() - wallStart;
        const latencyMs =
          wallElapsed >= 5 ? wallElapsed : model.avgLatencyMs;

        const actualCostUsd = this.computeModelCost(
          model,
          inputTokens,
          outputTokens
        );
        const baselineCostUsd = Math.max(actualCostUsd, frontierBaselineCostUsd);
        const savedCostUsd = Math.max(0, baselineCostUsd - actualCostUsd);

        const isPreferredBypassed =
          (request.preferredProvider !== undefined &&
            model.provider !== request.preferredProvider) ||
          (request.preferredModelId !== undefined &&
            model.id !== request.preferredModelId);
        const outcome: RoutingOutcome =
          attemptIndex > 0 || isPreferredBypassed
            ? 'FAILOVER_ROUTED'
            : 'PRIMARY_ROUTED';

        this.upsertCacheEntry({
          prompt: request.prompt,
          embedding: queryEmbedding,
          modelId: model.id,
          provider: model.provider,
          response: output,
          inputTokens,
          outputTokens,
          originalCostUsd: actualCostUsd,
          now: finishedNow,
        });

        const reason =
          outcome === 'FAILOVER_ROUTED'
            ? `Zero-downtime failover to ${model.provider}/${model.id}${
                failureReasons.length > 0
                  ? ` after [${failureReasons.join('; ')}]`
                  : ` (preferred ${
                      request.preferredProvider ?? request.preferredModelId
                    } unavailable)`
              }`
            : `Primary routed to ${model.provider}/${model.id} (policy=${request.policy}, complexity=${complexity})`;

        const decision: GatewayDecision = {
          requestId,
          traceId,
          outcome,
          policy: request.policy,
          selectedProvider: model.provider,
          selectedModelId: model.id,
          fallbackChain,
          attemptedModels,
          cacheHit: false,
          estimatedCostUsd: actualCostUsd,
          actualCostUsd,
          baselineCostUsd,
          savedCostUsd,
          latencyMs,
          inputTokens,
          outputTokens,
          reason,
          responsePreview: output.slice(0, 240),
          timestamp: finishedNow,
        };

        this.onDecision?.(decision);
        return decision;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        failureReasons.push(`${model.provider}/${model.id}: ${message}`);
        failedProviders.add(model.provider);
      }
    }

    // All candidate providers OPEN, rate-limited, or failed
    const finishedNow = this.nowFn();
    const openSummary = this.getBreakerSnapshots(finishedNow)
      .filter((b) => b.state === 'OPEN')
      .map((b) => `${b.key}:OPEN`);

    const rateLimitedDecision: GatewayDecision = {
      requestId,
      traceId,
      outcome: 'RATE_LIMITED',
      policy: request.policy,
      selectedProvider:
        request.preferredProvider ?? this.models[0]?.provider ?? 'anthropic',
      selectedModelId:
        request.preferredModelId ?? this.models[0]?.id ?? 'unavailable',
      fallbackChain,
      attemptedModels,
      cacheHit: false,
      estimatedCostUsd: 0,
      actualCostUsd: 0,
      baselineCostUsd: 0,
      savedCostUsd: 0,
      latencyMs: Math.max(1, Date.now() - wallStart),
      inputTokens: 0,
      outputTokens: 0,
      reason: `All candidate providers unavailable or rate-limited (${
        failureReasons.length > 0
          ? failureReasons.join('; ')
          : openSummary.join(', ') || 'no eligible models matched constraints'
      })`,
      timestamp: finishedNow,
    };

    this.onDecision?.(rateLimitedDecision);
    return rateLimitedDecision;
  }

  public resetAll(nowMs?: number): void {
    const now = nowMs ?? this.nowFn();
    for (const breaker of this.breakers.values()) {
      breaker.reset(now);
    }
    for (const bucket of this.buckets.values()) {
      bucket.reset(now);
    }
    this.clearCache();
  }

  // --------------------------------------------------------------------------
  // Internal Scoring, Costing & Cache Helpers
  // --------------------------------------------------------------------------

  private estimateTokens(request: GatewayRequest): {
    inputTokens: number;
    outputTokens: number;
  } {
    const charLen =
      request.prompt.length + (request.systemPrompt ? request.systemPrompt.length : 0);
    const inputTokens =
      request.estimatedInputTokens ?? Math.max(16, Math.ceil(charLen / 4));
    const outputTokens =
      request.estimatedOutputTokens ??
      Math.max(32, Math.min(1024, Math.ceil(inputTokens * 0.75)));
    return { inputTokens, outputTokens };
  }

  private computeModelCost(
    model: ModelProfile,
    inputTokens: number,
    outputTokens: number
  ): number {
    const raw =
      (inputTokens / 1000) * model.inputCostPer1kUsd +
      (outputTokens / 1000) * model.outputCostPer1kUsd;
    return Math.round(raw * 1_000_000) / 1_000_000;
  }

  private computeFrontierBaselineCost(
    inputTokens: number,
    outputTokens: number
  ): number {
    let maxCost = 0;
    for (const model of this.models) {
      if (!model.enabled) {
        continue;
      }
      const cost = this.computeModelCost(model, inputTokens, outputTokens);
      if (cost > maxCost) {
        maxCost = cost;
      }
    }
    if (maxCost > 0) {
      return maxCost;
    }
    return Math.round(((inputTokens / 1000) * 0.003 + (outputTokens / 1000) * 0.015) * 1_000_000) / 1_000_000;
  }

  private scoreCandidateModel(
    model: ModelProfile,
    request: GatewayRequest,
    complexity: number
  ): number {
    let qualityRaw: number;
    if (request.taskType === 'coding' || request.taskType === 'tool_use') {
      qualityRaw = 0.7 * model.codingScore + 0.3 * model.reasoningScore;
    } else if (
      request.taskType === 'reasoning' ||
      request.taskType === 'verification'
    ) {
      qualityRaw = 0.75 * model.reasoningScore + 0.25 * model.codingScore;
    } else {
      qualityRaw = 0.5 * model.reasoningScore + 0.5 * model.codingScore;
    }
    const qualityScore = qualityRaw / 100;

    const avgCostPer1M =
      ((model.inputCostPer1kUsd + model.outputCostPer1kUsd) / 2) * 1000;
    const costScore = 1 / (1 + avgCostPer1M / 1.25);
    const latencyScore = 1 / (1 + model.avgLatencyMs / 400);

    let score = 0;
    const policy: FinOpsPolicy = request.policy;

    if (policy === 'COST_SAVER') {
      score = 0.65 * costScore + 0.2 * latencyScore + 0.15 * qualityScore;
      // Prefer cloud economy endpoints slightly ahead of local single-node Ollama
      // unless Ollama is explicitly requested or cloud providers fail over.
      if (model.tier === 'LOCAL' && request.preferredProvider !== 'ollama') {
        score -= 0.08;
      }
    } else if (policy === 'ULTRA_REASONING') {
      const frontierBonus = model.tier === 'FRONTIER' ? 0.08 : 0;
      score =
        0.04 * costScore + 0.08 * latencyScore + 0.88 * qualityScore + frontierBonus;
    } else {
      // BALANCED: adapt quality vs cost sensitivity dynamically from task complexity
      const complexityFactor = complexity / 100;
      const wQuality = 0.32 + 0.28 * complexityFactor;
      const wCost = 0.43 - 0.18 * complexityFactor;
      const wLatency = 0.25 - 0.1 * complexityFactor;
      score =
        wCost * costScore + wLatency * latencyScore + wQuality * qualityScore;
      if (model.tier === 'LOCAL' && request.preferredProvider !== 'ollama') {
        score -= 0.06;
      }
    }

    if (request.preferredModelId === model.id) {
      score += 10;
    } else if (request.preferredProvider === model.provider) {
      score += 5;
    }

    return score;
  }

  private pruneExpiredCache(now: number): void {
    if (this.cache.length === 0) {
      return;
    }
    this.cache = this.cache.filter((entry) => now - entry.createdAt <= entry.ttlMs);
  }

  private findBestCacheMatch(
    queryEmbedding: number[],
    threshold: number
  ): { entry: SemanticCacheEntry; similarity: number } | null {
    if (queryEmbedding.length !== EMBEDDING_DIMS || isZeroVector(queryEmbedding)) {
      return null;
    }
    let bestEntry: SemanticCacheEntry | null = null;
    let bestSim = -1;

    for (const entry of this.cache) {
      if (entry.embedding.length !== queryEmbedding.length || isZeroVector(entry.embedding)) {
        continue;
      }
      const sim = cosineSimilarity(queryEmbedding, entry.embedding);
      if (sim > bestSim) {
        bestSim = sim;
        bestEntry = entry;
      }
    }

    if (bestEntry && bestSim >= threshold) {
      return { entry: bestEntry, similarity: bestSim };
    }
    return null;
  }

  private upsertCacheEntry(params: {
    prompt: string;
    embedding: number[];
    modelId: string;
    provider: ProviderId;
    response: string;
    inputTokens: number;
    outputTokens: number;
    originalCostUsd: number;
    now: number;
  }): void {
    if (params.embedding.length !== EMBEDDING_DIMS || isZeroVector(params.embedding)) {
      return;
    }
    const promptHash = canonicalPromptHash(params.prompt);
    const normalizedPrompt = normalizePromptText(params.prompt);
    const existing = this.cache.find((e) => e.promptHash === promptHash);

    if (existing) {
      existing.normalizedPrompt = normalizedPrompt;
      existing.embedding = [...params.embedding];
      existing.modelId = params.modelId;
      existing.provider = params.provider;
      existing.response = params.response;
      existing.inputTokens = params.inputTokens;
      existing.outputTokens = params.outputTokens;
      existing.originalCostUsd = params.originalCostUsd;
      existing.lastAccessedAt = params.now;
      existing.createdAt = params.now;
      return;
    }

    if (this.cache.length >= this.maxCacheEntries) {
      let lruIdx = 0;
      let oldestAccess = this.cache[0].lastAccessedAt;
      for (let i = 1; i < this.cache.length; i += 1) {
        if (this.cache[i].lastAccessedAt < oldestAccess) {
          oldestAccess = this.cache[i].lastAccessedAt;
          lruIdx = i;
        }
      }
      this.cache.splice(lruIdx, 1);
    }

    this.cache.push({
      id: generateId('scache', params.now),
      promptHash,
      normalizedPrompt,
      embedding: [...params.embedding],
      modelId: params.modelId,
      provider: params.provider,
      response: params.response,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      originalCostUsd: params.originalCostUsd,
      hitCount: 0,
      createdAt: params.now,
      lastAccessedAt: params.now,
      ttlMs: this.cacheTtlMs,
    });
  }
}

export const SemanticGateway = ResilienceGateway;
export type SemanticGateway = ResilienceGateway;
