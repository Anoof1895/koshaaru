import type { DictionaryEntry } from '../types/dictionary.ts';
import { fnv1aHash, mulberry32 } from './date.ts';

export interface PathfinderGraph {
  adj: number[][];
  hubIds: number[];
}

export interface PathfinderPuzzle {
  dateKey: string;
  isPractice: boolean;
  startId: number;
  targetId: number;
  par: number;
  optimalPathIds: number[];
}

export interface PathfinderStepInfo {
  entry: DictionaryEntry;
  neighborEntries: DictionaryEntry[];
  distanceToTarget: number | null;
}

export interface PathfinderRecord {
  dateKey: string;
  startId: number;
  targetId: number;
  par: number;
  pathIds: number[];
  status: 'playing' | 'won' | 'gave_up';
}

const DEFAULT_MAX_DEPTH = 8;
const DEFAULT_MAX_NEIGHBORS = 48;

function getEntryById(
  entries: DictionaryEntry[],
  id: number
): DictionaryEntry | undefined {
  if (id < 0) return undefined;
  const direct = entries[id];
  if (direct && direct.id === id) return direct;
  return entries.find((e) => e.id === id);
}

/**
 * Builds an undirected deduplicated adjacency list across Koshaaru's cross-links,
 * synonyms, reverse synonyms, and explicit base word links, plus a deterministic
 * list of curated single-word hub IDs suitable for Pathfinder puzzles.
 */
export function buildPathfinderGraph(
  entries: DictionaryEntry[],
  links: number[][]
): PathfinderGraph {
  let maxId = entries.length - 1;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].id > maxId) {
      maxId = entries[i].id;
    }
  }

  const size = Math.max(0, maxId + 1);
  const entryById = new Array<DictionaryEntry | undefined>(size);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry && entry.id >= 0 && entry.id < size) {
      entryById[entry.id] = entry;
    }
  }

  const adjSets = new Array<Set<number> | undefined>(size);

  const addEdge = (a: number, b: number) => {
    if (a === b || a < 0 || b < 0 || a >= size || b >= size) return;
    if (!entryById[a] || !entryById[b]) return;
    let setA = adjSets[a];
    if (!setA) {
      setA = new Set<number>();
      adjSets[a] = setA;
    }
    setA.add(b);

    let setB = adjSets[b];
    if (!setB) {
      setB = new Set<number>();
      adjSets[b] = setB;
    }
    setB.add(a);
  };

  // Cross-links: links[targetId] is the list of sourceIds mentioning targetId
  const linkCount = Math.min(links.length, size);
  for (let targetId = 0; targetId < linkCount; targetId++) {
    const sources = links[targetId];
    if (!Array.isArray(sources) || !entryById[targetId]) continue;
    for (let j = 0; j < sources.length; j++) {
      addEdge(sources[j], targetId);
    }
  }

  // Synonyms, reverse synonyms, and explicit base word links
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const id = entry.id;
    const syns = entry.synonymIds;
    if (Array.isArray(syns)) {
      for (let j = 0; j < syns.length; j++) {
        addEdge(id, syns[j]);
      }
    }
    const synOf = entry.synonymOfIds;
    if (Array.isArray(synOf)) {
      for (let j = 0; j < synOf.length; j++) {
        addEdge(id, synOf[j]);
      }
    }
    const bases = entry.explicitBaseIds;
    if (Array.isArray(bases)) {
      for (let j = 0; j < bases.length; j++) {
        addEdge(id, bases[j]);
      }
    }
  }

  const adj: number[][] = new Array(size);
  for (let i = 0; i < size; i++) {
    const set = adjSets[i];
    adj[i] = set ? Array.from(set).sort((a, b) => a - b) : [];
  }

  const hubIds: number[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    if (
      !entry.headword.includes(' ') &&
      entry.graphemeCount >= 2 &&
      Boolean(entry.enGloss && entry.enGloss.trim()) &&
      entry.isCuratedDaily &&
      (adj[entry.id]?.length ?? 0) >= 4
    ) {
      hubIds.push(entry.id);
    }
  }

  hubIds.sort((a, b) => a - b);

  return { adj, hubIds };
}

/**
 * Fast BFS returning the shortest path `[startId, ..., targetId]` or `null`
 * if unreachable within `maxDepth` hops (default 8).
 */
export function findShortestPath(
  graph: PathfinderGraph,
  startId: number,
  targetId: number,
  maxDepth: number = DEFAULT_MAX_DEPTH
): number[] | null {
  const n = graph.adj.length;
  if (
    startId < 0 ||
    targetId < 0 ||
    startId >= n ||
    targetId >= n ||
    maxDepth < 0
  ) {
    return null;
  }

  if (startId === targetId) {
    return [startId];
  }
  if (maxDepth === 0) {
    return null;
  }

  const parent = new Int32Array(n);
  parent.fill(-1);
  const dist = new Int32Array(n);
  dist.fill(-1);

  const queue: number[] = [startId];
  parent[startId] = startId;
  dist[startId] = 0;

  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const d = dist[u];
    if (d >= maxDepth) continue;

    const neighbors = graph.adj[u];
    if (!neighbors) continue;

    const nextDist = d + 1;
    for (let i = 0; i < neighbors.length; i++) {
      const v = neighbors[i];
      if (dist[v] !== -1) continue;
      dist[v] = nextDist;
      parent[v] = u;

      if (v === targetId) {
        const path: number[] = [];
        let curr = targetId;
        while (curr !== startId) {
          path.push(curr);
          curr = parent[curr];
        }
        path.push(startId);
        path.reverse();
        return path;
      }

      if (nextDist < maxDepth) {
        queue.push(v);
      }
    }
  }

  return null;
}

/**
 * Computes shortest hop distance between two entry IDs within `maxDepth` (default 8).
 */
export function computeDistance(
  graph: PathfinderGraph,
  fromId: number,
  toId: number,
  maxDepth: number = DEFAULT_MAX_DEPTH
): number | null {
  const path = findShortestPath(graph, fromId, toId, maxDepth);
  return path ? path.length - 1 : null;
}

function computeDistancesFrom(
  graph: PathfinderGraph,
  originId: number,
  maxDepth: number = DEFAULT_MAX_DEPTH
): Int32Array {
  const n = graph.adj.length;
  const dist = new Int32Array(n);
  dist.fill(-1);
  if (originId < 0 || originId >= n || maxDepth < 0) return dist;

  dist[originId] = 0;
  if (maxDepth === 0) return dist;

  const queue: number[] = [originId];
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const d = dist[u];
    if (d >= maxDepth) continue;

    const neighbors = graph.adj[u];
    if (!neighbors) continue;

    const nextDist = d + 1;
    for (let i = 0; i < neighbors.length; i++) {
      const v = neighbors[i];
      if (dist[v] !== -1) continue;
      dist[v] = nextDist;
      if (nextDist < maxDepth) {
        queue.push(v);
      }
    }
  }

  return dist;
}

/**
 * Deterministically generates a Radheef Pathfinder puzzle with `par` 3 or 4,
 * preferring hub word pairs without overlapping `familyRoot`.
 */
export function generatePathfinderPuzzle(
  graph: PathfinderGraph,
  entries: DictionaryEntry[],
  seedKey: string,
  isPractice: boolean
): PathfinderPuzzle | null {
  const { adj, hubIds } = graph;
  const n = adj.length;
  if (hubIds.length < 2 || n === 0) return null;

  const hubSet = new Set<number>(hubIds);
  const rng = mulberry32(fnv1aHash(`radheef-pathfinder-v1:${seedKey}`));

  const triedStarts = new Set<number>();
  const candidateStarts: number[] = [];

  const maxRandomAttempts = Math.min(hubIds.length, 48);
  for (let i = 0; i < maxRandomAttempts * 3 && candidateStarts.length < maxRandomAttempts; i++) {
    const pick = hubIds[Math.floor(rng() * hubIds.length)];
    if (!triedStarts.has(pick)) {
      triedStarts.add(pick);
      candidateStarts.push(pick);
    }
  }

  // Deterministic fallback sweep for small graphs so no valid pair is missed
  if (candidateStarts.length < hubIds.length) {
    const startOffset = Math.floor(rng() * hubIds.length);
    for (let i = 0; i < hubIds.length; i++) {
      const pick = hubIds[(startOffset + i) % hubIds.length];
      if (!triedStarts.has(pick)) {
        triedStarts.add(pick);
        candidateStarts.push(pick);
        if (candidateStarts.length >= Math.min(hubIds.length, 96)) break;
      }
    }
  }

  const dist = new Int32Array(n);
  const parent = new Int32Array(n);
  let fallbackPuzzle: PathfinderPuzzle | null = null;

  const buildPuzzleFromPool = (
    startId: number,
    pool: number[]
  ): PathfinderPuzzle => {
    pool.sort((a, b) => a - b);
    const targetId = pool[Math.floor(rng() * pool.length)];

    const optimalPathIds: number[] = [];
    let curr = targetId;
    while (curr !== startId) {
      optimalPathIds.push(curr);
      curr = parent[curr];
    }
    optimalPathIds.push(startId);
    optimalPathIds.reverse();

    const par = optimalPathIds.length - 1;
    return {
      dateKey: seedKey,
      isPractice,
      startId,
      targetId,
      par,
      optimalPathIds,
    };
  };

  for (let sIdx = 0; sIdx < candidateStarts.length; sIdx++) {
    const startId = candidateStarts[sIdx];
    const startEntry = getEntryById(entries, startId);
    if (!startEntry) continue;

    dist.fill(-1);
    parent.fill(-1);

    const queue: number[] = [startId];
    dist[startId] = 0;
    parent[startId] = startId;

    const pref3: number[] = [];
    const pref4: number[] = [];
    const any3: number[] = [];
    const any4: number[] = [];

    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      const d = dist[u];
      if (d >= 4) continue;

      const neighbors = adj[u];
      if (!neighbors) continue;
      const nextDist = d + 1;

      for (let i = 0; i < neighbors.length; i++) {
        const v = neighbors[i];
        if (dist[v] !== -1) continue;
        dist[v] = nextDist;
        parent[v] = u;

        if (nextDist === 3 || nextDist === 4) {
          if (hubSet.has(v)) {
            const candEntry = getEntryById(entries, v);
            if (candEntry) {
              const nonOverlappingFamily =
                !startEntry.familyRoot ||
                !candEntry.familyRoot ||
                startEntry.familyRoot !== candEntry.familyRoot;
              if (nextDist === 3) {
                any3.push(v);
                if (nonOverlappingFamily) pref3.push(v);
              } else {
                any4.push(v);
                if (nonOverlappingFamily) pref4.push(v);
              }
            }
          }
        }

        if (nextDist < 4) {
          queue.push(v);
        }
      }
    }

    if (pref3.length > 0 && pref4.length > 0) {
      return buildPuzzleFromPool(startId, rng() < 0.5 ? pref3 : pref4);
    }
    if (pref3.length > 0) {
      return buildPuzzleFromPool(startId, pref3);
    }
    if (pref4.length > 0) {
      return buildPuzzleFromPool(startId, pref4);
    }

    if (!fallbackPuzzle) {
      if (any3.length > 0 && any4.length > 0) {
        fallbackPuzzle = buildPuzzleFromPool(startId, rng() < 0.5 ? any3 : any4);
      } else if (any3.length > 0) {
        fallbackPuzzle = buildPuzzleFromPool(startId, any3);
      } else if (any4.length > 0) {
        fallbackPuzzle = buildPuzzleFromPool(startId, any4);
      }
    }
  }

  return fallbackPuzzle;
}

function scoreNeighborEntry(
  neighbor: DictionaryEntry,
  currentId: number,
  directSynSet: Set<number>,
  directBaseSet: Set<number>
): number {
  let score = 0;
  if (directSynSet.has(neighbor.id)) score += 40;
  if (
    directBaseSet.has(neighbor.id) ||
    neighbor.explicitBaseIds?.includes(currentId)
  ) {
    score += 35;
  }
  if (neighbor.isCuratedDaily) score += 20;
  if (neighbor.enGloss && neighbor.enGloss.trim()) score += 15;
  if (!neighbor.headword.includes(' ')) score += 10;
  score += Math.min(10, (neighbor.senses?.length ?? 0) * 2);
  score += Math.min(
    10,
    Math.floor(Math.log2(1 + Math.max(0, neighbor.referencedInCount ?? 0)))
  );
  return score;
}

/**
 * Returns the current entry, up to `maxNeighbors` prioritized neighbor entries
 * (guaranteed to include every neighbor on a shortest path to `targetId` without
 * artificially spoiling its position in the list), and the exact shortest hop
 * distance to `targetId` (or `null` if > 8 hops / unreachable).
 */
export function getPathfinderStepInfo(
  graph: PathfinderGraph,
  entries: DictionaryEntry[],
  currentId: number,
  targetId: number,
  maxNeighbors: number = DEFAULT_MAX_NEIGHBORS
): PathfinderStepInfo | null {
  const entry = getEntryById(entries, currentId);
  if (!entry) return null;

  const distFromTarget = computeDistancesFrom(graph, targetId, DEFAULT_MAX_DEPTH);
  const rawDist =
    currentId >= 0 && currentId < distFromTarget.length
      ? distFromTarget[currentId]
      : -1;
  const distanceToTarget = rawDist >= 0 ? rawDist : null;

  const neighborIds = graph.adj[currentId] ?? [];
  if (maxNeighbors <= 0 || neighborIds.length === 0) {
    return {
      entry,
      neighborEntries: [],
      distanceToTarget,
    };
  }

  const directSynSet = new Set<number>([
    ...(entry.synonymIds ?? []),
    ...(entry.synonymOfIds ?? []),
  ]);
  const directBaseSet = new Set<number>(entry.explicitBaseIds ?? []);

  interface ScoredNeighbor {
    entry: DictionaryEntry;
    score: number;
    isOptimal: boolean;
  }

  const optimal: ScoredNeighbor[] = [];
  const others: ScoredNeighbor[] = [];

  for (let i = 0; i < neighborIds.length; i++) {
    const nid = neighborIds[i];
    const nEntry = getEntryById(entries, nid);
    if (!nEntry) continue;

    const isOptimal =
      distanceToTarget !== null &&
      distanceToTarget > 0 &&
      nid >= 0 &&
      nid < distFromTarget.length &&
      distFromTarget[nid] === distanceToTarget - 1;

    const score = scoreNeighborEntry(
      nEntry,
      currentId,
      directSynSet,
      directBaseSet
    );

    if (isOptimal) {
      optimal.push({ entry: nEntry, score, isOptimal: true });
    } else {
      others.push({ entry: nEntry, score, isOptimal: false });
    }
  }

  const compareIntrinsic = (a: ScoredNeighbor, b: ScoredNeighbor) =>
    b.score - a.score || a.entry.id - b.entry.id;

  optimal.sort(compareIntrinsic);
  others.sort(compareIntrinsic);

  const selected: ScoredNeighbor[] = [];
  for (let i = 0; i < optimal.length && selected.length < maxNeighbors; i++) {
    selected.push(optimal[i]);
  }
  for (let i = 0; i < others.length && selected.length < maxNeighbors; i++) {
    selected.push(others[i]);
  }

  // Sort final display order purely by intrinsic priority + id so optimal hops are never spoiled at index 0
  selected.sort(compareIntrinsic);

  return {
    entry,
    neighborEntries: selected.map((item) => item.entry),
    distanceToTarget,
  };
}

/**
 * Builds a bilingual emoji share summary for a completed Radheef Pathfinder run.
 */
export function buildPathfinderShareText(
  dateKey: string,
  hops: number,
  par: number,
  won: boolean,
  isPractice: boolean
): string {
  const safePar = Math.max(1, par);
  const safeHops = Math.max(0, hops);
  const header = isPractice
    ? `ރަދީފު މަގު · Pathfinder (Practice)`
    : `ރަދީފު މަގު · Pathfinder ${dateKey}`;

  if (!won) {
    const emptyBar = '⬜'.repeat(Math.min(safePar, 10));
    return `${header}\nX hops · Par ${safePar}\n🧭 ${emptyBar} 🏳️`;
  }

  const parBadge = safeHops <= safePar ? ' 🎯' : '';
  const maxVisualTiles = 12;
  const greenCount = Math.min(safeHops, safePar, maxVisualTiles);
  const yellowCount = Math.min(
    Math.max(0, safeHops - safePar),
    Math.max(0, maxVisualTiles - greenCount)
  );
  const overflow = safeHops > maxVisualTiles ? '…' : '';
  const trail = `${'🟩'.repeat(greenCount)}${'🟨'.repeat(yellowCount)}${overflow}`;

  return `${header}\n${safeHops} ${safeHops === 1 ? 'hop' : 'hops'} · Par ${safePar}${parBadge}\n🧭 ${trail} 🏁`;
}
