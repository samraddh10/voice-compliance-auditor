# Live dashboard

[← Back to the README](../README.md)

`make dashboard`, then open http://127.0.0.1:8080 (locally: `npm run build && node dist/cli.js serve`). Both listen on this
machine only, because the page shows transcripts with customer names and numbers: Docker publishes the port on 127.0.0.1,
and `serve` binds 127.0.0.1 unless `--host` says otherwise.
The server audits the sample at full speed (add `--pace 20`, ms per call per worker, to watch it call by call) and streams each verdict over
server-sent events to a React app (React, Vite and Tailwind CSS, in `src/dashboard/web/`). The app shows:
- **Live status and KPIs:** calls audited, pass / fail / review shares, and mid-call interventions.
- **Policy breakdown:** per policy, a stacked FAIL/review bar with exact counts, an interventions count, and whether a rule or the semantic tier checks it.
- **Throughput and verdict mix:** calls audited per second with a hover crosshair, and the PASS / FAIL / REVIEW split.
- **Live calls:** the newest calls, filterable by verdict and searchable by call id.
- **Call drawer:** opens on a click. It shows the call's metadata, its findings (click one to jump to its turn), why it needs review, its interventions, and a chat-style transcript with each finding's evidence marked.
- **When the run ends:** accuracy per labelled set (families A–D, and the fixtures; it opens on the held-out family D), with 95% intervals drawn as bars, and the I1 conservation equation.

<p align="center"><img alt="A failing call opened from the list: its P7 finding, the mid-call intervention, and the transcript with the word that broke the rule marked" src="screenshots/call-drawer.png" width="900"></p>

<p align="center"><sub>A call opened from the list: the P7 finding, its mid-call intervention, and the transcript with the evidence marked.</sub></p>

<p align="center"><img alt="Accuracy against ground truth for the sample's 2,000 family D calls: precision and recall per policy with 95% intervals" src="screenshots/accuracy.png" width="900"></p>

<p align="center"><sub>Accuracy when the run ends, here for the sample's 2,000 held-out family D calls (the 20,000-call figures are in <a href="evaluation.md#results">Results</a>).</sub></p>

It opens in a light theme; the sun/moon button in the header switches to dark, and the choice is remembered in the browser. It works with the keyboard (Escape closes the drawer) and fits a phone screen.
Status colours always come with an icon and a label. The UI is bundled at build time into `dist/web`, so it adds no
runtime dependency and loads nothing from the network. Transcript text is only ever rendered as text.
For UI work, `npm run dev:web` runs Vite's dev server, which forwards `/events` and `/api` to a `serve` on port 8080.
