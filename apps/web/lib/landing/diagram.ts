import { clamp, ease, fitViewBox, lerpBox, type Box } from "./math";

/** The "How it works" map: a save track and an ask track that the scroll position zooms across. */
const ICONS: Record<string, string> = {link:'<path d="M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.700-5.700l-1.4 1.4M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.700 5.700l1.4-1.4"/>',
file:'<path d="M7 3h7l5 5v13H7zM14 3v5h5"/>',phone:'<rect x="7" y="2.500" width="10" height="19" rx="2.500"/><path d="M11 18.500h2"/>',mark:'<path d="M6 3h12v18l-6-4-6 4z"/>',
read:'<path d="M6 3h9l4 4v14H6zM9 11h7M9 14.500h7M9 18h4"/>',split:'<rect x="4" y="3" width="16" height="4.500" rx="1"/><rect x="4" y="10" width="16" height="4.500" rx="1"/><rect x="4" y="17" width="16" height="4.500" rx="1"/>',
vec:'<circle cx="6" cy="17" r="2"/><circle cx="11" cy="7" r="2"/><circle cx="18" cy="13" r="2"/><path d="M7 15.200l3-6.400M12.800 8.200l3.600 3.400M8 16.600l8-2.800"/>',
db:'<ellipse cx="12" cy="5.500" rx="8" ry="3"/><path d="M4 5.500v13c0 1.700 3.600 3 8 3s8-1.300 8-3v-13M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3"/>',
q:'<path d="M4 5h16v11H11l-5 4v-4H4zM10 9a2 2 0 1 1 2.600 1.900c-.4.200-.6.4-.6.9M12 13.600v.1"/>',bulb:'<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8.500" stroke-dasharray="3 3"/>',
abc:'<circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/>',merge:'<path d="M4 6h4l5 6h7M4 18h4l5-6M17 9l3 3-3 3"/>',filt:'<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',ans:'<path d="M4 4h16v13h-9l-5 4v-4H4zM8 9h8M8 12.500h5"/>'};

type Rect = [number, number, number, number];
interface Layout { nodes: Record<string, Rect>; lanes: [number, number][] }

function layout(raw: Record<string, number[] | number[][]>): Layout {
  const { lanes, ...nodes } = raw;
  return { nodes: nodes as Record<string, Rect>, lanes: lanes as unknown as [number, number][] };
}
const WIDE = layout({s1:[24,52,150,44],s2:[24,104,150,44],s3:[24,156,150,44],s4:[24,208,150,44],read:[254,92,150,120],split:[452,92,150,120],und:[650,92,150,120],lib:[848,92,200,120],
q:[24,480,150,120],mean:[254,424,150,106],key:[254,550,150,106],blend:[452,480,150,120],judge:[650,480,150,120],ans:[848,480,200,120],lanes:[[24,22],[24,380]]});
const TALL = layout({s1:[20,0,152,44],s2:[188,0,152,44],s3:[20,56,152,44],s4:[188,56,152,44],read:[105,160,150,112],split:[105,316,150,112],und:[105,472,150,112],lib:[80,628,200,112],
q:[105,872,150,112],mean:[20,1032,152,112],key:[188,1032,152,112],blend:[105,1200,150,112],judge:[105,1356,150,112],ans:[80,1512,200,112],lanes:[[20,-24],[200,850]]});

interface NodeSpec { id: string; step: number; icon: string; title: string; sub?: string; kind?: "lib" | "ans"; chip?: boolean }
const NODES: NodeSpec[] = [
  { id: "s1", step: 0, icon: "link", title: "Link or note", chip: true },
  { id: "s2", step: 0, icon: "file", title: "PDF or doc", chip: true },
  { id: "s3", step: 0, icon: "phone", title: "iPhone share", chip: true },
  { id: "s4", step: 0, icon: "mark", title: "Bookmarks", chip: true },
  { id: "read", step: 1, icon: "read", title: "Read", sub: "Clean text only" },
  { id: "split", step: 2, icon: "split", title: "Split", sub: "Into passages" },
  { id: "und", step: 3, icon: "vec", title: "Understand", sub: "Embed and tag" },
  { id: "lib", step: 4, icon: "db", title: "Your library", sub: "Searchable", kind: "lib" },
  { id: "q", step: 5, icon: "q", title: "Question", sub: "In plain words" },
  { id: "mean", step: 6, icon: "bulb", title: "Meaning", sub: "Vector search" },
  { id: "key", step: 6, icon: "abc", title: "Keywords", sub: "Full-text" },
  { id: "blend", step: 7, icon: "merge", title: "Blend", sub: "Two lists, one" },
  { id: "judge", step: 8, icon: "filt", title: "Judge", sub: "A model filters" },
  { id: "ans", step: 9, icon: "ans", title: "Answer", sub: "With citations [1] [2]", kind: "ans" },
];
export const LAST_STEP = 9;

function el(tag: string, attrs: Record<string, string | number>, parent: Element): SVGElement {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.appendChild(e);
  return e;
}

interface Edge { group: SVGElement; line: SVGElement; flow: SVGElement; dot?: SVGElement; step: number }

export interface Diagram {
  /** Draw the map at a (fractional) step, 0..LAST_STEP. */
  draw(step: number): void;
  /** Show everything at once, with no camera movement. */
  showAll(): void;
  isTall: boolean;
}

export const isTallViewport = (svg: SVGSVGElement) => svg.clientWidth / Math.max(1, svg.clientHeight) < 1;

export function buildDiagram(svg: SVGSVGElement): Diagram {
  const isTall = isTallViewport(svg);
  const L = isTall ? TALL : WIDE;
  svg.textContent = "";
  const edgeLayer = el("g", {}, svg);
  const nodeLayer = el("g", {}, svg);

  const side = (id: string) => {
    const [x, y, w, h] = L.nodes[id];
    return { l: x, r: x + w, t: y, b: y + h, cx: x + w / 2, cy: y + h / 2 };
  };
  type Side = ReturnType<typeof side>;
  const across = (a: Side, b: Side) => { const m = (a.r + b.l) / 2; return `M${a.r} ${a.cy}C${m} ${a.cy} ${m} ${b.cy} ${b.l} ${b.cy}`; };
  const down = (a: Side, b: Side) => { const m = (a.b + b.t) / 2; return `M${a.cx} ${a.b}C${a.cx} ${m} ${b.cx} ${m} ${b.cx} ${b.t}`; };
  const join = (from: string, to: string) => (isTall ? down : across)(side(from), side(to));

  const edges: Edge[] = [];
  const add = (d: string, step: number, highlight = false) => {
    const group = el("g", {}, edgeLayer);
    const line = el("path", { d, class: "edge", pathLength: 1, "stroke-dasharray": "1 1" }, group);
    const flow = el("path", { d, class: "flow" }, group);
    let dot: SVGElement | undefined;
    if (highlight) {
      line.style.strokeWidth = "4";
      dot = el("circle", { r: 7, fill: "var(--gold)" }, group);
      el("animateMotion", { dur: "1.8s", repeatCount: "indefinite", path: d }, dot);
    }
    edges.push({ group, line, flow, dot, step });
  };

  if (isTall) {
    const read = side("read");
    for (const id of ["s3", "s4"]) add(down(side(id), read), 1);
    ["s1", "s2"].forEach((id, i) => {
      const a = side(id);
      const x = i ? 348 : 12;
      add(`M${i ? a.r : a.l} ${a.cy}C${x} ${a.cy} ${x} ${read.cy} ${i ? read.r : read.l} ${read.cy}`, 1);
    });
  } else {
    for (const id of ["s1", "s2", "s3", "s4"]) add(across(side(id), side("read")), 1);
  }
  add(join("read", "split"), 2);
  add(join("split", "und"), 3);
  add(join("und", "lib"), 4);
  const lib = side("lib"), mean = side("mean"), key = side("key");
  if (isTall) {
    add(`M${lib.l} ${lib.cy}C-30 ${lib.cy + 30} -20 ${mean.t - 150} ${mean.cx} ${mean.t}`, 6, true);
    add(`M${lib.r} ${lib.cy}C390 ${lib.cy + 30} 380 ${key.t - 150} ${key.cx} ${key.t}`, 6, true);
  } else {
    add(`M${lib.cx} ${lib.b}C${lib.cx} 390 ${mean.cx} 280 ${mean.cx} ${mean.t}`, 6, true);
  }
  add(join("q", "mean"), 6);
  add(join("q", "key"), 6);
  add(join("mean", "blend"), 7);
  add(join("key", "blend"), 7);
  add(join("blend", "judge"), 8);
  add(join("judge", "ans"), 9);

  const nodes = NODES.map((spec) => {
    const [x, y, w, h] = L.nodes[spec.id];
    const outer = el("g", { transform: `translate(${x + w / 2} ${y + h / 2})` }, nodeLayer);
    const g = el("g", { class: `node ${spec.kind ?? ""}` }, outer);
    const inner = el("g", { transform: `translate(${-w / 2} ${-h / 2})` }, g);
    el("rect", { class: "box", width: w, height: h, rx: spec.chip ? 22 : 18 }, inner);
    const iconBox = spec.chip
      ? { x: 14, y: 11, width: 22, height: 22 }
      : { x: w / 2 - 19, y: h > 110 ? 16 : 10, width: 38, height: 38 };
    el("svg", { ...iconBox, viewBox: "0 0 24 24", class: "ic" }, inner).innerHTML = ICONS[spec.icon];
    if (spec.chip) {
      el("text", { x: 46, y: 27, class: "t", style: "font-size:14px" }, inner).textContent = spec.title;
    } else {
      el("text", { x: w / 2, y: h - 36, "text-anchor": "middle", class: "t" }, inner).textContent = spec.title;
      el("text", { x: w / 2, y: h - 17, "text-anchor": "middle", class: "s" }, inner).textContent = spec.sub ?? "";
    }
    return { g, step: spec.step };
  });

  const lanes = L.lanes.map(([x, y], i) => {
    const text = el("text", { x, y, class: "lane" }, nodeLayer);
    text.textContent = i ? "WHEN YOU ASK" : "WHEN YOU SAVE";
    return { text, ask: i === 1 };
  });

  const around = (...ids: string[]): Box => {
    const r = ids.map(side);
    const x = Math.min(...r.map((a) => a.l));
    const y = Math.min(...r.map((a) => a.t));
    return [x, y, Math.max(...r.map((a) => a.r)) - x, Math.max(...r.map((a) => a.b)) - y];
  };
  const src = ["s1", "s2", "s3", "s4"];
  // One camera framing per step.
  const frames: Box[] = [
    around(...src),
    around(...src, "read"),
    isTall ? around("s1", "s2", "read", "split") : around(...src, "split"),
    isTall ? around("read", "split", "und") : around(...src, "und"),
    around(...src, "lib"),
    around("q"),
    around("lib", "q", "mean", "key"),
    isTall ? around("q", "mean", "key", "blend") : around("lib", "q", "blend", "key"),
    isTall ? around("mean", "key", "blend", "judge") : around("lib", "q", "judge", "key"),
    isTall ? around("q", "blend", "judge", "ans") : around(...src, "q", "ans", "lib", "key"),
  ];

  const look = (box: Box) => svg.setAttribute("viewBox", fitViewBox(box, svg.clientWidth, svg.clientHeight).join(" "));

  return {
    isTall,
    draw(step) {
      const i = Math.min(LAST_STEP - 1, Math.floor(step));
      look(lerpBox(frames[i], frames[i + 1], ease(clamp((step - i - 0.2) / 0.65))));
      const reveal = (at: number) => (at === 0 ? 1 : clamp((step - (at - 0.75)) / 0.6));
      const asking = clamp((step - 4.3) / 0.7); // the save track recedes once the question arrives
      for (const n of nodes) {
        const r = reveal(n.step);
        n.g.style.opacity = String(r * (n.step < 4 ? 1 - 0.7 * asking : 1));
        n.g.style.transform = `scale(${0.6 + 0.4 * ease(r)})`;
      }
      for (const e of edges) {
        const r = reveal(e.step);
        e.group.style.opacity = String(r > 0 ? (e.step <= 4 ? 1 - 0.75 * asking : 1) : 0);
        e.line.setAttribute("stroke-dashoffset", String(1 - r));
        e.line.style.opacity = r < 1 ? "1" : "0.4";
        e.flow.style.opacity = r >= 1 ? "1" : "0";
        if (e.dot) e.dot.style.opacity = r >= 1 ? "1" : "0";
      }
      for (const lane of lanes) lane.text.style.opacity = String(lane.ask ? reveal(5) : 1 - 0.7 * asking);
    },
    showAll() {
      look(isTall ? [0, -40, 360, 1670] : [0, 0, 1072, 660]);
      for (const e of edges) e.line.setAttribute("stroke-dashoffset", "0");
    },
  };
}
