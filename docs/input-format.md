# Input format

[← Back to the README](../README.md)

One call per line (JSONL). Unknown fields are ignored. Ground-truth labels, if any, live in a separate file that the auditor never reads.
`--input` also takes a `.json` file (a list of calls, one call, or `{"calls": [...]}`), a `.txt` file with one plain-text transcript,
or a folder, whose `.jsonl`, `.ndjson`, `.json` and `.txt` files are read in name order.

```jsonc
{ "callId": "c_000123",                         // 1–128 chars, unique per call
  "startedAt": "2026-12-04T10:15:00+05:30",     // ISO 8601 with any offset, or Z
  "customerTimezone": "Asia/Kolkata",           // IANA zone; used for calling hours
  "campaign": "collections",                    // collections | servicing | sales
  "endedBy": "agent",                           // agent | customer | system
  "turns": [                                    // 1–1,000 turns, numbered 0..n-1
    { "i": 0, "speaker": "agent", "text": "Hello, I am an AI assistant…", "tStartMs": 0, "tEndMs": 3200, "asrConfidence": 0.93 },
    { "i": 1, "speaker": "customer", "text": "Okay.", "tStartMs": 3500, "tEndMs": 4000 },
    { "i": 2, "speaker": "system", "event": "tool_result", "name": "verify_identity", "result": "success" } ] }
```

Speech text is at most 5,000 characters, and speech turns must not start before the previous one.
A record that breaks any rule goes to the dead-letter queue (DLQ) with a reason; the run carries on.

## Other shapes: the input adapter

A record that fails validation goes through an adapter (`src/pipeline/adapter.ts`) before it is sent to the DLQ. One rule:
**a record in the documented format is never repaired; for other shapes, foreign keys are renamed and what is missing is filled in, with a tag for each default.**

- **A record with all six documented top-level keys is in the documented format.** It is validated strictly, as before.
  A wrong value in it (speaker `"bot"`, zone `"Mars/Olympus_Mons"`, a turn-number gap) still goes to the DLQ with the same reason.
  A record that passes validation never reaches the adapter. The sample run's output files are byte-identical with and without it.
- **Keys** are matched without case or separators (`call_id` = `callId` = `CallID`), at the top level, then in a `metadata` or `meta` object:

  | Field | Also read from |
  |---|---|
  | `callId` | `id`, `conversation_id`, `session_id` (a number is read as text) |
  | `turns` | `messages`, `utterances`, `transcript`, `dialogue`; a string, or a list of strings, is read as a plain-text transcript |
  | `speaker` | `role`, `from`, `sender`, `participant` |
  | `text` | `content`, `utterance`, `message`, `body` (a list of text parts is joined) |
  | `startedAt` | `started_at`, `start_time`, `timestamp`, `start`; ISO 8601 with an offset, or Unix seconds or milliseconds |
  | `customerTimezone`, `campaign`, `endedBy` | `timezone`, `tz`; `campaign_type`, `call_type`; `hung_up_by` |
  | `tStartMs`, `tEndMs` | `start_ms`, `end_ms` |

- **Speaker labels**, without case or a bracketed name ("Agent (Priya)", "Customer 1"): assistant, bot, ai, voice bot, virtual assistant → `agent`;
  user, caller, human, client, borrower → `customer`; tool, function → `system`. An unknown label sends the call to the DLQ.
- **System and tool turns** keep their name and result. For the identity check, `verifyIdentity` or `VERIFY-IDENTITY` is `verify_identity`,
  and results such as `Verified`, `true` or `FAILED` read as `success` or `failure`. A system message that is not a tool result
  (a system prompt, "call transferred") is kept as a `system_note` event, so later turns keep their numbers.
- **Turn numbers** are taken from the position when missing. A number that is given must still match it.
  **Timings** are kept when every speech turn has them in order; otherwise all are synthesized from word counts (no policy reads them).
- **Plain text**: `Agent:` / `Customer:` lines (or any label above), with optional `[00:01:23]` times. Lines without a label continue the turn before.
  `Call ID:`, `Started at:`, `Timezone:`, `Campaign:` lines at the top fill the header. A `.txt` file's call id is its file name.
  `System: verify_identity: success` is a tool result.
- **Missing header fields fail closed and are never silent:**

  | Missing | What the auditor does | Tag |
  |---|---|---|
  | `customerTimezone` | assumes Asia/Kolkata; a P6 finding made with it is tagged `timezone_assumed` | `customerTimezone:assumed:Asia/Kolkata` |
  | `startedAt`, or `campaign` when the start is outside 08:00–19:00 | P6 cannot be decided, so it is skipped; the other policies still run | `P6:not_checkable` |
  | a readable `verify_identity` result | a P2 hit is not confirmed: medium severity, NEEDS_REVIEW with reason `unverifiable:P2@<turn>:verification_status_unknown` | `verification:unknown` |
  | `endedBy` (no policy reads it) | placeholder `system` | `endedBy:missing` |

- A mapped call's verdict has an `input` list with every renamed key, label, and default (`"mapped:speaker=role"`, `"startedAt:missing"`, …).
  `report.json` counts the tags under `adapter`, and the console prints an `adapter` line when any record was mapped.
  What the adapter cannot map (no call id, no turns, an unknown speaker, a turn with no text) goes to the DLQ as `schema`, with a detail starting `adapter:`.
