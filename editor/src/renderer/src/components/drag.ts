/**
 * Follow one pointer drag from a pointerdown. The pointer is captured on the
 * element that got the press, so moves keep arriving outside it, and the drag
 * always ends (release, cancel, or the window losing focus all drop capture).
 */
export function trackPointer(e: React.PointerEvent, onMove: (ev: PointerEvent) => void, onEnd?: () => void): void {
  const el = e.currentTarget as Element;
  el.setPointerCapture(e.pointerId);
  const end = () => {
    el.removeEventListener('pointermove', onMove as EventListener);
    el.removeEventListener('lostpointercapture', end);
    onEnd?.();
  };
  el.addEventListener('pointermove', onMove as EventListener);
  el.addEventListener('lostpointercapture', end);
}
