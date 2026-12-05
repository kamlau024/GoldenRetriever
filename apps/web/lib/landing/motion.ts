import { buildDiagram, isTallViewport, LAST_STEP, type Diagram } from "./diagram";
import { clamp, deckPosition, ease, finaleCard, pinProgress } from "./math";

const HEADER = 64;

/**
 * Wires the home page's scroll animations to `root`. Without it (or with reduced motion) the page
 * reads as a static document. Returns a cleanup function.
 */
export function startLandingMotion(root: HTMLElement): () => void {
  const q = <T extends Element = HTMLElement>(selector: string) => root.querySelector(selector) as unknown as T;
  const map = q<SVGSVGElement>("svg[data-map]");
  let diagram: Diagram = buildDiagram(map);

  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    diagram.showAll();
    return () => {};
  }
  root.classList.add("motion");
  diagram = buildDiagram(map); // the stage changes shape in motion mode

  const how = q("#how"), finding = q("#finding"), finale = q("#finale");
  const deck = q("#deck"), words = q("#words"), plate = q("#plate"), ring = q("#ring");
  const hero = q("#heroin"), chat = q("#herochat");
  const captions = Array.from(q("#caps").querySelectorAll<HTMLElement>(".step"));
  const cards = Array.from(deck.children) as HTMLElement[];
  const dots = Array.from(q("#dots").children);

  function drawCaptions(step: number) {
    captions.forEach((c, i) => {
      const opacity = clamp(1.6 - Math.abs(step - i) * 3.2);
      c.style.opacity = String(opacity);
      c.style.transform = `translateY(${(i - step) * 26}px)`;
      c.setAttribute("aria-hidden", String(opacity < 0.5));
    });
  }

  function drawDeck(scroll: number) {
    const position = deckPosition(scroll, cards.length);
    const width = cards[0].offsetWidth;
    const stride = cards[1].offsetLeft - cards[0].offsetLeft;
    const view = deck.parentElement!.clientWidth;
    deck.style.transform = `translate3d(${(view - width) / 2 - position * stride}px,0,0)`;
    cards.forEach((c, i) => {
      const away = Math.min(1, Math.abs(position - i));
      c.style.opacity = String(1 - away * 0.55);
      c.style.transform = `scale(${1 - away * 0.08})`;
    });
    dots.forEach((d, i) => d.classList.toggle("on", i === Math.round(position)));
  }

  // Starts as a full dark screen; the frame then closes in around the words.
  function drawFinale(progress: number) {
    const grow = ease(clamp((progress - 0.03) / 0.65));
    const close = ease(clamp((progress - 0.12) / 0.65));
    const stage = plate.parentElement!;
    const W = stage.clientWidth, H = stage.clientHeight;
    words.style.width = `${finaleCard(W, H, 0).wordsWidth}px`;
    const card = finaleCard(W, H, words.offsetHeight);
    const x = ((W - card.width) / 2) * close, y = ((H - card.height) / 2) * close;
    for (const layer of [plate, ring]) {
      layer.style.inset = `${y}px ${x}px`;
      layer.style.borderRadius = `${40 * close}px`;
    }
    ring.style.opacity = String(clamp(close * 3));
    words.style.transform = `scale(${0.2 + 0.8 * grow})`;
    words.style.opacity = String(clamp((progress - 0.03) * 4));
    words.style.filter = grow < 1 ? `blur(${(1 - grow) * 6}px)` : "none";
    words.style.pointerEvents = grow > 0.8 ? "auto" : "none";
  }

  const progress = (section: HTMLElement) => {
    const r = section.getBoundingClientRect();
    return pinProgress(r.top, r.height, window.innerHeight, HEADER);
  };

  let current: number[] | null = null;
  let raf = 0;
  function frame() {
    const heroOut = clamp(window.scrollY / 600);
    hero.style.opacity = String(1 - heroOut * 0.8);
    chat.style.transform = `scale(${1 - heroOut * 0.1}) translateY(${-heroOut * 30}px)`;

    const target = [progress(how) * (LAST_STEP + 0.25), progress(finding) * (cards.length - 0.8) - 0.1, progress(finale)];
    let moving = false;
    // Ease toward the scroll position so wheel steps don't jerk the animation.
    current = (current ?? target).map((c, i) => {
      const delta = target[i] - c;
      if (Math.abs(delta) <= 0.001) return target[i];
      moving = true;
      return c + delta * 0.16;
    });
    const step = Math.min(LAST_STEP, current[0]);
    diagram.draw(step);
    drawCaptions(step);
    drawDeck(current[1]);
    drawFinale(current[2]);
    raf = moving ? requestAnimationFrame(frame) : 0;
  }
  const kick = () => { raf ||= requestAnimationFrame(frame); };
  const resize = () => {
    if (isTallViewport(map) !== diagram.isTall) diagram = buildDiagram(map);
    current = null;
    kick();
  };

  frame();
  window.addEventListener("scroll", kick, { passive: true });
  window.addEventListener("resize", resize);
  return () => {
    window.removeEventListener("scroll", kick);
    window.removeEventListener("resize", resize);
    cancelAnimationFrame(raf);
    root.classList.remove("motion");
  };
}
