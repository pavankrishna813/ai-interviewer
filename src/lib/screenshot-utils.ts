export type ScreenshotType = "camera" | "screen" | "reference" | "violation";

export interface ScreenshotEntry {
  url: string;
  path: string;
  timestamp: string;
  type: ScreenshotType | string;
}

export function resolveScreenshotType(
  uploadType: string,
  filename: string | null,
): ScreenshotType | null {
  if (uploadType === "reference") {
    return "reference";
  }

  if (uploadType === "screenshot" && filename && filename.trim().length > 0) {
    const trimmed = filename.trim();
    const camOrScreen = trimmed.match(/-(camera|screen)\.[a-z0-9]+$/i);
    if (camOrScreen) {
      return camOrScreen[1].toLowerCase() as "camera" | "screen";
    }
    if (/^violation-/i.test(trimmed)) {
      return "violation";
    }
  }

  return null;
}

export function mergeScreenshots(
  existingRaw: unknown,
  incoming: ScreenshotEntry[],
): ScreenshotEntry[] {
  const result: ScreenshotEntry[] = Array.isArray(existingRaw)
    ? ([...existingRaw] as ScreenshotEntry[])
    : [];

  for (const item of incoming) {
    if (!item?.url) continue;

    if (item.type === "reference") {
      const existingIdx = result.findIndex((s) => s.type === "reference");
      if (existingIdx >= 0) {
        result[existingIdx] = item;
      } else {
        result.unshift(item);
      }
      continue;
    }

    const isDuplicate = result.some(
      (s) => s.url === item.url || (Boolean(item.path) && s.path === item.path),
    );
    if (!isDuplicate) {
      result.push(item);
    }
  }

  return result;
}
