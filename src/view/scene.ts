import { ALGORITHMS, type AlgoKey, Sim, type Server } from '../sim/sim';

const DOT_RATE = 14; // most request dots drawn per real second
const DOT_MS = 420; // how long a dot takes to reach its server

export interface Size { w: number; h: number }
export interface Box { x: number; y: number; w: number; h: number }
export interface Card extends Box { s: Server }
export interface Geo { lb: Box; cards: Card[]; pad: number }
export type Colors = Record<'ground' | 'surface' | 'raised' | 'border' | 'ink' | 'muted' | 'faint' | 'accent' | 'queue' | 'down', string>;

export function readColors(): Colors {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string) => s.getPropertyValue(n).trim();
  return {
    ground: v('--ground'), surface: v('--surface'), raised: v('--raised'), border: v('--border'),
    ink: v('--ink'), muted: v('--muted'), faint: v('--faint'), accent: v('--accent'), queue: v('--api'), down: v('--down'),
  };
}

// Server speeds are service time multipliers: 2 takes twice as long, 0.5 half as long.
export const SERVER_SPEEDS = [0.25, 1 / 3, 0.5, 2 / 3, 1, 1.5, 2, 2.5, 3, 4, 5];
const times = (n: number) => Number(n.toFixed(1));
export const speedLabel = (v: number) => (v > 1 ? `${times(v)}× slower` : v < 1 ? `${times(1 / v)}× faster` : '');
export const speedIndex = (v: number) =>
  SERVER_SPEEDS.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(SERVER_SPEEDS[best] - v) ? i : best), 0);

export function layout(sim: Sim, size: Size): Geo {
  const { w, h } = size;
  const pad = 20;
  const narrow = w < 640;
  const lb: Box = narrow
    ? { x: pad, y: pad, w: w - pad * 2, h: 64 }
    : { x: Math.max(pad + 90, w * 0.2), y: h / 2 - 52, w: 180, h: 92 };
  const x0 = narrow ? pad : lb.x + lb.w + Math.max(80, w * 0.1);
  const top = narrow ? lb.y + lb.h + 70 : pad;
  const bottom = h - 46;
  const n = sim.servers.length;
  const gap = 10;
  const ch = Math.min(92, (bottom - top - gap * (n - 1)) / n);
  const y0 = narrow ? top : (h - 30 - (ch * n + gap * (n - 1))) / 2;
  const cards = sim.servers.map((s, i) => ({ s, x: x0, y: y0 + i * (ch + gap), w: w - pad - x0, h: ch }));
  return { lb, cards, pad };
}

/**
 * The simulation plus what the canvas needs to draw it: request dots in
 * flight, failure crosses, and the short demo that loops until the visitor
 * touches anything.
 */
export class Scene {
  sim: Sim;
  geo: Geo = { lb: { x: 0, y: 0, w: 0, h: 0 }, cards: [], pad: 0 };
  dots: { server: string; t0: number }[] = [];
  marks: { server: string | null; t0: number }[] = [];
  autopilot = true;
  /** Real-time playback speed, to thin out the dots at high traffic. */
  speed = 0.25;
  private demoStep = 0;
  private demoStart = 0;
  private demo: { at: number; run: () => void }[];

  constructor(private onAlgo: (algo: AlgoKey) => void) {
    this.sim = new Sim({ rps: 180, algo: 'roundRobin' });
    const sim = this.sim;
    sim.on((type, d) => {
      if (type === 'routed' && Math.random() < Math.min(1, DOT_RATE / Math.max(1, sim.rps * this.speed))) {
        this.dots.push({ server: d.server!.name, t0: sim.now });
      } else if (type === 'failed') {
        this.marks.push({ server: d.server!.name, t0: sim.now });
      } else if (type === 'refused' && Math.random() < 0.3) {
        this.marks.push({ server: null, t0: sim.now });
      }
    });
    this.demo = [
      { at: 7000, run: () => this.setAlgo('leastConn') },
      { at: 14000, run: () => sim.crash(sim.servers[1]) },
      { at: 20000, run: () => sim.recover(sim.servers[1]) },
      { at: 24000, run: () => this.setAlgo('p2c') },
      { at: 30000, run: () => this.setAlgo('roundRobin') },
    ];
  }

  setAlgo(algo: AlgoKey) {
    this.sim.setAlgo(algo);
    this.onAlgo(algo);
  }

  advance(dtMs: number) {
    this.sim.step(dtMs);
    if (!this.autopilot) return;
    const into = this.sim.now - this.demoStart;
    while (this.demoStep < this.demo.length && into >= this.demo[this.demoStep].at) this.demo[this.demoStep++].run();
    if (into >= 32000) { this.demoStep = 0; this.demoStart = this.sim.now; }
  }

  draw(ctx: CanvasRenderingContext2D, size: Size, c: Colors) {
    const { sim } = this;
    const rr = (x: number, y: number, w: number, h: number, r: number) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
    const { w, h } = size;
    ctx.clearRect(0, 0, w, h);
    const geo = (this.geo = layout(sim, size));
    const { lb } = geo;
    const now = sim.now;

    // Incoming traffic.
    ctx.fillStyle = c.muted;
    ctx.font = '500 12px "Inter Tight", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    if (lb.x > 120) {
      ctx.fillText('Clients', geo.pad, lb.y + lb.h / 2 - 8);
      ctx.fillStyle = c.ink;
      ctx.font = '700 15px "Bricolage Grotesque", "Inter Tight", sans-serif';
      ctx.fillText(`${sim.rps} req/s`, geo.pad, lb.y + lb.h / 2 + 12);
    }
    const streamFrom = lb.x > 120 ? geo.pad + 70 : lb.x;
    const flow = sim.rps ? Math.min(14, 3 + sim.rps / 25) : 0;
    for (let i = 0; i < flow; i++) {
      const p = ((now / 700 + i / flow) % 1);
      const x = streamFrom + (lb.x - streamFrom) * p;
      ctx.globalAlpha = Math.sin(p * Math.PI);
      ctx.fillStyle = c.ink;
      ctx.beginPath();
      ctx.arc(x, lb.y + lb.h / 2 + Math.sin(i * 2.4) * 10, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // The balancer.
    rr(lb.x, lb.y, lb.w, lb.h, 10);
    ctx.fillStyle = c.raised;
    ctx.fill();
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = c.ink;
    ctx.font = '700 16px "Bricolage Grotesque", "Inter Tight", sans-serif';
    ctx.fillText('Load balancer', lb.x + 16, lb.y + 32);
    ctx.fillStyle = c.accent;
    ctx.font = '600 13px "Inter Tight", sans-serif';
    ctx.fillText(ALGORITHMS[sim.algo].name, lb.x + 16, lb.y + 54);
    if (lb.h > 80) {
      const healthy = sim.servers.filter((s) => s.healthy).length;
      ctx.fillStyle = c.muted;
      ctx.font = '500 12px "Inter Tight", sans-serif';
      ctx.fillText(`${healthy} of ${sim.servers.length} servers in rotation`, lb.x + 16, lb.y + 76);
    }

    // Servers.
    for (const card of geo.cards) {
      const { s, x, y } = card;
      const cw = card.w, chh = card.h;
      rr(x, y, cw, chh, 8);
      ctx.fillStyle = c.surface;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = !s.up ? c.down : c.border;
      ctx.setLineDash(!s.up || !s.healthy ? [5, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);

      const mid = y + chh / 2;
      ctx.globalAlpha = s.up ? 1 : 0.55;
      ctx.fillStyle = c.ink;
      ctx.font = '700 15px "Bricolage Grotesque", "Inter Tight", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(s.name, x + 14, mid - 4);
      const status = !s.up ? (s.healthy ? 'not responding' : 'out of rotation') : !s.healthy ? 'rejoining' : speedLabel(s.speed) || 'healthy';
      ctx.fillStyle = !s.up ? c.down : s.speed !== 1 ? c.accent : c.muted;
      ctx.font = '500 12px "Inter Tight", sans-serif';
      ctx.fillText(status, x + 14, mid + 14);

      // Workers.
      const ws = Math.min(22, chh - 30, (cw * 0.42) / s.workers - 5);
      const wx = x + Math.min(160, cw * 0.32);
      for (let i = 0; i < s.workers; i++) {
        rr(wx + i * (ws + 5), mid - ws / 2, ws, ws, 4);
        if (i < s.busy) { ctx.fillStyle = c.accent; ctx.fill(); }
        else { ctx.strokeStyle = c.muted; ctx.lineWidth = 1.2; ctx.stroke(); }
      }

      // Queue.
      const qx = wx + s.workers * (ws + 5) + 18;
      const qw = cw - (qx - x) - 70;
      const per = Math.max(1, Math.floor(qw / 10));
      ctx.fillStyle = c.queue;
      for (let i = 0; i < s.queue.length; i++) {
        const col = i % per, row = Math.floor(i / per);
        if (row > 1) break;
        ctx.beginPath();
        ctx.arc(qx + col * 10 + 4, mid - 5 + row * 10, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!s.queue.length && s.up) {
        ctx.fillStyle = c.faint;
        ctx.font = '500 12px "Inter Tight", sans-serif';
        ctx.fillText('no queue', qx, mid + 4);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = s.queue.length >= s.cap ? c.down : c.muted;
      ctx.font = '600 12px "Inter Tight", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${s.queue.length}/${s.cap}`, x + cw - 14, mid + 4);
    }

    // Requests on their way from the balancer.
    const from = { x: lb.x + lb.w, y: lb.y + lb.h / 2 };
    this.dots = this.dots.filter((d) => now - d.t0 < DOT_MS);
    ctx.fillStyle = c.ink;
    for (const d of this.dots) {
      const card = geo.cards.find((cd) => cd.s.name === d.server);
      if (!card) continue;
      const to = { x: card.x, y: card.y + card.h / 2 };
      const p = (now - d.t0) / DOT_MS;
      const cx = (from.x + to.x) / 2;
      const x = (1 - p) ** 2 * from.x + 2 * (1 - p) * p * cx + p ** 2 * to.x;
      const y = (1 - p) ** 2 * from.y + 2 * (1 - p) * p * ((from.y + to.y) / 2) + p ** 2 * to.y;
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Failures: a red cross at the server (or the balancer, if nothing was healthy).
    this.marks = this.marks.filter((m) => now - m.t0 < 600);
    ctx.strokeStyle = c.down;
    ctx.lineWidth = 2;
    for (const m of this.marks) {
      const card = m.server && geo.cards.find((cd) => cd.s.name === m.server);
      const at = card ? { x: card.x - 8, y: card.y + card.h / 2 } : { x: lb.x + lb.w + 14, y: lb.y + lb.h / 2 };
      const jitter = ((m.t0 * 7) % 20) - 10;
      ctx.globalAlpha = 1 - (now - m.t0) / 600;
      ctx.beginPath();
      ctx.moveTo(at.x - 4, at.y + jitter - 4); ctx.lineTo(at.x + 4, at.y + jitter + 4);
      ctx.moveTo(at.x + 4, at.y + jitter - 4); ctx.lineTo(at.x - 4, at.y + jitter + 4);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** Draws the p95 line and returns the chart's top value in ms. */
  drawChart(cctx: CanvasRenderingContext2D, w: number, h: number, colors: Colors): number {
    const { sim } = this;
    cctx.clearRect(0, 0, w, h);
    const pts = sim.series.filter((p) => p.p95 !== null);
    const max = Math.max(200, ...pts.map((p) => p.p95!));
    const top = Math.ceil(max / 250) * 250;
    cctx.strokeStyle = colors.border;
    cctx.lineWidth = 1;
    cctx.setLineDash([3, 4]);
    for (const f of [0, 0.5, 1]) {
      cctx.beginPath();
      cctx.moveTo(0, 2 + (h - 4) * f);
      cctx.lineTo(w, 2 + (h - 4) * f);
      cctx.stroke();
    }
    cctx.setLineDash([]);
    if (pts.length < 2) return top;
    const t1 = sim.now, t0 = t1 - 40000;
    cctx.beginPath();
    pts.forEach((p, i) => {
      const x = ((p.t - t0) / (t1 - t0)) * w;
      const y = h - 2 - (p.p95! / top) * (h - 4);
      i ? cctx.lineTo(x, y) : cctx.moveTo(x, y);
    });
    cctx.strokeStyle = colors.accent;
    cctx.lineWidth = 2;
    cctx.lineJoin = 'round';
    cctx.stroke();
    return top;
  }
}

