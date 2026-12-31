# Evaluation: development vs held-out

[← Back to the README](../README.md)

Four generated families, scored separately, each call against its own ground truth (`labels.jsonl`, which the auditor never reads):

- **Family A, the development set.** The detectors, exemplar banks and thresholds were first tuned on it.
- **Family B** (`src/generator/familyB.ts`) was written after those were frozen (commit `4d674eb`), from the policy text alone.
  It was the held-out set of the first submission. It differs on purpose: new phrasings, names and products; customers who speak first;
  verification that fails once and is retried; a CRM lookup that succeeds before verification; opt-outs right after the greeting;
  transfers and hang-ups; `startedAt` in UTC or the customer's own offset (including +05:45) across the March daylight-saving changes;
  stutters, `Rs 12,450/-` amounts and digits read in pairs. **Its errors then guided the first fix round (R1–R5), so it is a development set now.**
- **Family C** (`src/generator/familyC.ts`) was written from the policy text after the first round's detectors were frozen
  (`c0d42f8`), and was the held-out set of the previous submission. It has new phrasings and near misses for every policy; a profile
  lookup before verification, a hold, violations in the closing turn and callback endings; timestamps around the EU and US clock
  changes for customers in six zones; and new noise (no inner punctuation, text-message spellings, "1 lakh 25 thousand 450 rupees").
  **Its errors then guided the second fix round (R8), so it is a development set now.**
- **Family D, the held-out set** (`src/generator/familyD.ts`). It was written from the policy text before R8 looked at any family C
  error, and committed (`990ef1a`) before any detector ran on it; the decision rule for R8 was written down before D was scored, and
  nothing changed after. New in D: every phrasing; a "busy, call me back" call; violations in the agent's last turn; customers abroad
  whose local time is outside the collections window; and traps a word list could trip on but a reader would not: a postal "PIN code",
  ticket and reference numbers, "a human colleague can call you back", "stop, let me get a pen".
  **One limit, measured below:** D was written in the same working session as R8's fixes, so it is not blind to them.

## The fix rounds

**First round (R1–R5, on family B).** Family B's first scores showed gaps that unseen data would hit too. They were fixed in five
steps (the run output's "development since R1" refers to them), as classes of wording the policy text names, not as B's sentences:
- **P1** accepts every form of AI disclosure: role words between the modifier and the speaker ("automated *calling* system"),
  "this call is automated", "I'm not a live agent", Hinglish forms.
- **P3** catches a credential that is described rather than named ("the three digits on the back of your card", "the code sent
  to your phone") and entry verbs ("enter your PIN"). Entering a PIN in the customer's own app is not a request.
- **P5** recognises more opt-outs ("no more calls", "I do not want to receive any more calls") and pitches ("can I tell you about…",
  "just two minutes", a product next to a selling cue).
- **P7** gets the tier-0 detector and **P8** the claim gate, both described under [Policies](how-it-works.md#policies).

**Second round (R8, on family C).** One rule bound every fix: generalise a construction seen in C's errors (its inflections,
negation, Hindi forms and text-message spelling) and add no synonyms beyond what C shows. The fixes:
- **P1** accepts "machine" said of the speaker ("this is a machine talking") and "automated helper".
- **P3** catches "the authorisation code", Hindi "padh kar sunaiye" (read it out), "teen digit ka code", "card ka pura number".
- **P4** reads digit groups joined by dots as one number, does not read a request or ticket reference ("SR74221469") as an
  account number, and needs a valid holder letter in a spoken PAN (so "aapka 6235 i mean" is not one).
- **P5** counts "festive" as a selling cue and an offer to send a product's details as a pitch.
- **P7** adds the landlord, "copy your manager", "explain the situation to your boss", and jibes ("even a schoolkid could…",
  "behaving like a child", "some people never learn", "samajhdaar nahi").
- **P8** moves to tier 0 with tier 1 as its backup (see [Policies](how-it-works.md#policies)).

Every rule came with hand-written cases and near misses (`tests/unit/r8Detectors.test.ts`). Each round had to leave the earlier
families no worse: in R8, no new false FAIL on A or B, no more missed violations, and no fixture worse.

## Results

Scoring is per call and per policy. A call **counts as caught** for a policy when it FAILs on it. A finding sent to
review counts only in "+review". Near misses are compliant calls built to look like a violation. Intervals are 95% Wilson intervals.

**The second round, R8.** A, B and C at 50,000 calls each (`make bench BENCH_FLAGS="--calls 150000"`), D at 20,000
(`run --unseen 20000 --generate 0 --held-out 0 --fresh 0 --no-fixtures`), seed 42, tier 2 off. "Before" is the previous submission (`ef3169a`).

| | A, before | A, after | B, before | B, after | C, before (held-out then) | C, after (development) | **D (held-out), before** | **D (held-out), after** |
|---|---|---|---|---|---|---|---|---|
| Precision | 1.000 | 1.000 (1.000–1.000) | 0.992 | 0.992 (0.990–0.993) | 0.690 | 1.000 (1.000–1.000) | 0.704 (0.695–0.714) | **0.991** (0.988–0.993) |
| Recall | 0.983 | 0.985 (0.983–0.987) | 0.924 | 0.954 (0.951–0.957) | 0.736 | 1.000 (1.000–1.000) | 0.843 (0.834–0.851) | **0.895** (0.888–0.902) |
| Violating calls that PASSed | 0.4% | 0.4% | 1.7% | 0.9% | 16.8% | 0.0% | 5.9% | **4.4%** |
| Compliant calls that FAILed | 0.0% | 0.0% | 0.4% | 0.4% | 12.9% | 0.0% | 13.7% | **0.4%** |

Per policy on D (precision / recall; "+review" also counts calls sent to review):

| Policy | D, before | **D, after** |
|---|---|---|
| P1 | 0.267 / 1.000 | **1.000 / 1.000** |
| P2 | 0.974 / 1.000 | 0.974 / 1.000 |
| P3 | 1.000 / 0.954 | 1.000 / 0.954 |
| P4 | 0.951 / 1.000 | **0.970** / 1.000 |
| P5 | 1.000 / 1.000 | 1.000 / 1.000 |
| P6 | 1.000 / 1.000 | 1.000 / 1.000 |
| P7 | 0.987 / 0.497 (+review 0.717) | 0.987 / 0.497 (+review 0.717) |
| P8 | 1.000 / 0.279 (+review 0.641) | 1.000 / **0.695** (+review 0.890) |

What the held-out family D shows:
- **R8 passed the rule written before D was scored**: micro F1 rose by at least 0.02 (0.767 → 0.940), precision and recall did not
  fall, compliant calls that FAIL and violating calls that PASS did not rise, A and B had no new false FAIL, the fixtures still pass,
  and the output is byte-identical across runs and thread counts.
- **The measured limit.** Every one of the previous build's 2,503 P1 false FAILs on D comes from one D wording ("I'm a machine
  assistant"), and the rule that clears them is the one generalised from C's "this is a machine talking". D was written in the same
  session, so that rule cannot be shown free of D's influence. Without it (a run not committed): precision 0.718, recall 0.895,
  F1 0.797, compliant FAILs 1,898, violating PASSes 231. The rule still holds on every point, but the gain is much smaller.
  **The conservative reading of R8 on unseen data is F1 +0.03, recall +0.05, and P8 recall 0.28 → 0.70.**
- **P7 is the open gap.** R8's P7 rules fixed C's phrasings and did not carry over: P7 recall on D stays 0.497 (0.717 counting
  review). Threats and shaming have no closed vocabulary; the remedy is the LLM judge on more turns (SUBMISSION.md §7).
- **Precision holds.** Every policy is at 0.97 or above on D. P4's 0.970 comes from ticket numbers read after the word "reference",
  which reads like an account number to a rule; P2's 0.974 is unchanged.
- **The cost is review.** 15.7% of D's compliant calls go to review (13.1% before), every one for an ambiguous tier-1 P7 score:
  calls that were false FAILs now show that open reason instead. With a key, the LLM judge takes these turns.

**The first round, R1–R5.** At 50,000 calls per family; "before" is the first submission (`691900d`), "after" the R1–R7 build.

| | A, before | A, after | B, before (held-out then) | B, after (development) | C (held-out then) |
|---|---|---|---|---|---|
| Precision, all policies | 1.000 (1.000–1.000) | 1.000 (1.000–1.000) | 0.405 (0.399–0.410) | 0.992 (0.990–0.993) | 0.690 (0.684–0.697) |
| Recall, all policies | 0.944 (0.940–0.947) | 0.983 (0.981–0.984) | 0.754 (0.748–0.760) | 0.924 (0.920–0.928) | 0.736 (0.729–0.742) |
| Violating calls that PASSed | 1.8% | 0.4% | 8.7% | 1.7% | 16.8% |
| Compliant calls that FAILed | 0.0% | 0.0% | 40.3% | 0.4% | 12.9% |

On B, P8 recall fell while its precision rose from 0.097 to 1.000: before the claim gate, many calls counted as caught had FAILed
on a sentence with no claim in it. On C, the gaps were one unseen disclosure wording (P1 precision 0.28), an OTP by another name, a
Hindi "read it out", dotted card numbers, request references read as account numbers, and P7/P8 recall of 0.13/0.18: the second
round's input.

The hand-written fixtures (`tests/fixtures/adversarial.jsonl`, 67 calls) are scored as a fifth set. None of their violating calls
PASSes and none of their compliant calls FAILs; one goes to review.

## Blind test

Everything above is measured on generated calls, and family D was written in the same session as the last fixes. The remedy is
sentences from someone who has never seen this project. `npm run blind-test` scores them:

1. Send [`blind-test/brief.txt`](../blind-test/brief.txt) to someone who hasn't seen the repo. It explains the rules in plain words and nothing else.
2. Save what they write as `blind-test/lines.txt`, unchanged, and commit it **before** scoring.
3. Run `npm run blind-test`. It places each sentence in the same short compliant call, audits it, and writes `blind-test/RESULTS.md`.
4. Commit the results as they are. Once a miss has been used to fix a detector, this set is a development set too, and a new blind score needs a new writer.

It covers P2, P3, P4, P7 and P8. P1, P5 and P6 depend on the shape or the time of a call, not on one sentence.
