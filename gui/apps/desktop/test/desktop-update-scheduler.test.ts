import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomDesktopInfo } from "@cloudroom/desktop-contract";
import {
  createDesktopUpdateScheduler,
  DESKTOP_UPDATE_CHECK_INTERVAL_MS,
  DESKTOP_UPDATE_DAILY_INTERVAL_MS,
  DESKTOP_UPDATE_HOURLY_INTERVAL_MS,
  resolveDesktopUpdateCheckIntervalMs,
} from "../src/desktop-update-scheduler.js";

function baseInfo(): RoomDesktopInfo {
  return {
    lastCheckedAt: null,
    latestVersion: null,
    pendingVersion: null,
    platform: "macos",
    updateAvailable: false,
    updateDownloaded: false,
    version: "1.0.0",
  };
}

describe("desktop-update-scheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("maps update check modes to expected intervals", () => {
    expect(resolveDesktopUpdateCheckIntervalMs("off")).toBeNull();
    expect(resolveDesktopUpdateCheckIntervalMs("daily")).toBe(
      DESKTOP_UPDATE_DAILY_INTERVAL_MS,
    );
    expect(resolveDesktopUpdateCheckIntervalMs("hourly")).toBe(
      DESKTOP_UPDATE_HOURLY_INTERVAL_MS,
    );
    expect(resolveDesktopUpdateCheckIntervalMs("default")).toBe(
      DESKTOP_UPDATE_CHECK_INTERVAL_MS,
    );
  });

  it("skips startup, timer, and focus checks when intervalMs is null, while keeping manual checks working", async () => {
    const runCheck = vi.fn(async () => {});
    const scheduler = createDesktopUpdateScheduler({
      enabled: true,
      initialInfo: baseInfo(),
      intervalMs: null,
      now: () => Date.now(),
      runCheck,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(DESKTOP_UPDATE_DAILY_INTERVAL_MS);
    expect(runCheck).toHaveBeenCalledTimes(0);

    const activeResult = await scheduler.checkAfterActive();
    expect(activeResult).toBeNull();
    expect(runCheck).toHaveBeenCalledTimes(0);

    await scheduler.checkForUpdates();
    expect(runCheck).toHaveBeenCalledTimes(1);

    scheduler.stop();
  });

  it("respects hourly interval on both timer and checkAfterActive", async () => {
    const runCheck = vi.fn(async () => {});
    const scheduler = createDesktopUpdateScheduler({
      enabled: true,
      initialInfo: baseInfo(),
      intervalMs: DESKTOP_UPDATE_HOURLY_INTERVAL_MS,
      now: () => Date.now(),
      runCheck,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(runCheck).toHaveBeenCalledTimes(1);

    // Focus 10 minutes later should NOT bypass the hourly limit
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    await scheduler.checkAfterActive();
    expect(runCheck).toHaveBeenCalledTimes(1);

    // Advancing the remaining 50 minutes triggers the scheduled hourly check
    await vi.advanceTimersByTimeAsync(50 * 60 * 1000);
    expect(runCheck).toHaveBeenCalledTimes(2);

    scheduler.stop();
  });

  it("switches intervals live via setIntervalMs without restarting", async () => {
    const runCheck = vi.fn(async () => {});
    const scheduler = createDesktopUpdateScheduler({
      enabled: true,
      initialInfo: baseInfo(),
      intervalMs: DESKTOP_UPDATE_CHECK_INTERVAL_MS,
      now: () => Date.now(),
      runCheck,
    });

    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(runCheck).toHaveBeenCalledTimes(1);

    // Disable live
    scheduler.setIntervalMs(null);
    await vi.advanceTimersByTimeAsync(DESKTOP_UPDATE_DAILY_INTERVAL_MS);
    expect(runCheck).toHaveBeenCalledTimes(1);

    // Re-enable as hourly
    scheduler.setIntervalMs(DESKTOP_UPDATE_HOURLY_INTERVAL_MS);
    await vi.advanceTimersByTimeAsync(DESKTOP_UPDATE_HOURLY_INTERVAL_MS);
    expect(runCheck).toHaveBeenCalledTimes(2);

    scheduler.stop();
  });
});
