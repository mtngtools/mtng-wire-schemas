// THROWAWAY (mtngtools/mtng-dotnet-mono#1409): a sketch of the shapes decided on mtngtools/mtng-dotnet-mono#1403/#1404/#1405, which are not built yet
// in mtng-wire-schemas. Used only to check the drafted fixture cases' input halves. The 0.21.0
// build replaces it with the real schemas and deletes drafts/.
import { z } from "zod";
import {
  phaseBody,
  phaseCue,
  phaseKey,
  timerHint,
} from "../../src/shared/timing.ts";
import {
  phaseFit,
  presentation,
} from "../../src/shared/meeting-data.ts";

const key = z.string().min(1);
const presetKind = z.enum(["all", "intro", "talk", "qa"]);

export const PhasePreset = phaseBody.extend({ source: z.enum(["no-time"]).optional() });
export const AllPhasesPresetPhase = PhasePreset.extend({ phasePresetRef: key.optional() });
export const AllPhasesPreset = z.partialRecord(phaseKey, AllPhasesPresetPhase);

export const PhaseLibrary = z.strictObject({
  defaultKeys: z
    .strictObject({
      phasePresets: z.partialRecord(presetKind, key).optional(),
      cueSets: z.partialRecord(phaseKey, key).optional(),
      hintSets: z.partialRecord(phaseKey, key).optional(),
    })
    .optional(),
  cueSets: z.record(key, z.array(phaseCue)).optional(),
  hintSets: z.record(key, z.array(timerHint)).optional(),
  phasePresets: z
    .strictObject({
      all: z.record(key, AllPhasesPreset).optional(),
      intro: z.record(key, PhasePreset).optional(),
      talk: z.record(key, PhasePreset).optional(),
      qa: z.record(key, PhasePreset).optional(),
    })
    .optional(),
});

const noTime = (s) => s === "no-time" || s === "normalized-no-time";

export const AgendaPhase = phaseBody
  .extend({
    minutes: z.number().nonnegative().optional(),
    start: z.iso.datetime().optional(),
    end: z.iso.datetime().optional(),
    source: z.enum(["concrete", "fill", "no-time", "normalized-fill", "normalized-no-time"]),
  })
  .check((ctx) => {
    const { start, end, minutes, source } = ctx.value;
    if (end !== undefined && start === undefined) {
      ctx.issues.push({ code: "custom", input: ctx.value, path: ["start"], message: "end carries start" });
    }
    if (minutes === undefined && !noTime(source)) {
      ctx.issues.push({ code: "custom", input: ctx.value, path: ["minutes"], message: "minutes required unless no-time" });
    }
  });

export const AgendaTiming = z.strictObject({
  phases: z.partialRecord(phaseKey, AgendaPhase),
  fit: phaseFit.optional(),
  resolverNotes: z.array(z.string()).optional(),
});

const shape = presentation.shape;
export const PresetReductionInput = z.strictObject({
  prId: shape.prId,
  prPhasesCalculated: AgendaTiming,
  prPhasesPreset: shape.prPhasesPreset,
  prIntroPreset: key.optional(),
  prTalkPreset: key.optional(),
  prQaPreset: key.optional(),
});
