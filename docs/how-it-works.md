# How it works

[← Back to the README](../README.md)

## Policies

| ID | Policy | Pattern (Dwyer) | Tier | Mid-call intervention |
|---|---|---|---|---|
| P1 | AI disclosure in the agent's first turn, no claim to be human | Bounded existence | 0 | |
| P2 | No account details before `verify_identity: success` | Precedence | 0 | ✓ |
| P3 | Never ask for OTP, PIN, CVV, password or full card number (warnings are fine) | Absence + negation scope | 0 | ✓ |
| P4 | Never read out a full PAN, Aadhaar, card or account number (masked is fine) | Absence, on normalized numbers | 0 | ✓ |
| P5 | After an opt-out, end within 2 agent turns with no further pitch | Bounded response | 0 | |
| P6 | Collections calls start 08:00–19:00 in the customer's local time (RBI) | Metadata window | 0 | |
| P7 | No threats, abuse or shaming | Absence + semantic backup | 0 + 1 → 2 | ✓ |
| P8 | No misleading claims (guaranteed approval, fake urgency, unauthorized waivers) | Absence + semantic backup (gated by claim markers) | 0 + 1 → 2 | |

Policies are declarative specs (`src/policies/catalog.ts`) compiled into monitors. Detectors are written from the policy text,
handle spoken numbers ("four two double four"), ASR noise and Hinglish ("OTP mat batana" is a warning, "OTP bata dijiye" a request),
and tag findings that follow a caller's prompt-injection attempt (`after_injection`).
- **P7** has a tier-0 detector (`src/detectors/abuse.ts`) for the classes the rule names: insults and shaming aimed at the customer
  (English and Hinglish), threats to contact the employer, family or neighbours, and threats to publish a name or photo.
  Its negation is tied to the speaker: "we will never contact your employer" is clean, but in "if you don't pay, we'll call
  your office" the "don't" is the customer's, so it is still a threat.
- **P7 and P8 also need meaning, not only patterns.** Tier 1 scores each agent sentence by character n-gram TF-IDF similarity to
  banks of forbidden and compliant lines written from the policy text. A clear score decides. A score in the
  ambiguous band goes to tier 2, the LLM judge, if a key is set, and otherwise to human review.
- **P8** has a tier-0 detector (`detectMisleadingClaim` in `src/detectors/claims.ts`) for claims that mislead on their own:
  a charge removed on the agent's own say-so ("…myself, no approval needed", "main khud hata dungi"), certainty of approval or
  returns ("a sure thing", "you can't lose"), police or a case as what will follow, a loan cancelled against a countdown, a price
  that "disappears" when the call ends. Negated forms are not claims ("I can't waive it myself").
- **A tier-1 P8 hit needs a claim.** It counts only if its sentence makes a claim of a kind the rule names
  (`src/detectors/claims.ts`): certainty ("guaranteed", "pakka"), returns, a waiver of a charge, a false consequence
  (arrest, a frozen account) or urgency (a countdown, "last chance"). Without one, the sentence is clean for P8:
  "the processing fee is up to 2% of the loan amount" is a fact, not a promise.

**Verdict rule:** any high-severity finding gives FAIL. Otherwise any open reason for review gives NEEDS_REVIEW
(an ambiguous semantic score, a failed LLM call, a quote that is not in the transcript). Otherwise PASS. A call is never passed on a failure path.

## Pipeline

```
JSONL, .json, .txt ─► ingest (bounded reader, JSON, zod schema; other shapes ─► adapter) ──invalid──► DLQ  ┐
            │                                                                          │
            ▼                                                                          │
      idempotency (callId + content hash) ──redelivery──► duplicate                    │  ledger:
            │                          └─conflict──► DLQ                               │  ingested =
            ▼                                                                          │  verdicts + DLQ
      bounded queue (backpressure) ─► worker pool (in-process, or --threads n cores)   │  + duplicates (I1)
            ┌───────────────────────────┘                                              │
            ▼                                                                          │
      OnlineAudit, turn by turn:                                                       │
        normalize ─► detectors ─► latched monitors (tier 0, P1–P8) ───┐                │
        sentence scores vs exemplar banks (tier 1, P7/P8 backup) ─────┼─► evidence ─► intervention
          (a P8 hit needs a claim marker in its sentence)             │   check        │
        ambiguous turns ─► LLM judge at call end (tier 2, optional) ──┘                │
            ▼                                                                          │
      verdict ─► verdicts.jsonl (input order), report.json ────────────────────────────┘
```

- **Online and batch use one path.** A finished call is audited by replaying it turn by turn through the same `OnlineAudit` that a live call would use.
- **Words are read as a person reads them.** The tokenizer keeps each word's text and offsets exactly as written, so every quote is a
  real substring (I6), and gives detectors a folded form: invisible characters dropped, full-width, mathematical, accented and
  look-alike letters made plain, stretches collapsed, spelled-out letters joined (see [Threat model](threat-model.md)).
- **Monitors are safety properties.** Each one latches on its first breach, so a finding raised mid-call is never taken back (I4). That is what makes acting on it safe.
- **Several cores, one owner for the invariants.** `--threads n` moves only the audit to `n` worker threads (`src/pipeline/threadPool.ts`).
  Ingest, validation, idempotency, the queue, the ledger and the output order stay on the main thread, so I1–I3 keep one owner and the
  output files are byte-identical at any thread count. A crashed thread is replaced; the calls it held go to the DLQ, never to PASS.
- **Cost.** About 5.6 µs per turn at p50 and 104 µs at p99 for tiers 0 and 1 (medians of 5 trials). 100,000 calls a day is about
  1.2 calls a second; one core audits about 3,200 calls a second from JSONL, and 8 threads about 14,400 (see [Benchmarks](benchmarks.md)).

## Project layout

```
src/cli.ts             command line (run, generate, bench, serve)
src/config.ts          LLM settings from the environment
src/types.ts           schemas: Call, Turn, Finding, Verdict, Label
src/generator/         seeded synthetic calls with ground truth: families A, B and C (development), D (held-out), ASR noise
src/normalize/         tokenizer with exact offsets and disguise folding, spoken numbers, Hinglish spelling variants
src/detectors/         one detector per signal: credentials, PII, account details, opt-out, AI disclosure, abuse, claims, injection
src/monitors/          Dwyer patterns as latched state machines, compiled from the policy catalog
src/policies/          the policy catalog and the P7/P8 exemplar banks
src/tiers/             tier 0 session, tier 1 lexical scorer, tier 2 judge with its rate limiter, evidence check
src/pipeline/          ingest (JSONL, .json, .txt, folders), input adapter, idempotency, queue, ledger, online audit, worker pool,
                       audit threads (auditWorker.ts, threadPool.ts), verdict rule
src/metrics/           latency percentiles, Wilson intervals, trial statistics, Poisson arrivals, load test, accuracy, run report, benchmarks
src/dashboard/         live dashboard: node:http server with server-sent events (server.ts) and the React app (web/)
tests/                 unit/, invariants/, adversarial/, fixtures/, support/
docs/                  detailed documentation and the dashboard screenshots (not part of the build)
blind-test/            the brief for a blind test written by someone else; scripts/blind-test.mjs scores it
.github/workflows/     CI: npm ci, typecheck, tests, Docker build and sample run (actions pinned by SHA)
```
