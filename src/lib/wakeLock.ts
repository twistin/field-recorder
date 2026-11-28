import { useEffect, useState } from 'react';

export interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

export interface WakeLockNavigatorLike {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export function isScreenWakeLockSupported(
  nav: WakeLockNavigatorLike | undefined = typeof navigator !== 'undefined'
    ? (navigator as unknown as WakeLockNavigatorLike)
    : undefined,
): boolean {
  return Boolean(nav?.wakeLock && typeof nav.wakeLock.request === 'function');
}

export interface ScreenWakeLockController {
  acquire: () => Promise<boolean>;
  release: () => Promise<void>;
  isActive: () => boolean;
}

export function createScreenWakeLockController(
  nav: WakeLockNavigatorLike | undefined = typeof navigator !== 'undefined'
    ? (navigator as unknown as WakeLockNavigatorLike)
    : undefined,
  onStateChange?: (active: boolean) => void,
): ScreenWakeLockController {
  let sentinel: WakeLockSentinelLike | null = null;

  const handleRelease = () => {
    sentinel = null;
    onStateChange?.(false);
  };

  async function acquire(): Promise<boolean> {
    if (!isScreenWakeLockSupported(nav)) {
      onStateChange?.(false);
      return false;
    }

    if (sentinel && !sentinel.released) {
      return true;
    }

    try {
      const nextSentinel = await nav!.wakeLock!.request('screen');
      sentinel = nextSentinel;
      nextSentinel.addEventListener?.('release', handleRelease);
      onStateChange?.(true);
      return true;
    } catch {
      sentinel = null;
      onStateChange?.(false);
      return false;
    }
  }

  async function release(): Promise<void> {
    const current = sentinel;
    sentinel = null;
    if (!current) {
      onStateChange?.(false);
      return;
    }

    current.removeEventListener?.('release', handleRelease);
    try {
      if (!current.released) {
        await current.release();
      }
    } catch {
      // Ignore release errors when the browser already dropped the lock.
    } finally {
      onStateChange?.(false);
    }
  }

  return {
    acquire,
    release,
    isActive: () => Boolean(sentinel && !sentinel.released),
  };
}

export function useScreenWakeLock(enabled: boolean) {
  const supported = isScreenWakeLockSupported();
  const [isActive, setIsActive] = useState(false);

  useEffect(() => {
    if (!supported || !enabled) {
      setIsActive(false);
      return;
    }

    let disposed = false;
    const controller = createScreenWakeLockController(undefined, (active) => {
      if (!disposed) {
        setIsActive(active);
      }
    });

    void controller.acquire();

    const handleVisibilityChange = () => {
      if (!disposed && document.visibilityState === 'visible') {
        void controller.acquire();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      void controller.release();
    };
  }, [enabled, supported]);

  return { supported, isActive };
}
