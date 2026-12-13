import { useEffect, useState } from 'react';

// Touch screens (phones, tablets) play in landscape only. Desktop browsers are never blocked.
const PORTRAIT_TOUCH_QUERY = '(pointer: coarse) and (orientation: portrait)';

export function isPortraitTouchScreen(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(PORTRAIT_TOUCH_QUERY).matches;
}

// Asks the phone to lock to landscape. Browsers may refuse (for example when not fullscreen);
// a refusal is ignored and the rotate prompt covers that case.
export function requestLandscapeLock(): void {
  try {
    const orientation = (screen as Screen & {
      orientation?: { lock?: (o: string) => Promise<void> };
    }).orientation;
    if (!orientation || typeof orientation.lock !== 'function') return;
    orientation.lock('landscape').catch(() => undefined);
  } catch {
    // Not supported here: nothing to do.
  }
}

// True while a touch screen is held in portrait. Updates on rotate and on resize.
export function usePortraitTouchScreen(): boolean {
  const [portrait, setPortrait] = useState(isPortraitTouchScreen);
  useEffect(() => {
    const update = () => setPortrait(isPortraitTouchScreen());
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia(PORTRAIT_TOUCH_QUERY) : null;
    mq?.addEventListener('change', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    update();
    return () => {
      mq?.removeEventListener('change', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return portrait;
}
