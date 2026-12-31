# Usage

[← Back to the README](../README.md)

## Run it (one command)

```sh
make run
```

Without `make`:

```sh
docker build -t voice-agent-audit . && docker run --rm voice-agent-audit
```

Windows PowerShell 5.1 has no `&&`: run `docker build -t voice-agent-audit .` and then `docker run --rm voice-agent-audit`.

A no-cache build takes about 35 s (TypeScript, then the dashboard UI) and the run about 5 s. The default run audits a sample:
2,000 calls each from families A, B and C (development sets) and D (the held-out set), 67 hand-written adversarial calls,
and 24 malformed or redelivered records. Then it scores each labelled set against its ground truth. It prints (timings vary by machine):

```
Audited 8,091 records from generated(family A, n=2000, seed=42), generated(family B, n=2000, seed=42), generated(family C, n=2000, seed=42), generated(family D, n=2000, seed=42), fixtures/adversarial.jsonl, fixtures/malformed.jsonl in 4.00 s (concurrency 4)
  verdicts      8,070: PASS 5,432, FAIL 2,344, NEEDS_REVIEW 294
  failing calls P1 366, P2 376, P3 370, P4 399, P5 363, P6 372, P7 304, P8 285
  interventions 1,449 raised mid-call (P2 376, P3 370, P4 399, P7 304)
  ambiguous     436 turns (P7 381, P8 55) → violation 0, cleared 0, review 432, moot 4
  tier 2        off (no GROQ_API_KEY): ambiguous turns go to human review
  DLQ           19 (conflict 1, invalid_json 2, schema 16); duplicates suppressed 2
  throughput    2,016 calls/s, 21,188 turns/s
  per turn      p50 6.8 µs, p95 89.4 µs, p99 130.9 µs
  I1 conservation: OK (ingested 8,091 = 8,070 verdicts + 19 DLQ + 2 duplicates)
Accuracy against ground truth (call level; caught = the call FAILs on that policy; 95% Wilson intervals)
  family A (development): 2,000 labelled calls
    ...one row per policy: positives, TP, FP, FN, precision and recall with intervals, F1, evidence-turn accuracy, near misses
  family B (development since R1): 2,000 labelled calls
    ...
  family C (development since R8): 2,000 labelled calls
    ...
  family D (held-out): 2,000 labelled calls
    ...
  adversarial fixtures: 67 labelled calls
    ...
```

To keep the output files, mount a folder on `/app/out`:

```sh
mkdir -p out && docker run --rm --user "$(id -u):$(id -g)" -v "$PWD/out:/app/out" voice-agent-audit   # Linux, macOS
docker run --rm -v "${PWD}/out:/app/out" voice-agent-audit                                          # Windows PowerShell
```

To audit your own calls, pipe a JSONL file in: `docker run --rm -i voice-agent-audit run --input - < calls.jsonl`.
For a folder of `.jsonl`, `.json` or `.txt` files, mount it: `docker run --rm -v "$PWD/calls:/data" voice-agent-audit run --input /data`.
The image also holds 22 calls in other formats; `run --input tests/fixtures/foreign --labels tests/fixtures/foreign.labels.jsonl` audits and scores them.

## Run locally (Node ≥ 22.9)

```sh
npm ci
npm run build
node dist/cli.js run                                          # the sample run, scored
node dist/cli.js run --input calls.jsonl                      # your own calls
node dist/cli.js run --input calls.jsonl --labels labels.jsonl  # ... scored against your labels
node dist/cli.js run --input transcripts/                     # every .jsonl, .ndjson, .json and .txt file in a folder
node dist/cli.js run --threads 4                              # the same audit on 4 cores (same output files)
node dist/cli.js generate --n 5000 --seed 7 --family D        # a synthetic dataset with ground truth labels
node dist/cli.js bench                                        # stress run, trials on 1–8 threads, sweep, open-loop load test
node dist/cli.js serve                                        # live dashboard on http://127.0.0.1:8080 (npm run build bundles the UI)
node dist/cli.js --help                                       # every command and flag
```

| Command | Flags | What it does |
|---|---|---|
| `run` (default) | `--input <file\|dir\|->` `--labels <file>`, or `--generate <n>` (A) `--held-out <n>` (B) `--fresh <n>` (C) `--unseen <n>` (D) `--seed <s>` `--no-fixtures`; `--concurrency <k>` `--threads <n>` `--out <dir>` `--no-llm` | Audits calls, writes the four output files, scores labelled sets |
| `generate` | `--n` `--seed` `--family A\|B\|C\|D` `--out` | Writes `calls.jsonl` and `labels.jsonl` |
| `bench` | `--calls` (a third per family) `--seed` `--trials <n>` `--trial-calls <n>` `--threads 1,2,4,8` `--sweep` `--concurrency 1,2,4` `--load 10,100,1000` `--load-seconds <s>` `--burst <x>` `--llm-sample <n>` `--out` | Stress run, repeated trials and a thread-scaling curve, concurrency sweep, open-loop load test, optional LLM sample; writes `bench.json` |
| `serve` | `--port` `--host` `--pace <ms>`, plus `run`'s input flags | Live dashboard |

Unknown or conflicting flags are errors. Exit codes: `0` done, `1` an invariant broke (I1, or I3 in `bench`, under load too), `2` bad arguments or I/O error.

## The LLM tier (optional)

Set `GROQ_API_KEY` (in the environment or a `.env` file) to send the turns the lexical scorer cannot decide to an
LLM judge. Only a ±2-turn window is sent. A client-side limiter keeps under the free plan's limits, and a circuit breaker
opens after repeated failures. Every failure path (timeout, 429, bad JSON, a quote not in the transcript) gives NEEDS_REVIEW, never PASS.
Without a key, those turns go to human review. `make run` passes the key into the container only when it is set.

These are the only settings; everything else is deterministic. A value out of range is an error at startup.

| Variable | Default | Meaning |
|---|---|---|
| `GROQ_API_KEY` | unset (tier 2 off) | Turns the LLM judge on. Never printed, logged or written to a report |
| `GROQ_MODEL` | `openai/gpt-oss-20b` | Judge model |
| `GROQ_BASE_URL` | `https://api.groq.com/openai/v1` | Any OpenAI-compatible API root (the tests point it at a local stand-in) |
| `LLM_RPM` / `LLM_TPM` | 25 / 7,000 | Requests and tokens per sliding 60 s window, below the free plan's 30 / 8,000 |
| `LLM_DAILY_BUDGET` | 150 | Requests per sliding 24 h window |
| `LLM_MAX_WAIT_MS` | 30,000 (`bench`: 120,000) | A request that would wait longer in the limiter is refused and goes to review |
| `LLM_TIMEOUT_MS` | 20,000 | Per-request timeout |
| `LLM_MAX_RETRIES` | 2 | Retries after a 429, a 5xx, a timeout or a network error (honouring `retry-after`) |
| `LLM_MAX_COMPLETION_TOKENS` | 400 | Cap on the judge's answer |
| `LLM_MAX_ESCALATIONS_PER_CALL` | 4 | Most judged turns per call; the rest go to review |
| `LLM_BREAKER_FAILURES` | 5 | Consecutive failures that open the circuit breaker for the rest of the run (a 401/403 opens it at once) |

## Outputs (`--out`, default `out/`)

| File | Contents |
|---|---|
| `verdicts.jsonl` | One verdict per audited call, in input order: `verdict`, `findings` (policy, turn, quote, tier, tags), `reasons` for review, and `input` (adapter tags) for a call mapped from another shape |
| `interventions.jsonl` | Mid-call interventions: policy, turn and quote |
| `dlq.jsonl` | Rejected records: source, line number (the element number in a `.json` file), reason (`invalid_json`, `schema`, `conflict`, `line_too_long`, `file_too_large`, `audit_error`) and detail |
| `report.json` | Counts, failing calls per policy, conservation check, input-adapter tag counts, the semantic tiers (ambiguous turns, judge outcomes), throughput, latency percentiles, environment, and `evaluation`: accuracy per labelled set |

## Reproducibility

Every dependency is pinned exactly and installed with `npm ci` from the committed lockfile.
The base image is pinned by `@sha256` digest. The generator is seeded, so the same seed gives byte-identical data on any machine.
Runtime dependencies: `zod` only. React, Vite and Tailwind CSS are dev dependencies: the dashboard UI is bundled at build time.
