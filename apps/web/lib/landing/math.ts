export type Box = [x: number, y: number, w: number, h: number];

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/** How far a tall section has been scrolled past its pinned stage: 0 at pin, 1 at release. */
export function pinProgress(top: number, height: number, viewport: number, header: number): number {
  return clamp((header - top) / Math.max(1, height - (viewport - header)));
}

export const lerpBox = (a: Box, b: Box, t: number): Box => a.map((v, i) => v + (b[i] - v) * t) as Box;

/** The SVG viewBox that centres `box` in a width×height viewport. */
export function fitViewBox(box: Box, width: number, height: number, pad = 34): Box {
  const W = Math.max(1, width);
  const H = Math.max(1, height);
  const scale = Math.min(W / (box[2] + pad * 2), H / (box[3] + pad * 2), 2.3);
  const w = W / scale;
  const h = H / scale;
  return [box[0] + box[2] / 2 - w / 2, box[1] + box[3] / 2 - h / 2, w, h];
}

/** Which card is centred (fractional while moving); each card rests briefly in the middle. */
export function deckPosition(scroll: number, count: number): number {
  const s = clamp(scroll, 0, count - 1);
  const i = Math.min(count - 2, Math.floor(s));
  return i + ease(clamp((s - i - 0.1) / 0.8));
}

/** Final size of the closing card, always roomier than the words inside it. */
export function finaleCard(width: number, height: number, wordsHeight: number) {
  const cardWidth = Math.min(1080, width - (width < 700 ? 24 : 112));
  return {
    width: cardWidth,
    height: Math.min(height - 24, Math.max(560, wordsHeight + 96)),
    wordsWidth: Math.min(860, cardWidth - (width < 700 ? 24 : 96)),
  };
}
