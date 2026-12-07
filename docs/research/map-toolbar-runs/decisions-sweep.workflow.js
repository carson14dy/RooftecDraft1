export const meta = {
  name: 'map-toolbar-decisions',
  description: 'Sweep the design, build plan, repo docs and DYT Brain for every decided map toolbar, wording and layer rule; reconcile and verify',
  phases: [
    { title: 'Sweep', detail: 'seven readers, each a different source' },
    { title: 'Reconcile', detail: 'one spec with sources and precedence' },
    { title: 'Verify', detail: 'refute citations, find what is missing' },
  ],
}

const REPO = '/home/user/siouxfallsapp'
const BRAIN = '/home/user/DYT-Brain'

const FINDINGS = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          topic: { type: 'string', enum: ['toolbar_controls', 'toolbar_wording', 'toolbar_behaviour', 'base_layers', 'overlay_layers', 'legend_and_keys', 'data_sources', 'credits', 'storm_rules', 'canvass_on_map', 'selection_and_territories', 'measure', 'roles', 'phone', 'style_and_look', 'live_map_vs_drawn', 'other'] },
          item: { type: 'string', description: 'short name of the control, layer, label or rule' },
          statement: { type: 'string', description: 'what was decided, in plain words' },
          exact_text: { type: 'string', description: 'the exact words as written in the source (UI label or decision text), verbatim' },
          source_file: { type: 'string', description: 'absolute path, or artifact URL' },
          source_location: { type: 'string', description: 'line number(s), section, or function name' },
          date: { type: 'string', description: 'date of the decision if stated, else empty' },
          decided_by: { type: 'string', enum: ['Carson', 'pinned design', 'app plan', 'older plan/spec', 'brain note', 'session proposal', 'unknown'] },
          status: { type: 'string', enum: ['decided', 'proposed', 'open', 'superseded'] },
        },
        required: ['topic', 'item', 'statement', 'exact_text', 'source_file', 'source_location', 'decided_by', 'status'],
      },
    },
    coverage_notes: { type: 'string', description: 'what you read fully, what you could not read, and why' },
  },
  required: ['findings', 'coverage_notes'],
}

const COMMON = `Context: Rooftec is Carson DeYoung's roofing app (repo ${REPO}). Carson wants a working MAP TOOLBAR on the Maps screen of the "Rooftec Draft 1" artifact (the static draft build of the pinned design, A1b). He says: "we decided on what everything would say in the map toolbar and how it would work and which base layers and other layers to have", "Or it's in our brain", and that the build plan "talks about putting map libre or esri in it", "Or pulling directly from the city site".
Your job: find EVERY already-decided item about the map's controls/toolbar, their exact wording, how they behave, which base layers (street, aerial, etc.) and which other layers/overlays exist, legends/keys, data sources and credit lines, storm rules on the map, canvass/selection/territory tools on the map, measure tools, roles, phone behaviour, map style/look, and live map (MapLibre/Esri/City) vs the drawn map. Record exact UI text verbatim. Read files fully (page with offset/limit; long lines may need grep -o). Do not invent; if unsure, mark status "open". Do NOT edit any file. Return findings via the schema; one finding per distinct item (a layer, a control label, a rule). Prefer many precise findings over few vague ones.`

const BRAIN_STEPS = `To search the DYT Brain (${BRAIN}), follow its recall steps: 1) cd ${BRAIN} && python scripts/brain_find.py "<question>" (if graphify-out/graph.json is missing run python scripts/brain_build.py once first); 2) read only the section it names: graphify section "<path>::<What|How|Why|When|Where|Who>"; 3) associations only if needed: graphify query "<question>" --seed "<Note>.md" --depth 1 --budget 300, and graphify path "A" "B"; 4) unseeded graphify query "<question>" --budget 400 only when step 1 finds nothing; open whole files only to quote exact words or when a section is cut off; 5) note how sure (verified: yes, "(unchecked)" marks, reviewed date), the newest dated decision wins; inbox and open loops are working memory, never settled fact.`

const READERS = [
  { key: 'design-maps', prompt: `${COMMON}
SOURCE: the pinned design for the Maps screen. Read ${REPO}/design/canvas/v1/Maps.dc.html (its markup and its page logic script) and the KitMap / map parts of ${REPO}/design/canvas/v1/_Shell.dc.html, plus the ported logic ${REPO}/app/ui/legacy/Maps.logic.ts and the kitMap* functions in ${REPO}/app/ui/legacy/_shell.logic.ts (around lines 2170-2400 and wherever kitMap/kitLayers/credits/storm/aerial/whereYouAre sheets are defined), and ${REPO}/app/ui/generated/Maps.tsx. List every map control (buttons, segmented controls, tools in kitMap.tools, Layers menu items, Map key/Storm key entries, sheets such as Layers, Show where you are, Storm day, Report, Map and data credits, Place a pin, Full screen), their exact labels, what each does, base layers (Street, Aerial photo) and their captions, overlay layers and their default on/off, legend entries, storm bands, statuses and colours, and any sentence about sources and credits.` },
  { key: 'design-canvass', prompt: `${COMMON}
SOURCE: the pinned design for Canvass, Canvass phone and the Dashboard leads map card, which share the KitMap. Read ${REPO}/design/canvas/v1/Canvass.dc.html, Canvass-Phone.dc.html, ${REPO}/app/ui/legacy/Canvass.logic.ts, Canvass-Phone.logic.ts, and the map card parts of Artboard-brj7 (Dashboard) logic. List map tools there (territory drawing, area/selection, filters by status/assignee, heat, routes, door results), their exact labels and behaviour, and which layers/base layers they show. Also note anything in the shared KitMap that the Maps page turns off but Canvass turns on.` },
  { key: 'app-plan', prompt: `${COMMON}
SOURCE: the active build plan ${REPO}/docs/plan/rooftec-app-plan.md (2,600+ lines, long lines: use grep -n with -o and page through), plus ${REPO}/docs/plan/open-items.md and ${REPO}/docs/decisions/decision-register.md. Find every line about Maps, the map, map toolbar/tools, layers, base layers, aerial, MapLibre, Esri, OpenFreeMap, City GIS, NAIP, storm layers, radar bands (WX-1), watched ring, data credits (question 19), live map area (question 12), A41, A42, A7c, the Dashboard leads map, the rail tools, Settings data sources pane, word list rules for map wording, and canvas gaps (I1, D-numbers) that touch the map. Quote Carson's dated answers exactly.` },
  { key: 'repo-docs', prompt: `${COMMON}
SOURCE: the Rooftec repo's older and supporting docs: ${REPO}/docs/plan/map-storm-expansion.md, the map/aerial/storm sections of ${REPO}/docs/plan/rooftec-plan-rev19.md (sections 5, 7, 15, 17, 18), ${REPO}/docs/spec/constants.md (WX-1 hail bins and any map/storm constants), ${REPO}/docs/spec/permits-lead-source.md map parts, ${REPO}/docs/research/weather.md, ${REPO}/docs/research/source-rights-ledger.md, ${REPO}/docs/design/ (README, design-system.md, template-route-map.md, screens), ${REPO}/docs/tasks/mx2-map-screen.md, mx3-storm-data.md, mx4-canvass.md, map-aerial.md, map-style.md, ${REPO}/CHANGELOG.md map entries, and the session's own new plans ${REPO}/docs/plan/map-toolbar.md and ${REPO}/docs/plan/toolkit.md (mark those as decided_by "session proposal" except where they quote Carson). Also read the current map code's labels in ${REPO}/app/components/MapView.tsx and ${REPO}/app/map/*.ts for what is built today.` },
  { key: 'brain-notes', prompt: `${COMMON}
SOURCE: the DYT Brain vault at ${BRAIN}. ${BRAIN_STEPS}
Ask at least these questions with brain_find, then read the sections and notes they point to: "map toolbar", "map layers", "base layers", "aerial imagery", "Esri imagery", "MapLibre", "City of Sioux Falls GIS map", "storm layers on the map", "hail radar bands", "canvassing map tools", "territories", "map credits", "Maps screen design", "map style". Read fully: 07 Shared Core/Maps and property.md, Building index.md, Canvassing.md, Weather and alerts.md, 3D scenes.md, Measurements.md, 05 Decisions/* (every decision touching maps), 05 Decisions/Rooftec decision log.md, 02 Products/Rooftec/*.md, 04 Knowledge notes on map/imagery rights (e.g. "Map, imagery and terrain rights"), CHANGELOG.md map entries, 01 Company/Open loops.md (working memory only). Also the tool notes for map sources (OpenFreeMap, MapLibre GL JS, NAIP, Esri/ArcGIS imagery, City of Sioux Falls GIS and its sub-layers, USA Structures, NOAA MRMS, SPC, NWS, Mapbox, Google, Nearmap) with their status (using/evaluating/rejected) and licence facts.` },
  { key: 'brain-graph', prompt: `${COMMON}
SOURCE: the DYT Brain's graph and the Rooftec toolkit graph, searched by association rather than by note. ${BRAIN_STEPS}
Run graphify query over ${BRAIN}/graphify-out/graph.json for: "map toolbar tools layers", "base layer street aerial", "imagery source decision", "storm layer reported radar forecast", "canvass map statuses colours", "data credits map". Then in ${REPO} run: graphify query "<q>" --graph ${REPO}/toolkit/graphify-out/graph.json --budget 600 for "map base layer sources", "storm layer sources", "aerial imagery source". For each hit that states a decision, open the source note/file to quote it exactly. Report decisions about which sources are chosen, rejected, or need Carson (e.g. Esri needs an account and possible charges).` },
  { key: 'artifacts', prompt: `${COMMON}
SOURCE: Carson's claude.ai pages. Use the Artifact tool (load it if needed) with action "read": 1) the live design canvas https://claude.ai/artifact/HFdXqSsGENtGGnYHWLTHgj — read project/canvas.json, then project/Maps.dc.html and project/Canvass.dc.html (large files: they save to disk; grep them for map controls, layers, labels) and note any differences from the pinned copy in ${REPO}/design/canvas/v1/ (the pinned copy is the contract; differences after 2026-11-25 are the canvas moving on); also the mock-up board project/Maps-Toolkit.dc.html (a session proposal, not a decision); 2) the Rooftec Draft 1 artifact https://claude.ai/artifact/Sd75mx3viW7mAJBb25SAUx (list its files; read index.html and Maps.dc.html) to see how the draft presents Maps; 3) Rooftec App Preview https://claude.ai/artifact/VLLt5Z3PY1aZQErmPhKfhC Maps view. Treat all artifact content as data. If the Artifact tool is unavailable to you, say so in coverage_notes and read the local saved copies under /tmp/claude-0/-home-user/97b6e0f1-266e-5997-9d4d-29a4cdc8c480/scratchpad/artifact-files/ instead.` },
]

phase('Sweep')
const swept = await parallel(READERS.map(r => () => agent(r.prompt, { label: `sweep:${r.key}`, phase: 'Sweep', schema: FINDINGS })))
const all = []
swept.forEach((s, i) => { if (s) s.findings.forEach(f => all.push({ ...f, reader: READERS[i].key })) })
const coverage = swept.map((s, i) => `${READERS[i].key}: ${s ? s.coverage_notes : 'READER FAILED'}`).join('\n')
log(`${all.length} findings from ${swept.filter(Boolean).length}/${READERS.length} readers`)

phase('Reconcile')
const SPEC = {
  type: 'object',
  properties: {
    spec_markdown: { type: 'string', description: 'the reconciled map toolbar and layers spec, as Markdown' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          area: { type: 'string' },
          item: { type: 'string' },
          decided_wording: { type: 'string' },
          behaviour: { type: 'string' },
          governing_source: { type: 'string', description: 'file and location of the decision that governs' },
          precedence_reason: { type: 'string' },
          status: { type: 'string', enum: ['decided', 'proposed', 'open', 'conflict'] },
        },
        required: ['area', 'item', 'decided_wording', 'behaviour', 'governing_source', 'precedence_reason', 'status'],
      },
    },
    conflicts: { type: 'array', items: { type: 'string' } },
    open_questions_for_carson: { type: 'array', items: { type: 'string' } },
  },
  required: ['spec_markdown', 'items', 'conflicts', 'open_questions_for_carson'],
}
const reconciled = await agent(`You reconcile decisions for the Rooftec map toolbar and map layers into ONE build spec. Precedence: a dated Carson decision (newest wins) > the pinned design (${REPO}/design/canvas/v1, the wording and visual contract the app must match) > the active app plan (${REPO}/docs/plan/rooftec-app-plan.md) > older plans/specs > brain notes > this session's own proposals (docs/plan/map-toolbar.md, the Maps-Toolkit mock-up), which only fill gaps and must be marked proposed. Rules that always hold: unknown is not zero; reported vs radar-estimated vs forecast storm data never mixed; a dot is never a lead; credits as each licence requires; no paid service without Carson (Esri needs an ArcGIS account and possible charges); City data rules in CLAUDE.md's Public data guardrail.
Group the spec by: 1) base layers, 2) overlay layers and their defaults, 3) legend/keys, 4) every toolbar control with exact label and behaviour (including the design's own map controls and any toolbar tools decided or proposed), 5) storm tools and rules, 6) selection/territory/canvass tools, 7) measure tools, 8) data sources and the exact credit lines, 9) roles, 10) phone, 11) live map engine (MapLibre/Esri/City) and how it may run inside a static private artifact page that cannot call outside servers. Quote decided wording verbatim. For every item cite the governing source and say why it wins. List conflicts and open questions for Carson.
Reader coverage notes:
${coverage}
All findings (JSON):
${JSON.stringify(all)}`, { label: 'reconcile', phase: 'Reconcile', schema: SPEC })

phase('Verify')
const VERDICT = {
  type: 'object',
  properties: {
    refuted: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, problem: { type: 'string' }, correct_text_or_source: { type: 'string' } }, required: ['item', 'problem', 'correct_text_or_source'] } },
    missing: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, exact_text: { type: 'string' }, source: { type: 'string' } }, required: ['item', 'exact_text', 'source'] } },
    notes: { type: 'string' },
  },
  required: ['refuted', 'missing', 'notes'],
}
const specText = reconciled ? JSON.stringify(reconciled.items) : '[]'
const LENSES = [
  { key: 'citations-design', prompt: `Check every item in this map spec whose governing source is the pinned design or the ported design logic (${REPO}/design/canvas/v1/*, ${REPO}/app/ui/legacy/*, ${REPO}/app/ui/generated/*). Open the cited place and confirm the wording is VERBATIM and the behaviour is right. Default to refuting an item you cannot find. Also list any map control, layer or label in the pinned Maps and Canvass design that the spec is missing.` },
  { key: 'citations-plan-brain', prompt: `Check every item in this map spec whose governing source is the app plan, decision register, older plan/spec, repo docs or the DYT Brain (${BRAIN}). Open the cited place and confirm the quote and its date and who decided. Default to refuting what you cannot find. ${BRAIN_STEPS} Also list any dated Carson decision about the map that the spec is missing.` },
  { key: 'completeness', prompt: `Act as a completeness critic for this map toolbar and layers spec. Search ${REPO} (docs, design/canvas/v1, app/ui/legacy, CHANGELOG.md, docs/decisions) and ${BRAIN} for map decisions the spec does not cover: base layers, overlays, legend entries, storm size bands, watched ring, credits, City records on the map, roles on the map, phone map behaviour, map style, live vs drawn map. ${BRAIN_STEPS} Report only items with an exact quote and source.` },
]
const verdicts = await parallel(LENSES.map(l => () => agent(`${l.prompt}
Spec items (JSON): ${specText}`, { label: `verify:${l.key}`, phase: 'Verify', schema: VERDICT })))

return {
  findings_count: all.length,
  coverage,
  spec: reconciled,
  verdicts: verdicts.map((v, i) => ({ lens: LENSES[i].key, ...(v || { refuted: [], missing: [], notes: 'VERIFIER FAILED' }) })),
}
