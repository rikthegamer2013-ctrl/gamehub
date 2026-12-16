// Full-screen play. Two layers: a CSS "immersive" mode that always works (iPhone included, which
// has no real fullscreen for web pages), plus the browser's true fullscreen where it is allowed.
import { useCallback, useEffect, useState } from 'react';

const isNative = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

/** Call this straight from a tap or click that starts a game: browsers only allow it then. */
export function enterNative() {
  const el = document.documentElement;
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!request || isNative()) return;
  try {
    Promise.resolve(request.call(el))
      .then(() => screen.orientation?.lock?.('landscape'))
      .catch(() => {});
  } catch {}
}

function exitNative() {
  if (!isNative()) return;
  try {
    Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen).call(document)).catch(() => {});
  } catch {}
}

/** Goes full screen as soon as `active` is true. Returns [isFull, toggle]. */
export function useImmersive(active = true) {
  const [full, setFull] = useState(true);

  useEffect(() => {
    if (!active || !full) return;
    document.body.classList.add('immersive');
    enterNative();
    // online matches start without a tap: take the first one
    const first = () => enterNative();
    window.addEventListener('pointerup', first, { once: true });
    window.scrollTo(0, 0);
    return () => {
      window.removeEventListener('pointerup', first);
      document.body.classList.remove('immersive');
    };
  }, [active, full]);

  // leaving the game leaves fullscreen
  useEffect(() => () => exitNative(), []);

  const toggle = useCallback(() => {
    setFull((f) => {
      if (f) exitNative();
      else enterNative();
      return !f;
    });
  }, []);

  return [full && active, toggle];
}
