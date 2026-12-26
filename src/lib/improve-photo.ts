const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const light = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** The brightness below which `share` of all pixels lie. */
function percentile(histogram: Uint32Array, total: number, share: number) {
  let seen = 0;
  for (let value = 0; value < 256; value++) {
    seen += histogram[value];
    if (seen >= total * share) return value;
  }
  return 255;
}

/**
 * Improves light and colour of a photo in place. `pixels` is RGBA, as a canvas gives it.
 * Every correction has a limit, so a good photo stays nearly as it is.
 */
export function improvePixels(pixels: Uint8ClampedArray): void {
  const total = pixels.length / 4;
  if (total === 0) return;

  // Plates, rice and napkins should be white. Their tint is the tint of the lamp.
  // The whole picture says nothing about the lamp, because food is orange by itself.
  const peaks = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i += 4) peaks[Math.max(pixels[i], pixels[i + 1], pixels[i + 2])]++;
  // Measured against the photo itself: in a dark room a white plate is not bright.
  const enough = percentile(peaks, total, 0.98) * 0.6;
  const white = [0, 0, 0];
  let whites = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const most = Math.max(r, g, b);
    if (most > enough && most < 250 && most - Math.min(r, g, b) < most * 0.4) {
      white[0] += r;
      white[1] += g;
      white[2] += b;
      whites++;
    }
  }
  const gain = [1, 1, 1];
  if (whites > total * 0.03) {
    const grey = light(white[0], white[1], white[2]);
    // Only most of the tint: food looks better a little warm.
    for (let c = 0; c < 3; c++) gain[c] = clamp(1 + (grey / white[c] - 1) * 0.7, 0.85, 1.22);
  }

  const histogram = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i += 4) {
    histogram[Math.min(255, Math.round(light(pixels[i] * gain[0], pixels[i + 1] * gain[1], pixels[i + 2] * gain[2])))]++;
  }
  // Use the full range from black to white.
  const black = Math.min(percentile(histogram, total, 0.005), 45);
  const bright = Math.max(percentile(histogram, total, 0.995), 150);
  const middle = clamp((percentile(histogram, total, 0.5) - black) / (bright - black), 0.02, 0.98);
  // Lift dark photos, and calm very bright ones a little.
  const gamma = clamp(Math.log(0.48) / Math.log(middle), 0.6, 1.12);

  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const value = Math.pow(i / (curve.length - 1), gamma);
    curve[i] = value + (value * value * (3 - 2 * value) - value) * 0.3;
  }

  for (let i = 0; i < pixels.length; i += 4) {
    const rgb = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const value = clamp((pixels[i + c] * gain[c] - black) / (bright - black), 0, 1);
      rgb[c] = curve[Math.round(value * (curve.length - 1))];
    }
    const grey = light(rgb[0], rgb[1], rgb[2]);
    // Pale colours gain the most. Strong ones would lose their detail.
    const colour = 1 + 0.22 * (1 - (Math.max(...rgb) - Math.min(...rgb)));
    for (let c = 0; c < 3; c++) pixels[i + c] = 255 * (grey + (rgb[c] - grey) * colour);
  }
}
