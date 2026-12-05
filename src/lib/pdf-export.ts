export interface PdfBlockBounds {
  top: number;
  bottom: number;
}

export interface PdfPageSlice {
  start: number;
  end: number;
}

/**
 * Compute non-overlapping vertical canvas slices so avoided blocks (cards, topic items,
 * code blocks) are moved wholly to the next page instead of being sliced in half.
 */
export function computePageSlices(params: {
  totalHeight: number;
  maxPageHeight: number;
  blocks: PdfBlockBounds[];
  minPageFill?: number;
  paddingPx?: number;
}): PdfPageSlice[] {
  const { totalHeight, maxPageHeight, blocks } = params;
  const minPageFill = params.minPageFill ?? Math.min(40, maxPageHeight * 0.15);
  const paddingPx = params.paddingPx ?? 10;

  if (totalHeight <= 0 || maxPageHeight <= 0) {
    return [];
  }

  const normalized = blocks
    .filter((b) => Number.isFinite(b.top) && Number.isFinite(b.bottom) && b.bottom > b.top)
    .map((b) => ({
      top: Math.max(0, b.top),
      bottom: Math.min(totalHeight, b.bottom),
    }))
    .sort((a, b) => a.top - b.top || a.bottom - b.bottom);

  const slices: PdfPageSlice[] = [];
  let cursor = 0;

  while (cursor < totalHeight) {
    const idealEnd = cursor + maxPageHeight;
    if (idealEnd >= totalHeight) {
      slices.push({ start: cursor, end: totalHeight });
      break;
    }

    // Find fitting blocks that straddle the ideal page boundary and start cleanly below cursor
    const straddling = normalized.filter((b) => {
      const height = b.bottom - b.top;
      return (
        b.top < idealEnd &&
        b.bottom > idealEnd &&
        b.top > cursor + minPageFill &&
        height <= maxPageHeight * 0.92
      );
    });

    let nextEnd = idealEnd;

    if (straddling.length > 0) {
      // Earliest block top moves that entire block (and anything overlapping it) to the next page
      const chosenTop = straddling[0]!.top;

      // Leave a small whitespace buffer above the chosen block without clipping any prior block's bottom
      let safePrevBottom = cursor;
      for (const b of normalized) {
        if (b.bottom <= chosenTop && b.bottom > safePrevBottom) {
          safePrevBottom = b.bottom;
        }
      }
      const availableGap = Math.max(0, chosenTop - safePrevBottom);
      const buffer = Math.min(paddingPx, Math.floor(availableGap / 2));
      nextEnd = Math.max(cursor + 1, Math.floor(chosenTop - buffer));
    }

    slices.push({ start: cursor, end: nextEnd });
    cursor = nextEnd;
  }

  return slices;
}

/**
 * Measure `[data-pdf-avoid-break]` elements relative to a container and scale them to canvas pixels.
 */
export function measurePdfAvoidBreakBlocks(
  container: HTMLElement,
  canvasHeight: number,
): PdfBlockBounds[] {
  const domHeight = container.scrollHeight;
  if (domHeight <= 0 || canvasHeight <= 0) return [];

  const scale = canvasHeight / domHeight;
  const containerTop = container.getBoundingClientRect().top;
  const nodes = container.querySelectorAll<HTMLElement>("[data-pdf-avoid-break]");

  const blocks: PdfBlockBounds[] = [];
  nodes.forEach((node) => {
    const rect = node.getBoundingClientRect();
    if (rect.height <= 0) return;
    blocks.push({
      top: Math.max(0, (rect.top - containerTop) * scale),
      bottom: Math.min(canvasHeight, (rect.bottom - containerTop) * scale),
    });
  });

  return blocks;
}
