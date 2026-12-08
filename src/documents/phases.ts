import { z } from "zod";
import { agendaTiming, presentation } from "../shared/meeting-data.ts";
import { phaseBody, phaseCue, phaseKey, timerHint } from "../shared/timing.ts";

/**
 * The phase documents — schemas that ride no exchange and belong to no bus domain.
 *
 * A document is a PascalCase Zod export the emitter walks like a message: one schema file, one
 * `.g.cs`, the same drift gate. It carries no envelope — no `type`, `domain`, `kind`, `ts` —
 * because nothing routes it. A host keeps a {@link PhaseLibrary} wherever it keeps libraries (on
 * a meeting, a session or a room, in a configuration section, in a file), and a consumer reads it
 * from there: mtng-dotnet-mono's `MeetingData:Phases:Library` port reads one through
 * `Core.Configuration`'s `ConfigurationJson.Read<T>(section, WireJson.Options)` (mtng-dotnet-mono
 * ADR-0045; Core.Wire spec §Documents and fixtures ride the same pipeline). A host stores a
 * presentation's input as a {@link PresetReductionInput} and a reduction as an
 * {@link AgendaTiming}.
 *
 * These live under `src/documents/` rather than beside a domain's messages because a phase is a
 * part of a session's agenda, whether or not a timer runs: nothing here is the timer's, the
 * presentation domain's or any other bus domain's (mtngtools/mtng-dotnet-mono#1405). A document
 * that belongs to a bus domain stays with it.
 *
 * Shapes are upstream's §The phase library and §Preset reduction (`mtng-mono`
 * `packages/core/src/data/spec/presentation-timing/`), in this wire's dialect.
 * `fixtures/preset-reduction/` is the shared test set both languages' reducers are held to.
 */

/** A key in a library — a preset's name, a set's name, or a default key naming one. */
const key = z.string().min(1);

/**
 * What a preset body adds to the phase body: `source`, which allows one value.
 *
 * `no-time` adds a phase the reduction's input lacks, as a phase with no time; on a phase the
 * input already has, it is ignored without a warning. A preset never changes how long a phase is,
 * so a body carries no `minutes`.
 */
const phasePresetFields = phaseBody.extend({
  source: z
    .enum(["no-time"])
    .optional()
    .describe(
      "'no-time' adds this phase where the reduction's input lacks it, as a phase with no time and " +
        "no minutes, start or end. Ignored, without a warning, on a phase the input already has. " +
        "The one value: a preset never changes how long a phase is.",
    ),
});

/**
 * A phase preset — upstream's `PhasePreset`: one phase's body, under a key in
 * `phasePresets.intro`, `.talk` or `.qa`. Titled, because a record reaches it.
 */
const phasePreset = phasePresetFields
  .meta({ title: "PhasePreset" })
  .describe(
    "A phase preset: one phase's label, load, phaseCues, timerHints, and the refs cuesRef / " +
      "timerHintsRef into the cue and hint sets, plus source 'no-time' to add the phase. No minutes: " +
      "a preset never changes how long a phase is. It names no other preset.",
  );

/**
 * One phase of an all-phases preset — upstream's `AllPhasesPresetPhase`: a phase preset's body
 * plus `phasePresetRef`, the one link from a preset to another. A phase preset's shape has no such
 * member, so no chain can be written.
 */
const allPhasesPresetPhase = phasePresetFields
  .extend({
    phasePresetRef: key
      .optional()
      .describe(
        "The key of a phase preset of this same phase (phasePresets.intro, .talk or .qa), whose " +
          "fields apply below this entry's own. The one link from a preset to another: a phase " +
          "preset names none, so there is no chain.",
      ),
  })
  .meta({ title: "AllPhasesPresetPhase" })
  .describe(
    "One phase of an all-phases preset: a phase preset's body, plus phasePresetRef naming a phase " +
      "preset of this phase. The entry's own fields beat the phase preset's.",
  );

/** The four preset kinds: an all-phases preset, and one per phase. */
const phasePresetKind = z.enum(["all", "intro", "talk", "qa"]);

/**
 * `PhaseLibrary` — upstream's phase library: reusable phase presets, cue sets and hint sets, and
 * the default keys naming which apply where nothing more specific does. The one shape of a library
 * wherever one is kept — `mtPhaseLibrary`, `ssPhaseLibrary`, `rmPhaseLibrary` upstream, the value
 * under mtng-dotnet-mono's `MeetingData:Phases:Library`, a host's own store.
 *
 * **One vocabulary for a host.** A preset body spells `label`, `load`, `phaseCues`, `timerHints`,
 * `cuesRef` and `timerHintsRef` as a calculated phase does on the wire, because both are
 * {@link phaseBody}.
 *
 * **Per-kind namespaces, flat sets.** Preset keys are scoped per kind: `phasePresets.talk` holds
 * the talk presets, and an all-phases preset's talk `phasePresetRef` looks only there. Cue sets
 * are one flat namespace and hint sets another, so one set serves every phase.
 *
 * **No chains.** A preset body may carry refs into the sets, and an all-phases entry may name a
 * phase preset of its phase; nothing else names a preset, and a set holds cues or hints, never
 * refs.
 *
 * **Leave a key out to say "not set".** Every key is `.min(1)`: an empty one would be a second way
 * of saying nothing. To turn a lower level's default off, point the default key at an empty preset
 * (`{}`) or set (`[]`).
 *
 * **Records, not objects, where the keys are phases or kinds.** `defaultKeys.phasePresets` is a
 * record keyed `all` / `intro` / `talk` / `qa`, as every per-phase container is a record keyed
 * {@link phaseKey}: as an object it would share the property name `phasePresets` with the top-level
 * member, and the C# mirror merges two shapes under one name without warning. The JSON is the
 * same. `phasePresets` itself is an object, because its `all` member holds a different shape from
 * the other three.
 *
 * **Every piece is titled with the model's name** — `PhasePresets`, `AllPhasesPreset`,
 * `AllPhasesPresetPhase`, `PhasePreset`, `PhaseDefaultKeys` — matching mtng-dotnet-mono's
 * `Core.PresentationTiming` (mtngtools/mtng-dotnet-mono#1407). A title names the C# class only
 * where no property name does: the value of a record.
 *
 * Every member is optional: a library may hold only sets, only presets, or nothing at all.
 */
export const PhaseLibrary = z
  .strictObject({
    phasePresets: z
      .strictObject({
        all: z
          .record(
            key,
            z
              .partialRecord(phaseKey, allPhasesPresetPhase)
              .meta({ title: "AllPhasesPreset" })
              .describe(
                "One all-phases preset: its entry per phase, keyed intro / talk / qa. A phase the " +
                  "preset is silent on is absent.",
              ),
          )
          .optional()
          .describe(
            "Key → an all-phases preset, the namespace prPhasesPreset and defaultKeys.phasePresets.all " +
              "look in. For systems that can set one field.",
          ),
        intro: z
          .record(key, phasePreset)
          .optional()
          .describe("Key → an intro phase preset, the namespace prIntroPreset looks in."),
        talk: z
          .record(key, phasePreset)
          .optional()
          .describe("Key → a talk phase preset, the namespace prTalkPreset looks in."),
        qa: z
          .record(key, phasePreset)
          .optional()
          .describe("Key → a qa phase preset, the namespace prQaPreset looks in."),
      })
      .meta({ title: "PhasePresets" })
      .optional()
      .describe(
        "The presets, one namespace per kind: all → key → an all-phases preset; intro / talk / qa → " +
          "key → a phase preset of that phase. Behaviour and display only: a preset never changes " +
          "how long a phase is.",
      ),
    cueSets: z
      .record(key, z.array(phaseCue))
      .optional()
      .describe(
        "Key → one phaseCue array, the set a cuesRef names. One flat namespace for every phase. A " +
          "set holds cues, never refs.",
      ),
    hintSets: z
      .record(key, z.array(timerHint))
      .optional()
      .describe(
        "Key → one timerHint array, the set a timerHintsRef names. One flat namespace for every " +
          "phase. A set holds hints, never refs.",
      ),
    defaultKeys: z
      .strictObject({
        phasePresets: z
          .partialRecord(phasePresetKind, key)
          .optional()
          .describe(
            "Per kind — all / intro / talk / qa — the key of the preset that applies where no preset " +
              "of that kind is named.",
          ),
        cueSets: z
          .partialRecord(phaseKey, key)
          .optional()
          .describe("Per phase — intro / talk / qa — the key of the cue set that applies where nothing sets the phase's cues."),
        hintSets: z
          .partialRecord(phaseKey, key)
          .optional()
          .describe("Per phase — intro / talk / qa — the key of the hint set that applies where nothing sets the phase's hints."),
      })
      .meta({ title: "PhaseDefaultKeys" })
      .optional()
      .describe(
        "The keys that apply where nothing more specific is set: a default preset of each kind, and " +
          "a default cue set and hint set per phase. Each comes from the highest level that sets it, " +
          "and the key it names resolves across every level. Use them sparingly.",
      ),
  })
  .describe(
    "A phase library — upstream's PhaseLibrary: phasePresets (all → key → an all-phases preset; " +
      "intro / talk / qa → key → a phase preset), cueSets and hintSets (key → array, one flat " +
      "namespace each), and defaultKeys. The one shape of a library wherever one is kept. A " +
      "document, not a message: it rides no exchange and carries no envelope. Every member is " +
      "optional, and every key is non-empty: leave a key out to say it is not set.",
  );

export type PhaseLibrary = z.infer<typeof PhaseLibrary>;

const { prId, prPhasesCalculated, prPhasesPreset, prIntroPreset, prTalkPreset, prQaPreset } = presentation.shape;

/**
 * `PresetReductionInput` — what preset reduction takes from a presentation: upstream's
 * `PresetReductionInput`, and how a host stores a presentation's input.
 *
 * Built from the `presentation` group's own member definitions, so the two cannot drift. Two of
 * them carry the document's own `.describe()`, because the group's text speaks of a message and
 * this is a document:
 *
 * - `prId` is optional, still non-empty: reduction never reads it, and nothing it returns carries
 *   it. A host whose presentation has an id of its own may leave it out and label its reports with
 *   its own (mtngtools/mtng-dotnet-mono#1438).
 * - `prPhasesCalculated` is optional, as on the group. Left out, reduction starts from no phases, so
 *   only a preset step adds one (mtngtools/mtng-dotnet-mono#1431). Reduction reads only calculated
 *   minutes, and never calculates.
 *
 * There is no `prStart` or `prEnd`, because the reducer never reads the block. What reduction puts
 * out is an {@link AgendaTiming}, never an input: there is no key left to carry.
 *
 * **The levels and options stay outside it.** The C# mirror gives every document its own copy of
 * each nested class, so a library embedded here would be a second set of classes and a stored
 * {@link PhaseLibrary} could not be passed without copying it. Each language's reducer takes the
 * libraries beside this input, highest first, each with an optional name, and its own options.
 */
export const PresetReductionInput = z
  .strictObject({
    prId: prId
      .optional()
      .describe(
        "Opaque id of the presentation, matched byte-wise and never parsed. Optional: reduction " +
          "never reads it, and nothing it returns carries it; it names the presentation for the " +
          "caller's reports. To pass none, leave it out: '' is refused.",
      ),
    prPhasesCalculated: prPhasesCalculated.describe(
      "The presentation's calculated phases, an AgendaTiming: the phases keyed intro / talk / qa, " +
        "each an AgendaPhase, and optionally fit and resolverNotes. Reduction reads only " +
        "calculated minutes and never calculates. Optional: left out, reduction starts from no " +
        "phases, and only a preset step adds one.",
    ),
    prPhasesPreset,
    prIntroPreset,
    prTalkPreset,
    prQaPreset,
  })
  .describe(
    "What preset reduction takes from a presentation, and how a host stores a presentation's " +
      "input: prId and prPhasesCalculated (an AgendaTiming), both optional, and the four preset " +
      "keys, built from the presentation group's own definitions. The libraries and options are " +
      "passed beside it. A document, not a message.",
  );

export type PresetReductionInput = z.infer<typeof PresetReductionInput>;

/**
 * `AgendaTiming` — reduction's output, and how a host stores a reduction: upstream's
 * `AgendaTiming`, the shared {@link agendaTiming} as a document of its own.
 *
 * What reduction puts out has no keys and no refs, so it is never stored under an input's name
 * (mtngtools/mtng-dotnet-mono#1431). It stays the one timing shape: the schema allows `cuesRef`
 * and `timerHintsRef`, because a reduced phase and a ref-bearing one are one wire shape
 * (mtng-dotnet-mono ADR-0033), and a stored reduction carries neither.
 */
export const AgendaTiming = agendaTiming.describe(
  "Upstream's AgendaTiming as a document: reduction's output, and how a host stores a reduction. " +
    "The phases (keyed intro / talk / qa, each an AgendaPhase), and optionally fit and " +
    "resolverNotes. A stored reduction carries no cuesRef or timerHintsRef: the schema allows " +
    "them, because a reduced phase and a ref-bearing one are one wire shape. A document, not a " +
    "message.",
);

export type AgendaTiming = z.infer<typeof AgendaTiming>;

/**
 * `PhaseLevelNames` — the common names a host gives a level when it passes a library to the
 * reducer.
 *
 * A name only labels the trace: it never changes how anything resolves, and two levels may share
 * one. A level's name stays an open string; these are the names in common use, spelled once.
 * mtng-dotnet-mono's wire-gen emits this enum as a static class of `const string`s
 * (`PhaseLevelNames.SessionData`) rather than a C# enum, because the vocabulary is open
 * (mtngtools/mtng-dotnet-mono#1405).
 */
export const PhaseLevelNames = z
  .enum(["meeting-data", "room-data", "session-data", "presentation-data", "room-config", "meeting-config", "org-config"])
  .describe(
    "The common names of a phase library's level, as a host passes it to preset reduction: a " +
      "meeting's, room's or session's library from meeting data; the presentation's own input; " +
      "and a room's, meeting's or organization's library from configuration. A name only labels " +
      "the trace and never changes how anything resolves. A level's name stays an open string.",
  );

export type PhaseLevelNames = z.infer<typeof PhaseLevelNames>;
