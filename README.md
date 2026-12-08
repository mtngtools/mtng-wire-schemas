# mtng-wire-schemas

The **shared wire contract** between the mtngTOOLS TypeScript apps (`mtng-mono`) and the
.NET apps (`mtng-dotnet-mono`). One authored source, a mechanical mirror, shipped across
repos on its own version cadence. See **ADR-0005** in `mtng-dotnet-mono` for the decision.

## The rules (read before editing)

- **TypeScript (Zod v4) is the source of truth.** Schemas are authored in [`src/`](src/) as Zod.
  JSON Schema in [`schemas/`](schemas/) is **generated**, never hand-edited. C# on the .NET side
  is a mechanical, drift-proof mirror regenerated from the emitted JSON Schema — **pure .NET, no
  Node** on .NET build agents.
- **This contract carries its own `0.x` semver**, independent of either consumer. Breaking
  changes are OK pre-1.0. **Consumers adopt on their own cadence** by bumping the submodule
  pointer — never automatically.
- **Consumers pin this repo as a git submodule.** Both `mtng-mono` (TS) and `mtng-dotnet-mono`
  (.NET) vendor a fixed commit; upgrading the contract is a deliberate pointer bump, reviewed
  like any other change.
- **Every message is authored here; only *export* is opt-in.** A message is authored in Zod
  under [`src/messages/`](src/messages/) and mirrored into C# whether or not anything exports
  it — `npm run generate` walks the message modules, not the barrel. What
  [`src/index.ts`](src/index.ts) decides is which types reach **TypeScript consumers**: default
  single-language, and the dual surface stays small and intentional.
  - **These were one rule and are now two** (mtng-dotnet-mono ADR-0026, which amends ADR-0005's
    scope clause). Fusing them meant a message the barrel did not name had no schema and so had
    to be hand-authored in C#, outside the drift gate — which is how four such types
    accumulated. Authorship is universal; export is curated.

This repo is **self-contained** — it depends on no consumer and is deliberately not chained to
either mono's build. (Same discipline as the `stable` / `experimental` areas in
`mtng-dotnet-mono`: own version, own rules, stated up front.)

## Layout

```
mtng-wire-schemas/
  src/                       # Zod v4 source of truth (authored)
    index.ts                 #   the EXPORT allow-list: which messages TS consumers receive
    shared/                  #   VOCABULARIES more than one domain assembles from — see below
      timing.ts              #     what a phase is: phaseCue, timerCue, timerHint, load, phaseKey,
                             #     phaseBody
      meeting-data.ts        #     the entities: presentation (with its Calculated tier, an
                             #     agendaTiming), speaker
      presentation-context.ts#     the groups the messages carry: presentation, session, files
    documents/               #   DOCUMENTS that belong to no bus domain — walked like messages
      phases.ts              #     PhaseLibrary, PresetReductionInput, AgendaTiming,
                             #     PhaseLevelNames
    messages/                #   THE CODEGEN INPUT: every PascalCase Zod export
                             #   under here is a message and gets a schema; a
                             #   piece is camelCase and gets none
      backdrop/              #   the floor app's set: commands, events + shared pieces
      presentation/          #   the Present manager's set: the pointer + its navigation echo,
                             #   the snapshot rpc, and 6 commands (enter/exit, four goto-*)
      room-computers/        #   the room-computers Manager's set: the state document by
                             #   virtual name and group, and the snapshot rpc
      switcher/              #   the switcher Manager's set: three documents (the basic
                             #   state, the details, the tally), four commands and a
                             #   snapshot rpc per document
      timer/                 #   the Timer manager's set: events, rpc, commands + shared pieces
      window/                #   the window domain, whole: the slot-content trio, the
                             #   sugar verbs and named-state pair, the reports, the
                             #   config-carrying commands (set-window, patch-window,
                             #   set-bounds), close, and the snapshot rpc + state
                             #   document; config.ts holds the dialect they share
  schemas/                   # emitted JSON Schema (GENERATED — do not hand-edit)
    <message>.schema.json    #   one file per authored message or document
  fixtures/                  # conformance corpora: cases both consumers run
    meeting-data/            #   { name, wire, expected } — the wire -> reliable PresentationFull fill
    preset-reduction/        #   { name, input, levels, options?, expected } — preset reduction
  scripts/generate.mjs       # the emitter: src/messages/ + src/documents/ (Zod) -> schemas/
  tests/                     # the suite: the presentation, room-computers, switcher and timer sets'
                             #   and the phase documents' .check()s, the fixtures, the emitted
                             #   schemas as the mirror reads them — `npm test`
  package.json               # Zod SoT + `generate` / `typecheck` / `test` / `check` scripts
```

### `src/shared/` — cross-domain vocabularies

Every shape once belonged to exactly one domain and lived in that domain's `common.ts`. That is
no longer true: `presentation.state-changed` carries the timer's cue and hint vocabulary inside
the `presentation` group, `timer.state-changed` / `timer.cue-fired` carry the presentation
domain's context back out, and the `PhaseLibrary` document is authored in the same vocabulary a
producer puts on the wire (mtngtools/mtng-dotnet-mono#372, #378; ADR-0033).

`src/shared/` is where a **vocabulary** more than one domain assembles from lives — a module at a
time, not a shape at a time.

- **The unit is the module, not the individual export.** `timing.ts` is the presentation-timing
  vocabulary — what a phase is, a part of a session's agenda whether or not a timer runs; `meeting-data.ts` is the entity vocabulary — the presentation and the speaker, as
  upstream's `PresentationFull` and `SpeakerBase` in this wire's dialect, the `mt`/`rm`/`ss`/`pr`/`sp`
  family's home as the other entities arrive; `presentation-context.ts` assembles the groups the
  messages carry from them. A module earns its place here when the domains genuinely share it,
  and everything belonging to that vocabulary then lives in it — including exports that, on any
  given day, only one domain happens to import. `timerCue` is the standing case: `phaseCue` is
  the authored cue and `timerCue` is what the timer reduces it *into*, so they are two halves of
  one concept. Only the timer domain imports the reduced half today, and splitting the pair
  across two modules to track that would file one concept in two places and invite the halves to
  drift. **Import count is evidence about a module, never a rule about an export.**
- **Not a domain.** It sits *outside* `messages/` rather than beside `backdrop/`,
  `presentation/`, `room-computers/`, `switcher/`, `timer/` and `window/`, because nothing in
  it is a message and nothing in it has a `domain` — which is a closed per-domain enum in every
  envelope. A folder among the domains would say the opposite.
- **Mutual imports were not the alternative.** Both `common.ts` files build Zod schemas at module
  top level, so importing each other is a circular *runtime* dependency in which one side
  evaluates to `undefined` depending on entry order. Duplicating the shapes was also rejected: it
  drifts, and the generator would emit two C# classes for one concept.
- **Nothing here is allow-listed.** These are pieces, and each mirrors into C# scoped to the
  message that embeds it. `WindowSlotContent` is the one non-message export, and only because it
  is a closed union the TS side has to narrow on.

### Documents — schemas that ride no exchange

A **document** is a PascalCase Zod export that is not a message: it carries no envelope — no
`type`, `domain`, `kind`, `ts` — because nothing routes it. The emitter walks it like a message
(one schema file, one `.g.cs`, the same drift gate), and a consumer reads it from somewhere other
than the bus: a configuration section, a file, a host's own store.

- **One that belongs to no bus domain lives under [`src/documents/`](src/documents/)**, which the
  emitter reads beside `src/messages/`. [`phases.ts`](src/documents/phases.ts) holds the phase
  documents (mtng-dotnet-mono#1405): `PhaseLibrary` — upstream's phase library, the one shape of a
  library wherever one is kept, the value under mtng-dotnet-mono's `MeetingData:Phases:Library`
  among them — `PresetReductionInput`, what preset reduction takes from a presentation and how a
  host stores a presentation's input, `AgendaTiming`, reduction's output and how a host stores a
  reduction (mtng-dotnet-mono#1431), and `PhaseLevelNames`, the common names of a library's level.
  A phase is a part of a session's agenda, not the timer's, so none of them lives under `timer/`.
- **One that belongs to a bus domain stays with it** under `src/messages/<domain>/`, as the
  switcher's documents do. `WindowDesiredStateChangedPresets` — the presets member of the window
  state document — was the precedent, hosted on a message; a document stands alone.
- **An open vocabulary is a top-level `z.enum`.** `PhaseLevelNames` names the common values, and
  a level's name stays an open string wherever one is taken; mtng-dotnet-mono's wire-gen emits a
  top-level enum document as a static class of `const string`s rather than a C# enum.

Authored like a message in every other way — `.describe()`, `strictObject`, tagged records, the
per-phase record rule below — and exported from the barrel on the same terms: a document reaches
TypeScript consumers only when one needs it.

### Fixture sets — `fixtures/`

A **fixture set** is a directory of cases under `fixtures/<set>/`, one JSON file per case, that
two hand-written implementations are held to — the shared contract mtng-dotnet-mono ADR-0012
calls a conformance corpus. This repo validates each case's `wire` half against the schema in
`npm run check`; each consumer runs the whole set at the pinned commit, and the side that drifts
fails. [`fixtures/meeting-data/`](fixtures/meeting-data/) is the first set shipped: the wire →
reliable `PresentationFull` fill (`Core.MeetingData` in .NET, `mtng-mono`'s helper in TS), and it
fixes the conventions a later set follows. [`fixtures/preset-reduction/`](fixtures/preset-reduction/)
is preset reduction's (below).

Every case is `{ "name", "wire", "expected" }`, `name` equal to the file's stem:

- **`wire`** is the input exactly as the schema admits it — for `meeting-data`, the `presentation`
  group — or `null` for the case where the group is absent.
- **`expected`** is what the consumer's mapping produces. For `meeting-data` that is the reliable
  view, **flat, in the wire's spellings**: upstream's required members always set, every
  datetime as **unix milliseconds** (upstream's encoding, and the one in which the `0` fill is
  an honest epoch), `prModerators` and `prModeratorIds` folded into upstream's one `prModerators`
  (an id that matches a `prSpeakers` entry resolves to it, any other passes as an id),
  `spOrder`/`spOrderKey` folded into one `spOrder`, and the bags and tags passed through — plus
  **`filled`**: the sorted list of members the wire left absent, as dotted wire paths
  (`prStart`, `prSpeakers`, `prPhasesCalculated.phases.talk.end`,
  `prPhasesCalculated.phases.intro.minutes` on a phase with no time,
  `prPhasesCalculated.resolverNotes`), each filled with its type's honest empty (`0`, `[]`); an
  absent `fit` stays absent, having none. `null` when `wire` is `null`; `{ "rejected": true }` for the one
  case that asserts the wire refuses the input, so the mapping never sees it.
- The consumer's `Filled` set spells its names exactly as `filled` does — byte for byte.

`fixtures/preset-reduction/` holds preset reduction's cases (upstream §Preset reduction;
mtng-dotnet-mono ADR-0045, #1409), each `{ "name", "input", "levels", "options"?, "expected" }`:

- **`input`** is a `PresetReductionInput`, which may leave out `prId` and `prPhasesCalculated`
  (with no timing, reduction starts from no phases); **`levels`** the libraries, highest first, each
  `{ "name"?, "library" }` with `library` a `PhaseLibrary` and `name` an open string
  (`PhaseLevelNames` spells the common ones); **`options`** upstream's options that differ from
  their defaults, in upstream's spellings (`"phaseAddHandling": "SourceOrLoad"`).
- **`expected`** is `{ "timing", "warnings" }` — the output `AgendaTiming` and the warnings, each
  `{ "kind", "phase"?, "key" }` — or `{ "rejected": true }` where the schema refuses the input half.
- This repo validates every input half against the schemas, asserts each rejected case is refused,
  and holds every expected half to the guarantees any output keeps: an `AgendaTiming` with no ref
  left, every input phase output with `minutes`, `source`, `start` and `end` as they came, every
  added phase a bare `no-time` one, and `fit` and `resolverNotes` untouched. Which value each field
  takes is for the two reducers to agree on — the files are the contract.

### Authoring rules

- **A message is a PascalCase Zod export under `src/messages/`; a piece is camelCase.** That is
  what the emitter walks, so the convention is load-bearing rather than cosmetic — a message
  named `windowSetWindow` would silently never mirror. The export name becomes the schema file
  name (kebab-cased) *and* the C# class name, so renaming a message renames both. A document is
  a PascalCase export too, and mirrors the same way.
- **Document fields with `.describe()`, not JSDoc.** Only `.describe()` reaches the emitted JSON
  Schema, and from there the generated C# XML doc comments.
- **A `.describe()` on a wrapper replaces the one on the schema it wraps.**
  `group.optional().describe(…)` emits only the outer text, so a shape documented where it is
  defined and described again where it is embedded ships the second and silently loses the
  first — invariants included. Document a shape once, on the shape.
- **Envelope fields (`type` / `domain` / `kind`) use single-value `z.enum([...])`, never
  `z.literal(...)`.** `const` erases the literal on the way to C#; a one-member enum compiles it
  into the mirror. This is what keeps a routing key from drifting off its schema.
- **Two shapes do not survive the mirror to C#** — verified against NJsonSchema, not assumed:
  `z.discriminatedUnion` (emits `oneOf`, which collapses to its first branch, silently dropping
  the others) and `.nullable()` (emits `anyOf [T, null]`, which becomes a junk empty class). Use
  a tagged record with `.optional()` fields instead, and enforce the invariant with `.check()`.
- **Name a nested shape with `.meta({ title })` when it is reached more than once** — verified
  against NJsonSchema, not assumed. The mirror names an inline object after the *property* that
  holds it, and a shape with no property name at all — the value type of a `z.record(…)` — is
  named `Anonymous`. Two records in one message therefore both wanted `<Message>Anonymous`, and
  the second silently took the first's class: the window state document's `slots` came out
  typed as a static-content preset. A `title` is what NJsonSchema falls back to when there is no
  property-name hint, so it fixes that, and it emits **inline** rather than hoisting into
  `$defs` — which matters, because the .NET side requires exactly one top-level definition per
  file. A title does **not** override a property-name hint, so the same shape under a named
  property still emits its own class; that is duplication, not a defect.
- **A per-phase container is `z.partialRecord(phaseKey, value.meta({ title }))`, never
  `z.strictObject({ intro, talk, qa })`** — verified against NJsonSchema, not assumed. The JSON
  and the inferred TypeScript type are identical (`{ intro?, talk?, qa? }`, unknown keys rejected,
  and the emitted schema closes the keys with `propertyNames`), but the mirror names an inline
  object after its property: the literal form emits `…Intro`, `…Talk` and `…Qa` as three classes
  of one shape with three copies of every enum beneath them, plus orphan `…Anchor2`/`…Anchor3`
  enums where it dedupes the arrays' item class but not the item's enums — and where two per-phase
  containers of different shapes sit in one document (`PhaseLibrary`'s all-phases presets and its
  default keys), their `Intro`s merge silently. The record form emits one `IDictionary<string, T>` with one
  titled value class. `phaseKey` in `src/shared/timing.ts` is the key and carries the evidence.
- **A shape a `z.record()` reaches carries a `.meta({ title })`** — the corollary of the rule
  above: a record's value type has no property name, so without a title it is `Anonymous`, and
  two of those merge. `phaseCue` and `timerHint` are titled for this reason; under a named
  property the property still wins, so the titles change nothing on the messages.
- **`.default(…)` crosses the mirror, and it puts the field in `required`** — both verified
  against the generators, not assumed. NJsonSchema turns a schema `default` into a **C# property
  initializer** (`public string Target { get; set; } = "presentation-phase";`), so a defaulted value has
  exactly **one home — here** — instead of one copy per language, and a field absent from the JSON
  lands on that same value on the .NET side. The cost is that Zod's draft-7 emitter describes the
  **output** type, where a defaulted field is always present: it emits `default` *and* lists the
  field in `required`. That is the io-mode behavior, not a claim that senders must spell the value
  out — `.parse()` fills it in on the TS side. Prefer `.default()` over documenting a default in
  prose and re-typing it in C#.

## Generate the JSON Schema

```sh
npm install
npm run generate        # src/ (Zod) -> schemas/ (JSON Schema)
npm test                # every .check(), and the emitted schemas as the mirror reads them
npm run check           # typecheck + generate + test + assert schemas/ is not stale
```

Generated output in `schemas/` is **committed**, and each consumer guards it with
`git diff --exit-code` so a schema change that wasn't regenerated fails CI on the stale side.
`npm run check` is that guard on this side.

The suite under [`tests/`](tests/) runs on node's built-in runner with no test dependency — node
strips the TypeScript types on import, so the authored `src/*.ts` is what the tests exercise, as
it is what the emitter runs. Three kinds of test live there: the invariants the `.check()`s
enforce — the presentation, room-computers, switcher and timer sets'; the window domain's are not yet covered — (the
mirror carries structure only, so this is the one place an invariant is proven); the emitted
`schemas/` read the way NJsonSchema will read them — no `oneOf`, no nullable, every object closed
but the named bags, and never two differently-shaped objects under one mirror name in one
message; and the fixture sets under `fixtures/`, each case's `wire` validated against its schema
and each `expected` held to the set's rule.

The emitter is Zod v4's **native `z.toJSONSchema()`** (draft-07), not a third-party generator:
it is the only one that carries Zod's constraints through to the emitted schema, and from there
into C# — `.int()` becomes a bounded `long`, `z.iso.datetime()` a `DateTimeOffset`. It runs
under plain `node`, which strips the TypeScript types on import, so the authored `src/*.ts` is
what executes and there is no compiled copy to fall out of date.

## Versioning & releases

- Version lives in `package.json` and is mirrored by a **git tag** `vMAJOR.MINOR.PATCH`
  (`v0.1.0` first). **Tags are canonical** — that is what consumers pin.
- Pre-1.0: minor bumps may break; document breaks in the release notes.
  - **0.14.0 breaks the window configuration dialect.** Every geometry value became one object
    with optional fields and a `.check()`, so the bare-label spellings are gone: `"top"` is now
    `{ "anchor": "top" }`, `"half"` is `{ "quantity": "half" }`, `"firstHalf"` is
    `{ "ordinal": "firstHalf" }`, and `"bottomHalf"` is `{ "composite": "bottomHalf" }`. Every
    object arm — `{ index, denominator }`, `{ pixels }`, `aspectRatio` — is unchanged, and
    `OsExplicit` keeps `{ "pixels": n }`, told apart as before by `position.display` being
    absent. Nothing is deployed and no seed exists in the field, so the cost is signalling
    rather than compatibility.
  - **0.17.0 breaks the presentation dialect.** One `presentation` group — upstream's
    `PresentationFull` field for field, with the Calculated tier (`prPhasesCalculated`,
    `prPhasesPreset`, refs intact) and the named bags `prMetadata` / `spMetadata` — replaces the
    `timer` and `block` groups on `presentation.enter` and `presentation.state-changed`, and both
    are gone from `timer.state-changed` and `timer.cue-fired` too, which instead gain `prId` and
    `phase`. Two renames under the `pr` prefix standard: `presentationId` → `prId` on the core of
    `enter` and `state-changed`, and `presentationSubDirectory` → `prSubDirectory` on the file
    path. `session` and `files` are unchanged, and every group may now be sent in either room
    dialect. Also new, not breaking: the `TimerPresets` document and `fixtures/meeting-data/`.
    Nothing is deployed, so the cost is signalling rather than compatibility (mtng-dotnet-mono
    ADR-0033; #733, #734, #735).
  - **0.21.0 breaks the `TimerPresets` document: it is `PhaseLibrary` now**, in
    `src/documents/phases.ts` (`phase-library.schema.json`), in upstream's phase-library shape.
    Old to new:
    - `phasePresets.<name>.<phase>` → `phasePresets.all.<name>.<phase>` — an all-phases preset.
      New beside it: `phasePresets.intro` / `.talk` / `.qa`, phase presets keyed per phase; a
      preset body's `source: "no-time"`; an all-phases entry's `phasePresetRef`.
    - `cueSets.<phase>.sets.<key>` → `cueSets.<key>`, and `hintSets.<phase>.sets.<key>` →
      `hintSets.<key>`: one flat namespace each, every set serving every phase.
    - `cueSets.<phase>.default` → `defaultKeys.cueSets.<phase>`, and `hintSets.<phase>.default`
      → `defaultKeys.hintSets.<phase>`. New beside them: `defaultKeys.phasePresets`, keyed
      `all` / `intro` / `talk` / `qa`.
    - **Flattening can make two keys one.** `"standard"` under talk's hint sets and `"standard"`
      under qa's become one `hintSets.standard`: rename one before you move a document.

    The `presentation` group's `prPhasesCalculated` is an `agendaTiming` (upstream's
    `AgendaTiming`): `fit` and `resolverNotes` are optional, and `minutes` may be left out on a
    `no-time` or `normalized-no-time` phase, where it reads as `0`. Every calculator output still
    fits, so a sender changes nothing; the mirror's per-phase class takes the new title
    (`…CalculatedPhase` → `…AgendaPhase`). The group gains `prIntroPreset`, `prTalkPreset` and
    `prQaPreset`. Also new, not breaking: `PresetReductionInput`, `PhaseLevelNames` and
    `fixtures/preset-reduction/`; `fixtures/meeting-data/` gains a case with `fit`, `resolverNotes`
    and a no-time phase's `minutes` absent (mtng-dotnet-mono ADR-0045; #1405, #1409, #1422).
  - **0.22.0 is not breaking for documents: a document valid under 0.21.0 stays valid.**
    `PresetReductionInput`'s `prId` is optional, still non-empty: reduction never reads it, so a
    host may leave it out and label its reports with its own id (mtng-dotnet-mono#1438). Its
    `prPhasesCalculated` is optional too: left out, reduction starts from no phases
    (mtng-dotnet-mono#1431). Each carries the document's own description. In the generated C#,
    `PresetReductionInput.PrId` becomes `string?`, and `PrPhasesCalculated` becomes nullable and
    starts as `null` rather than an empty nest, so a missing one reads as `null`. New, not
    breaking: the `AgendaTiming`
    document (`agenda-timing.schema.json`), reduction's output and how a host stores a reduction,
    and its generated classes (`AgendaTiming`, `AgendaTimingAgendaPhase`, `AgendaTimingFit`,
    `AgendaTimingPhaseCues`, `AgendaTimingTimerHints` and their enums); and two
    `fixtures/preset-reduction/` cases, `pass-no-pr-id-same-reduction` and
    `add-from-absent-timing`. The descriptions that named `Timer:Presets` as the room's level name
    `MeetingData:Phases:Library`, the key mtng-dotnet-mono reads it from (ADR-0045).
- Cut a release: bump `package.json`, regenerate `schemas/`, commit, then
  `git tag vX.Y.Z && git push --tags`.
