# Benchmarks

[← Back to the README](../README.md)

`make bench` runs in the Linux container: a 13th-gen Intel i9-13980HX laptop, 32 cores, Node 22.23.5, seed 42, tier 2 off.
The figures below come from one `make bench BENCH_FLAGS="--calls 150000"` run on the R8 build (200 s), the run behind the accuracy tables.
Plain `make bench` uses 100,000 calls for the stress run and takes about 3 minutes, plus the image build.

**Throughput, as repeated trials.** One run depends on the state of the machine at that moment: this bench's single
150,000-call run gave 3,117 calls/s, and the same run before R8 gave 3,362. So `bench` also audits one 20,000-call
JSONL file (a third each of A, B and C) 5 times after a warm-up, through the production path (read, parse, validate, dedupe,
audit at concurrency 4). The spread across trials is the machine's run-to-run noise, not the data's.
Each row gives the median with a 95% percentile-bootstrap interval for the median (10,000 seeded resamples), and the mean with
a 95% Student-t interval (4 degrees of freedom). With 5 trials the bootstrap interval is about the [min, max] range of the
trials, which contains the true median with probability 1 − 2 × 0.5⁵ ≈ 94%.

| 5 trials × 20,000 calls, one core | Median [95% interval] | Mean ± 95% t | CV |
|---|---|---|---|
| Calls/s | **3,236** [3,097–3,250] | 3,199 ± 81 | 2.0% |
| Turns/s | 35,138 [33,633–35,291] | 34,740 ± 883 | 2.0% |
| Per turn p50 | 5.6 µs [5.5–5.6] | 5.6 ± 0.1 | 1.0% |
| Per turn p95 | 70.8 µs [70.4–71.6] | 70.9 ± 0.6 | 0.7% |
| Per turn p99 | 103.8 µs [103.6–106.8] | 104.5 ± 1.7 | 1.3% |
| Per call p50 | 0.252 ms [0.251–0.257] | 0.253 ± 0.003 | 0.9% |
| Per call p95 | 0.364 ms [0.360–0.371] | 0.365 ± 0.005 | 1.2% |
| Per call p99 | 0.487 ms [0.461–0.572] | 0.499 ± 0.053 | 8.6% |

R8's extra detector work (P8 at tier 0, more P7 constructions) costs about 6% of one core's throughput: 3,427 calls/s before it.

I1 held and the verdicts were byte-identical in every trial. Per-turn latency covers tiers 0 and 1, measured in online mode;
per-call latency is time in a worker, queue wait excluded.

**Scaling across cores.** The same 5 trials on `--threads` 2, 4 and 8, each after one untimed warm-up pass. Speed-up is the
median over the one-core median, with a 95% bootstrap interval for that ratio (both groups resampled).

| Audit threads | Calls/s, median [95% interval] | Speed-up [95% interval] | Efficiency |
|---|---|---|---|
| 1 (in-process) | 3,236 [3,097–3,250] | 1 | 100% |
| 2 | 6,439 [6,331–6,474] | 1.99× [1.96–2.08] | 99% |
| 4 | 11,386 [10,571–11,834] | **3.52×** [3.27–3.73] | 88% |
| 8 | 14,364 [13,824–15,348] | **4.44×** [4.27–4.77] | 56% |

The verdicts are byte-identical at every thread count (I3), and I1 held in every trial. Scaling is near-linear to 4 threads.
At 8, the main thread is the limit: it reads, parses, validates, hashes and hands every call off, so it caps out at roughly
15,000 calls/s. A CPU profile at 8 threads (taken before R8) shows the main thread busy with the hand-off (`postMessage`, about 16%), `JSON.parse`
(11%), garbage collection (9%) and validation plus hashing (about 13%). The next step would be to parse and validate in the threads
too, or to shard ingest by callId across processes.

**Open-loop load.** The runs above are closed-loop: the next call is handed over only when there is room, so they cannot show
what happens when calls arrive faster than they are audited. In the load test, every call gets an arrival time from a seeded
Poisson process (independent customers hang up at independent times) and is released at that time whatever the auditor is doing.
Latency runs from the scheduled arrival to the verdict, so waiting behind a backlog counts (no coordinated omission).
The production rate is 100,000 calls a day, 1.16 calls/s. Each step goes through the same pipeline as `run`. Each step's arrivals
come from its own seed, so the burst on 8 threads replays exactly the same 6,407 arrivals as the burst on one core.

| Arrivals (Poisson) | Calls | Arrival → verdict p50 / p95 / p99 / max | Upstream backlog peak | I1 |
|---|---|---|---|---|
| 10× production, 11.6/s for 10 s | 124 | 1.33 / 1.89 / 2.06 / 2.26 ms | 1 | OK |
| 100×, 116/s for 10 s | 1,170 | 1.17 / 1.75 / 2.00 / 2.42 ms | 2 | OK |
| 1,000×, 1,157/s for 10 s | 11,475 | 1.04 / 1.69 / 2.05 / 4.04 ms | 7 | OK |
| Burst: 116/s for 2 s, then 10,000× (11,574/s) for 0.5 s, then 116/s for 3 s | 6,407 | 570 / 1,166 / 1,219 / 1,234 ms | 4,100 | OK |
| The same burst on 8 threads | 6,407 | **1.71 / 5.16 / 7.67 / 9.25 ms** | 30 | OK |

- **Up to 1,000× production, a verdict comes about 1–2 ms after the call ends.** About 0.7 ms of that is the load generator's
  own timer waking up (`sourceLagMs` in `bench.json`). Latency falls as the rate rises because the audit itself is faster on a
  busy core: in a load-only rerun, p50 0.27 ms per call at 1,000× against 0.65 ms at 10× (`serviceMs`), most likely because
  caches and clocks go cold between sparse calls.
- **The burst.** 5,766 calls arrive within 0.5 s, about 3.6× what one core audits. On one core the backlog peaks at 4,100 calls
  and clears 1.2 s after the peak ends. On 8 threads the same arrivals never back up: p99 7.7 ms, cleared 1 ms after the peak.
  No call is lost (I1), and the verdicts are identical, call by call, to a batch run of the same calls.
- **Where the backlog waits.** In-process, the bounded queue (256) never fills: ingest and the workers share one thread, so ingest
  cannot outrun them, and a backlog waits upstream of ingest. In production that is the broker's consumer lag, which is where it
  belongs. With threads, the main thread hands calls off and ingest runs ahead, so the queue does fill (high water 256 in the
  scaling trials) and then holds ingest back: the bound is what keeps memory flat.

| | Result |
|---|---|
| Stress run (one run, behind the accuracy tables) | 150,000 calls read from JSONL, then parsed, validated, deduplicated and audited at concurrency 4: 48.1 s, 3,117 calls/s, peak RSS 546 MB, I1 OK |
| Concurrency sweep | 10,000 calls at 1, 2, 4, 8 and 16 workers, one thread: 3,178 to 3,334 calls/s, verdicts byte-identical at every count (I3) |
| LLM sample (`--llm-sample 140`, real `openai/gpt-oss-20b` on the Groq free plan; measured on the first submission, before the fix round) | 139 ambiguous family B turns, all decided: **agreement with the labels 0.950** (0.900–0.975), 39 TP, 3 FP, 4 FN, 93 TN. On those 137 calls, NEEDS_REVIEW fell from 69 to 0. Judge latency p50 0.6 s. The p95 of 57 s is time spent waiting in our own rate limiter: 7,000 tokens/min allows about 14 judged turns a minute |

100,000 calls a day is 1.2 calls a second, so one core has about 2,800× headroom and 8 threads about 12,000×. In-process, workers
share one thread, so adding workers adds no speed (the sweep); adding threads does (above). Past one machine, shard by callId (see SUBMISSION.md §7).
`bench.json` holds every trial, every thread count, every load step (with service time, source lag and queue figures) and the sweep.
