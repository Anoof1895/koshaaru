// @vitest-environment jsdom
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useOverlayDialog } from '../src/hooks/useOverlayDialog.ts';

function DummyOverlay({
  open,
  onClose,
  label,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useOverlayDialog(open, onClose, ref);
  if (!open) return null;
  return (
    <div ref={ref} tabIndex={-1} role="dialog" aria-label={label}>
      {label}
    </div>
  );
}

describe('useOverlayDialog', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.body.style.overflow = '';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    document.body.style.overflow = '';
  });

  it('locks body scroll and closes only the top-most stacked overlay on Escape', async () => {
    const closeDrawer = vi.fn();
    const closeShare = vi.fn();

    await act(async () => {
      root.render(
        <>
          <DummyOverlay open={true} onClose={closeDrawer} label="Drawer" />
          <DummyOverlay open={true} onClose={closeShare} label="Share" />
        </>
      );
    });

    expect(document.body.style.overflow).toBe('hidden');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(closeShare).toHaveBeenCalledTimes(1);
    expect(closeDrawer).not.toHaveBeenCalled();

    // Closing top overlay keeps body scroll locked while lower overlay stays open
    await act(async () => {
      root.render(
        <>
          <DummyOverlay open={true} onClose={closeDrawer} label="Drawer" />
          <DummyOverlay open={false} onClose={closeShare} label="Share" />
        </>
      );
    });
    expect(document.body.style.overflow).toBe('hidden');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(closeDrawer).toHaveBeenCalledTimes(1);

    // Closing last overlay restores body scroll
    await act(async () => {
      root.render(
        <>
          <DummyOverlay open={false} onClose={closeDrawer} label="Drawer" />
          <DummyOverlay open={false} onClose={closeShare} label="Share" />
        </>
      );
    });
    expect(document.body.style.overflow).toBe('');
  });
});
