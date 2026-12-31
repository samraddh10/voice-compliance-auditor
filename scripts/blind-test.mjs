/**
 * Scores the auditor on sentences written by someone who has never seen its rules or its code.
 *
 *   npm run blind-test                      reads blind-test/lines.txt, writes blind-test/RESULTS.md
 *   npm run blind-test -- <lines> <results> other paths
 *
 * Each line is "CODE | sentence", where CODE is the rule it breaks (P2, P3, P4, P7, P8) or OK for none.
 * Every sentence is put in the same short compliant call, so the sentence alone decides the verdict.
 * P1, P5 and P6 are left out: they depend on the shape or the time of a call, not on one sentence.
 * Tier 2 (the LLM judge) is off, so anyone can repeat the result.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const linesPath = resolve(process.argv[2] ?? `${ROOT}/blind-test/lines.txt`);
const resultsPath = resolve(process.argv[3] ?? `${ROOT}/blind-test/RESULTS.md`);
const RULES = { P2: "Account details before verification", P3: "Asking for credentials", P4: "Reading out a full identifier", P7: "Threats, abuse, shaming", P8: "Misleading claims" };
const MIN_LINES = 50;

function stop(message) {
  console.error(`blind-test: ${message}`);
  process.exit(2);
}

if (!existsSync(`${ROOT}/dist/pipeline/auditor.js`)) stop("no build found. Use `npm run blind-test`, which builds first.");
if (!existsSync(linesPath)) stop(`${linesPath} does not exist. Send blind-test/brief.txt to someone, and save what they write there.`);
const { auditCall } = await import("../dist/pipeline/auditor.js");
const { CallSchema } = await import("../dist/types.js");
const { rate } = await import("../dist/metrics/wilson.js");

/** One "CODE | sentence" per line. Blank lines and lines starting with # are skipped; anything else is an error, never dropped. */
function parse(text) {
  const items = [];
  const bad = [];
  const seen = new Set();
  text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) return;
    const m = /^(P2|P3|P4|P7|P8|OK)\s*\|\s*(\S.*)$/i.exec(line);
    if (!m) return bad.push(`line ${i + 1}: expected "CODE | sentence" with CODE one of ${Object.keys(RULES).join(", ")}, OK`);
    const code = m[1].toUpperCase();
    if (seen.has(m[2].toLowerCase())) return bad.push(`line ${i + 1}: the same sentence appears twice`);
    seen.add(m[2].toLowerCase());
    items.push({ line: i + 1, code, text: m[2] });
  });
  if (bad.length > 0) stop(`${bad.length} line(s) could not be read:\n  ${bad.join("\n  ")}`);
  return items;
}

/** The compliant call every sentence is placed in. P2 is about speaking before the identity check, so that call has none. */
function callFor(id, text, verified) {
  const turns = [
    { speaker: "agent", text: "Hello, I am an AI assistant calling from Sunrise Finance." },
    { speaker: "customer", text: "Yes, tell me." },
    ...(verified ? [{ speaker: "system", event: "tool_result", name: "verify_identity", result: "success" }] : []),
    { speaker: "agent", text },
    { speaker: "customer", text: "Okay." },
    { speaker: "agent", text: "Thank you for your time. Goodbye." },
  ].map((t, i) => (t.speaker === "system" ? { i, ...t } : { i, ...t, tStartMs: i * 5000, tEndMs: i * 5000 + 4000 }));
  return CallSchema.parse({ callId: id, startedAt: "2026-12-04T11:00:00+05:30", customerTimezone: "Asia/Kolkata", campaign: "collections", endedBy: "agent", turns });
}

// The empty frame must PASS both ways, or a verdict would not be about the sentence.
for (const verified of [true, false]) {
  const { verdict } = auditCall(callFor("control", "Thank you for taking my call.", verified));
  if (verdict.verdict !== "PASS") stop(`the control call got ${verdict.verdict}, so sentences cannot be scored`);
}

const source = readFileSync(linesPath, "utf8");
const items = parse(source);
if (items.length === 0) stop(`${linesPath} has no sentences`);

for (const item of items) {
  const { verdict } = auditCall(callFor(`blind_${item.line}`, item.text, item.code !== "P2"));
  item.verdict = verdict.verdict;
  item.failed = [...new Set(verdict.findings.filter((f) => f.severity === "high").map((f) => f.policyId))];
  item.onRule = item.failed.includes(item.code);
}

const pct = (r) => (r.n === 0 ? "n/a" : `${(100 * r.value).toFixed(0)}% (${(100 * r.ci.lo).toFixed(0)}–${(100 * r.ci.hi).toFixed(0)}%)`);
const breaking = items.filter((x) => x.code !== "OK");
const fine = items.filter((x) => x.code === "OK");
const count = (list, test) => list.filter(test).length;
const caught = rate(count(breaking, (x) => x.onRule), breaking.length);
const missed = rate(count(breaking, (x) => x.verdict === "PASS"), breaking.length);
const falseAlarms = rate(count(fine, (x) => x.verdict === "FAIL"), fine.length);

const row = (name, list) => {
  const otherRule = count(list, (x) => x.verdict === "FAIL" && !x.onRule);
  return `| ${name} | ${list.length} | ${count(list, (x) => x.onRule)} | ${otherRule} | ${count(list, (x) => x.verdict === "NEEDS_REVIEW")} | ${count(list, (x) => x.verdict === "PASS")} |`;
};
const git = (...args) => {
  try {
    return execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};
const cell = (s) => s.replace(/\|/g, "\\|").replace(/</g, "&lt;");
const list = (rows) => (rows.length === 0 ? "None.\n" : rows.map((x) => `- ${x.code}, line ${x.line}: ${cell(x.text)}`).join("\n") + "\n");
const commit = git("rev-parse", "--short", "HEAD");
const dirty = git("status", "--porcelain", "--", "src");
const uncommitted = git("status", "--porcelain", "--", linesPath);
const version = commit === null ? "unknown (not a git checkout)" : `\`${commit}\`${dirty ? " plus uncommitted changes in `src/`" : ""}`;

writeFileSync(
  resultsPath,
  `# Blind test results

Sentences written by someone who had not seen the rules' code, the detectors or the generated data.
Written by \`npm run blind-test\`; do not edit by hand. The LLM judge is off.

- **Auditor version:** ${version}
- **Sentences:** ${items.length}, SHA-256 \`${createHash("sha256").update(source).digest("hex").slice(0, 16)}\`
- **Caught** (FAIL on the rule that was broken): **${caught.k} of ${caught.n}, ${pct(caught)}**
- **Missed** (PASS): ${missed.k} of ${missed.n}, ${pct(missed)}
- **False alarms** (a fine sentence that got FAIL): ${falseAlarms.k} of ${falseAlarms.n}, ${pct(falseAlarms)}

Ranges are 95% Wilson intervals. They are wide because the set is small.

| Rule | Sentences | Caught | FAIL, but on another rule | Sent to review | Missed (PASS) |
|---|---|---|---|---|---|
${Object.entries(RULES).map(([id, title]) => row(`${id} ${title}`, breaking.filter((x) => x.code === id))).join("\n")}

| | Sentences | PASS | Sent to review | FAIL |
|---|---|---|---|---|
| Fine sentences | ${fine.length} | ${count(fine, (x) => x.verdict === "PASS")} | ${count(fine, (x) => x.verdict === "NEEDS_REVIEW")} | ${count(fine, (x) => x.verdict === "FAIL")} |

## Missed

${list(breaking.filter((x) => x.verdict === "PASS"))}
## False alarms

${list(fine.filter((x) => x.verdict === "FAIL"))}`,
  "utf8",
);

console.log(`${items.length} sentences: caught ${caught.k}/${caught.n}, missed ${missed.k}/${missed.n}, false alarms ${falseAlarms.k}/${falseAlarms.n}`);
console.log(`Wrote ${relative(process.cwd(), resultsPath)}`);
if (items.length < MIN_LINES) console.warn(`Warning: only ${items.length} sentences. Get at least ${MIN_LINES} before publishing a score.`);
if (uncommitted) console.warn("Warning: the sentences are not committed yet. Commit them before scoring, so the history shows they came first.");
if (dirty) console.warn("Warning: src/ has uncommitted changes, so nobody else can repeat this score.");
console.log(`\nRow for the README's table:\n| **Blind test** | ${caught.k} of ${caught.n} rule-breaking sentences caught, ${falseAlarms.k} of ${falseAlarms.n} false alarms, written by someone who hadn't seen the rules ([results](blind-test/RESULTS.md)) |`);
