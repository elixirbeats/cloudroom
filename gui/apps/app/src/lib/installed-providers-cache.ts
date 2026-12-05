import { z } from "zod";
import { createLastKnownCache } from "@/lib/last-known-cache";

const installedProvidersCache = createLastKnownCache({
  prefix: "room.installed-providers",
  version: "1",
  schema: z.array(z.string().min(1)),
  maxEntries: 16,
});

export function readCachedInstalledProviders(hostId: string): string[] | null {
  return installedProvidersCache.read(hostId);
}

export function writeCachedInstalledProviders(
  hostId: string,
  providerIds: readonly string[],
): void {
  installedProvidersCache.write(hostId, [...providerIds]);
}
