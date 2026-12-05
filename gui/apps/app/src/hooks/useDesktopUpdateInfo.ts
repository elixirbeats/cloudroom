import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  RoomDesktopApi,
  RoomDesktopInfo,
  RoomDesktopUpdateCheckMode,
} from "@cloudroom/desktop-contract";
import { getRoomDesktopInfo } from "@/lib/room-desktop";

interface DesktopUpdateInfo {
  desktopApi: RoomDesktopApi | null;
  desktopInfo: RoomDesktopInfo | null;
  isDesktop: boolean;
}

export const DESKTOP_UPDATE_CHECK_MODE_OPTIONS: ReadonlyArray<{
  value: RoomDesktopUpdateCheckMode;
  label: string;
}> = [
  { value: "off", label: "Disabled" },
  { value: "daily", label: "Daily" },
  { value: "hourly", label: "Hourly" },
  { value: "default", label: "Every 5 minutes" },
];

// The app updates itself; this link is the fallback when it can't.
export const DESKTOP_DOWNLOAD_URL = "https://www.cloudroom.dev/download";
export const LATEST_DESKTOP_RELEASE_QUERY_KEY = ["desktop", "latest-release"];
const LATEST_DESKTOP_RELEASE_URL = "https://www.cloudroom.dev/download/latest";

function websiteReleasePollIntervalMs(
  mode: RoomDesktopUpdateCheckMode,
): number | false {
  switch (mode) {
    case "off":
      return false;
    case "daily":
      return 24 * 60 * 60 * 1000;
    case "hourly":
      return 60 * 60 * 1000;
    case "default":
      return 15 * 60 * 1000;
  }
}

// Versions look like "v49" in the app and "49" on the website. "dev" builds never match.
function releaseNumber(version: string | null | undefined): number {
  return Number(/^v?(\d+)$/.exec(version ?? "")?.[1] ?? Number.NaN);
}

export function applyWebsiteRelease(
  info: RoomDesktopInfo | null,
  latestVersion: string | null | undefined,
): RoomDesktopInfo | null {
  if (info === null || info.platform === "windows") return info;
  if (info.updateCheckMode === "off") return info;
  const latest = releaseNumber(latestVersion);
  return latest > releaseNumber(info.version)
    ? { ...info, latestVersion: `v${latest}`, updateAvailable: true }
    : info;
}

async function fetchLatestDesktopVersion(
  signal: AbortSignal,
): Promise<string | null> {
  const response = await fetch(LATEST_DESKTOP_RELEASE_URL, { signal });
  if (!response.ok) {
    throw new Error(`Latest release request failed (${response.status})`);
  }
  const body = (await response.json()) as { version?: string | null };
  return body.version ?? null;
}

export function useDesktopUpdateInfo(): DesktopUpdateInfo {
  const [desktopApi] = useState<RoomDesktopApi | null>(() => getRoomDesktopInfo());
  const [desktopInfo, setDesktopInfo] = useState<RoomDesktopInfo | null>(null);
  const updateCheckMode: RoomDesktopUpdateCheckMode =
    desktopInfo?.updateCheckMode ?? desktopApi?.updateCheckMode ?? "default";
  const pollIntervalMs = websiteReleasePollIntervalMs(updateCheckMode);
  const latestQuery = useQuery({
    queryKey: LATEST_DESKTOP_RELEASE_QUERY_KEY,
    queryFn: ({ signal }) => fetchLatestDesktopVersion(signal),
    enabled:
      desktopApi !== null &&
      desktopInfo !== null &&
      desktopApi.platform !== "windows" &&
      pollIntervalMs !== false,
    refetchInterval: pollIntervalMs,
    retry: false,
    staleTime: pollIntervalMs === false ? Infinity : pollIntervalMs,
  });

  useEffect(() => {
    const api = getRoomDesktopInfo();
    if (api === null) {
      return;
    }

    let mounted = true;
    void api
      .getInfo()
      .then((info) => {
        if (mounted) {
          setDesktopInfo(info);
        }
      })
      .catch(() => undefined);
    const unsubscribe = api.onChange((info) => {
      setDesktopInfo(info);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  return {
    desktopApi,
    desktopInfo: applyWebsiteRelease(desktopInfo, latestQuery.data),
    isDesktop: desktopApi !== null,
  };
}

export function useOpenAtLoginSetting() {
  const { desktopApi, desktopInfo } = useDesktopUpdateInfo();
  const [pending, setPending] = useState<boolean | null>(null);
  const available =
    desktopInfo?.openAtLogin !== undefined &&
    desktopApi?.setOpenAtLogin !== undefined;
  const enabled = pending ?? desktopInfo?.openAtLogin ?? false;

  const setEnabled = async (next: boolean): Promise<boolean> => {
    if (!desktopApi?.setOpenAtLogin) return false;
    setPending(next);
    try {
      return await desktopApi.setOpenAtLogin(next);
    } finally {
      setPending(null);
    }
  };

  return { available, enabled, isPending: pending !== null, setEnabled };
}

export function useDesktopUpdateCheckModeSetting() {
  const { desktopApi, desktopInfo } = useDesktopUpdateInfo();
  const [pending, setPending] = useState<RoomDesktopUpdateCheckMode | null>(null);
  const available =
    desktopInfo !== null && desktopApi?.setUpdateCheckMode !== undefined;
  const mode: RoomDesktopUpdateCheckMode =
    pending ?? desktopInfo?.updateCheckMode ?? "default";

  const setMode = async (
    next: RoomDesktopUpdateCheckMode,
  ): Promise<RoomDesktopUpdateCheckMode> => {
    if (!desktopApi?.setUpdateCheckMode) return mode;
    setPending(next);
    try {
      return await desktopApi.setUpdateCheckMode(next);
    } finally {
      setPending(null);
    }
  };

  return { available, mode, isPending: pending !== null, setMode };
}
