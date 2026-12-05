import { describe, it, expect } from "vitest";
import { clamp, pinProgress, lerpBox, fitViewBox, deckPosition, finaleCard } from "./math.js";

describe("landing scroll math", () => {
  it("clamps", () => {
    expect([clamp(-1), clamp(0.5), clamp(9), clamp(9, 0, 3)]).toEqual([0, 0.5, 1, 3]);
  });
  it("maps a pinned section's position to 0..1", () => {
    // section 3000 tall, 900 viewport, 64 header
    expect(pinProgress(64, 3000, 900, 64)).toBe(0);
    expect(pinProgress(64 - (3000 - 836), 3000, 900, 64)).toBe(1);
    expect(pinProgress(500, 3000, 900, 64)).toBe(0);
  });
  it("interpolates camera boxes", () => {
    expect(lerpBox([0, 0, 100, 100], [10, 20, 200, 300], 0.5)).toEqual([5, 10, 150, 200]);
  });
  it("never produces NaN for an unmeasured viewport", () => {
    expect(fitViewBox([0, 0, 100, 100], 0, 0).every(Number.isFinite)).toBe(true);
  });
  it("centres the box in the viewport", () => {
    const [x, y, w, h] = fitViewBox([100, 100, 200, 100], 800, 400);
    expect(x + w / 2).toBeCloseTo(200);
    expect(y + h / 2).toBeCloseTo(150);
    expect(w / h).toBeCloseTo(2);
  });
  it("rests the deck on the first and last cards at the ends", () => {
    expect(deckPosition(0, 4)).toBe(0);
    expect(deckPosition(3, 4)).toBe(3);
    expect(deckPosition(1, 4)).toBeCloseTo(1);
  });
  it.each([[1600, 836], [1280, 456], [375, 748]])("keeps the finale card larger than its words at %ix%i", (w, h) => {
    const c = finaleCard(w, h, 300);
    expect(c.width).toBeLessThanOrEqual(w);
    expect(c.wordsWidth).toBeLessThan(c.width);
    expect(c.height).toBeGreaterThan(300);
    expect(c.height).toBeLessThanOrEqual(h);
  });
});
