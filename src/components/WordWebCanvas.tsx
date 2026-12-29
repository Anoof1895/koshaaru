import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Compass,
  Crosshair,
  GitBranch,
  Link2,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  Waypoints,
} from 'lucide-react';
import type { ThemeMode, UiLanguage } from '../types/dictionary.ts';
import {
  computePinchTransform,
  zoomTransformAroundPoint,
  type WordGraphData,
  type WordGraphEdge,
  type WordGraphNode,
  type WordGraphPoint,
  type WordGraphRelation,
  type WordGraphTransform,
} from '../lib/wordGraph.ts';
import { getUiDirection, t } from '../lib/labels.ts';

export interface WordWebCanvasProps {
  graph: WordGraphData;
  lang: UiLanguage;
  theme: ThemeMode;
  showRomanization: boolean;
  showEnglish: boolean;
  onSelectWordId: (id: number) => void;
}

type NeighborRelation = Exclude<WordGraphRelation, 'center'>;

interface RelationPalette {
  fill: string;
  fillActive: string;
  stroke: string;
  text: string;
  edge: string;
  dotClass: string;
  badgeClass: string;
  labelDv: string;
  labelEn: string;
}

const MIN_SCALE = 0.45;
const MAX_SCALE = 2.4;
const DOUBLE_TAP_ZOOM_SCALE = 1.55;
const DOUBLE_TAP_MAX_DELAY_MS = 320;
const DOUBLE_TAP_MAX_DIST_PX = 34;
const VIEWPORT_WIDTH = 640;
const VIEWPORT_HEIGHT = 440;
const DRAG_CLICK_THRESHOLD_PX = 6;

function clientToViewBox(
  svg: SVGSVGElement | null,
  clientX: number,
  clientY: number
): WordGraphPoint {
  if (!svg) return { x: 0, y: 0 };
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  // Account for default SVG preserveAspectRatio="xMidYMid meet"
  const fitScale = Math.min(
    rect.width / VIEWPORT_WIDTH,
    rect.height / VIEWPORT_HEIGHT
  );
  const renderedWidth = VIEWPORT_WIDTH * fitScale;
  const renderedHeight = VIEWPORT_HEIGHT * fitScale;
  const offsetX = rect.left + (rect.width - renderedWidth) * 0.5;
  const offsetY = rect.top + (rect.height - renderedHeight) * 0.5;
  return {
    x: (clientX - offsetX) / fitScale - VIEWPORT_WIDTH * 0.5,
    y: (clientY - offsetY) / fitScale - VIEWPORT_HEIGHT * 0.5,
  };
}

function getRelationPalettes(
  isDark: boolean
): Record<WordGraphRelation, RelationPalette> {
  if (isDark) {
    return {
      center: {
        fill: '#2DD4BF',
        fillActive: '#5EEAD4',
        stroke: '#99F6E4',
        text: '#0B161A',
        edge: '#2DD4BF',
        dotClass: 'bg-[#2DD4BF]',
        badgeClass:
          'border-[#2DD4BF]/40 bg-[#2DD4BF]/15 text-[#2DD4BF]',
        labelDv: 'މައިބަސް',
        labelEn: 'Center',
      },
      base: {
        fill: '#2A1B16',
        fillActive: '#3B251D',
        stroke: '#FB923C',
        text: '#FDBA74',
        edge: '#FB923C',
        dotClass: 'bg-[#FB923C]',
        badgeClass:
          'border-[#FB923C]/40 bg-[#FB923C]/15 text-[#FB923C]',
        labelDv: 'އަޞްލު',
        labelEn: 'Base',
      },
      synonym: {
        fill: '#102A2D',
        fillActive: '#173C40',
        stroke: '#2DD4BF',
        text: '#F1F5F9',
        edge: '#2DD4BF',
        dotClass: 'bg-[#2DD4BF]',
        badgeClass:
          'border-[#2DD4BF]/40 bg-[#2DD4BF]/15 text-[#2DD4BF]',
        labelDv: 'އެއްމާނަ',
        labelEn: 'Synonym',
      },
      family: {
        fill: '#1A2038',
        fillActive: '#252E4F',
        stroke: '#818CF8',
        text: '#E0E7FF',
        edge: '#818CF8',
        dotClass: 'bg-[#818CF8]',
        badgeClass:
          'border-[#818CF8]/40 bg-[#818CF8]/15 text-[#A5B4FC]',
        labelDv: 'އާއިލާ',
        labelEn: 'Family',
      },
      backlink: {
        fill: '#262013',
        fillActive: '#362D1A',
        stroke: '#FBBF24',
        text: '#FDE68A',
        edge: '#F59E0B',
        dotClass: 'bg-[#FBBF24]',
        badgeClass:
          'border-[#FBBF24]/40 bg-[#FBBF24]/15 text-[#FCD34D]',
        labelDv: 'މާނައިގައި',
        labelEn: 'Referenced',
      },
    };
  }

  return {
    center: {
      fill: '#0D6E6E',
      fillActive: '#095555',
      stroke: '#084747',
      text: '#FFFFFF',
      edge: '#0D6E6E',
      dotClass: 'bg-[#0D6E6E]',
      badgeClass: 'border-[#0D6E6E]/35 bg-[#0D6E6E]/10 text-[#0D6E6E]',
      labelDv: 'މައިބަސް',
      labelEn: 'Center',
    },
    base: {
      fill: '#FFF3EE',
      fillActive: '#FFE4D8',
      stroke: '#D95D39',
      text: '#9E3A1C',
      edge: '#D95D39',
      dotClass: 'bg-[#D95D39]',
      badgeClass: 'border-[#D95D39]/35 bg-[#D95D39]/12 text-[#B84524]',
      labelDv: 'އަޞްލު',
      labelEn: 'Base',
    },
    synonym: {
      fill: '#ECF8F7',
      fillActive: '#D6F1EE',
      stroke: '#0D6E6E',
      text: '#0A5555',
      edge: '#0D6E6E',
      dotClass: 'bg-[#0D6E6E]',
      badgeClass: 'border-[#0D6E6E]/35 bg-[#0D6E6E]/10 text-[#0D6E6E]',
      labelDv: 'އެއްމާނަ',
      labelEn: 'Synonym',
    },
    family: {
      fill: '#F1F0FF',
      fillActive: '#E2E0FF',
      stroke: '#4F46E5',
      text: '#3730A3',
      edge: '#6366F1',
      dotClass: 'bg-[#4F46E5]',
      badgeClass: 'border-indigo-500/35 bg-indigo-500/10 text-indigo-700',
      labelDv: 'އާއިލާ',
      labelEn: 'Family',
    },
    backlink: {
      fill: '#FEF7E7',
      fillActive: '#FDECC8',
      stroke: '#C27803',
      text: '#92400E',
      edge: '#D97706',
      dotClass: 'bg-[#D97706]',
      badgeClass: 'border-amber-600/35 bg-amber-500/12 text-amber-800',
      labelDv: 'މާނައިގައި',
      labelEn: 'Referenced',
    },
  };
}

/**
 * Counts approximate horizontal visual units of a Thaana/Latin label so the SVG
 * pill capsule always fits the entire headword without ever truncating mid-fili.
 */
function estimateLabelUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    // Thaana fili vowel marks (U+07A6..U+07B0) combine vertically with base letters
    if (code >= 0x07a6 && code <= 0x07b0) {
      continue;
    }
    if (ch === ' ') {
      units += 0.55;
    } else if (code >= 0x0780 && code <= 0x07a5) {
      units += 1.05;
    } else {
      units += 0.72;
    }
  }
  return Math.max(2, units);
}

/**
 * Splits a very long multi-word phrase cleanly at a whitespace boundary (never
 * inside a word or fili mark) into at most 2 lines for clean SVG pill rendering.
 */
function splitLabelLines(text: string): string[] {
  const trimmed = text.trim();
  const units = estimateLabelUnits(trimmed);
  if (units <= 12 || !trimmed.includes(' ')) {
    return [trimmed];
  }
  const words = trimmed.split(/\s+/);
  if (words.length < 2) return [trimmed];

  let bestIdx = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const left = estimateLabelUnits(words.slice(0, i).join(' '));
    const right = estimateLabelUnits(words.slice(i).join(' '));
    const diff = Math.abs(left - right);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return [words.slice(0, bestIdx).join(' '), words.slice(bestIdx).join(' ')];
}

function computePillMetrics(node: WordGraphNode): {
  lines: string[];
  width: number;
  height: number;
  fontSize: number;
} {
  const lines = splitLabelLines(node.headword);
  const maxUnits = Math.max(...lines.map(estimateLabelUnits));

  if (node.relation === 'center') {
    const fontSize = lines.length > 1 ? 15 : 17;
    const width = Math.max(92, Math.round(maxUnits * 11.2 + 34));
    const height = lines.length > 1 ? 56 : 44;
    return { lines, width, height, fontSize };
  }

  if (node.ring === 1) {
    const fontSize = lines.length > 1 ? 12.5 : 14;
    const width = Math.max(70, Math.round(maxUnits * 9.8 + 26));
    const height = lines.length > 1 ? 48 : 36;
    return { lines, width, height, fontSize };
  }

  const fontSize = lines.length > 1 ? 11.5 : 13;
  const width = Math.max(64, Math.round(maxUnits * 9.2 + 24));
  const height = lines.length > 1 ? 44 : 32;
  return { lines, width, height, fontSize };
}

function computeInitialFitScale(graph: WordGraphData): number {
  if (graph.nodes.length <= 1) return 1;
  let maxAbsX = 120;
  let maxAbsY = 120;
  for (let i = 0; i < graph.nodes.length; i++) {
    const n = graph.nodes[i];
    const metrics = computePillMetrics(n);
    maxAbsX = Math.max(maxAbsX, Math.abs(n.x) + metrics.width * 0.5 + 24);
    maxAbsY = Math.max(maxAbsY, Math.abs(n.y) + metrics.height * 0.5 + 24);
  }
  const scaleX = (VIEWPORT_WIDTH * 0.5) / maxAbsX;
  const scaleY = (VIEWPORT_HEIGHT * 0.5) / maxAbsY;
  return Math.max(MIN_SCALE, Math.min(1.12, Math.min(scaleX, scaleY)));
}

function getEdgePath(
  source: WordGraphNode,
  target: WordGraphNode,
  isCrossEdge: boolean
): string {
  if (!isCrossEdge) {
    return `M ${source.x} ${source.y} L ${target.x} ${target.y}`;
  }
  // Subtle outward quadratic curve for neighbor-to-neighbor cross-edges
  const mx = (source.x + target.x) * 0.5;
  const my = (source.y + target.y) * 0.5;
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const dist = Math.hypot(dx, dy) || 1;
  // Bend gently away from origin (0,0) so cross-edges never cut straight through center
  const lenMid = Math.hypot(mx, my) || 1;
  const bend = Math.min(34, dist * 0.16);
  const cx = mx + (mx / lenMid) * bend;
  const cy = my + (my / lenMid) * bend;
  return `M ${source.x} ${source.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${target.x} ${target.y}`;
}

export function WordWebCanvas({
  graph,
  lang,
  theme,
  showRomanization,
  showEnglish,
  onSelectWordId,
}: WordWebCanvasProps) {
  const isDark = theme === 'dark';
  const textDir = getUiDirection(lang);
  const palettes = useMemo(() => getRelationPalettes(isDark), [isDark]);

  const initialFitScale = useMemo(() => computeInitialFitScale(graph), [graph]);

  const [transform, setTransform] = useState<WordGraphTransform>({
    x: 0,
    y: 0,
    scale: initialFitScale,
  });
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [selectedPreviewId, setSelectedPreviewId] = useState<number>(
    graph.centerId
  );
  const [activeRelationFilter, setActiveRelationFilter] =
    useState<NeighborRelation | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const activePointersRef = useRef<
    Map<number, { clientX: number; clientY: number }>
  >(new Map());
  const suppressClickNodeIdRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const gestureRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    primaryPointerId: number;
    startClientX: number;
    startClientY: number;
    lastViewX: number;
    lastViewY: number;
    moved: boolean;
    pinchOccurred: boolean;
    startedOnNode: boolean;
    startedNodeId: number | null;
    lastEmptyTapTime: number;
    lastEmptyTapClientX: number;
    lastEmptyTapClientY: number;
  }>({
    mode: 'none',
    primaryPointerId: -1,
    startClientX: 0,
    startClientY: 0,
    lastViewX: 0,
    lastViewY: 0,
    moved: false,
    pinchOccurred: false,
    startedOnNode: false,
    startedNodeId: null,
    lastEmptyTapTime: 0,
    lastEmptyTapClientX: 0,
    lastEmptyTapClientY: 0,
  });

  // Reset camera & preview whenever centered word changes
  useEffect(() => {
    setTransform({ x: 0, y: 0, scale: initialFitScale });
    setHoveredId(null);
    setSelectedPreviewId(graph.centerId);
    setActiveRelationFilter(null);
    activePointersRef.current.clear();
    gestureRef.current.mode = 'none';
    gestureRef.current.pinchOccurred = false;
    gestureRef.current.moved = false;
    gestureRef.current.startedOnNode = false;
    gestureRef.current.startedNodeId = null;
    setIsDragging(false);
  }, [graph.centerId, initialFitScale]);

  const nodeMap = useMemo(() => {
    const map = new Map<number, WordGraphNode>();
    for (let i = 0; i < graph.nodes.length; i++) {
      map.set(graph.nodes[i].id, graph.nodes[i]);
    }
    return map;
  }, [graph.nodes]);

  const pillMetricsMap = useMemo(() => {
    const map = new Map<number, ReturnType<typeof computePillMetrics>>();
    for (let i = 0; i < graph.nodes.length; i++) {
      map.set(graph.nodes[i].id, computePillMetrics(graph.nodes[i]));
    }
    return map;
  }, [graph.nodes]);

  // Compute subtle concentric guide ring radii from actual placed nodes
  const guideRings = useMemo(() => {
    let r1Sum = 0;
    let r1Count = 0;
    let r2Sum = 0;
    let r2Count = 0;
    for (let i = 0; i < graph.nodes.length; i++) {
      const n = graph.nodes[i];
      if (n.ring === 1) {
        r1Sum += Math.hypot(n.x, n.y);
        r1Count += 1;
      } else if (n.ring === 2) {
        r2Sum += Math.hypot(n.x, n.y);
        r2Count += 1;
      }
    }
    return {
      r1: r1Count > 0 ? Math.round(r1Sum / r1Count) : 0,
      r2: r2Count > 0 ? Math.round(r2Sum / r2Count) : 0,
    };
  }, [graph.nodes]);

  const focusedNodeId = hoveredId ?? selectedPreviewId;
  const previewNode =
    nodeMap.get(focusedNodeId) ?? nodeMap.get(graph.centerId) ?? graph.nodes[0];

  const connectedToHovered = useMemo(() => {
    if (hoveredId === null) return null;
    const set = new Set<number>([hoveredId]);
    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i];
      if (e.source === hoveredId) set.add(e.target);
      if (e.target === hoveredId) set.add(e.source);
    }
    return set;
  }, [graph.edges, hoveredId]);

  const adjustScale = useCallback(
    (factor: number, anchor: WordGraphPoint = { x: 0, y: 0 }) => {
      setTransform((prev) =>
        zoomTransformAroundPoint(
          prev,
          prev.scale * factor,
          anchor,
          MIN_SCALE,
          MAX_SCALE
        )
      );
    },
    []
  );

  const handleResetView = useCallback(() => {
    setTransform({ x: 0, y: 0, scale: initialFitScale });
    setActiveRelationFilter(null);
  }, [initialFitScale]);

  const toggleDoubleTapZoom = useCallback(
    (viewPoint: WordGraphPoint) => {
      setTransform((prev) => {
        const isAtInitialZoom =
          Math.abs(prev.scale - initialFitScale) /
            Math.max(initialFitScale, 0.01) <=
            0.06 && Math.hypot(prev.x, prev.y) < 20;
        if (isAtInitialZoom) {
          return zoomTransformAroundPoint(
            prev,
            DOUBLE_TAP_ZOOM_SCALE,
            viewPoint,
            MIN_SCALE,
            MAX_SCALE
          );
        }
        return { x: 0, y: 0, scale: initialFitScale };
      });
    },
    [initialFitScale]
  );

  const hasConnections =
    graph.counts.base +
      graph.counts.synonym +
      graph.counts.family +
      graph.counts.backlink >
      0 && graph.nodes.length > 1;

  // Attach non-passive wheel listener so cursor-anchored wheel/trackpad pinch never warns
  useEffect(() => {
    if (!hasConnections) return;
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const viewPoint = clientToViewBox(el, ev.clientX, ev.clientY);
      let factor: number;
      if (ev.ctrlKey) {
        // Trackpad pinch-zoom emits wheel events with ctrlKey=true and fine deltaY
        const clampedDelta = Math.max(-45, Math.min(45, ev.deltaY));
        factor = Math.exp(-clampedDelta * 0.012);
      } else {
        factor = ev.deltaY < 0 ? 1.14 : 0.88;
      }
      setTransform((prev) =>
        zoomTransformAroundPoint(
          prev,
          prev.scale * factor,
          viewPoint,
          MIN_SCALE,
          MAX_SCALE
        )
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [hasConnections]);

  const handlePointerDown = useCallback(
    (ev: ReactPointerEvent<SVGSVGElement>) => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;

      const svg = svgRef.current;
      const pointers = activePointersRef.current;
      pointers.set(ev.pointerId, {
        clientX: ev.clientX,
        clientY: ev.clientY,
      });

      const targetEl = ev.target as Element | null;
      const nodeEl = targetEl?.closest('[data-word-node="true"]');
      const startedOnNode = Boolean(nodeEl);
      const rawNodeId = nodeEl?.getAttribute('data-word-node-id');
      const parsedNodeId =
        rawNodeId !== null && rawNodeId !== undefined
          ? Number(rawNodeId)
          : null;

      const gesture = gestureRef.current;

      if (pointers.size >= 2) {
        // Initiate two-finger pinch even if the 1st finger landed on a word node
        gesture.mode = 'pinch';
        gesture.pinchOccurred = true;
        gesture.moved = true;
        setIsDragging(true);
        for (const pid of pointers.keys()) {
          try {
            ev.currentTarget.setPointerCapture(pid);
          } catch {
            // Ignore capture failures in synthetic environments
          }
        }
        return;
      }

      const viewPt = clientToViewBox(svg, ev.clientX, ev.clientY);
      gesture.primaryPointerId = ev.pointerId;
      gesture.startClientX = ev.clientX;
      gesture.startClientY = ev.clientY;
      gesture.lastViewX = viewPt.x;
      gesture.lastViewY = viewPt.y;
      gesture.moved = false;
      gesture.pinchOccurred = false;
      gesture.startedOnNode = startedOnNode;
      gesture.startedNodeId =
        parsedNodeId !== null && Number.isFinite(parsedNodeId)
          ? parsedNodeId
          : null;

      if (!startedOnNode) {
        gesture.mode = 'pan';
        setIsDragging(true);
        try {
          ev.currentTarget.setPointerCapture(ev.pointerId);
        } catch {
          // Ignore capture failures in synthetic environments
        }
      } else {
        gesture.mode = 'none';
      }
    },
    []
  );

  const handlePointerMove = useCallback(
    (ev: ReactPointerEvent<SVGSVGElement>) => {
      const pointers = activePointersRef.current;
      if (!pointers.has(ev.pointerId)) return;

      const svg = svgRef.current;
      const gesture = gestureRef.current;

      if (pointers.size >= 2) {
        const iterator = pointers.entries();
        const first = iterator.next().value as [
          number,
          { clientX: number; clientY: number },
        ];
        const second = iterator.next().value as [
          number,
          { clientX: number; clientY: number },
        ];

        const prevP1 = clientToViewBox(
          svg,
          first[1].clientX,
          first[1].clientY
        );
        const prevP2 = clientToViewBox(
          svg,
          second[1].clientX,
          second[1].clientY
        );

        pointers.set(ev.pointerId, {
          clientX: ev.clientX,
          clientY: ev.clientY,
        });

        const nextFirst = pointers.get(first[0]) ?? first[1];
        const nextSecond = pointers.get(second[0]) ?? second[1];
        const nextP1 = clientToViewBox(
          svg,
          nextFirst.clientX,
          nextFirst.clientY
        );
        const nextP2 = clientToViewBox(
          svg,
          nextSecond.clientX,
          nextSecond.clientY
        );

        gesture.mode = 'pinch';
        gesture.pinchOccurred = true;
        gesture.moved = true;

        setTransform((prev) =>
          computePinchTransform(
            prev,
            prevP1,
            prevP2,
            nextP1,
            nextP2,
            MIN_SCALE,
            MAX_SCALE
          )
        );
        return;
      }

      pointers.set(ev.pointerId, {
        clientX: ev.clientX,
        clientY: ev.clientY,
      });

      const travel = Math.hypot(
        ev.clientX - gesture.startClientX,
        ev.clientY - gesture.startClientY
      );
      if (travel >= DRAG_CLICK_THRESHOLD_PX) {
        gesture.moved = true;
        // Promote touch drag that started on a node into smooth canvas pan
        if (
          gesture.mode === 'none' &&
          gesture.startedOnNode &&
          ev.pointerType === 'touch'
        ) {
          const viewPt = clientToViewBox(svg, ev.clientX, ev.clientY);
          gesture.mode = 'pan';
          gesture.lastViewX = viewPt.x;
          gesture.lastViewY = viewPt.y;
          setIsDragging(true);
          try {
            ev.currentTarget.setPointerCapture(ev.pointerId);
          } catch {
            // Ignore capture failures
          }
          return;
        }
      }

      if (
        gesture.mode !== 'pan' ||
        gesture.primaryPointerId !== ev.pointerId
      ) {
        return;
      }

      const nextView = clientToViewBox(svg, ev.clientX, ev.clientY);
      const dx = nextView.x - gesture.lastViewX;
      const dy = nextView.y - gesture.lastViewY;
      gesture.lastViewX = nextView.x;
      gesture.lastViewY = nextView.y;

      setTransform((prev) => ({
        ...prev,
        x: prev.x + dx,
        y: prev.y + dy,
      }));
    },
    []
  );

  const handlePointerUpOrCancel = useCallback(
    (ev: ReactPointerEvent<SVGSVGElement>) => {
      const pointers = activePointersRef.current;
      const wasTracked = pointers.delete(ev.pointerId);
      const gesture = gestureRef.current;

      try {
        if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
          ev.currentTarget.releasePointerCapture(ev.pointerId);
        }
      } catch {
        // Ignore release errors
      }

      if (!wasTracked) return;

      const svg = svgRef.current;

      // Lifting 1 finger during a pinch: seamlessly rebase single-finger pan to remaining finger
      if (pointers.size === 1) {
        const remaining = pointers.entries().next().value as [
          number,
          { clientX: number; clientY: number },
        ];
        const remView = clientToViewBox(
          svg,
          remaining[1].clientX,
          remaining[1].clientY
        );
        gesture.mode = 'pan';
        gesture.primaryPointerId = remaining[0];
        gesture.lastViewX = remView.x;
        gesture.lastViewY = remView.y;
        gesture.moved = true;
        gesture.pinchOccurred = true;
        setIsDragging(true);
        return;
      }

      if (pointers.size > 1) return;

      const isUp = ev.type === 'pointerup';
      const didPinch = gesture.pinchOccurred;
      const didMove = gesture.moved;
      const startedOnNode = gesture.startedOnNode;
      const startedNodeId = gesture.startedNodeId;

      if (didPinch || didMove) {
        suppressClickUntilRef.current = Date.now() + 350;
      } else if (isUp && ev.pointerType === 'touch') {
        if (startedOnNode && startedNodeId !== null) {
          // Clean single-finger touch tap on a node: first tap previews, second tap recenters
          suppressClickNodeIdRef.current = startedNodeId;
          if (startedNodeId === graph.centerId) {
            setSelectedPreviewId(startedNodeId);
          } else if (selectedPreviewId === startedNodeId) {
            onSelectWordId(startedNodeId);
          } else {
            setSelectedPreviewId(startedNodeId);
          }
        } else if (!startedOnNode) {
          // Clean touch tap on empty canvas: check for double-tap zoom toggle
          const now = Date.now();
          const dt = now - gesture.lastEmptyTapTime;
          const dist = Math.hypot(
            ev.clientX - gesture.lastEmptyTapClientX,
            ev.clientY - gesture.lastEmptyTapClientY
          );
          if (dt <= DOUBLE_TAP_MAX_DELAY_MS && dist <= DOUBLE_TAP_MAX_DIST_PX) {
            gesture.lastEmptyTapTime = 0;
            toggleDoubleTapZoom(clientToViewBox(svg, ev.clientX, ev.clientY));
          } else {
            gesture.lastEmptyTapTime = now;
            gesture.lastEmptyTapClientX = ev.clientX;
            gesture.lastEmptyTapClientY = ev.clientY;
          }
        }
      }

      gesture.mode = 'none';
      gesture.primaryPointerId = -1;
      gesture.startedOnNode = false;
      gesture.startedNodeId = null;
      gesture.pinchOccurred = false;
      gesture.moved = false;
      setIsDragging(false);
    },
    [graph.centerId, onSelectWordId, selectedPreviewId, toggleDoubleTapZoom]
  );

  const handleSvgDoubleClick = useCallback(
    (ev: ReactMouseEvent<SVGSVGElement>) => {
      const targetEl = ev.target as Element | null;
      if (targetEl?.closest('[data-word-node="true"]')) return;
      if (Date.now() < suppressClickUntilRef.current) return;
      toggleDoubleTapZoom(
        clientToViewBox(svgRef.current, ev.clientX, ev.clientY)
      );
    },
    [toggleDoubleTapZoom]
  );

  const handleNodeClick = useCallback(
    (node: WordGraphNode) => {
      if (suppressClickNodeIdRef.current === node.id) {
        suppressClickNodeIdRef.current = null;
        return;
      }
      if (
        Date.now() < suppressClickUntilRef.current ||
        gestureRef.current.pinchOccurred ||
        gestureRef.current.moved
      ) {
        return;
      }
      setSelectedPreviewId(node.id);
      if (node.id !== graph.centerId) {
        onSelectWordId(node.id);
      }
    },
    [graph.centerId, onSelectWordId]
  );

  const legendItems: Array<{
    relation: NeighborRelation;
    count: number;
  }> = [
    { relation: 'base', count: graph.counts.base },
    { relation: 'synonym', count: graph.counts.synonym },
    { relation: 'family', count: graph.counts.family },
    { relation: 'backlink', count: graph.counts.backlink },
  ];

  const totalConnections =
    graph.counts.base +
    graph.counts.synonym +
    graph.counts.family +
    graph.counts.backlink;

  // Empty state for isolated words (0 connections)
  if (totalConnections === 0 || graph.nodes.length <= 1) {
    const centerNode = graph.nodes[0];
    return (
      <div
        dir={textDir}
        className="rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] p-6 text-center shadow-xs dark:border-[#213840] dark:bg-[#0F1E24]"
      >
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#0D6E6E]/30 bg-[#0D6E6E]/10 text-[#0D6E6E] dark:border-[#2DD4BF]/35 dark:bg-[#2DD4BF]/12 dark:text-[#2DD4BF]">
          <Waypoints className="h-7 w-7" />
        </div>

        <div
          dir="rtl"
          className="font-display-thaana inline-flex items-center justify-center rounded-full border border-[#0D6E6E]/40 bg-[#0D6E6E] px-5 py-1.5 text-xl font-bold text-white shadow-xs dark:border-[#2DD4BF]/50 dark:bg-[#2DD4BF] dark:text-[#0B161A]"
        >
          {graph.centerHeadword}
        </div>

        {showRomanization && centerNode?.romanized && (
          <div className="mt-2">
            <span
              dir="ltr"
              className="font-mono text-xs text-[#52636A] dark:text-[#9BB0B8]"
            >
              /{centerNode.romanized}/
            </span>
          </div>
        )}

        {showEnglish && centerNode?.enGloss && (
          <p
            dir="ltr"
            className="mt-1 text-xs font-medium text-[#0D6E6E] dark:text-[#2DD4BF]"
          >
            {centerNode.enGloss}
          </p>
        )}

        <p className="mx-auto mt-4 max-w-sm text-sm font-semibold text-[#142126] dark:text-[#F1F5F9]">
          {t(
            'މި ބަހާ ގުޅިފައިވާ އެހެން ބަހެއް ނެތް',
            'No linked words in this web yet',
            lang
          )}
        </p>
        <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-[#52636A] dark:text-[#9BB0B8]">
          {t(
            'މި ބަހުގައި އެއްމާނަ ބަހެއް، އާއިލާ ބަހެއް، ނުވަތަ އެހެން ބަހެއްގެ މާނައިގައި ހިމެނިފައިވާ ގުޅުމެއް ނެތެވެ.',
            'This entry has no recorded synonyms, root family, derived base, or reverse-dictionary references.',
            lang
          )}
        </p>
      </div>
    );
  }

  // Sort nodes so center and hovered/selected node render last (always on top in SVG)
  const orderedNodes = [...graph.nodes].sort((a, b) => {
    const score = (n: WordGraphNode) => {
      if (n.id === hoveredId) return 4;
      if (n.id === selectedPreviewId && n.id !== graph.centerId) return 3;
      if (n.relation === 'center') return 2;
      return n.ring === 1 ? 1 : 0;
    };
    return score(a) - score(b);
  });

  const renderEdge = (edge: WordGraphEdge, idx: number) => {
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (!src || !tgt) return null;

    const isCrossEdge =
      edge.source !== graph.centerId && edge.target !== graph.centerId;
    const palette = palettes[edge.relation];
    const isHighlighted =
      hoveredId !== null &&
      (edge.source === hoveredId || edge.target === hoveredId);
    const isFilteredOut =
      activeRelationFilter !== null && edge.relation !== activeRelationFilter;

    let opacity = isCrossEdge ? 0.34 : 0.62;
    if (isFilteredOut) opacity = 0.08;
    else if (hoveredId !== null) opacity = isHighlighted ? 0.95 : 0.14;

    const strokeWidth = isHighlighted ? 2.4 : isCrossEdge ? 1.25 : 1.7;
    const dashArray =
      edge.relation === 'backlink'
        ? '4 4'
        : isCrossEdge
          ? '2.5 3.5'
          : undefined;

    return (
      <path
        key={`${edge.source}-${edge.target}-${idx}`}
        d={getEdgePath(src, tgt, isCrossEdge)}
        fill="none"
        stroke={palette.edge}
        strokeWidth={strokeWidth}
        strokeDasharray={dashArray}
        strokeLinecap="round"
        opacity={opacity}
        className="transition-opacity duration-150"
      />
    );
  };

  const renderRelationIcon = (relation: WordGraphRelation) => {
    switch (relation) {
      case 'base':
        return <Sparkles className="h-3.5 w-3.5 shrink-0" />;
      case 'family':
        return <GitBranch className="h-3.5 w-3.5 shrink-0" />;
      case 'backlink':
        return <Link2 className="h-3.5 w-3.5 shrink-0" />;
      case 'center':
        return <Crosshair className="h-3.5 w-3.5 shrink-0" />;
      default:
        return <Compass className="h-3.5 w-3.5 shrink-0" />;
    }
  };

  const relativeZoomPct = Math.round(
    (transform.scale / Math.max(initialFitScale, 0.01)) * 100
  );
  const showZoomBadge =
    Math.abs(transform.scale - initialFitScale) /
      Math.max(initialFitScale, 0.01) >
    0.05;

  return (
    <div className="space-y-3" dir="ltr">
      {/* Compact Interactive Legend */}
      <div
        dir={textDir}
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E4DCCE] bg-white px-3 py-2 shadow-xs dark:border-[#213840] dark:bg-[#132329]"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {legendItems.map(({ relation, count }) => {
            const p = palettes[relation];
            const isActive = activeRelationFilter === relation;
            const disabled = count === 0;
            return (
              <button
                key={relation}
                type="button"
                disabled={disabled}
                aria-pressed={isActive}
                onClick={() =>
                  setActiveRelationFilter((prev) =>
                    prev === relation ? null : relation
                  )
                }
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-default disabled:opacity-40 ${
                  isActive
                    ? 'border-[#0D6E6E] bg-[#0D6E6E]/12 text-[#0D6E6E] dark:border-[#2DD4BF] dark:bg-[#2DD4BF]/15 dark:text-[#2DD4BF]'
                    : 'border-[#E4DCCE] bg-[#FAF7F2] text-[#142126] hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#182C33] dark:text-[#F1F5F9] dark:hover:bg-[#1E3640]'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${p.dotClass}`} />
                <span>{t(p.labelDv, p.labelEn, lang)}</span>
                <span
                  dir="ltr"
                  className="rounded-md bg-black/5 px-1 text-[10px] font-bold text-[#52636A] dark:bg-white/10 dark:text-[#9BB0B8]"
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <span
          dir="ltr"
          className="text-[11px] font-semibold text-[#52636A] dark:text-[#9BB0B8]"
        >
          {graph.nodes.length}{' '}
          {t('ބަސް', graph.nodes.length === 1 ? 'word' : 'words', lang)}
        </span>
      </div>

      {/* Interactive SVG Web Frame */}
      <div className="relative overflow-hidden rounded-2xl border border-[#E4DCCE] bg-[#FAF7F2] shadow-xs dark:border-[#213840] dark:bg-[#0F1E24]">
        <svg
          ref={svgRef}
          viewBox={`${-VIEWPORT_WIDTH / 2} ${-VIEWPORT_HEIGHT / 2} ${VIEWPORT_WIDTH} ${VIEWPORT_HEIGHT}`}
          role="img"
          aria-label={t(
            `${graph.centerHeadword} ގެ ބަސް ވިއުގަ`,
            `Word web for ${graph.centerHeadword}`,
            lang
          )}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onDoubleClick={handleSvgDoubleClick}
          className={`block h-[340px] w-full select-none touch-none sm:h-[400px] ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <defs>
            <radialGradient id="word-web-bg-glow" cx="50%" cy="50%" r="50%">
              <stop
                offset="0%"
                stopColor={isDark ? '#2DD4BF' : '#0D6E6E'}
                stopOpacity={isDark ? 0.14 : 0.08}
              />
              <stop
                offset="100%"
                stopColor={isDark ? '#0F1E24' : '#FAF7F2'}
                stopOpacity={0}
              />
            </radialGradient>
            <filter
              id="word-web-center-shadow"
              x="-25%"
              y="-25%"
              width="150%"
              height="150%"
            >
              <feDropShadow
                dx="0"
                dy="3"
                stdDeviation="5"
                floodColor={isDark ? '#000000' : '#0D6E6E'}
                floodOpacity={isDark ? 0.55 : 0.24}
              />
            </filter>
          </defs>

          {/* Subtle ambient radial reef backdrop */}
          <rect
            x={-VIEWPORT_WIDTH / 2}
            y={-VIEWPORT_HEIGHT / 2}
            width={VIEWPORT_WIDTH}
            height={VIEWPORT_HEIGHT}
            fill="url(#word-web-bg-glow)"
          />

          {/* Pan & Zoom Group */}
          <g
            transform={`translate(${transform.x.toFixed(2)}, ${transform.y.toFixed(2)}) scale(${transform.scale.toFixed(3)})`}
          >
            {/* Subtle concentric orbit guides */}
            {guideRings.r1 > 0 && (
              <circle
                cx={0}
                cy={0}
                r={guideRings.r1}
                fill="none"
                stroke={isDark ? '#213840' : '#E4DCCE'}
                strokeWidth={1.1}
                strokeDasharray="4 6"
                opacity={0.75}
              />
            )}
            {guideRings.r2 > 0 && (
              <circle
                cx={0}
                cy={0}
                r={guideRings.r2}
                fill="none"
                stroke={isDark ? '#213840' : '#E4DCCE'}
                strokeWidth={1}
                strokeDasharray="3 7"
                opacity={0.55}
              />
            )}

            {/* Edges */}
            <g>{graph.edges.map(renderEdge)}</g>

            {/* Nodes */}
            <g>
              {orderedNodes.map((node) => {
                const palette = palettes[node.relation];
                const metrics = pillMetricsMap.get(node.id) ?? computePillMetrics(node);
                const isCenter = node.relation === 'center';
                const isHovered = hoveredId === node.id;
                const isSelected = selectedPreviewId === node.id;
                const isFilteredOut =
                  activeRelationFilter !== null &&
                  !isCenter &&
                  node.relation !== activeRelationFilter;
                const isDimmedByHover =
                  connectedToHovered !== null && !connectedToHovered.has(node.id);

                const opacity = isFilteredOut
                  ? 0.22
                  : isDimmedByHover
                    ? 0.35
                    : 1;

                const pillRx = metrics.height / 2;
                const activeFill =
                  isHovered || (isSelected && !isCenter)
                    ? palette.fillActive
                    : palette.fill;

                return (
                  <g
                    key={node.id}
                    data-word-node="true"
                    data-word-node-id={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    opacity={opacity}
                    role="button"
                    tabIndex={0}
                    aria-label={`${node.headword} (${t(palette.labelDv, palette.labelEn, lang)})`}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() =>
                      setHoveredId((curr) => (curr === node.id ? null : curr))
                    }
                    onFocus={() => setHoveredId(node.id)}
                    onBlur={() =>
                      setHoveredId((curr) => (curr === node.id ? null : curr))
                    }
                    onClick={(ev) => {
                      ev.stopPropagation();
                      handleNodeClick(node);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        handleNodeClick(node);
                      }
                    }}
                    className="cursor-pointer outline-none transition-opacity duration-150"
                  >
                    {/* Center outer halo */}
                    {isCenter && (
                      <rect
                        x={-metrics.width / 2 - 5}
                        y={-metrics.height / 2 - 5}
                        width={metrics.width + 10}
                        height={metrics.height + 10}
                        rx={pillRx + 5}
                        ry={pillRx + 5}
                        fill="none"
                        stroke={palette.stroke}
                        strokeWidth={1.5}
                        opacity={0.42}
                      />
                    )}

                    {/* Node Capsule Pill */}
                    <rect
                      x={-metrics.width / 2}
                      y={-metrics.height / 2}
                      width={metrics.width}
                      height={metrics.height}
                      rx={pillRx}
                      ry={pillRx}
                      fill={activeFill}
                      stroke={palette.stroke}
                      strokeWidth={
                        isCenter ? 2.2 : isHovered || isSelected ? 2.4 : 1.5
                      }
                      filter={isCenter ? 'url(#word-web-center-shadow)' : undefined}
                    />

                    {/* Crisp Faruma Thaana Headword (never truncated mid-fili) */}
                    {metrics.lines.length === 1 ? (
                      <text
                        x={0}
                        y={0}
                        textAnchor="middle"
                        dominantBaseline="central"
                        direction="rtl"
                        unicodeBidi="isolate"
                        fill={palette.text}
                        fontSize={metrics.fontSize}
                        fontWeight={isCenter ? 700 : 600}
                        style={{
                          fontFamily:
                            '"Faruma", system-ui, -apple-system, sans-serif',
                        }}
                      >
                        {metrics.lines[0]}
                      </text>
                    ) : (
                      <text
                        x={0}
                        y={-7}
                        textAnchor="middle"
                        dominantBaseline="central"
                        direction="rtl"
                        unicodeBidi="isolate"
                        fill={palette.text}
                        fontSize={metrics.fontSize}
                        fontWeight={isCenter ? 700 : 600}
                        style={{
                          fontFamily:
                            '"Faruma", system-ui, -apple-system, sans-serif',
                        }}
                      >
                        <tspan x={0} dy={0}>
                          {metrics.lines[0]}
                        </tspan>
                        <tspan x={0} dy={16}>
                          {metrics.lines[1]}
                        </tspan>
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          </g>
        </svg>

        {/* Clickable Zoom % Indicator Pill (resets view on click) */}
        {showZoomBadge && (
          <button
            type="button"
            onClick={handleResetView}
            aria-label={t('އަޞްލު ސައިޒު', 'Reset view', lang)}
            title={t('އަޞްލު ސައިޒު', 'Reset view', lang)}
            className="absolute top-2.5 left-2.5 inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#E4DCCE] bg-white/95 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#142126] shadow-xs backdrop-blur transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329]/95 dark:text-[#F1F5F9] dark:hover:bg-[#1E3640]"
          >
            <span>{relativeZoomPct}%</span>
          </button>
        )}

        {/* Zoom & Reset Controls */}
        <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => adjustScale(1.22)}
            aria-label={t('ބޮޑުކުރޭ', 'Zoom in', lang)}
            title={t('ބޮޑުކުރޭ', 'Zoom in', lang)}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[#E4DCCE] bg-white/95 text-[#142126] shadow-xs backdrop-blur transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329]/95 dark:text-[#F1F5F9] dark:hover:bg-[#1E3640]"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => adjustScale(0.82)}
            aria-label={t('ކުޑަކުރޭ', 'Zoom out', lang)}
            title={t('ކުޑަކުރޭ', 'Zoom out', lang)}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[#E4DCCE] bg-white/95 text-[#142126] shadow-xs backdrop-blur transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329]/95 dark:text-[#F1F5F9] dark:hover:bg-[#1E3640]"
          >
            <Minus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label={t('އަޞްލު ސައިޒު', 'Reset view', lang)}
            title={t('އަޞްލު ސައިޒު', 'Reset view', lang)}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[#E4DCCE] bg-white/95 text-[#142126] shadow-xs backdrop-blur transition hover:bg-[#F2ECE1] dark:border-[#213840] dark:bg-[#132329]/95 dark:text-[#F1F5F9] dark:hover:bg-[#1E3640]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Subtle Pan/Zoom Hint */}
        <div
          dir={textDir}
          className="pointer-events-none absolute bottom-2 left-2.5 rounded-lg border border-[#E4DCCE]/80 bg-white/85 px-2 py-0.5 text-[10px] font-medium text-[#52636A] backdrop-blur dark:border-[#213840] dark:bg-[#132329]/85 dark:text-[#9BB0B8]"
        >
          {t(
            'ދެ އިނގިލިން ޒޫމްކުރޭ · ދަމާލައިގެން ހަރަކާތްކުރޭ · ބަހަކަށް ފިތާލާ',
            'Pinch or scroll to zoom · Drag to pan · Tap a word',
            lang
          )}
        </div>
      </div>

      {/* Hover / Tap Preview Card */}
      {previewNode && (
        <div
          dir={textDir}
          className="rounded-2xl border border-[#E4DCCE] bg-white p-3.5 shadow-xs dark:border-[#213840] dark:bg-[#132329]"
        >
          <div className="flex flex-wrap items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  dir="rtl"
                  className="font-display-thaana text-xl font-bold text-[#142126] dark:text-[#F1F5F9]"
                >
                  {previewNode.headword}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${palettes[previewNode.relation].badgeClass}`}
                >
                  {renderRelationIcon(previewNode.relation)}
                  <span>
                    {t(
                      palettes[previewNode.relation].labelDv,
                      palettes[previewNode.relation].labelEn,
                      lang
                    )}
                  </span>
                </span>
              </div>

              {(showRomanization && previewNode.romanized) ||
              (showEnglish && previewNode.enGloss) ? (
                <div
                  dir="ltr"
                  className="mt-1 flex flex-wrap items-center gap-2 text-xs"
                >
                  {showRomanization && previewNode.romanized && (
                    <span className="font-mono text-[#52636A] dark:text-[#9BB0B8]">
                      /{previewNode.romanized}/
                    </span>
                  )}
                  {showEnglish && previewNode.enGloss && (
                    <span className="font-semibold text-[#0D6E6E] dark:text-[#2DD4BF]">
                      {previewNode.enGloss}
                    </span>
                  )}
                </div>
              ) : null}
            </div>

            {previewNode.id !== graph.centerId && (
              <button
                type="button"
                onClick={() => onSelectWordId(previewNode.id)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#0D6E6E] px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#095555] dark:bg-[#2DD4BF] dark:text-[#0B161A] dark:hover:bg-[#14B8A6]"
              >
                <Waypoints className="h-3.5 w-3.5" />
                <span>{t('މި ބަހަށް ދޭ', 'Recenter Here', lang)}</span>
              </button>
            )}
          </div>

          {previewNode.primarySense && (
            <p
              dir="rtl"
              className="thaana-reading mt-2 line-clamp-2 text-right text-sm text-[#52636A] dark:text-[#9BB0B8]"
            >
              {previewNode.primarySense}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
