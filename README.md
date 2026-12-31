# Voice Compliance Auditor

[![CI](https://github.com/samraddh10/voice-compliance-auditor/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/samraddh10/voice-compliance-auditor/actions/workflows/ci.yml)

Checks every call an AI voice agent makes for a lender against eight compliance rules, during the call or after it.
Each call gets **PASS**, **FAIL** or **NEEDS_REVIEW**, and every finding quotes the words that broke the rule.

TypeScript, Node.js and React. One runtime dependency (`zod`), and no API key needed.

| | |
|---|---|
| **Speed** | 3,200 calls/s on one core and 14,400 on 8 threads. 100,000 calls a day needs 1.2 ([benchmarks](docs/benchmarks.md)) |
| **Accuracy** | 0.99 precision and 0.90 recall on 20,000 synthetic calls. That set wasn't fully blind ([method and limits](docs/evaluation.md)) |
| **Reliability** | No call is lost or audited twice, and output is identical at any thread count. 943 tests ([invariants](docs/testing.md)) |
| **Weakest spot** | Threats in unfamiliar wording: 50% get FAIL, 72% counting those sent to review |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png">
  <img alt="The live dashboard after auditing the default sample: verdict counts, failures per policy, throughput and the verdict mix" src="docs/screenshots/dashboard-overview.png">
</picture>

## Run it

```sh
make run         # build the Docker image and audit about 8,000 sample calls
make dashboard   # the live dashboard, on http://127.0.0.1:8080
```

Without Docker (Node 22.9 or later):

```sh
npm ci && npm run build
node dist/cli.js run                       # the sample
node dist/cli.js run --input calls.jsonl   # your own calls
node dist/cli.js serve                     # the dashboard
```

## What it checks

| | Rule | Steps in mid-call |
|---|---|---|
| P1 | Says it is an AI in its first turn | |
| P2 | Gives no account details before the customer's identity is verified | ✓ |
| P3 | Never asks for an OTP, PIN, CVV, password or full card number | ✓ |
| P4 | Never reads out a full PAN, Aadhaar, card or account number | ✓ |
| P5 | Stops pitching and ends the call after an opt-out | |
| P6 | Makes collections calls only between 08:00 and 19:00, customer's time (RBI) | |
| P7 | Never threatens, abuses or shames | ✓ |
| P8 | Makes no misleading claims, such as guaranteed approval or fake urgency | |

## How it decides

1. **Fixed rules** check all eight policies on every turn, in microseconds. They handle spoken numbers, Hinglish and disguised text.
2. **A similarity scorer** backs them up on P7 and P8, where wording varies most.
3. **An LLM judge** (optional) decides the turns the scorer finds unclear. Without a key, those go to a person.

A failed or undecided check gives NEEDS_REVIEW, never PASS. A finding is never withdrawn, so it is safe to act on mid-call.

## Known limits

- **It can miss wording it doesn't recognise.** On the 20,000 test calls, 4.4% of the violating ones got PASS.
- **It has only been scored on synthetic calls** and hand-written cases, not real ones.
- **It reads transcripts, not audio,** so it can't judge what speech recognition got wrong.

The [threat model](docs/threat-model.md) covers deliberate evasion.

## Documentation

| | |
|---|---|
| [Usage](docs/usage.md) | Every command and flag, LLM settings, output files |
| [Input format](docs/input-format.md) | The call schema, and how other formats are mapped to it |
| [How it works](docs/how-it-works.md) | Policies, pipeline and project layout |
| [Evaluation](docs/evaluation.md) | Test sets, results per policy, and the blind test |
| [Benchmarks](docs/benchmarks.md) | Throughput, thread scaling and load tests |
| [Threat model](docs/threat-model.md) | Disguised text, and what still gets through |
| [Testing](docs/testing.md) | The nine invariants and the test suite |
| [Dashboard](docs/dashboard.md) | What each panel shows |

Built for the Yubi Engineering Campus Challenge, Problem 4. [SUBMISSION.md](SUBMISSION.md) has the design write-up and the AI assistance log.
