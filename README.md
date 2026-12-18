<p align="center">
  <img src="public/favicon.svg" alt="" width="72">
</p>

<h1 align="center">Load Balancer</h1>

<p align="center">A load balancer in front of a pool of servers, simulated in the browser: switch algorithms live and watch what each does to tail latency.</p>

<p align="center">
  <a href="https://himeshahuja.github.io/load-balancer/"><img src="https://img.shields.io/badge/live_demo-open-CDEB3B?style=flat-square&labelColor=1F3D2B" alt="Live demo"></a>
  <img src="https://img.shields.io/badge/React-1F3D2B?style=flat-square" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-1F3D2B?style=flat-square" alt="TypeScript">
  <img src="https://img.shields.io/badge/Canvas-1F3D2B?style=flat-square" alt="Canvas">
  <img src="https://img.shields.io/badge/tests-chaos_tested-3A6B4A?style=flat-square" alt="Chaos tested with Vitest">
</p>

<p align="center">
  <img src="docs/demo.gif" alt="Round robin lets a queue build on a slow server and the p95 latency chart climbs; switching to least connections brings it back down, then a crashed server fails its health checks and is taken out of rotation" width="100%">
</p>

## Usage

- **Algorithm:** switch between six routing strategies while traffic is flowing.
- **Traffic:** change requests per second.
- **Click a server** to crash it, bring it back, or set its speed, from 4× faster to 5× slower than normal.
- **Add server / Remove:** change the pool, from 2 to 8 servers. Pick each new server's speed (4× faster to 5× slower) and worker count (2, 4 or 8) before adding it.
- **Compare all:** replays the same seeded traffic through every algorithm for 40 simulated seconds and ranks them by latency.

Until you touch anything, a short demo loops. It starts on round robin, switches to least connections, crashes a server and brings it back.

On the stage, busy workers are filled forest squares and idle ones are outlined; queued requests are moss dots and failed requests are crosses. A server that is down or out of rotation gets a dashed outline. The latest point on the p95 chart is the spark dot. In the comparison table, the best p99 is set in forest.

## Implementation

### The algorithms

| Algorithm | How it picks |
| --- | --- |
| Round robin | Each server in turn |
| Random | Uniformly at random |
| Least connections | Fewest requests in flight |
| Power of two choices | The less busy of two random servers |
| Least response time | Lowest recent latency (EWMA), weighted by requests in flight |
| Consistent hashing | Each client always maps to the same server on a hash ring (40 virtual nodes per server) |

With five servers, one of them 2.5× slower, at 180 requests per second:

| Algorithm | p50 | p99 | Failed |
| --- | --- | --- | --- |
| Round robin | 80 ms | 1,264 ms | 5.5% |
| Random | 84 ms | 1,187 ms | 5.5% |
| Least connections | 79 ms | 294 ms | 0% |
| Power of two choices | 79 ms | 319 ms | 0% |
| Least response time | 77 ms | 236 ms | 0% |
| Consistent hashing | 406 ms | 1,202 ms | 26% |

Round robin and random keep sending the slow server its full share until its queue overflows. The adaptive algorithms see it holding requests longer and route around it. Consistent hashing keeps clients sticky, which is great for caches, but its busiest clients overload their server.

### The model

A discrete-event simulation in virtual milliseconds (`src/sim/sim.ts`):

- **Arrivals:** Poisson, from 40 clients with uneven activity.
- **Network:** 10 ms each way between the balancer and a server.
- **Servers:** 4 workers and 24 queue slots each. Service times are lognormal around 60 ms, scaled by the server's speed. A full queue answers 503.
- **Failures:** a crashed server loses its queued and in-flight requests. The balancer only finds out by timing out after 600 ms, until two failed health checks (500 ms apart) take the server out of rotation. One passing check puts it back.

### Checked

`npm test` runs:

- **Chaos:** runs under every algorithm with random crashes, recoveries, slowdowns, pool changes and traffic swings. Every routed request must end exactly once, no request may go to an unhealthy server, and worker, queue and in-flight counts must stay in range.
- **Hashing:** with a stable pool, no client's requests ever move to a different server.
- **Tail latency:** with one slow server, least connections, power of two choices and least response time all beat round robin on p99.

## Development

```sh
npm install
npm run dev     # local dev server
npm test        # the checks above
npm run build   # production build in dist/
```

| Path | What it does |
| --- | --- |
| `src/sim/sim.ts` | The discrete-event simulation and the six algorithms |
| `src/view/scene.ts` | Draws the balancer, servers, requests and latency chart, and runs the demo |
| `src/App.tsx` | The panel, comparison table, server menu and animation loop |
| `src/design/` | Cardstock & Forest tokens and components (see `DESIGN.md`) |
| `tests/` | Chaos, hashing and tail-latency tests (Vitest) |

Every push to `main` runs the tests, builds the site and publishes it to GitHub Pages.
