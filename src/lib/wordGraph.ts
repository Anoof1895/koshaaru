import type { DictionaryEntry } from '../types/dictionary.ts';

export type WordGraphRelation =
  | 'center'
  | 'synonym'
  | 'family'
  | 'base'
  | 'backlink';

export interface WordGraphNode {
  id: number;
  headword: string;
  romanized: string;
  enGloss?: string;
  primarySense?: string;
  relation: WordGraphRelation;
  ring: 0 | 1 | 2;
  x: number;
  y: number;
  radius: number;
}

export interface WordGraphEdge {
  source: number;
  target: number;
  relation: Exclude<WordGraphRelation, 'center'>;
}

export interface WordGraphData {
  centerId: number;
  centerHeadword: string;
  nodes: WordGraphNode[];
  edges: WordGraphEdge[];
  counts: { synonym: number; family: number; base: number; backlink: number };
}

export interface WordGraphBuildInput {
  entry: DictionaryEntry;
  synonymEntries: DictionaryEntry[];
  familyEntries: DictionaryEntry[];
  explicitBaseEntries: DictionaryEntry[];
  backlinkEntries: DictionaryEntry[];
  maxNodes?: number;
}

export interface WordGraphPoint {
  x: number;
  y: number;
}

export interface WordGraphTransform {
  x: number;
  y: number;
  scale: number;
}

const DEFAULT_MIN_SCALE = 0.45;
const DEFAULT_MAX_SCALE = 2.4;

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Pure helper that zooms a canvas transform toward `targetScale` while keeping
 * the world coordinate currently under `viewPoint` pinned to `viewPoint`.
 */
export function zoomTransformAroundPoint(
  transform: WordGraphTransform,
  targetScale: number,
  viewPoint: WordGraphPoint,
  minScale: number = DEFAULT_MIN_SCALE,
  maxScale: number = DEFAULT_MAX_SCALE
): WordGraphTransform {
  const safeMin = Math.max(1e-4, Math.min(minScale, maxScale));
  const safeMax = Math.max(safeMin, maxScale);
  const currentScale =
    Number.isFinite(transform.scale) && transform.scale > 0
      ? transform.scale
      : 1;
  const clampedTarget = Number.isFinite(targetScale)
    ? Math.max(safeMin, Math.min(safeMax, targetScale))
    : Math.max(safeMin, Math.min(safeMax, currentScale));

  const ratio = clampedTarget / currentScale;
  const nextX = viewPoint.x - (viewPoint.x - transform.x) * ratio;
  const nextY = viewPoint.y - (viewPoint.y - transform.y) * ratio;

  return {
    x: normalizeZero(nextX),
    y: normalizeZero(nextY),
    scale: clampedTarget,
  };
}

/**
 * Pure helper that computes the updated pan+zoom transform for a two-finger
 * pinch gesture between `(prevP1, prevP2)` and `(nextP1, nextP2)` in SVG
 * viewBox coordinates. Anchors zoom at the live pinch midpoint while allowing
 * simultaneous two-finger panning, and guards safely against zero distance.
 */
export function computePinchTransform(
  transform: WordGraphTransform,
  prevP1: WordGraphPoint,
  prevP2: WordGraphPoint,
  nextP1: WordGraphPoint,
  nextP2: WordGraphPoint,
  minScale: number = DEFAULT_MIN_SCALE,
  maxScale: number = DEFAULT_MAX_SCALE
): WordGraphTransform {
  const safeMin = Math.max(1e-4, Math.min(minScale, maxScale));
  const safeMax = Math.max(safeMin, maxScale);
  const currentScale =
    Number.isFinite(transform.scale) && transform.scale > 0
      ? transform.scale
      : 1;

  const prevMidX = (prevP1.x + prevP2.x) * 0.5;
  const prevMidY = (prevP1.y + prevP2.y) * 0.5;
  const nextMidX = (nextP1.x + nextP2.x) * 0.5;
  const nextMidY = (nextP1.y + nextP2.y) * 0.5;

  const prevDist = Math.hypot(prevP2.x - prevP1.x, prevP2.y - prevP1.y);
  const nextDist = Math.hypot(nextP2.x - nextP1.x, nextP2.y - nextP1.y);

  // Guard against collapsed/zero-distance finger positions: preserve pure midpoint pan
  if (prevDist < 1e-4 || nextDist < 1e-4) {
    const clampedCurrent = Math.max(safeMin, Math.min(safeMax, currentScale));
    return {
      x: normalizeZero(transform.x + (nextMidX - prevMidX)),
      y: normalizeZero(transform.y + (nextMidY - prevMidY)),
      scale: clampedCurrent,
    };
  }

  const targetScale = currentScale * (nextDist / prevDist);
  const nextScale = Math.max(safeMin, Math.min(safeMax, targetScale));

  // World coordinate under previous pinch midpoint stays pinned under next pinch midpoint
  const worldX = (prevMidX - transform.x) / currentScale;
  const worldY = (prevMidY - transform.y) / currentScale;

  return {
    x: normalizeZero(nextMidX - worldX * nextScale),
    y: normalizeZero(nextMidY - worldY * nextScale),
    scale: nextScale,
  };
}

type NeighborRelation = Exclude<WordGraphRelation, 'center'>;

const DEFAULT_MAX_NODES = 24;

const NODE_RADIUS: Record<WordGraphRelation, number> = {
  center: 42,
  base: 31,
  synonym: 29,
  family: 28,
  backlink: 25,
};

const REPULSION_ITERATIONS = 44;
const NODE_PADDING = 40;
const ANISOTROPIC_X_FACTOR = 1.38;

interface CandidateNode {
  entry: DictionaryEntry;
  relation: NeighborRelation;
  ring: 1 | 2;
}

function roundCoord(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function getEntryById(
  entries: DictionaryEntry[],
  id: number,
  fallbackMap: Map<number, DictionaryEntry> | null
): DictionaryEntry | undefined {
  if (id < 0) return undefined;
  const direct = entries[id];
  if (direct && direct.id === id) return direct;
  return fallbackMap?.get(id);
}

function buildFallbackMap(
  entries: DictionaryEntry[]
): Map<number, DictionaryEntry> | null {
  let needsMap = false;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].id !== i) {
      needsMap = true;
      break;
    }
  }
  if (!needsMap) return null;
  const map = new Map<number, DictionaryEntry>();
  for (let i = 0; i < entries.length; i++) {
    map.set(entries[i].id, entries[i]);
  }
  return map;
}

function scoreBacklinkEntry(entry: DictionaryEntry): number {
  let score = 0;
  if (entry.isCuratedDaily) score += 25;
  if (entry.enGloss && entry.enGloss.trim().length > 0) score += 20;
  if (!entry.headword.includes(' ')) score += 12;
  score += Math.min(12, entry.senses.length * 3);
  score += Math.min(
    18,
    Math.floor(Math.log2(1 + Math.max(0, entry.referencedInCount))) * 3
  );
  return score;
}

function selectCappedNeighbors(
  baseList: DictionaryEntry[],
  synonymList: DictionaryEntry[],
  familyList: DictionaryEntry[],
  backlinkList: DictionaryEntry[],
  budget: number
): CandidateNode[] {
  if (budget <= 0) return [];

  const totalAvailable =
    baseList.length +
    synonymList.length +
    familyList.length +
    backlinkList.length;

  const toCandidates = (
    list: DictionaryEntry[],
    relation: NeighborRelation,
    ring: 1 | 2
  ): CandidateNode[] => list.map((entry) => ({ entry, relation, ring }));

  if (totalAvailable <= budget) {
    return [
      ...toCandidates(baseList, 'base', 1),
      ...toCandidates(synonymList, 'synonym', 1),
      ...toCandidates(familyList, 'family', 1),
      ...toCandidates(backlinkList, 'backlink', 2),
    ];
  }

  // Tight cap (< 6 neighbors): enforce strict priority order base > synonym > family > backlink
  if (budget < 6) {
    const out: CandidateNode[] = [];
    const ordered: Array<{
      list: DictionaryEntry[];
      relation: NeighborRelation;
      ring: 1 | 2;
    }> = [
      { list: baseList, relation: 'base', ring: 1 },
      { list: synonymList, relation: 'synonym', ring: 1 },
      { list: familyList, relation: 'family', ring: 1 },
      { list: backlinkList, relation: 'backlink', ring: 2 },
    ];
    for (const bucket of ordered) {
      for (const entry of bucket.list) {
        if (out.length >= budget) break;
        out.push({ entry, relation: bucket.relation, ring: bucket.ring });
      }
    }
    return out;
  }

  // Balanced allocation for normal graph sizes while keeping base > synonym > family > backlink priority
  const baseCap = Math.min(baseList.length, Math.max(2, Math.floor(budget * 0.2)));
  const selectedBase = baseList.slice(0, baseCap);
  let remaining = budget - selectedBase.length;

  // Reserve up to ~35% of total budget for Ring 2 backlinks when present so Ring 2 isn't starved
  const desiredBacklinks = Math.min(
    backlinkList.length,
    Math.max(2, Math.floor(budget * 0.35))
  );
  const ring1Quota = Math.max(0, remaining - desiredBacklinks);

  // Split Ring 1 quota between synonyms and family, prioritizing synonyms on odd split
  const halfRing1 = Math.floor(ring1Quota / 2);
  let synTake = Math.min(synonymList.length, ring1Quota - halfRing1);
  let famTake = Math.min(familyList.length, halfRing1);

  // Redistribute unused Ring 1 quota across synonym -> family
  let ring1Leftover = ring1Quota - synTake - famTake;
  if (ring1Leftover > 0 && synTake < synonymList.length) {
    const extra = Math.min(ring1Leftover, synonymList.length - synTake);
    synTake += extra;
    ring1Leftover -= extra;
  }
  if (ring1Leftover > 0 && famTake < familyList.length) {
    const extra = Math.min(ring1Leftover, familyList.length - famTake);
    famTake += extra;
    ring1Leftover -= extra;
  }

  remaining -= synTake + famTake;

  // Fill remaining slots with backlinks first, then any unpicked bases/synonyms/family
  const backTake = Math.min(backlinkList.length, remaining);
  remaining -= backTake;

  let baseTake = selectedBase.length;
  if (remaining > 0 && baseTake < baseList.length) {
    const extra = Math.min(remaining, baseList.length - baseTake);
    baseTake += extra;
    remaining -= extra;
  }
  if (remaining > 0 && synTake < synonymList.length) {
    const extra = Math.min(remaining, synonymList.length - synTake);
    synTake += extra;
    remaining -= extra;
  }
  if (remaining > 0 && famTake < familyList.length) {
    const extra = Math.min(remaining, familyList.length - famTake);
    famTake += extra;
    remaining -= extra;
  }

  return [
    ...toCandidates(baseList.slice(0, baseTake), 'base', 1),
    ...toCandidates(synonymList.slice(0, synTake), 'synonym', 1),
    ...toCandidates(familyList.slice(0, famTake), 'family', 1),
    ...toCandidates(backlinkList.slice(0, backTake), 'backlink', 2),
  ];
}

function detectCrossRelation(
  a: DictionaryEntry,
  b: DictionaryEntry
): Exclude<WordGraphRelation, 'center' | 'backlink'> | null {
  if (
    a.explicitBaseIds.includes(b.id) ||
    b.explicitBaseIds.includes(a.id)
  ) {
    return 'base';
  }
  if (
    a.synonymIds.includes(b.id) ||
    a.synonymOfIds.includes(b.id) ||
    b.synonymIds.includes(a.id) ||
    b.synonymOfIds.includes(a.id)
  ) {
    return 'synonym';
  }
  if (
    a.familyIds.includes(b.id) ||
    b.familyIds.includes(a.id) ||
    (Boolean(a.familyRoot) && a.familyRoot === b.familyRoot)
  ) {
    return 'family';
  }
  return null;
}

/**
 * Pure deterministic radial + anti-overlap force-adjusted layout builder for a
 * single center dictionary entry and its categorized neighbors.
 */
export function buildWordGraph(input: WordGraphBuildInput): WordGraphData {
  const { entry } = input;
  const maxNodes = Math.max(
    1,
    Math.floor(input.maxNodes ?? DEFAULT_MAX_NODES)
  );
  const centerId = entry.id;

  // Deduplicate globally with strict priority: center > base > synonym > family > backlink
  const seen = new Set<number>([centerId]);

  const dedupeList = (list: DictionaryEntry[]): DictionaryEntry[] => {
    const out: DictionaryEntry[] = [];
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  };

  const uniqueBases = dedupeList(input.explicitBaseEntries ?? []);
  const uniqueSynonyms = dedupeList(input.synonymEntries ?? []);
  const uniqueFamily = dedupeList(input.familyEntries ?? []);
  const uniqueBacklinks = dedupeList(input.backlinkEntries ?? []);

  const selectedCandidates = selectCappedNeighbors(
    uniqueBases,
    uniqueSynonyms,
    uniqueFamily,
    uniqueBacklinks,
    maxNodes - 1
  );

  const ring1Candidates = selectedCandidates.filter((c) => c.ring === 1);
  const ring2Candidates = selectedCandidates.filter((c) => c.ring === 2);

  // Radial ring radii scale smoothly with density to prevent crowded pill labels
  const minR1ForCount =
    ring1Candidates.length > 0
      ? (ring1Candidates.length * 92) / (2 * Math.PI)
      : 158;
  const ring1Radius =
    ring1Candidates.length > 0
      ? Math.max(158, Math.round(Math.max(132 + ring1Candidates.length * 7, minR1ForCount)))
      : 158;

  const minR2ForCount =
    ring2Candidates.length > 0
      ? (ring2Candidates.length * 86) / (2 * Math.PI)
      : 0;
  const ring2Radius =
    ring1Candidates.length > 0
      ? Math.max(
          ring1Radius + Math.max(128, 108 + ring2Candidates.length * 4),
          Math.round(minR2ForCount)
        )
      : Math.max(
          170,
          Math.round(Math.max(140 + ring2Candidates.length * 7, minR2ForCount))
        );

  interface SimNode {
    entry: DictionaryEntry;
    relation: WordGraphRelation;
    ring: 0 | 1 | 2;
    x: number;
    y: number;
    radius: number;
    targetR: number;
  }

  const simNodes: SimNode[] = [
    {
      entry,
      relation: 'center',
      ring: 0,
      x: 0,
      y: 0,
      radius: NODE_RADIUS.center,
      targetR: 0,
    },
  ];

  // Initial angular placement for Ring 1 (grouped by base -> synonym -> family starting at top)
  const r1Count = ring1Candidates.length;
  for (let i = 0; i < r1Count; i++) {
    const c = ring1Candidates[i];
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / r1Count;
    simNodes.push({
      entry: c.entry,
      relation: c.relation,
      ring: 1,
      x: Math.cos(angle) * ring1Radius,
      y: Math.sin(angle) * ring1Radius,
      radius: NODE_RADIUS[c.relation],
      targetR: ring1Radius,
    });
  }

  // Initial angular placement for Ring 2 (staggered between Ring 1 spokes)
  const r2Count = ring2Candidates.length;
  const r2Offset = r2Count > 0 ? Math.PI / Math.max(r2Count, 6) : 0;
  for (let i = 0; i < r2Count; i++) {
    const c = ring2Candidates[i];
    const angle = -Math.PI / 2 + r2Offset + (2 * Math.PI * i) / r2Count;
    simNodes.push({
      entry: c.entry,
      relation: c.relation,
      ring: 2,
      x: Math.cos(angle) * ring2Radius,
      y: Math.sin(angle) * ring2Radius,
      radius: NODE_RADIUS[c.relation],
      targetR: ring2Radius,
    });
  }

  // Build primary spoke edges + neighbor-to-neighbor cross-edges
  const edges: WordGraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const addEdge = (
    source: number,
    target: number,
    relation: NeighborRelation
  ) => {
    if (source === target) return;
    const key =
      source < target ? `${source}:${target}` : `${target}:${source}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ source, target, relation });
  };

  for (let i = 1; i < simNodes.length; i++) {
    const node = simNodes[i];
    addEdge(centerId, node.entry.id, node.relation as NeighborRelation);
  }

  // Cross-edges between included neighbor nodes sharing base/synonym/family links
  const crossPairs: Array<[number, number]> = [];
  for (let i = 1; i < simNodes.length; i++) {
    for (let j = i + 1; j < simNodes.length; j++) {
      const rel = detectCrossRelation(simNodes[i].entry, simNodes[j].entry);
      if (rel) {
        addEdge(simNodes[i].entry.id, simNodes[j].entry.id, rel);
        crossPairs.push([i, j]);
      }
    }
  }

  // Deterministic force-adjusted anti-overlap relaxation
  if (simNodes.length > 2) {
    const dxArr = new Float64Array(simNodes.length);
    const dyArr = new Float64Array(simNodes.length);

    for (let iter = 0; iter < REPULSION_ITERATIONS; iter++) {
      dxArr.fill(0);
      dyArr.fill(0);

      // Gentle cross-edge attraction so linked neighbors drift slightly closer along their ring
      for (let k = 0; k < crossPairs.length; k++) {
        const [i, j] = crossPairs[k];
        const a = simNodes[i];
        const b = simNodes[j];
        const vx = b.x - a.x;
        const vy = b.y - a.y;
        const dist = Math.hypot(vx, vy);
        const ideal = (a.radius + b.radius + NODE_PADDING) * 1.45;
        if (dist > ideal) {
          const pull = Math.min(6, (dist - ideal) * 0.025);
          const ux = vx / dist;
          const uy = vy / dist;
          dxArr[i] += ux * pull;
          dyArr[i] += uy * pull;
          dxArr[j] -= ux * pull;
          dyArr[j] -= uy * pull;
        }
      }

      // Pairwise anisotropic repulsion (wider horizontal separation for Thaana pill labels)
      for (let i = 0; i < simNodes.length; i++) {
        for (let j = i + 1; j < simNodes.length; j++) {
          const a = simNodes[i];
          const b = simNodes[j];
          let vx = b.x - a.x;
          let vy = b.y - a.y;

          const minY = a.radius + b.radius + NODE_PADDING;
          const minX = minY * ANISOTROPIC_X_FACTOR;

          // Deterministic tie-breaker if two positions ever coincide
          if (Math.abs(vx) < 0.001 && Math.abs(vy) < 0.001) {
            const fallbackAngle = ((i * 7 + j * 13) % 360) * (Math.PI / 180);
            vx = Math.cos(fallbackAngle) * 0.5;
            vy = Math.sin(fallbackAngle) * 0.5;
          }

          const normDist = Math.hypot(vx / minX, vy / minY);
          if (normDist < 1) {
            const overlap = 1 - normDist;
            const len = Math.hypot(vx, vy) || 1;
            const push = overlap * minY * 0.45;
            const px = (vx / len) * push * 1.15;
            const py = (vy / len) * push;

            if (a.ring === 0) {
              dxArr[j] += px;
              dyArr[j] += py;
            } else if (b.ring === 0) {
              dxArr[i] -= px;
              dyArr[i] -= py;
            } else {
              dxArr[i] -= px * 0.5;
              dyArr[i] -= py * 0.5;
              dxArr[j] += px * 0.5;
              dyArr[j] += py * 0.5;
            }
          }
        }
      }

      // Apply displacements + radial ring spring + band clamping
      for (let i = 1; i < simNodes.length; i++) {
        const node = simNodes[i];
        node.x += dxArr[i];
        node.y += dyArr[i];

        const dist = Math.hypot(node.x, node.y) || 1;
        const springR = dist + (node.targetR - dist) * 0.14;

        let clampedR = springR;
        if (node.ring === 1) {
          const minR1 = NODE_RADIUS.center + node.radius + 54;
          const maxR1 = ring1Radius + 46;
          clampedR = Math.max(minR1, Math.min(maxR1, clampedR));
        } else {
          const minR2 =
            ring1Candidates.length > 0 ? ring1Radius + 96 : NODE_RADIUS.center + node.radius + 64;
          const maxR2 = ring2Radius + 75;
          clampedR = Math.max(minR2, Math.min(maxR2, clampedR));
        }

        const scale = clampedR / dist;
        node.x *= scale;
        node.y *= scale;
      }
    }
  }

  const counts = { synonym: 0, family: 0, base: 0, backlink: 0 };
  const nodes: WordGraphNode[] = simNodes.map((n) => {
    if (n.relation !== 'center') {
      counts[n.relation] += 1;
    }
    const trimmedGloss = n.entry.enGloss?.trim();
    const trimmedSense = n.entry.senses[0]?.trim();
    return {
      id: n.entry.id,
      headword: n.entry.headword,
      romanized: n.entry.romanized,
      ...(trimmedGloss ? { enGloss: trimmedGloss } : {}),
      ...(trimmedSense ? { primarySense: trimmedSense } : {}),
      relation: n.relation,
      ring: n.ring,
      x: roundCoord(n.x),
      y: roundCoord(n.y),
      radius: n.radius,
    };
  });

  return {
    centerId,
    centerHeadword: entry.headword,
    nodes,
    edges,
    counts,
  };
}

/**
 * Convenience builder that resolves a center entry's direct bases, synonyms,
 * root family, and ranked reverse-dictionary backlinks directly from the corpus.
 */
export function buildWordGraphFromCorpus(
  centerId: number,
  entries: DictionaryEntry[],
  links: number[][],
  maxNodes: number = DEFAULT_MAX_NODES
): WordGraphData | null {
  const fallbackMap = buildFallbackMap(entries);
  const centerEntry = getEntryById(entries, centerId, fallbackMap);
  if (!centerEntry) return null;

  const resolveIds = (ids: number[]): DictionaryEntry[] => {
    const out: DictionaryEntry[] = [];
    for (let i = 0; i < ids.length; i++) {
      const resolved = getEntryById(entries, ids[i], fallbackMap);
      if (resolved) out.push(resolved);
    }
    return out;
  };

  const explicitBaseEntries = resolveIds(centerEntry.explicitBaseIds ?? []);
  const combinedSynIds = Array.from(
    new Set([
      ...(centerEntry.synonymIds ?? []),
      ...(centerEntry.synonymOfIds ?? []),
    ])
  );
  const synonymEntries = resolveIds(combinedSynIds);
  const familyEntries = resolveIds(centerEntry.familyIds ?? []);

  const rawBacklinkIds =
    centerId >= 0 && centerId < links.length && Array.isArray(links[centerId])
      ? links[centerId]
      : [];

  // Rank backlinks deterministically by lexical richness so the best reverse links appear on Ring 2
  const backlinkEntries = resolveIds(rawBacklinkIds).sort(
    (a, b) => scoreBacklinkEntry(b) - scoreBacklinkEntry(a) || a.id - b.id
  );

  return buildWordGraph({
    entry: centerEntry,
    explicitBaseEntries,
    synonymEntries,
    familyEntries,
    backlinkEntries,
    maxNodes,
  });
}
