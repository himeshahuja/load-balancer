import { useEffect, useReducer, useRef, useState } from 'react';
import { ALGORITHMS, type AlgoKey, type Comparison, type Server, compareAll } from './sim/sim';
import { SERVER_SPEEDS, Scene, readColors, speedIndex, speedLabel } from './view/scene';
import { Button, Paper } from './design';

const SPEEDS = [0.1, 0.25, 0.5, 1, 2];
const MAX_SERVERS = 8;
const ALGO_KEYS = Object.keys(ALGORITHMS) as AlgoKey[];

const ms = (v: number | null) => (v == null ? '–' : `${Math.round(v).toLocaleString()} ms`);
const fmt = (t: number) => `${(t / 1000).toFixed(1)}s`;

interface Menu { server: Server; left: number; top: number }

export default function App() {
  const view = useRef<HTMLCanvasElement>(null);
  const chart = useRef<HTMLCanvasElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [algo, setAlgoState] = useState<AlgoKey>('roundRobin');
  const scene = useRef<Scene | null>(null);
  if (!scene.current) scene.current = new Scene(setAlgoState);
  const s = scene.current;
  const sim = s.sim;

  const [running, setRunning] = useState(true);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [rps, setRps] = useState(180);
  const [newSpeed, setNewSpeed] = useState(4);
  const [newWorkers, setNewWorkers] = useState(4);
  const [results, setResults] = useState<Comparison[] | null>(null);
  const [comparing, setComparing] = useState(false);
  const [chartTop, setChartTop] = useState(0);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const loop = useRef({ running: true });
  loop.current.running = running;
  s.speed = SPEEDS[speedIdx];

  const takeOver = () => { s.autopilot = false; };

  useEffect(() => {
    const v = view.current!, c = chart.current!;
    const ctx = v.getContext('2d')!, cctx = c.getContext('2d')!;
    let colors = readColors();
    let size = { w: 0, h: 0 };
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const [el, cx] of [[v, ctx], [c, cctx]] as const) {
        const r = el.getBoundingClientRect();
        el.width = Math.round(r.width * dpr);
        el.height = Math.round(r.height * dpr);
        cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      const r = v.getBoundingClientRect();
      size = { w: r.width, h: r.height };
    };
    const ro = new ResizeObserver(resize);
    ro.observe(v);
    ro.observe(c);
    resize();
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = () => { colors = readColors(); };
    scheme.addEventListener('change', onScheme);
    document.fonts.ready.then(onScheme);

    let last = performance.now();
    let panelAt = 0;
    let raf = 0;
    const frame = (t: number) => {
      const dt = Math.max(0, Math.min(64, t - last));
      last = t;
      if (loop.current.running) s.advance(dt * s.speed);
      s.draw(ctx, size, colors);
      if (t - panelAt > 200) {
        panelAt = t;
        const r = c.getBoundingClientRect();
        setChartTop(s.drawChart(cctx, r.width, r.height, colors));
        tick();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      scheme.removeEventListener('change', onScheme);
    };
  }, [s]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(null);
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && e.target !== view.current) setMenu(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [menu]);

  // Keep the menu inside the stage once its size is known.
  useEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    const r = view.current!.getBoundingClientRect();
    el.style.left = `${Math.min(r.width - el.offsetWidth - 8, Math.max(8, menu.left))}px`;
    el.style.top = `${Math.min(r.height - el.offsetHeight - 8, Math.max(8, menu.top))}px`;
  }, [menu]);

  const onViewClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = view.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const card = s.geo.cards.find((cd) => x >= cd.x && x <= cd.x + cd.w && y >= cd.y && y <= cd.y + cd.h);
    if (!card) { setMenu(null); return; }
    takeOver();
    setMenu({ server: card.s, left: x + 8, top: y + 8 });
  };

  const st = sim.stats();
  const bestP99 = results ? Math.min(...results.map((r) => r.p99 ?? Infinity)) : 0;
  const menuSpeed = menu ? speedLabel(menu.server.speed) || 'normal' : '';

  return (
    <Paper>
      <header className="bar">
        <div>
          <p className="label"><span className="label__mark" />Distributed systems</p>
          <h1>Load Balancer</h1>
          <p className="sub">Every request has to go somewhere. How the balancer chooses decides how slow the slowest ones get.</p>
        </div>
        <a className="code-link" href="https://github.com/himeshahuja/load-balancer" target="_blank" rel="noreferrer">Code</a>
      </header>

      <main className="layout">
        <section className="stage" aria-label="Load balancer and servers">
          <canvas ref={view} className="view" role="img" aria-label="Requests flowing from clients through the load balancer to each server" onClick={onViewClick} />
          {menu && (
            <div className="menu" ref={menuRef}>
              <p className="menu__title">{menu.server.name}</p>
              <button
                type="button"
                onClick={() => { menu.server.up ? sim.crash(menu.server) : sim.recover(menu.server); setMenu(null); tick(); }}
              >
                {menu.server.up ? 'Crash' : 'Bring back up'}
              </button>
              <label className="field menu__speed">
                <span>Speed <b>{menuSpeed}</b></span>
                <input
                  type="range" min="0" max="10" step="1" aria-label="Server speed"
                  value={speedIndex(menu.server.speed)}
                  onChange={(e) => {
                    const v = SERVER_SPEEDS[Number(e.target.value)];
                    const label = speedLabel(v) || 'normal';
                    sim.setSpeed(menu.server, v, label === 'normal' ? 'at normal speed' : label);
                    tick();
                  }}
                />
              </label>
            </div>
          )}
          <ul className="legend" aria-label="Legend">
            <li><i className="sw sw--busy" />Busy worker</li>
            <li><i className="sw sw--idle" />Idle worker</li>
            <li><i className="sw sw--queue" />Queued request</li>
            <li><i className="dot dot--ok" />Request</li>
            <li><i className="cross" />Failed request</li>
          </ul>
        </section>

        <aside className="panel">
          <label className="field">
            <span>Algorithm</span>
            <span className="select">
              <select className="field__input" value={algo} onChange={(e) => { takeOver(); s.setAlgo(e.target.value as AlgoKey); }}>
                {ALGO_KEYS.map((k) => <option key={k} value={k}>{ALGORITHMS[k].name}</option>)}
              </select>
            </span>
          </label>
          <p className="desc">{ALGORITHMS[algo].desc}</p>

          <label className="field">
            <span>Traffic <b>{rps} req/s</b></span>
            <input
              type="range" min="0" max="320" step="10" value={rps} aria-label="Requests per second"
              onChange={(e) => {
                takeOver();
                sim.rps = Number(e.target.value);
                sim.nextArrival = sim.now + sim.gap();
                setRps(sim.rps);
              }}
            />
          </label>

          <dl className="stats">
            <div><dt>p50</dt><dd>{ms(st.p50)}</dd></div>
            <div><dt>p99</dt><dd>{ms(st.p99)}</dd></div>
            <div><dt>Served</dt><dd>{Math.round(st.throughput)}/s</dd></div>
            <div><dt>Failed</dt><dd className={st.errors >= 1 ? 'bad' : undefined}>{Math.round(st.errors)}/s</dd></div>
          </dl>

          <div>
            <p className="chart-label"><span>p95 latency, last 40 s</span><span>{chartTop ? `${chartTop.toLocaleString()} ms` : ''}</span></p>
            <canvas ref={chart} className="chart" aria-hidden="true" />
          </div>

          <div className="row">
            <Button
              type="button" style={{ flex: 1 }} disabled={comparing}
              onClick={() => {
                takeOver();
                setComparing(true);
                // Let the label paint before the (synchronous) runs.
                setTimeout(() => {
                  setResults(compareAll({ rps: sim.rps, servers: sim.servers.map((x) => ({ speed: x.speed, workers: x.workers })) }));
                  setComparing(false);
                }, 30);
              }}
            >
              {comparing ? 'Comparing…' : 'Compare all'}
            </Button>
          </div>
          {results && (
            <table>
              <thead><tr><th>Algorithm</th><th>p50</th><th>p99</th><th>Failed</th></tr></thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.algo} className={r.algo === algo ? 'is-current' : ''} onClick={() => { takeOver(); s.setAlgo(r.algo); }}>
                    <td>{ALGORITHMS[r.algo].name}</td>
                    <td>{ms(r.p50)}</td>
                    <td className={r.p99 === bestP99 ? 'best' : ''}>{ms(r.p99)}</td>
                    <td className={r.errorRate > 0.005 ? 'bad' : ''}>{(r.errorRate * 100).toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <label className="field">
            <span>New server speed <b>{speedLabel(SERVER_SPEEDS[newSpeed]) || 'normal'}</b></span>
            <input type="range" min="0" max="10" step="1" value={newSpeed} aria-label="New server speed" onChange={(e) => setNewSpeed(Number(e.target.value))} />
          </label>
          <div className="row">
            <span className="select">
              <select className="field__input" aria-label="New server workers" value={newWorkers} onChange={(e) => setNewWorkers(Number(e.target.value))}>
                <option value="2">2 workers</option>
                <option value="4">4 workers</option>
                <option value="8">8 workers</option>
              </select>
            </span>
          </div>
          <div className="row">
            <Button
              type="button" variant="secondary" disabled={sim.servers.length >= MAX_SERVERS}
              onClick={() => { takeOver(); if (sim.servers.length < MAX_SERVERS) sim.addServer({ speed: SERVER_SPEEDS[newSpeed], workers: newWorkers }); tick(); }}
            >
              Add server
            </Button>
            <Button type="button" variant="secondary" disabled={sim.servers.length <= 2} onClick={() => { takeOver(); sim.removeServer(); tick(); }}>Remove</Button>
            <Button type="button" variant="secondary" data-play onClick={() => setRunning((r) => !r)}>{running ? 'Pause' : 'Play'}</Button>
          </div>
          <label className="field">
            <span>Speed <b>{SPEEDS[speedIdx]}×</b></span>
            <input type="range" min="0" max="4" step="1" value={speedIdx} aria-label="Simulation speed" onChange={(e) => setSpeedIdx(Number(e.target.value))} />
          </label>

          <ol className="feed" aria-live="polite">
            {sim.log.slice(0, 30).map((e, i) => (
              <li key={`${e.t}-${i}-${e.text}`} className={e.kind === 'warn' ? 'warn' : ''}>
                <time>{fmt(e.t)}</time><span className="msg">{e.text}</span>
              </li>
            ))}
          </ol>
        </aside>
      </main>
    </Paper>
  );
}
