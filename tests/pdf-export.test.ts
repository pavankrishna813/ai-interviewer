import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computePageSlices } from "@/lib/pdf-export";

describe("computePageSlices", () => {
  it("returns a single slice when content fits within one page", () => {
    const slices = computePageSlices({
      totalHeight: 800,
      maxPageHeight: 1000,
      blocks: [{ top: 0, bottom: 800 }],
    });
    assert.deepEqual(slices, [{ start: 0, end: 800 }]);
  });

  it("moves a straddling topic card cleanly to the next page instead of slicing it", () => {
    const slices = computePageSlices({
      totalHeight: 1700,
      maxPageHeight: 1000,
      paddingPx: 10,
      blocks: [
        { top: 0, bottom: 400 },
        { top: 430, bottom: 820 },
        { top: 850, bottom: 1250 }, // straddles 1000
        { top: 1280, bottom: 1680 },
      ],
    });

    assert.equal(slices.length, 2);
    assert.equal(slices[0]!.start, 0);
    // Snaps cleanly between block 2 (bottom 820) and block 3 (top 850)
    assert.ok(slices[0]!.end >= 820 && slices[0]!.end <= 850);
    assert.equal(slices[1]!.start, slices[0]!.end);
    assert.equal(slices[1]!.end, 1700);
  });

  it("ignores oversized outer containers and breaks on inner topic cards", () => {
    const slices = computePageSlices({
      totalHeight: 1800,
      maxPageHeight: 1000,
      paddingPx: 8,
      blocks: [
        { top: 50, bottom: 1750 }, // outer multi-page wrapper > 92% of page height
        { top: 100, bottom: 520 },
        { top: 550, bottom: 920 },
        { top: 950, bottom: 1350 }, // straddles 1000
        { top: 1380, bottom: 1730 },
      ],
    });

    assert.equal(slices.length, 2);
    assert.ok(slices[0]!.end >= 920 && slices[0]!.end <= 950);
    assert.equal(slices[1]!.start, slices[0]!.end);
    assert.equal(slices[1]!.end, 1800);
  });

  it("never produces gaps or overlapping boundaries between consecutive slices", () => {
    const slices = computePageSlices({
      totalHeight: 2600,
      maxPageHeight: 1000,
      blocks: [
        { top: 0, bottom: 480 },
        { top: 500, bottom: 960 },
        { top: 980, bottom: 1450 },
        { top: 1470, bottom: 1960 },
        { top: 1980, bottom: 2550 },
      ],
    });

    assert.equal(slices[0]!.start, 0);
    assert.equal(slices[slices.length - 1]!.end, 2600);
    for (let i = 1; i < slices.length; i++) {
      assert.equal(slices[i]!.start, slices[i - 1]!.end);
      assert.ok(slices[i]!.end > slices[i]!.start);
    }
  });
});
