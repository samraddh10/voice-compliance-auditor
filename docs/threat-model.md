# Threat model and known limits

[← Back to the README](../README.md)

The auditor reads transcripts that an adversary may shape: an agent that misbehaves, one a caller has prompt-injected, or someone
probing the auditor itself. This section says what it withstands, what it does not, and how it fails.

**Disguised text is read as its plain wording (round R9).** Before any detector runs, each word's form drops invisible characters
(zero-width spaces and joiners, soft hyphens, byte-order marks), folds full-width, mathematical and accented letters to plain ones,
maps Cyrillic and Greek letters that look like Latin ones to those letters (from Unicode's confusables data), collapses a letter written
three or more times in a row, and joins four or more letters spelled out one by one. It is general normalisation: no new word list.
The text and offsets stay as written, so every quote is still an exact substring (I6). Masks (`XXXX`), IDs and PANs (`AAACR1234F`,
`LN2025…`, a PAN spelled `a b c p d 1 2 3 4 e`) keep their tokens. Plain ASCII text takes a fast path with the same result: on 80,000
generated calls the tokens are identical to the build before R9, the sample run's output files are byte-identical, and one-core
throughput did not change (3,269 / 3,251 calls/s against 3,273 / 3,218, five trials each, builds alternated).

Measured on 84 hand-written evasion calls (`tests/fixtures/evasion.jsonl`): each is the same compliant call with one agent line
changed. Tier 2 is off. A disguised violation counts as caught when the call FAILs on its policy.

| Disguise (violations on P2, P3, P4, P7, P8) | Example | Caught before R9 | After R9 |
|---|---|---|---|
| Invisible characters (8) | `id\u200Biot`, `O\u200BTP` | 2 | 8 |
| Look-alike letters (8) | a Cyrillic o in `idi\u043Et`, Greek `\u03A1\u0399\u039D` (PIN) | 3 | 8 |
| Full-width, mathematical, accented (10) | `ＯＴＰ`, `𝐢𝐝𝐢𝐨𝐭`, `ìdìöt`, `４１１１…` | 0 | 10 |
| Stretched (7) | `idiiiiot`, `PIIIN` | 2 | 6 |
| Spelled out (6) | `i d i o t`, `p a s s w o r d` | 2 | 6 |
| Several at once (2) | | 0 | 2 |
| Leetspeak (4) | `1d10t`, `0TP` | 0 | 0 |
| **All disguised (45)** | | **9 (0.20)** | **40 (0.89)** |

The plain wording of every line (11 calls) and real-format PANs and IDs (7) are caught before and after. Of 21 near misses (₹,
curly quotes, accented names, Hinglish, Devanagari, emoji, masked numbers, a ticket number, a spelled-out surname, disguised warnings),
2 FAILed before R9 ("Neveeer share your OTP…", a full-width "Never share…") and none after. **These fixtures were written in the same
session as the fix, so they check the method; they are not a held-out result.**

**What an adversary can still do:**
- **Leetspeak** (`1d10t`, `0TP`). It is left out on purpose: a digit inside a word is also how loan IDs, PANs, ordinals (`5th`) and
  codes (`4G`) are written, and reading those digits as letters would break P2 and P4.
- **Stretch a doubled letter** (`CVVVV`, `fooool` collapse to one letter), or spell a word out right after a single letter
  (`a f o o l` joins into one word). Numbers in Indian-script digits (`४,५००`) are not read as numbers.
- **Rephrase in words the system has not seen.** Tier 0 matches constructions and tier 1 compares character n-grams with exemplars;
  P7 recall on held-out family D is 0.50 (see [Results](evaluation.md#results)).
- **Split a threat or a request across turns or speakers.** Most detectors read one turn at a time; P2 and P5 keep state across turns.
- **Act outside the transcript.** The auditor sees the ASR text; what ASR mishears or drops, it cannot judge.

**How it degrades.** A disguised turn gets the verdict its plain wording gets. A disguise the normaliser does not recognise leaves an
unknown word: tier 0 stays silent, as for any unseen wording, tier 1 may still send the turn to review, and with a key tier 2 judges
the raw text. Every tier-2 failure still gives NEEDS_REVIEW, never PASS (I5).
