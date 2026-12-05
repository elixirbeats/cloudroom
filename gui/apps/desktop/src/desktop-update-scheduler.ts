import type {
  RoomDesktopInfo,
  RoomDesktopInfoChangeHandler,
  RoomDesktopInfoUnsubscribe,
  RoomDesktopUpdateCheckMode,
} from "@cloudroom/desktop-contract";

export const DESKTOP_UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
export const DESKTOP_UPDATE_HOURLY_INTERVAL_MS = 60 * 60 * 1000;
export const DESKTOP_UPDATE_DAILY_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const DESKTOP_UPDATE_ACTIVE_MIN_INTERVAL_MS = 60 * 1000;

export function resolveDesktopUpdateCheckIntervalMs(
  mode: RoomDesktopUpdateCheckMode,
): number | null {
  switch (mode) {
    case "off":
      return null;
    case "daily":
      return DESKTOP_UPDATE_DAILY_INTERVAL_MS;
    case "hourly":
      return DESKTOP_UPDATE_HOURLY_INTERVAL_MS;
    case "default":
      return DESKTOP_UPDATE_CHECK_INTERVAL_MS;
  }
}

export interface DesktopUpdateService {
  checkAfterActive(): Promise<RoomDesktopInfo | null>;
  checkForUpdates(): Promise<RoomDesktopInfo>;
  getInfo(): RoomDesktopInfo;
  setIntervalMs(intervalMs: number | null): void;
  start(): void;
  stop(): void;
  subscribe(listener: RoomDesktopInfoChangeHandler): RoomDesktopInfoUnsubscribe;
}

interface DesktopUpdateScheduler extends DesktopUpdateService {
  updateInfo(nextInfo: RoomDesktopInfo): void;
}

interface CreateDesktopUpdateSchedulerArgs {
  enabled: boolean;
  initialInfo: RoomDesktopInfo;
  intervalMs?: number | null;
  now: () => number;
  runCheck(checkedAt: string): Promise<void>;
}

function areDesktopInfoValuesEqual(
  left: RoomDesktopInfo,
  right: RoomDesktopInfo,
): boolean {
  return (
    left.lastCheckedAt === right.lastCheckedAt &&
    left.downloadState === right.downloadState &&
    left.installFailed === right.installFailed &&
    left.latestVersion === right.latestVersion &&
    left.pendingVersion === right.pendingVersion &&
    left.platform === right.platform &&
    left.updateAvailable === right.updateAvailable &&
    left.updateDownloaded === right.updateDownloaded &&
    left.version === right.version
  );
}

export function createDesktopUpdateScheduler(
  args: CreateDesktopUpdateSchedulerArgs,
): DesktopUpdateScheduler {
  let currentInfo = args.initialInfo;
  let currentIntervalMs: number | null =
    args.intervalMs === undefined
      ? DESKTOP_UPDATE_CHECK_INTERVAL_MS
      : args.intervalMs;
  let inflight: Promise<RoomDesktopInfo> | null = null;
  let intervalHandle: ReturnType<typeof setInterval> | null = null;
  let lastAttemptedAt: number | null = null;
  let started = false;
  const listeners = new Set<RoomDesktopInfoChangeHandler>();

  function clearScheduledInterval(): void {
    if (intervalHandle === null) {
      return;
    }
    clearInterval(intervalHandle);
    intervalHandle = null;
  }

  function scheduleInterval(): void {
    clearScheduledInterval();
    if (!started || !args.enabled || currentIntervalMs === null) {
      return;
    }
    intervalHandle = setInterval(() => {
      void checkForUpdates();
    }, currentIntervalMs);
  }

  function updateInfo(nextInfo: RoomDesktopInfo): void {
    if (areDesktopInfoValuesEqual(currentInfo, nextInfo)) {
      return;
    }
    currentInfo = nextInfo;
    for (const listener of listeners) {
      listener(currentInfo);
    }
  }

  async function checkForUpdates(): Promise<RoomDesktopInfo> {
    if (!args.enabled) {
      return currentInfo;
    }
    if (inflight !== null) {
      return inflight;
    }

    const requestPromise = (async () => {
      lastAttemptedAt = args.now();
      await args.runCheck(new Date(lastAttemptedAt).toISOString());
      return currentInfo;
    })();

    inflight = requestPromise;
    try {
      return await requestPromise;
    } finally {
      if (inflight === requestPromise) {
        inflight = null;
      }
    }
  }

  return {
    async checkAfterActive(): Promise<RoomDesktopInfo | null> {
      if (!args.enabled || currentIntervalMs === null) {
        return null;
      }
      const currentTime = args.now();
      const minActiveIntervalMs =
        currentIntervalMs === DESKTOP_UPDATE_CHECK_INTERVAL_MS
          ? DESKTOP_UPDATE_ACTIVE_MIN_INTERVAL_MS
          : currentIntervalMs;
      if (
        lastAttemptedAt !== null &&
        currentTime - lastAttemptedAt < minActiveIntervalMs
      ) {
        return currentInfo;
      }
      return checkForUpdates();
    },
    checkForUpdates,
    getInfo(): RoomDesktopInfo {
      return currentInfo;
    },
    setIntervalMs(nextIntervalMs: number | null): void {
      currentIntervalMs = nextIntervalMs;
      scheduleInterval();
    },
    start(): void {
      if (!args.enabled || started) {
        return;
      }
      started = true;
      if (currentIntervalMs === null) {
        return;
      }
      void checkForUpdates();
      scheduleInterval();
    },
    stop(): void {
      started = false;
      clearScheduledInterval();
    },
    subscribe(listener: RoomDesktopInfoChangeHandler): RoomDesktopInfoUnsubscribe {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    updateInfo,
  };
}
