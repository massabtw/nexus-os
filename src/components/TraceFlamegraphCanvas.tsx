'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Cpu,
  Flame,
  Sparkles,
  Tag,
  Zap,
} from 'lucide-react';
import type {
  FlamegraphBar,
  OtelSpan,
  OtelSpanStatus,
  TraceWaterfall,
} from '@/kernel/types';

export interface TraceFlamegraphCanvasProps {
  waterfall: TraceWaterfall | null;
  selectedSpanId?: string | null;
  onSelectSpan?: (span: OtelSpan | null) => void;
  className?: string;
}

interface PreparedRow {
  rowIndex: number;
  parentRowIndex: number | null;
  bar: FlamegraphBar;
  span: OtelSpan;
  isCritical: boolean;
  isCached: boolean;
  effectiveStatus: OtelSpanStatus;
  costUsd: number | undefined;
  modelId: string | undefined;
  startTimeUs: number;
  durationUs: number;
}

interface HoverTarget {
  row: PreparedRow;
  mouseX: number;
  mouseY: number;
}

const HEADER_HEIGHT = 48;
const TOP_PAD = 8;
const ROW_HEIGHT = 30;
const BAR_HEIGHT = 20;
const RIGHT_PAD = 18;

const COLORS = {
  slate950: '#020617',
  slate900: '#0f172a',
  slate800: '#1e293b',
  slate700: '#334155',
  slate500: '#64748b',
  slate400: '#94a3b8',
  slate200: '#e2e8f0',
  cyan: '#22d3ee',
  indigo: '#6366f1',
  emerald: '#34d399',
  amber: '#fbbf24',
  rose: '#f43f5e',
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function formatDurationMs(ms: number, us?: number): string {
  if (us !== undefined && us > 0 && ms < 1) {
    return `${Math.round(us)} µs`;
  }
  if (ms === 0) return '0 µs';
  if (ms < 1) return `${Math.max(1, Math.round(ms * 1000))} µs`;
  if (ms < 10) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${ms.toFixed(1)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatRulerTick(ms: number, totalMs: number): string {
  if (totalMs < 1.5) {
    return `${Math.round(ms * 1000)} µs`;
  }
  if (totalMs < 20) {
    return `${ms.toFixed(1)} ms`;
  }
  if (totalMs < 2000) {
    return `${Math.round(ms)} ms`;
  }
  return `${(ms / 1000).toFixed(2)} s`;
}

function readNumAttr(
  attrs: Record<string, string | number | boolean> | undefined,
  keys: string[]
): number | undefined {
  if (!attrs) return undefined;
  for (const key of keys) {
    const val = attrs[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
  }
  return undefined;
}

function readStrAttr(
  attrs: Record<string, string | number | boolean> | undefined,
  keys: string[]
): string | undefined {
  if (!attrs) return undefined;
  for (const key of keys) {
    const val = attrs[key];
    if (typeof val === 'string' && val.trim().length > 0) return val;
  }
  return undefined;
}

function synthesizeBarsFromSpans(waterfall: TraceWaterfall): FlamegraphBar[] {
  const totalMs = Math.max(
    0.001,
    waterfall.totalDurationMs || waterfall.endedAtMs - waterfall.startedAtMs
  );
  const byId = new Map<string, OtelSpan>(waterfall.spans.map((s) => [s.spanId, s]));

  const depthMemo = new Map<string, number>();
  const getDepth = (spanId: string, seen = new Set<string>()): number => {
    const cached = depthMemo.get(spanId);
    if (cached !== undefined) return cached;
    if (seen.has(spanId)) return 0;
    seen.add(spanId);
    const sp = byId.get(spanId);
    if (!sp?.parentSpanId || !byId.has(sp.parentSpanId)) {
      depthMemo.set(spanId, 0);
      return 0;
    }
    const d = getDepth(sp.parentSpanId, seen) + 1;
    depthMemo.set(spanId, d);
    return d;
  };

  return waterfall.spans.map((sp) => {
    const startOffsetMs = Math.max(0, sp.startTimeMs - waterfall.startedAtMs);
    const leftPct = clamp((startOffsetMs / totalMs) * 100, 0, 100);
    const widthPct = clamp((sp.durationMs / totalMs) * 100, 0, 100 - leftPct);
    return {
      spanId: sp.spanId,
      parentSpanId: sp.parentSpanId,
      name: sp.name,
      serviceName: sp.serviceName,
      depth: getDepth(sp.spanId),
      startOffsetMs,
      durationMs: sp.durationMs,
      leftPct,
      widthPct,
      status: sp.status,
      costUsd: readNumAttr(sp.attributes, ['costUsd', 'cost_usd', 'finops.cost_usd']),
      modelId: readStrAttr(sp.attributes, ['modelId', 'model_id', 'llm.model', 'model']),
    };
  });
}

function buildPreparedRows(waterfall: TraceWaterfall | null): PreparedRow[] {
  if (!waterfall) return [];

  const spanMap = new Map<string, OtelSpan>();
  for (const sp of waterfall.spans) {
    spanMap.set(sp.spanId, sp);
  }

  const rawBars =
    waterfall.bars.length > 0 ? waterfall.bars : synthesizeBarsFromSpans(waterfall);
  if (rawBars.length === 0) return [];

  const barIdSet = new Set<string>(rawBars.map((b) => b.spanId));
  const childrenByParent = new Map<string, FlamegraphBar[]>();
  const roots: FlamegraphBar[] = [];

  for (const bar of rawBars) {
    if (bar.parentSpanId && barIdSet.has(bar.parentSpanId) && bar.parentSpanId !== bar.spanId) {
      const list = childrenByParent.get(bar.parentSpanId) ?? [];
      list.push(bar);
      childrenByParent.set(bar.parentSpanId, list);
    } else {
      roots.push(bar);
    }
  }

  const sortSiblings = (a: FlamegraphBar, b: FlamegraphBar): number => {
    if (a.startOffsetMs !== b.startOffsetMs) return a.startOffsetMs - b.startOffsetMs;
    if (a.depth !== b.depth) return a.depth - b.depth;
    if (b.durationMs !== a.durationMs) return b.durationMs - a.durationMs;
    return a.name.localeCompare(b.name);
  };

  roots.sort(sortSiblings);
  for (const list of childrenByParent.values()) {
    list.sort(sortSiblings);
  }

  const criticalSet = new Set<string>(waterfall.criticalPathSpanIds ?? []);
  const ordered: PreparedRow[] = [];
  const visited = new Set<string>();

  const visit = (bar: FlamegraphBar, parentRowIndex: number | null) => {
    if (visited.has(bar.spanId)) return;
    visited.add(bar.spanId);

    const existingSpan = spanMap.get(bar.spanId);
    const startTimeMs = existingSpan?.startTimeMs ?? waterfall.startedAtMs + bar.startOffsetMs;
    const durationMs = existingSpan?.durationMs ?? bar.durationMs;

    const fallbackSpan: OtelSpan = existingSpan ?? {
      traceId: waterfall.traceId,
      spanId: bar.spanId,
      parentSpanId: bar.parentSpanId,
      name: bar.name,
      serviceName: bar.serviceName,
      kind: 'INTERNAL',
      status: bar.status,
      startTimeMs,
      endTimeMs: startTimeMs + durationMs,
      durationMs,
      startTimeUs: Math.round(startTimeMs * 1000),
      durationUs: Math.round(durationMs * 1000),
      attributes: {
        ...(bar.modelId ? { modelId: bar.modelId } : {}),
        ...(bar.costUsd !== undefined ? { costUsd: bar.costUsd } : {}),
      },
      events: [],
    };

    const attrs = fallbackSpan.attributes;
    const outcomeAttr = readStrAttr(attrs, [
      'outcome',
      'routing.outcome',
      'nexus.outcome',
      'routingOutcome',
    ]);
    const cacheHitAttr = attrs?.cacheHit === true || attrs?.['cache.hit'] === true;

    const isCached =
      bar.status === 'CACHED' ||
      fallbackSpan.status === 'CACHED' ||
      outcomeAttr === 'SEMANTIC_CACHE_HIT' ||
      cacheHitAttr;

    const effectiveStatus: OtelSpanStatus = isCached ? 'CACHED' : bar.status;

    const costUsd =
      bar.costUsd ??
      readNumAttr(attrs, ['costUsd', 'cost_usd', 'finops.cost_usd', 'actualCostUsd']) ??
      (isCached ? 0 : undefined);

    const modelId =
      bar.modelId ??
      readStrAttr(attrs, ['modelId', 'model_id', 'llm.model', 'selectedModelId', 'model']);

    const rowIndex = ordered.length;
    ordered.push({
      rowIndex,
      parentRowIndex,
      bar,
      span: fallbackSpan,
      isCritical: criticalSet.has(bar.spanId),
      isCached,
      effectiveStatus,
      costUsd,
      modelId,
      startTimeUs: fallbackSpan.startTimeUs ?? Math.round(startTimeMs * 1000),
      durationUs: fallbackSpan.durationUs ?? Math.round(durationMs * 1000),
    });

    const children = childrenByParent.get(bar.spanId) ?? [];
    for (const child of children) {
      visit(child, rowIndex);
    }
  };

  for (const root of roots) {
    visit(root, null);
  }
  for (const bar of rawBars) {
    if (!visited.has(bar.spanId)) {
      visit(bar, null);
    }
  }

  return ordered;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (maxWidth <= 8) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}..`).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${text.slice(0, lo)}..` : '';
}

function getStatusAccent(status: OtelSpanStatus): string {
  switch (status) {
    case 'CACHED':
      return COLORS.emerald;
    case 'RETRY':
      return COLORS.amber;
    case 'ERROR':
      return COLORS.rose;
    default:
      return COLORS.indigo;
  }
}

export function TraceFlamegraphCanvas({
  waterfall,
  selectedSpanId = null,
  onSelectSpan,
  className = '',
}: TraceFlamegraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 900,
    height: 360,
  });
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);

  const scrollYRef = useRef<number>(0);
  const mouseRef = useRef<{ x: number; y: number } | null>(null);
  const hoveredRowIndexRef = useRef<number | null>(null);
  const selectedIdRef = useRef<string | null>(selectedSpanId);
  selectedIdRef.current = selectedSpanId;

  const rows = useMemo(() => buildPreparedRows(waterfall), [waterfall]);
  const dataRef = useRef<{
    waterfall: TraceWaterfall | null;
    rows: PreparedRow[];
    width: number;
    height: number;
  }>({
    waterfall,
    rows,
    width: size.width,
    height: size.height,
  });
  dataRef.current = { waterfall, rows, width: size.width, height: size.height };

  // Reset scroll when trace changes
  useEffect(() => {
    scrollYRef.current = 0;
    hoveredRowIndexRef.current = null;
    setHoverTarget(null);
  }, [waterfall?.traceId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(360, Math.round(rect.width));
      const h = Math.max(240, Math.round(rect.height));
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 60fps Canvas render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const rowHoverAlpha = new Map<number, number>();

    const render = (now: number) => {
      const { waterfall: wf, rows: prepRows, width, height } = dataRef.current;
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const tSec = now * 0.001;

      // Backdrop
      ctx.fillStyle = COLORS.slate950;
      ctx.fillRect(0, 0, width, height);

      if (!wf || prepRows.length === 0) {
        // Subtle ambient grid for empty state
        ctx.strokeStyle = 'rgba(30, 41, 59, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let gx = 40; gx < width; gx += 48) {
          ctx.moveTo(gx + 0.5, 0);
          ctx.lineTo(gx + 0.5, height);
        }
        for (let gy = 40; gy < height; gy += 36) {
          ctx.moveTo(0, gy + 0.5);
          ctx.lineTo(width, gy + 0.5);
        }
        ctx.stroke();
        rafId = window.requestAnimationFrame(render);
        return;
      }

      const gutterW = clamp(Math.round(width * 0.28), 185, 290);
      const timelineX = gutterW;
      const timelineW = Math.max(120, width - gutterW - RIGHT_PAD);
      const totalDurationMs = Math.max(
        0.001,
        wf.totalDurationMs || wf.endedAtMs - wf.startedAtMs
      );

      const contentH = TOP_PAD + prepRows.length * ROW_HEIGHT + 16;
      const viewportH = Math.max(40, height - HEADER_HEIGHT);
      const maxScroll = Math.max(0, contentH - viewportH);
      scrollYRef.current = clamp(scrollYRef.current, 0, maxScroll);
      const scrollY = scrollYRef.current;

      // Timeline vertical grid lines behind rows
      const tickCount = width < 640 ? 4 : 6;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, HEADER_HEIGHT, width, viewportH);
      ctx.clip();

      for (let i = 0; i <= tickCount; i += 1) {
        const tx = timelineX + (timelineW * i) / tickCount;
        ctx.beginPath();
        ctx.moveTo(Math.round(tx) + 0.5, HEADER_HEIGHT);
        ctx.lineTo(Math.round(tx) + 0.5, height);
        ctx.strokeStyle = i === 0 ? 'rgba(51, 65, 85, 0.7)' : 'rgba(30, 41, 59, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash(i === 0 ? [] : [3, 4]);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw rows + hierarchy connector lines + Waterfall Bars
      const currentSelected = selectedIdRef.current;
      const currentHoveredRow = hoveredRowIndexRef.current;

      for (const row of prepRows) {
        const yTop = HEADER_HEIGHT + TOP_PAD + row.rowIndex * ROW_HEIGHT - scrollY;
        if (yTop + ROW_HEIGHT < HEADER_HEIGHT || yTop > height) continue;

        const isSelected = currentSelected === row.bar.spanId;
        const isHovered = currentHoveredRow === row.rowIndex;

        const prevAlpha = rowHoverAlpha.get(row.rowIndex) ?? 0;
        const smoothHover = prevAlpha + ((isHovered ? 1 : 0) - prevAlpha) * 0.25;
        rowHoverAlpha.set(row.rowIndex, smoothHover);

        // Alternating row tint + hover / selection highlight
        if (isSelected) {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.11)';
          ctx.fillRect(0, yTop, width, ROW_HEIGHT);
        } else if (smoothHover > 0.02) {
          ctx.fillStyle = `rgba(99, 102, 241, ${(0.09 * smoothHover).toFixed(3)})`;
          ctx.fillRect(0, yTop, width, ROW_HEIGHT);
        } else if (row.rowIndex % 2 === 1) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
          ctx.fillRect(0, yTop, width, ROW_HEIGHT);
        }

        // Subtle row separator
        ctx.beginPath();
        ctx.moveTo(0, yTop + ROW_HEIGHT - 0.5);
        ctx.lineTo(width, yTop + ROW_HEIGHT - 0.5);
        ctx.strokeStyle = 'rgba(30, 41, 59, 0.42)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Left gutter: hierarchical indentation + tree connector line + service/name
        const indentPx = Math.min(row.bar.depth, 6) * 12;
        const labelBaseX = 12 + indentPx;
        const midY = yTop + ROW_HEIGHT / 2;

        if (row.parentRowIndex !== null) {
          const parentY =
            HEADER_HEIGHT + TOP_PAD + row.parentRowIndex * ROW_HEIGHT - scrollY + ROW_HEIGHT / 2;
          const elbowX = Math.max(8, labelBaseX - 9);
          ctx.beginPath();
          ctx.moveTo(elbowX, Math.max(HEADER_HEIGHT, parentY + 8));
          ctx.lineTo(elbowX, midY);
          ctx.lineTo(labelBaseX - 3, midY);
          ctx.strokeStyle = row.isCritical
            ? 'rgba(34, 211, 238, 0.45)'
            : 'rgba(71, 85, 105, 0.65)';
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }

        // Status dot in gutter
        const dotColor = getStatusAccent(row.effectiveStatus);
        ctx.beginPath();
        ctx.arc(labelBaseX + 3, midY, 3, 0, Math.PI * 2);
        ctx.fillStyle = row.isCritical ? COLORS.cyan : dotColor;
        ctx.fill();

        // Span title / service label in gutter
        const availLabelW = gutterW - (labelBaseX + 12) - 8;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = '600 11px ui-sans-serif, system-ui, -apple-system, sans-serif';
        const spanText = truncateText(ctx, row.bar.name, availLabelW);
        ctx.fillStyle = isSelected
          ? '#f8fafc'
          : row.isCritical
            ? '#cffafe'
            : '#cbd5e1';
        ctx.fillText(spanText, labelBaseX + 11, midY - 4.5);

        ctx.font = '500 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = COLORS.slate400;
        const svcText = truncateText(ctx, row.bar.serviceName, availLabelW);
        ctx.fillText(svcText, labelBaseX + 11, midY + 6.5);

        // Waterfall Bar Geometry
        const barX = timelineX + (clamp(row.bar.leftPct, 0, 100) / 100) * timelineW;
        const rawBarW = (clamp(row.bar.widthPct, 0, 100) / 100) * timelineW;
        const minBarW = row.isCached ? 8 : 6;
        const barW = Math.min(
          Math.max(minBarW, rawBarW),
          Math.max(minBarW, timelineX + timelineW - barX)
        );
        const barY = yTop + (ROW_HEIGHT - BAR_HEIGHT) / 2;

        // Critical Path outer luminous glow
        if (row.isCritical) {
          ctx.save();
          drawRoundedRect(ctx, barX - 1.5, barY - 1.5, barW + 3, BAR_HEIGHT + 3, 5);
          ctx.fillStyle = 'rgba(34, 211, 238, 0.14)';
          ctx.shadowColor = COLORS.cyan;
          ctx.shadowBlur = 12;
          ctx.fill();
          ctx.restore();
        }

        // Bar body gradient by status
        const grad = ctx.createLinearGradient(barX, barY, barX + Math.max(barW, 24), barY);
        if (row.isCached) {
          grad.addColorStop(0, 'rgba(52, 211, 153, 0.88)');
          grad.addColorStop(1, 'rgba(34, 211, 238, 0.84)');
        } else if (row.effectiveStatus === 'ERROR') {
          grad.addColorStop(0, 'rgba(244, 63, 94, 0.90)');
          grad.addColorStop(1, 'rgba(190, 18, 60, 0.82)');
        } else if (row.effectiveStatus === 'RETRY') {
          grad.addColorStop(0, 'rgba(251, 191, 36, 0.90)');
          grad.addColorStop(1, 'rgba(217, 119, 6, 0.82)');
        } else {
          grad.addColorStop(0, 'rgba(99, 102, 241, 0.88)');
          grad.addColorStop(1, 'rgba(34, 211, 238, 0.78)');
        }

        drawRoundedRect(ctx, barX, barY, barW, BAR_HEIGHT, 4);
        ctx.fillStyle = grad;
        ctx.fill();

        // Animated critical-path shimmer sweep across the bar
        if (row.isCritical) {
          ctx.save();
          drawRoundedRect(ctx, barX, barY, barW, BAR_HEIGHT, 4);
          ctx.clip();

          const shimmerPhase = ((tSec * 0.55 - row.rowIndex * 0.06) % 1.4 + 1.4) % 1.4;
          const shimmerPos = shimmerPhase - 0.2;
          const sx = barX + shimmerPos * Math.max(barW, 60);
          const sw = Math.max(24, barW * 0.35);
          const shimGrad = ctx.createLinearGradient(sx - sw, barY, sx + sw, barY + BAR_HEIGHT);
          shimGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
          shimGrad.addColorStop(0.5, 'rgba(254, 243, 199, 0.36)');
          shimGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = shimGrad;
          ctx.fillRect(barX, barY, barW, BAR_HEIGHT);
          ctx.restore();
        }

        // Bar border (critical path = cyan/amber shimmer border; hover/selected = crisp white/cyan)
        drawRoundedRect(ctx, barX, barY, barW, BAR_HEIGHT, 4);
        if (isSelected) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.9;
        } else if (row.isCritical) {
          const borderGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
          const blend = 0.5 + 0.5 * Math.sin(tSec * 3.0 + row.rowIndex * 0.4);
          borderGrad.addColorStop(0, COLORS.cyan);
          borderGrad.addColorStop(clamp(blend, 0.1, 0.9), COLORS.amber);
          borderGrad.addColorStop(1, COLORS.cyan);
          ctx.strokeStyle = borderGrad;
          ctx.lineWidth = 1.65;
        } else if (smoothHover > 0.05) {
          ctx.strokeStyle = `rgba(226, 232, 240, ${(0.5 + 0.45 * smoothHover).toFixed(2)})`;
          ctx.lineWidth = 1.4;
        } else {
          ctx.strokeStyle =
            row.isCached
              ? COLORS.emerald
              : row.effectiveStatus === 'ERROR'
                ? COLORS.rose
                : row.effectiveStatus === 'RETRY'
                  ? COLORS.amber
                  : 'rgba(129, 140, 248, 0.85)';
          ctx.lineWidth = 1;
        }
        ctx.stroke();

        // Inline or trailing telemetry badges: duration, [CRIT], $0.00, modelId
        const durLabel = formatDurationMs(row.bar.durationMs, row.durationUs);
        const badges: Array<{ text: string; fg: string; bg: string; border: string }> = [];

        if (row.isCritical) {
          badges.push({
            text: '[CRIT]',
            fg: '#fde68a',
            bg: 'rgba(24, 16, 4, 0.88)',
            border: 'rgba(251, 191, 36, 0.75)',
          });
        }
        if (row.isCached) {
          badges.push({
            text: '$0.00',
            fg: '#6ee7b7',
            bg: 'rgba(6, 36, 28, 0.92)',
            border: 'rgba(52, 211, 153, 0.85)',
          });
        } else if (row.effectiveStatus === 'RETRY') {
          badges.push({
            text: 'RETRY',
            fg: '#fde68a',
            bg: 'rgba(36, 22, 4, 0.9)',
            border: 'rgba(251, 191, 36, 0.8)',
          });
        } else if (row.effectiveStatus === 'ERROR') {
          badges.push({
            text: 'ERR',
            fg: '#fecdd3',
            bg: 'rgba(44, 10, 20, 0.92)',
            border: 'rgba(244, 63, 94, 0.85)',
          });
        }

        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        const durW = ctx.measureText(durLabel).width;

        // Draw duration inside bar if wide enough, else immediately to the right
        let cursorX = barX + barW + 6;
        if (barW >= durW + 14) {
          ctx.fillStyle = '#020617';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(durLabel, barX + 7, barY + BAR_HEIGHT / 2 + 0.5);
        } else if (cursorX + durW < width - 8) {
          ctx.fillStyle = '#e2e8f0';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(durLabel, cursorX, barY + BAR_HEIGHT / 2 + 0.5);
          cursorX += durW + 6;
        }

        // Draw compact [CRIT] / $0.00 / status badges next to the bar (or inside trailing edge if near right border)
        ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        for (const badge of badges) {
          const tw = ctx.measureText(badge.text).width;
          const bw = tw + 8;
          const bh = 14;
          if (cursorX + bw > width - 8) break;
          drawRoundedRect(ctx, cursorX, barY + (BAR_HEIGHT - bh) / 2, bw, bh, 3.5);
          ctx.fillStyle = badge.bg;
          ctx.fill();
          ctx.strokeStyle = badge.border;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = badge.fg;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge.text, cursorX + bw / 2, barY + BAR_HEIGHT / 2 + 0.5);
          cursorX += bw + 4;
        }

        if (row.modelId && cursorX + 52 < width - 10) {
          const modelStr = truncateText(ctx, row.modelId, width - cursorX - 10);
          if (modelStr) {
            ctx.font = '500 9px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.fillStyle = COLORS.slate400;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(modelStr, cursorX + 2, barY + BAR_HEIGHT / 2 + 0.5);
          }
        }
      }

      // Vertical hover crosshair hairline across timeline
      const m = mouseRef.current;
      if (m && m.x >= timelineX && m.x <= timelineX + timelineW && m.y >= HEADER_HEIGHT) {
        ctx.beginPath();
        ctx.moveTo(Math.round(m.x) + 0.5, HEADER_HEIGHT);
        ctx.lineTo(Math.round(m.x) + 0.5, height);
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.38)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.restore();

      // Vertical scrollbar pill if content overflows
      if (maxScroll > 0) {
        const trackH = viewportH - 8;
        const thumbH = Math.max(24, (viewportH / contentH) * trackH);
        const thumbY = HEADER_HEIGHT + 4 + (scrollY / maxScroll) * (trackH - thumbH);
        drawRoundedRect(ctx, width - 7, thumbY, 4, thumbH, 2);
        ctx.fillStyle = 'rgba(51, 65, 85, 0.85)';
        ctx.fill();
      }

      // Gutter vertical divider
      ctx.beginPath();
      ctx.moveTo(gutterW - 0.5, 0);
      ctx.lineTo(gutterW - 0.5, height);
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.9)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Sticky Top Time Ruler & Header Bar
      ctx.fillStyle = 'rgba(2, 6, 23, 0.96)';
      ctx.fillRect(0, 0, width, HEADER_HEIGHT);
      ctx.beginPath();
      ctx.moveTo(0, HEADER_HEIGHT - 0.5);
      ctx.lineTo(width, HEADER_HEIGHT - 0.5);
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.75)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Subtle ruler band divider across timeline
      ctx.beginPath();
      ctx.moveTo(timelineX, 24.5);
      ctx.lineTo(width, 24.5);
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.65)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Left header summary
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = COLORS.cyan;
      ctx.fillText('OTEL TRACE WATERFALL', 12, 14);
      ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = COLORS.slate400;
      ctx.fillText(
        `${prepRows.length} spans · ${formatDurationMs(totalDurationMs)}`,
        12,
        34
      );

      // Time ruler ticks in dedicated bottom band (y = 25..48)
      ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'bottom';
      for (let i = 0; i <= tickCount; i += 1) {
        const frac = i / tickCount;
        const tx = timelineX + timelineW * frac;
        const tMs = totalDurationMs * frac;
        const label = formatRulerTick(tMs, totalDurationMs);

        ctx.beginPath();
        ctx.moveTo(Math.round(tx) + 0.5, HEADER_HEIGHT - 6);
        ctx.lineTo(Math.round(tx) + 0.5, HEADER_HEIGHT);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = i === 0 ? COLORS.cyan : COLORS.slate400;
        ctx.textAlign = i === 0 ? 'left' : i === tickCount ? 'right' : 'center';
        ctx.fillText(label, tx + (i === 0 ? 3 : i === tickCount ? -2 : 0), HEADER_HEIGHT - 8);
      }

      // Crosshair live time readout pinned cleanly in gutter sub-bar
      if (m && m.x >= timelineX && m.x <= timelineX + timelineW && m.y >= HEADER_HEIGHT) {
        const hoverMs = ((m.x - timelineX) / timelineW) * totalDurationMs;
        const readout = `@ +${formatDurationMs(hoverMs)}`;
        ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        const rw = ctx.measureText(readout).width + 10;
        const rx = Math.max(8, gutterW - rw - 8);
        drawRoundedRect(ctx, rx, 26, rw, 16, 4);
        ctx.fillStyle = 'rgba(8, 51, 68, 0.95)';
        ctx.fill();
        ctx.strokeStyle = COLORS.cyan;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = COLORS.cyan;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(readout, rx + rw / 2, 34.5);
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const findRowAtPoint = (clientX: number, clientY: number): {
    row: PreparedRow | null;
    mx: number;
    my: number;
  } => {
    const canvas = canvasRef.current;
    if (!canvas) return { row: null, mx: 0, my: 0 };
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    mouseRef.current = { x: mx, y: my };

    if (my < HEADER_HEIGHT || rows.length === 0) {
      return { row: null, mx, my };
    }
    const idx = Math.floor((my - HEADER_HEIGHT + scrollYRef.current - TOP_PAD) / ROW_HEIGHT);
    if (idx < 0 || idx >= rows.length) {
      return { row: null, mx, my };
    }
    return { row: rows[idx] ?? null, mx, my };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { row, mx, my } = findRowAtPoint(e.clientX, e.clientY);
    if (!row) {
      if (hoveredRowIndexRef.current !== null) {
        hoveredRowIndexRef.current = null;
        setHoverTarget(null);
      }
      return;
    }
    hoveredRowIndexRef.current = row.rowIndex;
    setHoverTarget({ row, mouseX: mx, mouseY: my });
  };

  const handleMouseLeave = () => {
    mouseRef.current = null;
    hoveredRowIndexRef.current = null;
    setHoverTarget(null);
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSelectSpan) return;
    const { row } = findRowAtPoint(e.clientX, e.clientY);
    if (row) {
      onSelectSpan(row.span);
    } else {
      onSelectSpan(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (rows.length === 0) return;
    const contentH = TOP_PAD + rows.length * ROW_HEIGHT + 16;
    const viewportH = Math.max(40, size.height - HEADER_HEIGHT);
    const maxScroll = Math.max(0, contentH - viewportH);
    if (maxScroll <= 0) return;

    scrollYRef.current = clamp(scrollYRef.current + e.deltaY * 0.65, 0, maxScroll);
  };

  // Tooltip coordinates safely clamped inside canvas
  const tooltipStyle = useMemo((): React.CSSProperties | undefined => {
    if (!hoverTarget) return undefined;
    const cardW = 318;
    const cardH = 248;
    const left =
      hoverTarget.mouseX + cardW + 24 < size.width
        ? hoverTarget.mouseX + 14
        : Math.max(10, hoverTarget.mouseX - cardW - 14);
    const top = clamp(
      hoverTarget.mouseY - 24,
      HEADER_HEIGHT + 4,
      Math.max(HEADER_HEIGHT + 4, size.height - cardH - 10)
    );
    return { left, top, width: cardW };
  }, [hoverTarget, size.width, size.height]);

  const tooltipAttrs = useMemo(() => {
    if (!hoverTarget) return [];
    return Object.entries(hoverTarget.row.span.attributes ?? {}).slice(0, 6);
  }, [hoverTarget]);

  const isEmpty = !waterfall || rows.length === 0;

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full min-h-[260px] overflow-hidden rounded-xl border border-slate-800/90 bg-slate-950 select-none ${className}`}
    >
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
        onWheel={handleWheel}
        className={`block w-full h-full ${hoverTarget ? 'cursor-pointer' : 'cursor-default'}`}
      />

      {/* Top-Right Compact Trace Legend & Stats */}
      {!isEmpty && waterfall && (
        <div className="pointer-events-none absolute right-3 top-2 flex items-center gap-2 font-mono text-[10px]">
          <span className="hidden md:inline-flex items-center gap-1 rounded border border-slate-800 bg-slate-900/90 px-2 py-0.5 text-slate-300">
            <Flame className="h-3 w-3 text-amber-400" />
            CRIT PATH ({waterfall.criticalPathSpanIds.length})
          </span>
          {waterfall.cachedCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded border border-emerald-400/40 bg-emerald-950/60 px-2 py-0.5 text-emerald-300">
              <Sparkles className="h-3 w-3" />
              {waterfall.cachedCount} CACHED ($0.00)
            </span>
          )}
          {waterfall.errorCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded border border-rose-500/50 bg-rose-950/70 px-2 py-0.5 text-rose-300">
              <AlertTriangle className="h-3 w-3" />
              {waterfall.errorCount} ERR
            </span>
          )}
        </div>
      )}

      {/* Graceful Empty / Initial State */}
      {isEmpty && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-cyan-400/30 bg-slate-900/90 shadow-[0_0_24px_-4px_rgba(34,211,238,0.25)]">
            <Activity className="h-5 w-5 text-cyan-400" />
          </div>
          <div className="font-mono text-xs font-semibold tracking-wider text-slate-200">
            NO ACTIVE OPENTELEMETRY TRACE
          </div>
          <p className="mt-1.5 max-w-md text-xs text-slate-400">
            Execute a DAG pipeline or dispatch a FinOps Semantic Gateway prompt to stream
            microsecond waterfall spans, critical-path timings, and zero-cost cache hits.
          </p>
        </div>
      )}

      {/* Rich OpenTelemetry Span Hover Tooltip */}
      {hoverTarget && (
        <div
          style={tooltipStyle}
          className="pointer-events-none absolute z-20 rounded-xl border border-slate-700/90 bg-slate-900/95 p-3 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-100">
                {hoverTarget.row.span.name}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-cyan-300">
                {hoverTarget.row.span.serviceName} · {hoverTarget.row.span.kind}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {hoverTarget.row.isCritical && (
                <span className="rounded border border-amber-400/60 bg-amber-400/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-300">
                  [CRIT]
                </span>
              )}
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                  hoverTarget.row.isCached
                    ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-300'
                    : hoverTarget.row.effectiveStatus === 'ERROR'
                      ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                      : hoverTarget.row.effectiveStatus === 'RETRY'
                        ? 'border-amber-400/60 bg-amber-400/15 text-amber-300'
                        : 'border-indigo-400/60 bg-indigo-500/20 text-indigo-300'
                }`}
              >
                {hoverTarget.row.effectiveStatus}
              </span>
            </div>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-lg border border-slate-800 bg-slate-950/85 p-2 font-mono text-[10px]">
            <div>
              <span className="text-slate-500">spanId: </span>
              <span className="text-slate-200">{hoverTarget.row.span.spanId}</span>
            </div>
            <div>
              <span className="text-slate-500">parent: </span>
              <span className="text-slate-300">
                {hoverTarget.row.span.parentSpanId ?? 'ROOT'}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Clock className="h-3 w-3 text-slate-500" />
              <span className="text-slate-500">start: </span>
              <span className="text-slate-200">
                {hoverTarget.row.startTimeUs.toLocaleString('en-US')} µs
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Zap className="h-3 w-3 text-cyan-400" />
              <span className="text-slate-500">dur: </span>
              <span className="text-cyan-300">
                {hoverTarget.row.durationUs.toLocaleString('en-US')} µs
              </span>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between rounded-md border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 font-mono text-[10px]">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">cost:</span>
              <span
                className={
                  hoverTarget.row.isCached || hoverTarget.row.costUsd === 0
                    ? 'font-bold text-emerald-400'
                    : 'text-slate-200'
                }
              >
                {hoverTarget.row.costUsd !== undefined
                  ? `$${hoverTarget.row.costUsd.toFixed(hoverTarget.row.costUsd === 0 ? 2 : 5)}`
                  : hoverTarget.row.isCached
                    ? '$0.00'
                    : '—'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              <Cpu className="h-3 w-3 shrink-0 text-indigo-400" />
              <span className="truncate text-indigo-300">
                {hoverTarget.row.modelId ?? 'internal'}
              </span>
            </div>
          </div>

          {hoverTarget.row.span.statusMessage && (
            <div className="mt-1.5 rounded border border-rose-500/40 bg-rose-950/50 px-2 py-1 font-mono text-[10px] text-rose-300">
              {hoverTarget.row.span.statusMessage}
            </div>
          )}

          {tooltipAttrs.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {tooltipAttrs.map(([k, v]) => (
                <span
                  key={k}
                  className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-800/75 px-1.5 py-0.5 font-mono text-[9px] text-slate-300"
                >
                  <Tag className="h-2.5 w-2.5 text-slate-500" />
                  <span className="text-slate-400">{k}:</span>
                  <span className="max-w-[120px] truncate text-slate-100">
                    {String(v)}
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default TraceFlamegraphCanvas;
