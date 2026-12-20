# Brief 07: the interface
Create files under `ui/`, `src/server/` and `src/report/`; add a `ui` npm script and `afterimage ui --run <dir>`. Plain TypeScript server on `node:http` bound to 127.0.0.1, read-only. The UI is HTML, CSS and ES modules served as they are: no framework, no build, no CDN. Bundle fonts locally (npm `@fontsource-variable/*` packages are already installed by the maintainer).

## Data
Everything shown comes from a run directory (`ledger.jsonl`, `state.json`, `evidence/`). Read `src/crew/` for the shapes. No sample data, no placeholders. A missing value reads "not run" or "not recorded". Escape every string from a run. If `verifyLedger` fails, say so across the top.

## Visual direction: a measuring instrument for histories
- Flat ink surfaces: `#0f1211` ground, `#161a18` raised, `#2a302d` rules. Text `#e6e1d6`, secondary `#98a099`. One signal colour, chartreuse `#c6d94a`, only for selection and the current position. Amber `#d9a441` suspicious, red `#e0604c` violation, green `#6fb58a` verified. Colour never carries meaning alone: pair it with a word or a shape.
- Type: Newsreader for finding titles and the report, Instrument Sans for the interface, JetBrains Mono for identifiers, times and code. Body 14px, dense, tabular numerals.
- Structure comes from rules and alignment, not cards. Corners at most 2px. No gradients, shadows, glow, emoji, decorative icons, stat tiles or charts.

## The causal history (the centrepiece, `ui/history.js`, SVG)
Two parallel horizontal rails. The upper rail holds events in the order they were **created**; the lower rail holds deliveries in the order they were **processed**. A thread joins each event to its delivery or deliveries. In an undisturbed history all threads are vertical; a late event is a visible slant, a duplicate is a fork. This is the product's signature: disorder is legible as geometry.
- Below, one state track per entity: labelled segments that change at the delivery responsible. The impossible transition is a red break with both states named.
- Causes are arcs above the upper rail: solid for observed, dashed for inferred, with a legend.
- Selecting an event dims everything unrelated, and opens the inspector: payload, source, created and processed positions, attempt, previous and resulting state, the invariant broken and why, and the source lines.
- Arrow keys move along deliveries, Up and Down change rail, Escape clears. Filters by entity and event type. A "Table" toggle shows the same data as an accessible table, and narrow screens default to it. `aria-live` announces the selection.
- A "Valid order" toggle redraws the threads to the nearest valid history, animated over 400ms, so the difference is seen; reduced motion switches without animating.

## Screens
Left navigation: Overview, Investigations, Histories, Experiments, Repairs, Overnight, Report, Settings.
- **Overview**: the most serious open finding as a sentence with its history drawn small, then a list of what needs a person.
- **Investigation**: title, verdict, confidence and origin of the rule, the history, then numbered evidence sections: rule, reproduction, root cause (facts and hypotheses labelled apart), repair diff, tests, SonarQube, held-out replay, audit trail.
- **Repairs**: a two-column diff with line numbers, and the state as words: proposed, applied, tests passed, gate passed, verified. An unavailable gate says "SonarQube did not run", never a pass.
- **Overnight**: a chronological log, grouped by hour. An interruption is a full-width break: INTERRUPTED at, CHECKPOINT RESTORED (stage), EXECUTION RESUMED at, and which completed stages were not run again.
- **Report**: `src/report/` also writes `report.md`. Open with what needs a person. Then verified, attempted but not verified, unresolved, what went wrong, and which checks never ran. Readable in under a minute, with a dry sense of humour in at most one line, and no claim without a ledger hash.
- **Settings**: read-only configuration and whether Tirion and SonarQube are reachable, without secrets.

Tests: API reads, path traversal refused, hostile strings escaped, empty run directory, report wording when the gate did not run, and the pure layout function of the history.
