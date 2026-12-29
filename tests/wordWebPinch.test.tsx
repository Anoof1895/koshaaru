// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DictionaryEntry } from '../src/types/dictionary.ts';
import { buildWordGraph } from '../src/lib/wordGraph.ts';
import { WordWebCanvas } from '../src/components/WordWebCanvas.tsx';

function makeEntry(
  id: number,
  headword: string,
  romanized: string,
  enGloss: string
): DictionaryEntry {
  return {
    id,
    headword,
    romanized,
    graphemeCount: 3,
    wordclasses: ['ނ'],
    inferredWordclass: null,
    senses: [`މާނަ ${id}`],
    enGloss,
    categories: [],
    dialects: [],
    registers: [],
    synonymIds: [],
    synonymOfIds: [],
    explicitBaseIds: [],
    familyIds: [],
    familyRoot: null,
    referencedInCount: 5,
    isCuratedDaily: true,
  };
}

function buildSampleGraph() {
  const center = makeEntry(0, 'ކަނޑު', 'kandu', 'sea');
  const syn1 = makeEntry(1, 'މާކަނޑު', 'maakandu', 'ocean');
  const syn2 = makeEntry(2, 'ބަހުރު', 'bahuru', 'sea (literary)');
  const fam1 = makeEntry(3, 'ކަނޑުމަތި', 'kandumathi', 'at sea');
  const back1 = makeEntry(4, 'ދޯނި', 'dhoni', 'boat');
  return buildWordGraph({
    entry: center,
    explicitBaseEntries: [],
    synonymEntries: [syn1, syn2],
    familyEntries: [fam1],
    backlinkEntries: [back1],
  });
}

function makeTouchPointerEvent(
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  init: { pointerId: number; clientX: number; clientY: number }
): Event {
  // JSDOM may omit PointerEvent or drop pointerId/pointerType on MouseEvent; define them explicitly
  const EventCtor =
    typeof window.PointerEvent === 'function' ? window.PointerEvent : MouseEvent;
  const ev = new EventCtor(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX,
    clientY: init.clientY,
    button: 0,
  });
  Object.defineProperty(ev, 'pointerId', {
    value: init.pointerId,
    configurable: true,
  });
  Object.defineProperty(ev, 'pointerType', {
    value: 'touch',
    configurable: true,
  });
  return ev;
}

function parseTransform(svg: SVGSVGElement): {
  x: number;
  y: number;
  scale: number;
} {
  const g = svg.querySelector('g[transform^="translate("]');
  if (!g) throw new Error('Could not locate pan/zoom <g> element');
  const attr = g.getAttribute('transform') ?? '';
  const match = attr.match(
    /translate\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)\s*scale\(\s*([-\d.]+)\s*\)/
  );
  if (!match) {
    throw new Error(`Unexpected transform attribute: ${attr}`);
  }
  return {
    x: Number(match[1]),
    y: Number(match[2]),
    scale: Number(match[3]),
  };
}

function mockSvgRect(svg: SVGSVGElement) {
  svg.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      right: 640,
      bottom: 440,
      width: 640,
      height: 440,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe('WordWebCanvas multi-touch pinch-to-zoom', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function renderCanvas(onSelectWordId = vi.fn()) {
    const graph = buildSampleGraph();
    await act(async () => {
      root.render(
        <WordWebCanvas
          graph={graph}
          lang="en"
          theme="dark"
          showRomanization={true}
          showEnglish={true}
          onSelectWordId={onSelectWordId}
        />
      );
    });
    const svg = container.querySelector('svg');
    if (!svg) throw new Error('SVG not mounted');
    mockSvgRect(svg);
    return { svg, graph, onSelectWordId };
  }

  it('pinches out to increase scale, shows clickable zoom % reset pill, and resets to initial fit scale', async () => {
    const { svg } = await renderCanvas();
    const initial = parseTransform(svg);

    // Initially no zoom % badge is shown
    expect(container.textContent).not.toMatch(/\d+%/);

    // Two fingers land 100px apart around center (320, 220) and spread to 180px apart
    await act(async () => {
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerdown', {
          pointerId: 10,
          clientX: 270,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerdown', {
          pointerId: 11,
          clientX: 370,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointermove', {
          pointerId: 10,
          clientX: 230,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointermove', {
          pointerId: 11,
          clientX: 410,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerup', {
          pointerId: 10,
          clientX: 230,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerup', {
          pointerId: 11,
          clientX: 410,
          clientY: 220,
        })
      );
    });

    const zoomed = parseTransform(svg);
    expect(zoomed.scale).toBeGreaterThan(initial.scale * 1.5);

    // Clickable zoom % reset pill should appear with relative percentage > 105%
    const zoomPill = Array.from(container.querySelectorAll('button')).find(
      (btn) => /^\d+%$/.test(btn.textContent?.trim() ?? '')
    );
    expect(zoomPill).toBeTruthy();
    const pct = Number(zoomPill!.textContent!.replace('%', ''));
    expect(pct).toBeGreaterThan(105);

    // Clicking zoom % pill resets smoothly back to initial fit scale
    await act(async () => {
      zoomPill!.click();
    });

    const reset = parseTransform(svg);
    expect(reset.scale).toBeCloseTo(initial.scale, 2);
    expect(reset.x).toBeCloseTo(0, 2);
    expect(reset.y).toBeCloseTo(0, 2);

    // Badge hides once back at initial fit scale
    const remainingPill = Array.from(container.querySelectorAll('button')).find(
      (btn) => /^\d+%$/.test(btn.textContent?.trim() ?? '')
    );
    expect(remainingPill).toBeUndefined();
  });

  it('pinches in to decrease scale', async () => {
    const { svg } = await renderCanvas();
    const initial = parseTransform(svg);

    // Two fingers start 240px apart and pinch inward to 120px apart
    await act(async () => {
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerdown', {
          pointerId: 10,
          clientX: 200,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerdown', {
          pointerId: 11,
          clientX: 440,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointermove', {
          pointerId: 10,
          clientX: 260,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointermove', {
          pointerId: 11,
          clientX: 380,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerup', {
          pointerId: 10,
          clientX: 260,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerup', {
          pointerId: 11,
          clientX: 380,
          clientY: 220,
        })
      );
    });

    const zoomedOut = parseTransform(svg);
    expect(zoomedOut.scale).toBeLessThan(initial.scale * 0.7);
  });

  it('allows starting finger 1 directly on a neighbor word node and pinching with finger 2 without calling onSelectWordId', async () => {
    const onSelectWordId = vi.fn();
    const { svg } = await renderCanvas(onSelectWordId);
    const initial = parseTransform(svg);

    const neighborNode = svg.querySelector<SVGGElement>(
      '[data-word-node="true"][data-word-node-id="1"]'
    );
    expect(neighborNode).toBeTruthy();

    // First single-finger touch tap previews the neighbor node (does NOT recenter yet)
    await act(async () => {
      neighborNode!.dispatchEvent(
        makeTouchPointerEvent('pointerdown', {
          pointerId: 9,
          clientX: 320,
          clientY: 120,
        })
      );
      neighborNode!.dispatchEvent(
        makeTouchPointerEvent('pointerup', {
          pointerId: 9,
          clientX: 320,
          clientY: 120,
        })
      );
    });
    expect(onSelectWordId).not.toHaveBeenCalled();

    // Now start finger 1 directly on that ALREADY-SELECTED neighbor node and add finger 2 to pinch
    await act(async () => {
      neighborNode!.dispatchEvent(
        makeTouchPointerEvent('pointerdown', {
          pointerId: 10,
          clientX: 280,
          clientY: 180,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerdown', {
          pointerId: 11,
          clientX: 360,
          clientY: 260,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointermove', {
          pointerId: 10,
          clientX: 240,
          clientY: 140,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointermove', {
          pointerId: 11,
          clientX: 400,
          clientY: 300,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerup', {
          pointerId: 11,
          clientX: 400,
          clientY: 300,
        })
      );
      neighborNode!.dispatchEvent(
        makeTouchPointerEvent('pointerup', {
          pointerId: 10,
          clientX: 240,
          clientY: 140,
        })
      );
      // Even if the browser synthesizes a trailing click event on the node, it must be suppressed
      neighborNode!.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      );
    });

    const afterPinch = parseTransform(svg);
    expect(afterPinch.scale).toBeGreaterThan(initial.scale * 1.4);
    expect(onSelectWordId).not.toHaveBeenCalled();
  });

  it('rebases smoothly to single-finger pan without jumping when lifting 1 finger mid-pinch', async () => {
    const { svg } = await renderCanvas();

    // Start two-finger pinch and spread out
    await act(async () => {
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerdown', {
          pointerId: 10,
          clientX: 260,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerdown', {
          pointerId: 11,
          clientX: 380,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointermove', {
          pointerId: 10,
          clientX: 230,
          clientY: 220,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointermove', {
          pointerId: 11,
          clientX: 410,
          clientY: 220,
        })
      );
      // Lift finger 11 while finger 10 remains at (230, 220)
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerup', {
          pointerId: 11,
          clientX: 410,
          clientY: 220,
        })
      );
    });

    const rightAfterLift = parseTransform(svg);

    // Drag remaining finger 10 by (+45, -30) in client pixels (= +45, -30 in 640x440 viewBox)
    await act(async () => {
      svg.dispatchEvent(
        makeTouchPointerEvent('pointermove', {
          pointerId: 10,
          clientX: 275,
          clientY: 190,
        })
      );
      svg.dispatchEvent(
        makeTouchPointerEvent('pointerup', {
          pointerId: 10,
          clientX: 275,
          clientY: 190,
        })
      );
    });

    const afterPan = parseTransform(svg);
    // Scale stays unchanged during single-finger pan and translation shifts smoothly with zero jump
    expect(afterPan.scale).toBeCloseTo(rightAfterLift.scale, 3);
    expect(afterPan.x).toBeCloseTo(rightAfterLift.x + 45, 1);
    expect(afterPan.y).toBeCloseTo(rightAfterLift.y - 30, 1);
  });
});
