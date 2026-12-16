import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '../src/types/dictionary.ts';
import {
  buildPathfinderGraph,
  buildPathfinderShareText,
  computeDistance,
  findShortestPath,
  generatePathfinderPuzzle,
  getPathfinderStepInfo,
} from '../src/lib/pathfinder.ts';

function makeEntry(
  id: number,
  overrides: Partial<DictionaryEntry> = {}
): DictionaryEntry {
  return {
    id,
    headword: overrides.headword ?? `ލަފުޒު${id}`,
    romanized: overrides.romanized ?? `lafuzu${id}`,
    graphemeCount: overrides.graphemeCount ?? 3,
    wordclasses: overrides.wordclasses ?? ['ނ'],
    inferredWordclass: overrides.inferredWordclass ?? null,
    senses: overrides.senses ?? [`މާނަ ${id}`],
    enGloss: overrides.enGloss !== undefined ? overrides.enGloss : `gloss ${id}`,
    categories: overrides.categories ?? [],
    dialects: overrides.dialects ?? [],
    registers: overrides.registers ?? [],
    synonymIds: overrides.synonymIds ?? [],
    synonymOfIds: overrides.synonymOfIds ?? [],
    explicitBaseIds: overrides.explicitBaseIds ?? [],
    familyIds: overrides.familyIds ?? [],
    familyRoot: overrides.familyRoot ?? `root-${id}`,
    referencedInCount: overrides.referencedInCount ?? 2,
    isCuratedDaily: overrides.isCuratedDaily ?? true,
  };
}

/**
 * Builds a realistic mini-graph with 6 hub clusters arranged along a chain
 * (distances 1..5 between hubs) plus satellites so every hub has degree >= 4.
 *
 * Chain of hub nodes:
 *   Hub 0 -- Hub 1 -- Hub 2 -- Hub 3 -- Hub 4 -- Hub 5
 * Each Hub k (0..5) also connects to 4 non-hub satellite nodes so degree >= 4.
 */
function buildRealisticMiniGraph() {
  const entries: DictionaryEntry[] = [];
  const links: number[][] = [];

  // Hub nodes: 0..5
  for (let h = 0; h < 6; h++) {
    entries.push(
      makeEntry(h, {
        headword: `މައިބަސް${h}`,
        romanized: `maibas${h}`,
        graphemeCount: 3,
        enGloss: `hub word ${h}`,
        isCuratedDaily: true,
        familyRoot: `fam-${h}`,
        senses: [`މާނަ 1 (${h})`, `މާނަ 2 (${h})`],
        referencedInCount: 10 + h,
      })
    );
    links.push([]);
  }

  // Satellite nodes: 6..29 (4 satellites per hub, non-curated so not hubs)
  let nextId = 6;
  for (let h = 0; h < 6; h++) {
    for (let s = 0; s < 4; s++) {
      const sid = nextId++;
      entries.push(
        makeEntry(sid, {
          headword: `ގޮފި${sid}`,
          romanized: `gofi${sid}`,
          graphemeCount: 2,
          enGloss: `sat ${sid}`,
          isCuratedDaily: false,
          familyRoot: `sat-${sid}`,
        })
      );
      links.push([]);
      // Connect hub <-> satellite via links (links[target] contains source)
      links[h].push(sid);
    }
  }

  // Connect hub chain using a mix of cross-links, synonyms, synonymOf, and explicitBaseIds
  // 0 <-> 1 via cross-link
  links[1].push(0);
  // 1 <-> 2 via synonymIds
  entries[1].synonymIds = [2];
  // 2 <-> 3 via synonymOfIds
  entries[3].synonymOfIds = [2];
  // 3 <-> 4 via explicitBaseIds
  entries[4].explicitBaseIds = [3];
  // 4 <-> 5 via cross-link
  links[5].push(4);

  const graph = buildPathfinderGraph(entries, links);
  return { entries, links, graph };
}

describe('Radheef Pathfinder Engine', () => {
  it('builds undirected deduplicated graph from links, synonyms, and base links and filters hubIds', () => {
    const entries: DictionaryEntry[] = [
      // Valid hub: single word, >= 2 graphemes, enGloss, curated, will have degree 4
      makeEntry(0, {
        headword: 'ކަނޑު',
        graphemeCount: 2,
        enGloss: 'sea',
        isCuratedDaily: true,
        synonymIds: [1, 0, 999], // includes self-loop and invalid ID to be ignored
      }),
      // Multi-word phrase -> NOT a hub even if degree >= 4
      makeEntry(1, {
        headword: 'ބޮޑު ކަނޑު',
        graphemeCount: 4,
        enGloss: 'open ocean',
        isCuratedDaily: true,
        synonymOfIds: [2],
      }),
      // Missing enGloss -> NOT a hub
      makeEntry(2, {
        headword: 'ރާޅު',
        graphemeCount: 2,
        enGloss: '',
        isCuratedDaily: true,
        explicitBaseIds: [3],
      }),
      // Not curated -> NOT a hub
      makeEntry(3, {
        headword: 'ފަޅު',
        graphemeCount: 2,
        enGloss: 'lagoon',
        isCuratedDaily: false,
      }),
      // Single grapheme -> NOT a hub
      makeEntry(4, {
        headword: 'މަ',
        graphemeCount: 1,
        enGloss: 'I',
        isCuratedDaily: true,
      }),
      // Valid hub: will also have degree 4
      makeEntry(5, {
        headword: 'ދޯނި',
        graphemeCount: 2,
        enGloss: 'boat',
        isCuratedDaily: true,
      }),
    ];

    // links[targetId] = sourceIds mentioning targetId
    const links: number[][] = [
      [1, 2, 3, 4, 2], // duplicate 2; makes 0 connected to 1,2,3,4
      [3, 4, 5],       // makes 1 connected to 0,2,3,4,5
      [5],             // 2 <-> 5
      [5],             // 3 <-> 5
      [5],             // 4 <-> 5 -> now 5 has neighbors 1,2,3,4 (degree 4)
      [],
    ];

    const graph = buildPathfinderGraph(entries, links);

    // Bidirectional and deduplicated, no self-loops, no out-of-range 999
    expect(graph.adj[0]).toEqual([1, 2, 3, 4]);
    expect(graph.adj[1]).toEqual([0, 2, 3, 4, 5]);
    expect(graph.adj[5]).toEqual([1, 2, 3, 4]);

    // Only entries 0 and 5 satisfy all hub criteria
    expect(graph.hubIds).toEqual([0, 5]);
  });

  it('finds shortest paths and computes exact distances with maxDepth enforcement', () => {
    const { graph } = buildRealisticMiniGraph();

    expect(findShortestPath(graph, 0, 0)).toEqual([0]);
    expect(computeDistance(graph, 0, 0)).toBe(0);

    expect(findShortestPath(graph, 0, 3)).toEqual([0, 1, 2, 3]);
    expect(computeDistance(graph, 0, 3)).toBe(3);

    expect(findShortestPath(graph, 0, 5)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(computeDistance(graph, 0, 5)).toBe(5);

    // Enforces maxDepth cap
    expect(findShortestPath(graph, 0, 5, 4)).toBeNull();
    expect(computeDistance(graph, 0, 5, 4)).toBeNull();

    // Out of bounds / invalid
    expect(findShortestPath(graph, -1, 2)).toBeNull();
    expect(findShortestPath(graph, 0, 999)).toBeNull();
  });

  it('generates deterministic daily puzzles with valid par in [3, 4] and optimalPathIds.length === par + 1', () => {
    const { entries, graph } = buildRealisticMiniGraph();

    const p1 = generatePathfinderPuzzle(graph, entries, '2026-12-16', false);
    const p2 = generatePathfinderPuzzle(graph, entries, '2026-12-16', false);

    expect(p1).not.toBeNull();
    expect(p1).toEqual(p2);

    if (!p1) return;
    expect(p1.dateKey).toBe('2026-12-16');
    expect(p1.isPractice).toBe(false);
    expect([3, 4]).toContain(p1.par);
    expect(p1.optimalPathIds.length).toBe(p1.par + 1);
    expect(p1.optimalPathIds[0]).toBe(p1.startId);
    expect(p1.optimalPathIds[p1.optimalPathIds.length - 1]).toBe(p1.targetId);
    expect(graph.hubIds).toContain(p1.startId);
    expect(graph.hubIds).toContain(p1.targetId);
    expect(computeDistance(graph, p1.startId, p1.targetId)).toBe(p1.par);

    // Every step in optimalPathIds must be a real edge in graph.adj
    for (let i = 0; i < p1.optimalPathIds.length - 1; i++) {
      const u = p1.optimalPathIds[i];
      const v = p1.optimalPathIds[i + 1];
      expect(graph.adj[u]).toContain(v);
    }

    // Practice flag preserved
    const practice = generatePathfinderPuzzle(graph, entries, 'practice-99', true);
    expect(practice).not.toBeNull();
    expect(practice?.isPractice).toBe(true);
    expect([3, 4]).toContain(practice?.par);
  });

  it('prefers non-overlapping familyRoot targets when available', () => {
    const entries: DictionaryEntry[] = [];
    const links: number[][] = [];

    // Hub 0 (familyRoot: 'ocean') -> bridge 1 -> bridge 2 -> Hub 3 (familyRoot: 'ocean') & Hub 4 (familyRoot: 'sky')
    entries.push(makeEntry(0, { familyRoot: 'ocean', isCuratedDaily: true }));
    entries.push(makeEntry(1, { familyRoot: 'b1', isCuratedDaily: false }));
    entries.push(makeEntry(2, { familyRoot: 'b2', isCuratedDaily: false }));
    entries.push(makeEntry(3, { familyRoot: 'ocean', isCuratedDaily: true }));
    entries.push(makeEntry(4, { familyRoot: 'sky', isCuratedDaily: true }));
    for (let i = 0; i < 5; i++) links.push([]);

    // Give hubs 0, 3, 4 enough satellites for degree >= 4
    let nextId = 5;
    for (const hub of [0, 3, 4]) {
      for (let s = 0; s < 4; s++) {
        const sid = nextId++;
        entries.push(makeEntry(sid, { isCuratedDaily: false }));
        links.push([]);
        links[hub].push(sid);
      }
    }

    links[1].push(0);
    links[2].push(1);
    links[3].push(2);
    links[4].push(2);

    const graph = buildPathfinderGraph(entries, links);
    // Hub 0 is at distance 3 from both Hub 3 (same familyRoot 'ocean') and Hub 4 ('sky').
    // Hub 3 and Hub 4 are at distance 2 from each other, so the only valid distance-3 pairs involve Hub 0 <-> {3, 4}.
    // Non-overlapping familyRoot must always prefer pair {0, 4}!
    for (let i = 0; i < 10; i++) {
      const p = generatePathfinderPuzzle(graph, entries, `seed-${i}`, true);
      expect(p).not.toBeNull();
      const pair = [p!.startId, p!.targetId].sort((a, b) => a - b);
      expect(pair).toEqual([0, 4]);
    }
  });

  it('always includes shortest-path neighbor in getPathfinderStepInfo even when tightly capped', () => {
    const entries: DictionaryEntry[] = [];
    const links: number[][] = [];

    // Node 0: start node with 15 very rich direct-synonym distractors (1..15)
    // and 1 very plain low-priority neighbor (16) that leads to target (17).
    entries.push(
      makeEntry(0, {
        headword: 'ފެށުން',
        synonymIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      })
    );
    links.push([]);

    for (let i = 1; i <= 15; i++) {
      entries.push(
        makeEntry(i, {
          headword: `މުއްސަނދި${i}`,
          enGloss: `rich synonym ${i}`,
          isCuratedDaily: true,
          senses: ['s1', 's2', 's3', 's4', 's5'],
          referencedInCount: 500,
        })
      );
      links.push([]);
    }

    // Node 16: low-priority bridge (no gloss, multi-word, not curated, 0 refs)
    entries.push(
      makeEntry(16, {
        headword: 'ދުރު ލަފުޒު',
        enGloss: '',
        isCuratedDaily: false,
        senses: ['s1'],
        referencedInCount: 0,
      })
    );
    links.push([]);

    // Node 17: target
    entries.push(
      makeEntry(17, {
        headword: 'ލަނޑުދަނޑި',
        enGloss: 'target',
        isCuratedDaily: true,
      })
    );
    links.push([]);

    // Connect 0 <-> 16 <-> 17 via cross-links
    links[16].push(0);
    links[17].push(16);

    const graph = buildPathfinderGraph(entries, links);

    // Cap neighbors strictly to 5 (far smaller than 16 total neighbors!)
    const step = getPathfinderStepInfo(graph, entries, 0, 17, 5);
    expect(step).not.toBeNull();
    expect(step!.entry.id).toBe(0);
    expect(step!.distanceToTarget).toBe(2);
    expect(step!.neighborEntries.length).toBe(5);

    const returnedIds = step!.neighborEntries.map((e) => e.id);
    // Optimal neighbor 16 MUST be included despite having the lowest intrinsic score!
    expect(returnedIds).toContain(16);
    // And it must not be spoiled at index 0 ahead of rich direct synonyms
    expect(returnedIds[0]).not.toBe(16);

    // Determinism check
    const stepRepeat = getPathfinderStepInfo(graph, entries, 0, 17, 5);
    expect(stepRepeat!.neighborEntries.map((e) => e.id)).toEqual(returnedIds);

    // One step closer: from 16 -> 17, distance is 1 and target 17 is included
    const finalStep = getPathfinderStepInfo(graph, entries, 16, 17, 2);
    expect(finalStep!.distanceToTarget).toBe(1);
    expect(finalStep!.neighborEntries.map((e) => e.id)).toContain(17);
  });

  it('builds deterministic bilingual Pathfinder share text for won, over-par, gave-up, and practice runs', () => {
    const onPar = buildPathfinderShareText('2026-12-16', 3, 3, true, false);
    const onParRepeat = buildPathfinderShareText('2026-12-16', 3, 3, true, false);
    expect(onPar).toBe(onParRepeat);
    expect(onPar).toContain('2026-12-16');
    expect(onPar).toContain('3 hops');
    expect(onPar).toContain('Par 3');
    expect(onPar).toContain('🟩🟩🟩');
    expect(onPar).toContain('🎯');

    const overPar = buildPathfinderShareText('2026-12-16', 5, 3, true, false);
    expect(overPar).toContain('5 hops');
    expect(overPar).toContain('Par 3');
    expect(overPar).toContain('🟩🟩🟩🟨🟨');
    expect(overPar).not.toContain('🎯');

    const gaveUp = buildPathfinderShareText('2026-12-16', 4, 3, false, false);
    expect(gaveUp).toContain('X hops');
    expect(gaveUp).toContain('Par 3');
    expect(gaveUp).toContain('⬜⬜⬜');
    expect(gaveUp).toContain('🏳️');

    const practice = buildPathfinderShareText('2026-12-16', 4, 4, true, true);
    expect(practice).toContain('(Practice)');
    expect(practice).not.toContain('2026-12-16');
    expect(practice).toContain('4 hops');
    expect(practice).toContain('Par 4');
  });
});
