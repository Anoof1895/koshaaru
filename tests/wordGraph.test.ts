import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '../src/types/dictionary.ts';
import {
  buildWordGraph,
  buildWordGraphFromCorpus,
} from '../src/lib/wordGraph.ts';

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
    enGloss:
      overrides.enGloss !== undefined ? overrides.enGloss : `gloss ${id}`,
    categories: overrides.categories ?? [],
    dialects: overrides.dialects ?? [],
    registers: overrides.registers ?? [],
    synonymIds: overrides.synonymIds ?? [],
    synonymOfIds: overrides.synonymOfIds ?? [],
    explicitBaseIds: overrides.explicitBaseIds ?? [],
    familyIds: overrides.familyIds ?? [],
    familyRoot:
      overrides.familyRoot !== undefined ? overrides.familyRoot : null,
    referencedInCount: overrides.referencedInCount ?? 2,
    isCuratedDaily: overrides.isCuratedDaily ?? true,
  };
}

describe('Word Web Graph Engine (wordGraph.ts)', () => {
  it('places center at (0,0) on ring 0, direct links on ring 1, and backlinks on ring 2 with deterministic non-overlapping geometry', () => {
    const center = makeEntry(0, {
      headword: 'ކަނޑު',
      romanized: 'kandu',
      enGloss: 'sea, ocean',
      senses: ['ބޮޑު ފެންގަނޑު'],
    });
    const base = makeEntry(1, { headword: 'ކަނޑަ', romanized: 'kanda' });
    const syn1 = makeEntry(2, { headword: 'މާކަނޑު', romanized: 'maakandu' });
    const syn2 = makeEntry(3, { headword: 'ބަހުރު', romanized: 'bahuru' });
    const fam1 = makeEntry(4, { headword: 'ކަނޑުމަތި', romanized: 'kandumathi' });
    const fam2 = makeEntry(5, { headword: 'ކަނޑުއަޑި', romanized: 'kanduadi' });
    const back1 = makeEntry(6, { headword: 'ދޯނި', romanized: 'dhoni' });
    const back2 = makeEntry(7, { headword: 'މަސް', romanized: 'mas' });
    const back3 = makeEntry(8, { headword: 'ރާޅު', romanized: 'raalhu' });

    const input = {
      entry: center,
      explicitBaseEntries: [base],
      synonymEntries: [syn1, syn2],
      familyEntries: [fam1, fam2],
      backlinkEntries: [back1, back2, back3],
    };

    const g1 = buildWordGraph(input);
    const g2 = buildWordGraph(input);

    // Determinism
    expect(g1).toEqual(g2);
    expect(g1.centerId).toBe(0);
    expect(g1.centerHeadword).toBe('ކަނޑު');
    expect(g1.nodes).toHaveLength(9);
    expect(g1.counts).toEqual({
      base: 1,
      synonym: 2,
      family: 2,
      backlink: 3,
    });

    const centerNode = g1.nodes.find((n) => n.id === 0)!;
    expect(centerNode.ring).toBe(0);
    expect(centerNode.relation).toBe('center');
    expect(centerNode.x).toBe(0);
    expect(centerNode.y).toBe(0);
    expect(centerNode.enGloss).toBe('sea, ocean');
    expect(centerNode.primarySense).toBe('ބޮޑު ފެންގަނޑު');

    const ring1Nodes = g1.nodes.filter((n) => n.ring === 1);
    const ring2Nodes = g1.nodes.filter((n) => n.ring === 2);
    expect(ring1Nodes).toHaveLength(5);
    expect(ring2Nodes).toHaveLength(3);

    expect(ring1Nodes.every((n) => ['base', 'synonym', 'family'].includes(n.relation))).toBe(true);
    expect(ring2Nodes.every((n) => n.relation === 'backlink')).toBe(true);

    // Every ring 2 node sits strictly further from center than every ring 1 node
    const maxR1 = Math.max(...ring1Nodes.map((n) => Math.hypot(n.x, n.y)));
    const minR2 = Math.min(...ring2Nodes.map((n) => Math.hypot(n.x, n.y)));
    expect(minR2).toBeGreaterThan(maxR1);

    // Anti-overlap check: no two nodes overlap
    for (let i = 0; i < g1.nodes.length; i++) {
      for (let j = i + 1; j < g1.nodes.length; j++) {
        const a = g1.nodes[i];
        const b = g1.nodes[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        expect(dist).toBeGreaterThanOrEqual(a.radius + b.radius);
      }
    }
  });

  it('enforces deduplication priority: center > base > synonym > family > backlink', () => {
    const center = makeEntry(10, { headword: 'މައިބަސް' });
    const sharedAll = makeEntry(11, { headword: 'އަޞްލުބަސް' });
    const sharedSynFamBack = makeEntry(12, { headword: 'އެއްމާނަ' });
    const sharedFamBack = makeEntry(13, { headword: 'އާއިލާ' });
    const onlyBack = makeEntry(14, { headword: 'ރިވާސް' });

    const graph = buildWordGraph({
      entry: center,
      explicitBaseEntries: [center, sharedAll, sharedAll],
      synonymEntries: [center, sharedAll, sharedSynFamBack, sharedSynFamBack],
      familyEntries: [center, sharedAll, sharedSynFamBack, sharedFamBack],
      backlinkEntries: [
        center,
        sharedAll,
        sharedSynFamBack,
        sharedFamBack,
        onlyBack,
        onlyBack,
      ],
    });

    expect(graph.nodes).toHaveLength(5);
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));

    expect(byId.get(10)?.relation).toBe('center');
    expect(byId.get(10)?.ring).toBe(0);

    expect(byId.get(11)?.relation).toBe('base');
    expect(byId.get(11)?.ring).toBe(1);

    expect(byId.get(12)?.relation).toBe('synonym');
    expect(byId.get(12)?.ring).toBe(1);

    expect(byId.get(13)?.relation).toBe('family');
    expect(byId.get(13)?.ring).toBe(1);

    expect(byId.get(14)?.relation).toBe('backlink');
    expect(byId.get(14)?.ring).toBe(2);

    expect(graph.counts).toEqual({
      base: 1,
      synonym: 1,
      family: 1,
      backlink: 1,
    });

    // No self-loops in edges
    expect(graph.edges.every((e) => e.source !== e.target)).toBe(true);
  });

  it('caps nodes at maxNodes (default 24) and keeps dense graphs collision-free', () => {
    const center = makeEntry(0);
    const bases = Array.from({ length: 4 }, (_, i) => makeEntry(1 + i));
    const synonyms = Array.from({ length: 15 }, (_, i) => makeEntry(10 + i));
    const families = Array.from({ length: 15 }, (_, i) => makeEntry(30 + i));
    const backlinks = Array.from({ length: 30 }, (_, i) => makeEntry(60 + i));

    // Default cap = 24
    const defaultGraph = buildWordGraph({
      entry: center,
      explicitBaseEntries: bases,
      synonymEntries: synonyms,
      familyEntries: families,
      backlinkEntries: backlinks,
    });

    expect(defaultGraph.nodes).toHaveLength(24);
    expect(
      defaultGraph.counts.base +
        defaultGraph.counts.synonym +
        defaultGraph.counts.family +
        defaultGraph.counts.backlink
    ).toBe(23);
    // Balanced representation: all 4 relation buckets represented
    expect(defaultGraph.counts.base).toBeGreaterThan(0);
    expect(defaultGraph.counts.synonym).toBeGreaterThan(0);
    expect(defaultGraph.counts.family).toBeGreaterThan(0);
    expect(defaultGraph.counts.backlink).toBeGreaterThan(0);

    // Zero overlaps even at full 24 nodes
    for (let i = 0; i < defaultGraph.nodes.length; i++) {
      for (let j = i + 1; j < defaultGraph.nodes.length; j++) {
        const a = defaultGraph.nodes[i];
        const b = defaultGraph.nodes[j];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
          a.radius + b.radius
        );
      }
    }

    // Tight cap (maxNodes = 5 -> 4 neighbors) obeys strict priority base > synonym > family > backlink
    const tightGraph = buildWordGraph({
      entry: center,
      explicitBaseEntries: bases.slice(0, 2),
      synonymEntries: synonyms,
      familyEntries: families,
      backlinkEntries: backlinks,
      maxNodes: 5,
    });
    expect(tightGraph.nodes).toHaveLength(5);
    expect(tightGraph.counts).toEqual({
      base: 2,
      synonym: 2,
      family: 0,
      backlink: 0,
    });

    // Edge case: maxNodes = 1 returns only center
    const singleGraph = buildWordGraph({
      entry: center,
      explicitBaseEntries: bases,
      synonymEntries: synonyms,
      familyEntries: families,
      backlinkEntries: backlinks,
      maxNodes: 1,
    });
    expect(singleGraph.nodes).toHaveLength(1);
    expect(singleGraph.edges).toHaveLength(0);
    expect(singleGraph.counts).toEqual({
      base: 0,
      synonym: 0,
      family: 0,
      backlink: 0,
    });
  });

  it('connects cross-edges between included neighbor nodes sharing base, synonym, or family relations', () => {
    const center = makeEntry(0);
    const n1 = makeEntry(1, {
      synonymIds: [2],
      explicitBaseIds: [3],
      familyRoot: 'root-sea',
    });
    const n2 = makeEntry(2, {
      synonymOfIds: [1],
      familyIds: [4],
      familyRoot: 'root-other',
    });
    const n3 = makeEntry(3, {
      // n1 -> n3 has explicitBaseIds (base wins over familyRoot match!)
      familyRoot: 'root-sea',
    });
    const n4 = makeEntry(4, {
      // Backlink node connected to n2 via familyIds and to n1 via familyRoot
      familyRoot: 'root-sea',
    });
    const excluded = makeEntry(99, {
      synonymIds: [1],
    });

    const graph = buildWordGraph({
      entry: center,
      explicitBaseEntries: [],
      synonymEntries: [n1, n2],
      familyEntries: [n3],
      backlinkEntries: [n4],
    });

    // Helper to look up undirected edge
    const findEdge = (a: number, b: number) =>
      graph.edges.find(
        (e) =>
          (e.source === a && e.target === b) ||
          (e.source === b && e.target === a)
      );

    // Spoke edges from center
    expect(findEdge(0, 1)?.relation).toBe('synonym');
    expect(findEdge(0, 2)?.relation).toBe('synonym');
    expect(findEdge(0, 3)?.relation).toBe('family');
    expect(findEdge(0, 4)?.relation).toBe('backlink');

    // Cross-edges between neighbors
    expect(findEdge(1, 2)?.relation).toBe('synonym');
    expect(findEdge(1, 3)?.relation).toBe('base'); // base takes precedence over shared familyRoot
    expect(findEdge(2, 4)?.relation).toBe('family');
    expect(findEdge(1, 4)?.relation).toBe('family'); // shared familyRoot
    expect(findEdge(3, 4)?.relation).toBe('family'); // shared familyRoot

    // Excluded node 99 has no dangling edge
    expect(graph.edges.some((e) => e.source === excluded.id || e.target === excluded.id)).toBe(false);

    // Every unordered pair appears at most once
    const pairKeys = graph.edges.map((e) =>
      e.source < e.target ? `${e.source}:${e.target}` : `${e.target}:${e.source}`
    );
    expect(new Set(pairKeys).size).toBe(pairKeys.length);
  });

  it('handles isolated entries (0 connections) gracefully', () => {
    const isolated = makeEntry(42, {
      headword: 'އެކަނި',
      romanized: 'ekani',
      enGloss: '   ',
      senses: [],
    });

    const graph = buildWordGraph({
      entry: isolated,
      explicitBaseEntries: [],
      synonymEntries: [],
      familyEntries: [],
      backlinkEntries: [],
    });

    expect(graph.centerId).toBe(42);
    expect(graph.centerHeadword).toBe('އެކަނި');
    expect(graph.nodes).toHaveLength(1);
    expect(graph.edges).toHaveLength(0);
    expect(graph.counts).toEqual({
      base: 0,
      synonym: 0,
      family: 0,
      backlink: 0,
    });
    expect(graph.nodes[0]).toMatchObject({
      id: 42,
      headword: 'އެކަނި',
      romanized: 'ekani',
      relation: 'center',
      ring: 0,
      x: 0,
      y: 0,
    });
    // Blank gloss / missing sense cleanly omitted
    expect(graph.nodes[0].enGloss).toBeUndefined();
    expect(graph.nodes[0].primarySense).toBeUndefined();
  });

  it('builds word graph directly from corpus arrays and ranks rich backlinks first', () => {
    const entries: DictionaryEntry[] = [
      makeEntry(0, {
        headword: 'ފެން',
        romanized: 'fen',
        enGloss: 'water',
        explicitBaseIds: [1],
        synonymIds: [2],
        synonymOfIds: [3],
        familyIds: [4],
      }),
      makeEntry(1, { headword: 'ފެނަ', enGloss: 'base water' }),
      makeEntry(2, { headword: 'އާބު', enGloss: 'water (poetic)', synonymIds: [3] }),
      makeEntry(3, { headword: 'މާއު', enGloss: 'water (archaic)' }),
      makeEntry(4, { headword: 'ފެންގަނޑު', enGloss: 'pond' }),
      // Low-quality backlink
      makeEntry(5, {
        headword: 'ދިގު ޢިބާރާތެއް',
        enGloss: '',
        isCuratedDaily: false,
        senses: ['s1'],
        referencedInCount: 0,
      }),
      // High-quality backlink
      makeEntry(6, {
        headword: 'ވާރޭ',
        enGloss: 'rain',
        isCuratedDaily: true,
        senses: ['s1', 's2', 's3'],
        referencedInCount: 120,
      }),
    ];

    const links: number[][] = [
      [5, 6, 999], // 999 invalid ID safely ignored; 6 should outrank 5
      [],
      [],
      [],
      [],
      [],
      [],
    ];

    // Missing center returns null
    expect(buildWordGraphFromCorpus(999, entries, links)).toBeNull();
    expect(buildWordGraphFromCorpus(-1, entries, links)).toBeNull();

    // Full graph
    const full = buildWordGraphFromCorpus(0, entries, links, 24);
    expect(full).not.toBeNull();
    expect(full!.nodes).toHaveLength(7);
    expect(full!.counts).toEqual({
      base: 1,
      synonym: 2,
      family: 1,
      backlink: 2,
    });
    // Cross-edge between synonym 2 and synonym 3 included
    expect(
      full!.edges.some(
        (e) =>
          ((e.source === 2 && e.target === 3) ||
            (e.source === 3 && e.target === 2)) &&
          e.relation === 'synonym'
      )
    ).toBe(true);

    // When capped to 6 nodes (1 center + 4 ring1 + 1 backlink), richer backlink #6 beats bare #5
    const capped = buildWordGraphFromCorpus(0, entries, links, 6);
    expect(capped).not.toBeNull();
    expect(capped!.nodes).toHaveLength(6);
    const ids = capped!.nodes.map((n) => n.id);
    expect(ids).toContain(6);
    expect(ids).not.toContain(5);
  });

  it('supports sparse / non-sequential entry IDs in buildWordGraphFromCorpus', () => {
    const entries: DictionaryEntry[] = [
      makeEntry(100, {
        headword: 'ރަށް',
        synonymIds: [205],
        familyIds: [310],
      }),
      makeEntry(205, { headword: 'ޖަޒީރާ' }),
      makeEntry(310, { headword: 'ރަށުތެރެ' }),
    ];

    const graph = buildWordGraphFromCorpus(100, entries, []);
    expect(graph).not.toBeNull();
    expect(graph!.centerId).toBe(100);
    expect(graph!.nodes.map((n) => n.id).sort((a, b) => a - b)).toEqual([
      100, 205, 310,
    ]);
    expect(graph!.counts).toEqual({
      base: 0,
      synonym: 1,
      family: 1,
      backlink: 0,
    });
  });
});
