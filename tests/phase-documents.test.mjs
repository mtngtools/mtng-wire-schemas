// The phase documents — PhaseLibrary, PresetReductionInput, AgendaTiming and PhaseLevelNames — and
// how they reach the mirror (mtng-dotnet-mono ADR-0045; mtngtools/mtng-dotnet-mono#1405, #1422,
// #1431, #1438).
import { test } from "node:test";
import assert from "node:assert/strict";
import { AgendaTiming, PhaseLevelNames, PhaseLibrary, PresetReductionInput } from "../src/documents/phases.ts";
import { agendaTiming, presentation } from "../src/shared/meeting-data.ts";
import { assertAccepts, assertRejects, definitionOf, readSchemas, walk } from "./support.mjs";

const full = () => ({
  phasePresets: {
    all: {
      workshop: {
        intro: { label: "Welcome", load: "clear", source: "no-time" },
        talk: { phasePresetRef: "long-talk", load: "auto" },
        qa: { label: "Open discussion", load: "auto-paused", timerHintsRef: "remaining" },
      },
    },
    intro: { "intro-next": { source: "no-time", load: "next" } },
    talk: {
      "long-talk": { cuesRef: "talk-standard", timerHints: [{ kind: "protectQA" }] },
      keynote: { phaseCues: [{ label: "warn", at: 10 }, { label: "warn2", at: 5, atUnits: "percent" }] },
    },
    qa: { "qa-remaining": { source: "no-time", load: "auto", timerHintsRef: "remaining" } },
  },
  cueSets: {
    "talk-standard": [{ label: "warn", at: 5 }, { label: "timesUp", at: 0 }],
    tight: [{ label: "warn", at: 1, anchor: "end" }],
  },
  hintSets: {
    remaining: [{ kind: "remaining" }],
    "no-overrun": [{ kind: "cap", value: 100, unit: "percent" }],
  },
  defaultKeys: {
    phasePresets: { all: "workshop", intro: "intro-next" },
    cueSets: { talk: "talk-standard" },
    hintSets: { qa: "remaining" },
  },
});

test("PhaseLibrary: a full library validates, and so does an empty one", () => {
  assertAccepts(PhaseLibrary, full());
  assertAccepts(PhaseLibrary, {});
  assertAccepts(PhaseLibrary, { phasePresets: {}, cueSets: {}, hintSets: {}, defaultKeys: {} });
});

test("PhaseLibrary: a preset body may carry refs, alone or beside an inline array", () => {
  assertAccepts(PhaseLibrary, { phasePresets: { talk: { p: { cuesRef: "standard", timerHintsRef: "generous" } } } });
  assertAccepts(PhaseLibrary, { phasePresets: { talk: { p: { cuesRef: "standard", phaseCues: [] } } } });
  assertRejects(PhaseLibrary, { phasePresets: { talk: { p: { cuesRef: "" } } } }, "phasePresets.talk.p.cuesRef");
});

test("PhaseLibrary: a preset's label may be '' where its keys may not be empty", () => {
  assertAccepts(PhaseLibrary, { phasePresets: { intro: { p: { label: "" } } } });
  assertRejects(PhaseLibrary, { phasePresets: { intro: { p: { timerHintsRef: "" } } } }, "phasePresets.intro.p.timerHintsRef");
  assertRejects(PhaseLibrary, { phasePresets: { intro: { "": { label: "x" } } } }, "phasePresets.intro.");
  assertRejects(PhaseLibrary, { phasePresets: { all: { "": {} } } }, "phasePresets.all.");
});

test("PhaseLibrary: a preset carries no minutes — durations stay schedule-driven", () => {
  assertRejects(PhaseLibrary, { phasePresets: { talk: { p: { minutes: 5 } } } }, "phasePresets.talk.p");
  assertRejects(PhaseLibrary, { phasePresets: { all: { p: { talk: { minutes: 5 } } } } }, "phasePresets.all.p.talk");
});

test("PhaseLibrary: source allows 'no-time' and nothing else", () => {
  assertAccepts(PhaseLibrary, { phasePresets: { qa: { p: { source: "no-time" } } } });
  assertAccepts(PhaseLibrary, { phasePresets: { all: { p: { qa: { source: "no-time" } } } } });
  for (const source of ["concrete", "fill", "normalized-no-time", ""]) {
    assertRejects(PhaseLibrary, { phasePresets: { qa: { p: { source } } } }, "phasePresets.qa.p.source");
  }
});

test("PhaseLibrary: only an all-phases entry names a phase preset — no chain can be written", () => {
  assertAccepts(PhaseLibrary, { phasePresets: { all: { p: { talk: { phasePresetRef: "long-talk", label: "Talk" } } } } });
  assertRejects(PhaseLibrary, { phasePresets: { talk: { p: { phasePresetRef: "other" } } } }, "phasePresets.talk.p");
  assertRejects(PhaseLibrary, { phasePresets: { all: { p: { talk: { phasePresetRef: "" } } } } }, "phasePresets.all.p.talk.phasePresetRef");
});

test("PhaseLibrary: sets are flat, and hold cues or hints — never refs, never the reduced cue", () => {
  assertAccepts(PhaseLibrary, { cueSets: { standard: [] }, hintSets: { standard: [] } });
  assertRejects(PhaseLibrary, { cueSets: { talk: { sets: { s: [] } } } }, "cueSets.talk");
  assertRejects(PhaseLibrary, { cueSets: { s: [{ cuesRef: "x" }] } }, "cueSets.s.0");
  assertRejects(PhaseLibrary, { cueSets: { s: [{ label: "warn", atDuration: 60 }] } }, "cueSets.s.0");
  assertRejects(PhaseLibrary, { hintSets: { s: [{ kind: "remaining", value: 1 }] } }, "hintSets.s.0.value");
  assertRejects(PhaseLibrary, { cueSets: { "": [] } }, "cueSets.");
});

test("PhaseLibrary: the kinds and phases are closed on every keyed container", () => {
  assertRejects(PhaseLibrary, { phasePresets: { discussion: {} } }, "phasePresets");
  assertRejects(PhaseLibrary, { phasePresets: { all: { p: { discussion: {} } } } }, "phasePresets.all.p.discussion");
  assertRejects(PhaseLibrary, { defaultKeys: { phasePresets: { none: "p" } } }, "defaultKeys.phasePresets.none");
  assertRejects(PhaseLibrary, { defaultKeys: { cueSets: { all: "s" } } }, "defaultKeys.cueSets.all");
  assertRejects(PhaseLibrary, { defaultKeys: { hintSets: { break: "s" } } }, "defaultKeys.hintSets.break");
});

test("PhaseLibrary: default keys are non-empty, and the document is strict", () => {
  assertRejects(PhaseLibrary, { defaultKeys: { cueSets: { talk: "" } } }, "defaultKeys.cueSets.talk");
  assertRejects(PhaseLibrary, { defaultKeys: { phasePresets: { all: "" } } }, "defaultKeys.phasePresets.all");
  assertRejects(PhaseLibrary, { defaultKeys: { presets: {} } }, "defaultKeys");
  assertRejects(PhaseLibrary, { presets: {} }, "");
});

test("PhaseLibrary: the document is not a message — an envelope is a typo", () => {
  assertRejects(PhaseLibrary, { type: "library", domain: "timer", kind: "document", ts: "2026-09-29T14:00:00Z" }, "");
});

const input = () => ({
  prId: "pr-1",
  prPhasesCalculated: { phases: { intro: { source: "no-time" }, talk: { minutes: 30, source: "concrete" } } },
  prPhasesPreset: "workshop",
  prIntroPreset: "intro-next",
  prTalkPreset: "long-talk",
  prQaPreset: "qa-remaining",
});

test("PresetReductionInput: every member is optional — prId, prPhasesCalculated and the four keys", () => {
  assertAccepts(PresetReductionInput, input());
  const { prPhasesPreset, prIntroPreset, prTalkPreset, prQaPreset, ...bare } = input();
  assertAccepts(PresetReductionInput, bare);
  const { prId, ...noId } = input();
  assertAccepts(PresetReductionInput, noId);
  const { prPhasesCalculated, ...noTiming } = input();
  assertAccepts(PresetReductionInput, noTiming);
  assertAccepts(PresetReductionInput, { prTalkPreset: "long-talk" });
  assertAccepts(PresetReductionInput, {});
});

test("PresetReductionInput: a timing that is there is an AgendaTiming — phases required, null refused", () => {
  assertRejects(PresetReductionInput, { prId: "pr-1", prPhasesCalculated: {} }, "prPhasesCalculated.phases");
  assertRejects(PresetReductionInput, { prId: "pr-1", prPhasesCalculated: null }, "prPhasesCalculated");
  assertRejects(PresetReductionInput, { prId: null, prPhasesCalculated: { phases: {} } }, "prId");
});

test("PresetReductionInput: every key is non-empty", () => {
  for (const member of ["prId", "prPhasesPreset", "prIntroPreset", "prTalkPreset", "prQaPreset"]) {
    assertRejects(PresetReductionInput, { ...input(), [member]: "" }, member);
  }
});

test("PresetReductionInput: no block, no library, no options — and strict", () => {
  assertRejects(PresetReductionInput, { ...input(), prStart: "2026-09-29T14:00:00Z" }, "");
  assertRejects(PresetReductionInput, { ...input(), levels: [] }, "");
  assertRejects(PresetReductionInput, { ...input(), prTitle: "t" }, "");
});

test("PresetReductionInput: built from the presentation group's own member definitions", () => {
  const { shape } = PresetReductionInput;
  for (const member of ["prPhasesPreset", "prIntroPreset", "prTalkPreset", "prQaPreset"]) {
    assert.equal(shape[member], presentation.shape[member], `${member} is the group's own definition`);
  }
  assert.equal(shape.prId.unwrap(), presentation.shape.prId, "prId is the group's own definition, optional");
  assert.equal(shape.prPhasesCalculated.unwrap(), agendaTiming, "prPhasesCalculated is the group's AgendaTiming, optional");
  assert.equal(presentation.shape.prPhasesCalculated.unwrap(), agendaTiming);
});

test("PresetReductionInput: a no-time phase may leave out minutes; any other source may not", () => {
  assertAccepts(PresetReductionInput, { prId: "pr-1", prPhasesCalculated: { phases: { qa: { source: "normalized-no-time" } } } });
  assertRejects(PresetReductionInput, { prId: "pr-1", prPhasesCalculated: { phases: { qa: { source: "fill" } } } }, "prPhasesCalculated.phases.qa.minutes");
});

const reduced = () => ({
  phases: {
    intro: { source: "no-time", label: "Welcome", load: "next" },
    talk: { minutes: 30, source: "concrete", phaseCues: [{ label: "warn", at: 5 }], timerHints: [{ kind: "protectQA" }] },
  },
  fit: { fit: "slack", slackMin: 10 },
  resolverNotes: [],
});

test("AgendaTiming: the shared agendaTiming as a document", () => {
  assert.equal(AgendaTiming.shape, agendaTiming.shape, "the document is the shared shape, described as a document");
  assertAccepts(AgendaTiming, reduced());
  assertAccepts(AgendaTiming, { phases: {} });
});

test("AgendaTiming: one timing shape — the refs a stored reduction leaves out are allowed", () => {
  assertAccepts(AgendaTiming, { phases: { talk: { minutes: 30, source: "concrete", cuesRef: "standard", timerHintsRef: "tight" } } });
  assertRejects(AgendaTiming, { phases: { talk: { minutes: 30, source: "concrete", cuesRef: "" } } }, "phases.talk.cuesRef");
});

test("AgendaTiming: phases required, the phase keys closed, the phase's checks kept, and strict", () => {
  assertRejects(AgendaTiming, {}, "phases");
  assertRejects(AgendaTiming, { phases: { keynote: { minutes: 1, source: "concrete" } } }, "phases.keynote");
  assertRejects(AgendaTiming, { phases: { talk: { source: "fill" } } }, "phases.talk.minutes");
  assertRejects(AgendaTiming, { phases: {}, prTalkPreset: "long-talk" }, "");
});

test("AgendaTiming: the document is not a message — an envelope is a typo", () => {
  assertRejects(AgendaTiming, { phases: {}, type: "timing", domain: "timer", kind: "document", ts: "2026-09-29T14:00:00Z" }, "");
});

test("PhaseLevelNames: the seven common names", () => {
  assert.deepEqual(PhaseLevelNames.options, [
    "meeting-data",
    "room-data",
    "session-data",
    "presentation-data",
    "room-config",
    "meeting-config",
    "org-config",
  ]);
});

const schemas = await readSchemas();

/** Every record is typed and every object is strict: no open bag anywhere in a phase document. */
const assertClosed = (file, schema) => {
  walk(schema, (node, path) => {
    if (node.type !== "object") {
      return;
    }
    if (typeof node.additionalProperties === "object") {
      assert.equal(typeof node.additionalProperties.type, "string", `${file}: record at ${path.join("/")} is typed`);
    } else {
      assert.equal(node.additionalProperties, false, `${file}: object at ${path.join("/")} is strict`);
    }
  });
};

test("the emitted PhaseLibrary stands alone, closed, with the titles the mirror names its classes by", () => {
  const { name, schema } = definitionOf(schemas.get("phase-library.schema.json"));
  assert.equal(name, "PhaseLibrary");
  assert.deepEqual(Object.keys(schema.properties), ["phasePresets", "cueSets", "hintSets", "defaultKeys"]);
  assert.equal(schema.required, undefined, "every member is optional");
  assertClosed("phase-library.schema.json", schema);

  assert.equal(schema.properties.phasePresets.title, "PhasePresets");
  assert.equal(schema.properties.defaultKeys.title, "PhaseDefaultKeys");
  const presets = schema.properties.phasePresets.properties;
  assert.deepEqual(Object.keys(presets), ["all", "intro", "talk", "qa"]);
  const allPhases = presets.all.additionalProperties;
  assert.equal(allPhases.title, "AllPhasesPreset");
  assert.deepEqual(allPhases.propertyNames.enum, ["intro", "talk", "qa"]);
  assert.equal(allPhases.additionalProperties.title, "AllPhasesPresetPhase");
  assert.ok("phasePresetRef" in allPhases.additionalProperties.properties);
  for (const phase of ["intro", "talk", "qa"]) {
    const preset = presets[phase].additionalProperties;
    assert.equal(preset.title, "PhasePreset", `phasePresets.${phase} holds a titled PhasePreset`);
    assert.deepEqual(Object.keys(preset.properties), ["label", "load", "phaseCues", "timerHints", "cuesRef", "timerHintsRef", "source"]);
    assert.deepEqual(preset.properties.source.enum, ["no-time"]);
  }
  assert.equal(schema.properties.cueSets.additionalProperties.items.title, "PhaseCue");
  assert.equal(schema.properties.hintSets.additionalProperties.items.title, "TimerHint");

  const defaults = schema.properties.defaultKeys.properties;
  assert.deepEqual(defaults.phasePresets.propertyNames.enum, ["all", "intro", "talk", "qa"], "a record, not an object");
  assert.deepEqual(defaults.cueSets.propertyNames.enum, ["intro", "talk", "qa"]);
  assert.deepEqual(defaults.hintSets.propertyNames.enum, ["intro", "talk", "qa"]);
});

test("the emitted PresetReductionInput stands alone, closed, carrying the titled AgendaPhase", () => {
  const { name, schema } = definitionOf(schemas.get("preset-reduction-input.schema.json"));
  assert.equal(name, "PresetReductionInput");
  assert.deepEqual(Object.keys(schema.properties), ["prId", "prPhasesCalculated", "prPhasesPreset", "prIntroPreset", "prTalkPreset", "prQaPreset"]);
  assert.equal(schema.required, undefined, "every member is optional");
  assertClosed("preset-reduction-input.schema.json", schema);
  const phases = schema.properties.prPhasesCalculated.properties.phases;
  assert.equal(phases.additionalProperties.title, "AgendaPhase");
  assert.deepEqual(phases.additionalProperties.required, ["source"]);
});

test("the emitted PresetReductionInput describes prId and prPhasesCalculated as a document's, and keeps prId non-empty", () => {
  const { schema } = definitionOf(schemas.get("preset-reduction-input.schema.json"));
  const group = definitionOf(schemas.get("presentation-enter.schema.json")).schema.properties.presentation.properties;
  const { prId, prPhasesCalculated } = schema.properties;

  assert.equal(prId.type, "string");
  assert.equal(prId.minLength, 1, "an empty prId is still refused");
  assert.match(prId.description, /Optional: reduction never reads it/);
  assert.notEqual(prId.description, group.prId.description, "not the group's message wording");
  assert.match(prPhasesCalculated.description, /Optional: left out, reduction starts from no phases/);
  assert.deepEqual(prPhasesCalculated.required, ["phases"]);
});

test("the emitted AgendaTiming stands alone, closed, carrying the titled AgendaPhase, described as a stored reduction", () => {
  const { name, schema } = definitionOf(schemas.get("agenda-timing.schema.json"));
  assert.equal(name, "AgendaTiming");
  assert.deepEqual(Object.keys(schema.properties), ["phases", "fit", "resolverNotes"]);
  assert.deepEqual(schema.required, ["phases"]);
  assertClosed("agenda-timing.schema.json", schema);
  assert.match(schema.description, /reduction's output, and how a host stores a reduction/);
  const phases = schema.properties.phases;
  assert.deepEqual(phases.propertyNames.enum, ["intro", "talk", "qa"]);
  assert.equal(phases.additionalProperties.title, "AgendaPhase");
  assert.deepEqual(phases.additionalProperties.required, ["source"]);
  assert.ok("cuesRef" in phases.additionalProperties.properties && "timerHintsRef" in phases.additionalProperties.properties);
});

test("the emitted PhaseLevelNames is one top-level string enum — the shape wire-gen emits as constants", () => {
  const { name, schema } = definitionOf(schemas.get("phase-level-names.schema.json"));
  assert.equal(name, "PhaseLevelNames");
  assert.equal(schema.type, "string");
  assert.deepEqual(schema.enum, PhaseLevelNames.options);
  for (const value of schema.enum) {
    assert.match(value, /^[a-z0-9-]+$/, `${value} is kebab-case`);
  }
});
