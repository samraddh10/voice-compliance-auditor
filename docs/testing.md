# Invariants and tests

[← Back to the README](../README.md)

| Invariant | Guarantee | Test |
|---|---|---|
| I1 Conservation | ingested = verdicts + DLQ + duplicates; checked every run, exit 1 if broken | `tests/invariants/conservation.test.ts` |
| I2 Idempotency | a redelivered call gets one verdict; same callId with new content → DLQ | `tests/invariants/idempotency.test.ts` |
| I3 Determinism | byte-identical output across runs, concurrency 1 vs 8, Windows vs Linux | `tests/invariants/determinism.test.ts`; `make bench` checks it on 10,000 calls at 1–16 workers, across 5 trials at 1–8 threads, and under load against a batch run |
| I4 Irrevocability | a FAIL on a prefix of a call stays a FAIL on every extension | `tests/invariants/irrevocability.test.ts` |
| I5 Fail closed | an LLM error, timeout, 429, refusal or malformed answer gives NEEDS_REVIEW, never PASS | `tests/invariants/failClosed.test.ts` |
| I6 Evidence integrity | every quote is a substring of its turn; fabricated quotes are downgraded | `tests/invariants/evidence.test.ts` |
| I7 Label isolation | verdicts are identical with labels present, absent, corrupted, or passed with `--labels` (read only after the audit, to score it) | `tests/invariants/labelIsolation.test.ts` |
| I8 Robustness | arbitrary or malformed input never crashes a run (fuzzed with fast-check, including records in other shapes through the input adapter) | `tests/invariants/robustness.test.ts` |
| I9 Rate-limit safety | on a fake clock, the LLM limiter never exceeds RPM, TPM or the daily budget | `tests/invariants/rateLimit.test.ts` |

943 tests in 45 files: 10 invariant files (`tests/invariants/`), 32 unit files (`tests/unit/`) and 3 adversarial files (`tests/adversarial/`).
Shared helpers (fixture loaders, a fake clock, a mock LLM client, a crash-prone stand-in audit thread) live in `tests/support/`.
Metamorphic tests (`tests/invariants/metamorphic.test.ts`) check that inserting filler turns, adding ASR fillers, changing Hinglish
spellings, names or amounts leaves every verdict unchanged. `tests/adversarial/` holds 67 hand-written violations, near misses and injection attempts,
84 evasion calls (`tests/fixtures/evasion.jsonl`: disguised violations, their plain wording, real PANs and IDs, near misses),
and 22 labelled calls in other formats (`tests/fixtures/foreign/`), with 5 records the adapter must refuse. It also rewrites 367 documented calls as
chat messages and checks that the adapter rebuilds each one exactly, with the same findings (a P2 hit goes to review when no identity check is readable).
`tests/unit/` covers each normalizer, detector, pattern, tier and pipeline part (`r8Detectors.test.ts` holds a hand-written case and a near miss for each
rule the second fix round added; `disguise.test.ts` checks each disguise class, the known limits, and quotes under disguised text),
all four generator families, the metrics,
the thread pool (same outcomes as in-process; a crashed thread's calls go to the DLQ), the benchmark (trial statistics against
the t table and a coverage check, seeded Poisson arrival schedules, the load runner),
and the dashboard server. Tier 2 is tested only against a mock client and a local stand-in server: tests never call the real API.

```sh
make test            # the whole suite inside the build image (Linux)
npm ci && npm test   # locally
```
