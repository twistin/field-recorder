import { describe, expect, it, vi } from 'vitest';
import {
  createScreenWakeLockController,
  isScreenWakeLockSupported,
  type WakeLockNavigatorLike,
  type WakeLockSentinelLike,
} from '../../src/lib/wakeLock';

function createMockSentinel() {
  let releaseListener: (() => void) | null = null;
  const sentinel: WakeLockSentinelLike = {
    released: false,
    release: vi.fn(async () => {
      sentinel.released = true;
    }),
    addEventListener: vi.fn((_type, listener) => {
      releaseListener = listener;
    }),
    removeEventListener: vi.fn(() => {
      releaseListener = null;
    }),
  };

  return {
    sentinel,
    triggerBrowserRelease() {
      sentinel.released = true;
      releaseListener?.();
    },
  };
}

describe('screen wake lock controller', () => {
  it('detects support safely when navigator.wakeLock is absent or present', () => {
    expect(isScreenWakeLockSupported(undefined)).toBe(false);
    expect(isScreenWakeLockSupported({})).toBe(false);
    expect(
      isScreenWakeLockSupported({
        wakeLock: { request: vi.fn() },
      }),
    ).toBe(true);
  });

  it('acquires, avoids duplicate requests, and releases cleanly', async () => {
    const { sentinel } = createMockSentinel();
    const request = vi.fn(async () => sentinel);
    const onStateChange = vi.fn();
    const nav: WakeLockNavigatorLike = { wakeLock: { request } };

    const controller = createScreenWakeLockController(nav, onStateChange);
    expect(await controller.acquire()).toBe(true);
    expect(controller.isActive()).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);

    // Second acquire while active should reuse existing sentinel.
    expect(await controller.acquire()).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);

    await controller.release();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(controller.isActive()).toBe(false);
    expect(onStateChange).toHaveBeenLastCalledWith(false);
  });

  it('resets active state when browser drops the wake lock or request fails', async () => {
    const { sentinel, triggerBrowserRelease } = createMockSentinel();
    const onStateChange = vi.fn();
    const controller = createScreenWakeLockController(
      { wakeLock: { request: vi.fn(async () => sentinel) } },
      onStateChange,
    );

    await controller.acquire();
    expect(controller.isActive()).toBe(true);

    triggerBrowserRelease();
    expect(controller.isActive()).toBe(false);
    expect(onStateChange).toHaveBeenLastCalledWith(false);

    const failingController = createScreenWakeLockController(
      {
        wakeLock: {
          request: vi.fn(async () => {
            throw new Error('Battery saver blocked wake lock');
          }),
        },
      },
      onStateChange,
    );
    expect(await failingController.acquire()).toBe(false);
    expect(failingController.isActive()).toBe(false);
  });
});
