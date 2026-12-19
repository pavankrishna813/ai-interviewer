import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mergeScreenshots,
  resolveScreenshotType,
  type ScreenshotEntry,
} from "../src/lib/screenshot-utils";

describe("resolveScreenshotType", () => {
  it("returns reference for reference uploads", () => {
    assert.equal(resolveScreenshotType("reference", "reference-photo.jpg"), "reference");
    assert.equal(resolveScreenshotType("reference", null), "reference");
  });

  it("resolves camera, screen, and violation for screenshot uploads", () => {
    assert.equal(
      resolveScreenshotType("screenshot", "2026-12-19T06-13-16-007Z-camera.jpg"),
      "camera",
    );
    assert.equal(
      resolveScreenshotType("screenshot", "2026-12-19T06-13-16-007Z-screen.jpg"),
      "screen",
    );
    assert.equal(
      resolveScreenshotType("screenshot", "violation-1797661002751.jpg"),
      "violation",
    );
  });

  it("returns null for unrecognized filenames or non-image types", () => {
    assert.equal(resolveScreenshotType("screenshot", "random.jpg"), null);
    assert.equal(resolveScreenshotType("screenshot", null), null);
    assert.equal(resolveScreenshotType("video", "video.webm"), null);
  });
});

describe("mergeScreenshots", () => {
  const ref1: ScreenshotEntry = {
    url: "https://s3/ref1.jpg",
    path: "screenshots/s1/ref1.jpg",
    timestamp: "2026-12-19T06:00:00Z",
    type: "reference",
  };
  const ref2: ScreenshotEntry = {
    url: "https://s3/ref2.jpg",
    path: "screenshots/s1/ref2.jpg",
    timestamp: "2026-12-19T06:01:00Z",
    type: "reference",
  };
  const cam1: ScreenshotEntry = {
    url: "https://s3/cam1.jpg",
    path: "screenshots/s1/cam1.jpg",
    timestamp: "2026-12-19T06:02:00Z",
    type: "camera",
  };
  const vio1: ScreenshotEntry = {
    url: "https://s3/vio1.jpg",
    path: "screenshots/s1/violation-1.jpg",
    timestamp: "2026-12-19T06:03:00Z",
    type: "violation",
  };

  it("preserves existing reference and violation entries when merging", () => {
    const merged = mergeScreenshots([ref1, vio1], [cam1]);
    assert.equal(merged.length, 3);
    assert.deepEqual(merged, [ref1, vio1, cam1]);
  });

  it("replaces existing reference entry on retake and unshifts new reference", () => {
    const replaced = mergeScreenshots([ref1, cam1], [ref2]);
    assert.deepEqual(replaced, [ref2, cam1]);

    const unshifted = mergeScreenshots([cam1], [ref1]);
    assert.deepEqual(unshifted, [ref1, cam1]);
  });

  it("deduplicates by url or path", () => {
    const dupByUrl = mergeScreenshots([cam1], [{ ...cam1, path: "other.jpg" }]);
    assert.equal(dupByUrl.length, 1);

    const dupByPath = mergeScreenshots([cam1], [{ ...cam1, url: "https://s3/other.jpg" }]);
    assert.equal(dupByPath.length, 1);
  });
});
