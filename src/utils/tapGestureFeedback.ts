/**
 * Global Tap Gesture Status controller for stateless interactive items
 * (buttons, icons, cards, and rows that do not have an enabled/disabled toggle status).
 *
 * Sets `data-tap-status="pressed"` on pointerdown and transitions to
 * `data-tap-status="confirmed"` for 260ms on pointerup (or keyboard activation)
 * so quick touch taps always display clear visual confirmation without interfering
 * with scrolling or toggling controls.
 */

const INTERACTIVE_SELECTOR = 'button, a[href], [role="button"], [data-tap-feedback]';
const STATEFUL_TOGGLE_SELECTOR =
  '[role="switch"], [role="checkbox"], [aria-checked]';
const EXCLUDED_SELECTOR =
  'input, textarea, select, [role="slider"], [data-no-tap-status], .verlune-artwork-trigger';
const SCROLL_CANCEL_THRESHOLD_PX = 14;
const CONFIRM_DURATION_MS = 260;

let isInstalled = false;

export function installTapGestureFeedback(): void {
  if (isInstalled || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  isInstalled = true;

  const confirmTimers = new WeakMap<HTMLElement, number>();
  let activePress: {
    el: HTMLElement;
    pointerId: number;
    startX: number;
    startY: number;
  } | null = null;

  const clearTimer = (el: HTMLElement) => {
    const existing = confirmTimers.get(el);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      confirmTimers.delete(el);
    }
  };

  const clearTapStatus = (el: HTMLElement) => {
    clearTimer(el);
    delete el.dataset.tapStatus;
  };

  const resolveStatelessTarget = (rawTarget: EventTarget | null): HTMLElement | null => {
    if (!(rawTarget instanceof Element)) return null;
    if (rawTarget.closest(EXCLUDED_SELECTOR)) return null;

    const el = rawTarget.closest<HTMLElement>(INTERACTIVE_SELECTOR);
    if (!el) return null;

    // Skip disabled controls
    if (
      el.matches(':disabled') ||
      el.getAttribute('aria-disabled') === 'true'
    ) {
      return null;
    }

    // Skip binary switches & hero primary toggle pills unless opted in
    if (
      el.dataset.tapFeedback !== 'true' &&
      (el.matches(STATEFUL_TOGGLE_SELECTOR) ||
        (el.hasAttribute('aria-pressed') && Boolean(el.closest('.verlune-hero-stage'))))
    ) {
      return null;
    }

    return el;
  };

  const triggerConfirmed = (el: HTMLElement) => {
    clearTimer(el);
    // Restart animation cleanly if tapped rapidly
    delete el.dataset.tapStatus;
    void el.offsetWidth;
    el.dataset.tapStatus = 'confirmed';
    const timerId = window.setTimeout(() => {
      confirmTimers.delete(el);
      if (el.dataset.tapStatus === 'confirmed') {
        delete el.dataset.tapStatus;
      }
    }, CONFIRM_DURATION_MS);
    confirmTimers.set(el, timerId);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = resolveStatelessTarget(e.target);
    if (!el) return;

    if (activePress && activePress.el !== el) {
      clearTapStatus(activePress.el);
    }

    clearTimer(el);
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const pctX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
      const pctY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
      el.style.setProperty('--tap-x', `${pctX.toFixed(1)}%`);
      el.style.setProperty('--tap-y', `${pctY.toFixed(1)}%`);
    }

    el.dataset.tapStatus = 'pressed';
    activePress = {
      el,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
    };
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!activePress || activePress.pointerId !== e.pointerId) return;
    const dx = e.clientX - activePress.startX;
    const dy = e.clientY - activePress.startY;
    if (dx * dx + dy * dy > SCROLL_CANCEL_THRESHOLD_PX * SCROLL_CANCEL_THRESHOLD_PX) {
      clearTapStatus(activePress.el);
      activePress = null;
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!activePress || activePress.pointerId !== e.pointerId) return;
    const { el } = activePress;
    activePress = null;
    triggerConfirmed(el);
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (!activePress || activePress.pointerId !== e.pointerId) return;
    clearTapStatus(activePress.el);
    activePress = null;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = resolveStatelessTarget(e.target);
    if (!el) return;
    el.style.setProperty('--tap-x', '50%');
    el.style.setProperty('--tap-y', '50%');
    triggerConfirmed(el);
  };

  document.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  document.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
  document.addEventListener('pointerup', onPointerUp, { capture: true, passive: true });
  document.addEventListener('pointercancel', onPointerCancel, { capture: true, passive: true });
  document.addEventListener('keydown', onKeyDown, { capture: true, passive: true });
}
