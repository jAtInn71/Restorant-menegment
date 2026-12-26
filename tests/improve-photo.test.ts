import { expect, it } from "vitest";
import { improvePixels } from "@/lib/improve-photo";

type Rgb = [number, number, number];
const photo = (...colors: Rgb[]) => new Uint8ClampedArray(colors.flatMap((c) => Array.from({ length: 100 }, () => [...c, 255]).flat()));
const improved = (...colors: Rgb[]) => {
  const pixels = photo(...colors);
  improvePixels(pixels);
  return colors.map((_, i) => [...pixels.slice(i * 400, i * 400 + 3)] as Rgb);
};
/** Relative to brightness, because the photo also gets brighter. */
const tint = (c: Rgb) => (Math.max(...c) - Math.min(...c)) / Math.max(...c);

it("makes a dark photo brighter, and keeps the order of light and dark", () => {
  const [low, mid, high] = improved([15, 10, 8], [60, 40, 25], [110, 100, 95]);
  expect(mid[0]).toBeGreaterThan(90);
  expect(high[1]).toBeGreaterThan(mid[1]);
  expect(mid[1]).toBeGreaterThan(low[1]);
});

it("takes most of a yellow or pink tint off white plates", () => {
  for (const plate of [[235, 220, 185], [235, 205, 210], [115, 95, 76]] as Rgb[]) {
    const [after] = improved(plate, [180, 80, 30], [20, 20, 20]);
    expect(tint(after)).toBeLessThan(tint(plate) * 0.65);
  }
});

it("does not turn orange food blue when nothing white is in the photo", () => {
  const [, curry] = improved([120, 50, 15], [200, 110, 40], [30, 15, 8]);
  expect(curry[0]).toBeGreaterThan(curry[1]);
  expect(curry[1]).toBeGreaterThan(curry[2]);
});

it("hardly changes a photo that is already good", () => {
  const good: Rgb[] = [[3, 3, 3], [116, 112, 108], [252, 252, 252]];
  improved(...good).forEach((after, i) => after.forEach((value, c) => expect(Math.abs(value - good[i][c])).toBeLessThan(16)));
});

it("copes with an empty, a black and a white picture", () => {
  improvePixels(new Uint8ClampedArray());
  expect(improved([0, 0, 0])[0]).toEqual([0, 0, 0]);
  expect(improved([255, 255, 255])[0]).toEqual([255, 255, 255]);
});
