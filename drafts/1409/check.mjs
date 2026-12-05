// THROWAWAY (mtngtools/mtng-dotnet-mono#1409): checks the drafted cases. Not a consumer and not the contract.
//   1. every input half validates against the sketched PresetReductionInput / PhaseLibrary;
//      a { rejected: true } case fails validation;
//   2. every expected timing validates against the sketched AgendaTiming and keeps the output
//      guarantees (no refs, input phases kept, added phases bare no-time);
//   3. a reference reducer, coded separately from the hand-written expected values, agrees.
// A seed for the 0.21.0 build's fixture test, which replaces it and deletes drafts/.
// Usage, from the repo root: node drafts/1409/check.mjs fixtures/preset-reduction
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { AgendaTiming, PhaseLibrary, PresetReductionInput } from "./sketch-schemas.mjs";

const dir = process.argv[2];
const PHASES = ["intro", "talk", "qa"];
const OPTIONS = {
  presetDefaultHandling: ["Always", "IfPhaseExists", "IfNothingSet", "Never"],
  cueHintDefaultHandling: ["Always", "IfPhaseExists", "IfNothingSet", "Never"],
  phaseAddHandling: ["SourceOnly", "SourceOrLoad"],
  presetOverrideHandling: ["Replace"],
  keyCaseHandling: ["Exact", "IgnoreCase"],
  keySpaceHandling: ["Exact", "Trim"],
};
const DEFAULTS = Object.fromEntries(Object.entries(OPTIONS).map(([k, v]) => [k, v[0]]));

// ── reference reducer: the draft's readings of the open points are marked [Qn] ──
const ASCII_WS = "\t\n\v\f\r ";
const isBlank = (k) => [...k].every((ch) => ASCII_WS.includes(ch)); // [Q6] ASCII whitespace
const trimAscii = (s) => {
  let a = 0, b = s.length;
  while (a < b && ASCII_WS.includes(s[a])) a++;
  while (b > a && ASCII_WS.includes(s[b - 1])) b--;
  return s.slice(a, b);
};
const foldAscii = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const once = (f) => { let done = false, v; return () => (done ? v : ((done = true), (v = f()))); };

function reduce(input, levels, options) {
  const o = { ...DEFAULTS, ...options };
  const warnings = new Map(); // [Q3] one per (kind, phase, key)
  const warn = (kind, phase, key) => {
    const id = JSON.stringify([kind, phase, key]);
    if (!warnings.has(id)) warnings.set(id, phase === null ? { kind, key } : { kind, phase, key });
  };
  const fuzzy = o.keyCaseHandling === "IgnoreCase" || o.keySpaceHandling === "Trim";
  const norm = (k) => {
    let s = k;
    if (o.keySpaceHandling === "Trim") s = trimAscii(s);
    if (o.keyCaseHandling === "IgnoreCase") s = foldAscii(s);
    return s;
  };

  // A key resolves across every level, highest first; on each level exact first, then fuzzy.
  const find = (key, ns, kind, phase) => {
    if (key === undefined || isBlank(key)) return undefined;
    for (let i = 0; i < levels.length; i++) {
      const map = ns(levels[i].library);
      if (!map) continue;
      if (Object.hasOwn(map, key)) return { value: map[key], level: i };
      if (fuzzy) {
        const n = norm(key);
        const matches = Object.keys(map).filter((k) => norm(k) === n).sort(); // UTF-16 code unit order
        if (matches.length > 1) warn("AmbiguousKeyMatch", phase, key);
        if (matches.length) return { value: map[matches[0]], level: i };
      }
    }
    warn(kind, phase, key);
    return undefined;
  };

  // A default key comes from the highest level that sets it; blank skips, dangling gives way.
  const slot = (get, ns, phase) => {
    for (let i = 0; i < levels.length; i++) {
      const k = get(levels[i].library);
      if (k === undefined || isBlank(k)) continue;
      const f = find(k, ns, "KeyNotFound", phase);
      if (f) return { value: f.value, namedAt: i };
    }
    return undefined;
  };

  const val = (body, field, phase) => {
    switch (field) {
      case "label": return body.label !== undefined ? { set: true, value: body.label } : { set: false };
      case "load": return body.load !== undefined ? { set: true, value: body.load } : { set: false };
      case "source": return body.source === "no-time" ? { set: true, value: "no-time" } : { set: false };
      case "cues":
      case "hints": {
        const [inline, ref, sets] = field === "cues" ? ["phaseCues", "cuesRef", "cueSets"] : ["timerHints", "timerHintsRef", "hintSets"];
        if (body[inline] !== undefined) return { set: true, value: body[inline] }; // inline beats ref, ref never looked up
        const f = find(body[ref], (l) => l[sets], "RefNotFound", phase);
        return f ? { set: true, value: f.value } : { set: false };
      }
    }
  };
  const walk = (field, getters, phase) => {
    for (const g of getters) {
      const b = g();
      if (b === undefined) continue;
      const r = val(b, field, phase);
      if (r.set) return r;
    }
    return { set: false };
  };

  const inPhases = input.prPhasesCalculated.phases;
  const keyFor = { intro: input.prIntroPreset, talk: input.prTalkPreset, qa: input.prQaPreset };
  const namedAll = once(() => find(input.prPhasesPreset, (l) => l.phasePresets?.all, "KeyNotFound", null)?.value); // [Q3] no phase
  const allSlot = once(() => slot((l) => l.defaultKeys?.phasePresets?.all, (l) => l.phasePresets?.all, null));
  const outPhases = {};
  const F4 = ["label", "load", "cues", "hints"];

  for (const P of PHASES) {
    const inInput = Object.hasOwn(inPhases, P);
    const s1 = () => (inInput ? inPhases[P] : undefined);
    const s2 = once(() => namedAll()?.[P]);
    const s3 = once(() => {
      const k = find(keyFor[P], (l) => l.phasePresets?.[P], "KeyNotFound", P);
      if (k) return k.value;
      return find(s2()?.phasePresetRef, (l) => l.phasePresets?.[P], "RefNotFound", P)?.value; // [Q4] RefNotFound
    });
    const s4 = once(() => {
      const named2 = s2() !== undefined;
      const named3 = s3() !== undefined;
      const all = named2 ? undefined : allSlot(); // [Q7] a skipped default all-phases preset is skipped whole
      const apBody = all?.value?.[P];
      const sources = [];
      if (apBody) sources.push({ level: all.namedAt, order: 0, body: apBody });
      if (!named3) {
        const pSlot = slot((l) => l.defaultKeys?.phasePresets?.[P], (l) => l.phasePresets?.[P], P);
        let chosen;
        if (pSlot && (!apBody || pSlot.namedAt <= all.namedAt)) chosen = { level: pSlot.namedAt, body: pSlot.value };
        else {
          const viaRef = apBody ? find(apBody.phasePresetRef, (l) => l.phasePresets?.[P], "RefNotFound", P) : undefined;
          if (viaRef) chosen = { level: all.namedAt, body: viaRef.value };
          else if (pSlot) chosen = { level: pSlot.namedAt, body: pSlot.value };
        }
        if (chosen) sources.push({ level: chosen.level, order: 1, body: chosen.body });
      }
      sources.sort((a, b) => a.level - b.level || a.order - b.order);
      return sources.map((s) => s.body);
    });
    const s4a = () => s4()[0];
    const s4b = () => s4()[1];

    const g13 = [s1, s2, s3];
    let exists = inInput;
    if (!exists) {
      if (walk("source", [s2, s3], P).set) exists = true;
      else if (o.phaseAddHandling === "SourceOrLoad" && walk("load", [s2, s3], P).set) exists = true;
    }

    let use4;
    switch (o.presetDefaultHandling) {
      case "Always": use4 = true; break;
      case "IfPhaseExists": use4 = exists; break;
      case "IfNothingSet": use4 = exists && F4.every((f) => !walk(f, g13, P).set); break;
      case "Never": use4 = false; break;
    }
    if (!exists && use4) {
      if (walk("source", [s4a, s4b], P).set) exists = true;
      else if (o.phaseAddHandling === "SourceOrLoad" && walk("load", [s4a, s4b], P).set) exists = true;
    }
    if (!exists) continue;

    const g14 = use4 ? [s1, s2, s3, s4a, s4b] : g13;
    let use5;
    switch (o.cueHintDefaultHandling) {
      case "Always":
      case "IfPhaseExists": use5 = true; break;
      case "IfNothingSet": use5 = F4.every((f) => !walk(f, g14, P).set); break;
      case "Never": use5 = false; break;
    }

    const out = {};
    if (inInput) {
      const { label, load, phaseCues, timerHints, cuesRef, timerHintsRef, ...kept } = inPhases[P];
      Object.assign(out, kept);
    } else out.source = "no-time";

    const label = walk("label", g14, P);
    if (label.set) out.label = label.value;
    const load = walk("load", g14, P);
    if (load.set) out.load = load.value;
    let cues = walk("cues", g14, P);
    if (!cues.set && use5) {
      const s = slot((l) => l.defaultKeys?.cueSets?.[P], (l) => l.cueSets, P);
      if (s) cues = { set: true, value: s.value };
    }
    if (cues.set) out.phaseCues = cues.value;
    let hints = walk("hints", g14, P);
    if (!hints.set && use5) {
      const s = slot((l) => l.defaultKeys?.hintSets?.[P], (l) => l.hintSets, P);
      if (s) hints = { set: true, value: s.value };
    }
    if (hints.set) out.timerHints = hints.value;
    outPhases[P] = out;
  }

  const t = { phases: outPhases };
  const { fit, resolverNotes } = input.prPhasesCalculated;
  if (fit !== undefined) t.fit = fit;
  if (resolverNotes !== undefined) t.resolverNotes = resolverNotes;
  return { timing: t, warnings: [...warnings.values()] };
}

// ── checks ──────────────────────────────────────────────────────────────
const sortW = (ws) => [...ws].map((x) => JSON.stringify([x.kind, x.phase ?? null, x.key])).sort();
const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
let failures = 0;
const fail = (file, msg) => { failures++; console.log(`FAIL ${file}: ${msg}`); };

for (const file of files) {
  const c = JSON.parse(readFileSync(join(dir, file), "utf8"));
  const keys = Object.keys(c);
  const allowed = ["name", "input", "levels", "options", "expected"];
  if (keys.some((k) => !allowed.includes(k)) || !["name", "input", "levels", "expected"].every((k) => keys.includes(k))) fail(file, `keys ${keys}`);
  if (`${c.name}.json` !== file) fail(file, "name does not match the file");
  for (const [k, v] of Object.entries(c.options ?? {})) if (!OPTIONS[k]?.includes(v)) fail(file, `option ${k}=${v}`);
  for (const l of c.levels) if (Object.keys(l).some((k) => k !== "name" && k !== "library")) fail(file, "level keys");

  const inputOk = PresetReductionInput.safeParse(c.input);
  const libsOk = c.levels.map((l) => PhaseLibrary.safeParse(l.library));
  const allOk = inputOk.success && libsOk.every((r) => r.success);

  if (c.expected.rejected === true) {
    if (allOk) fail(file, "rejected case validates");
    if (Object.keys(c.expected).length !== 1) fail(file, "rejected case expects more");
    continue;
  }
  if (!allOk) {
    fail(file, "input or a library does not validate: " + JSON.stringify([inputOk.error?.issues, ...libsOk.map((r) => r.error?.issues)].filter(Boolean)));
    continue;
  }
  const { timing, warnings } = c.expected;
  const tOk = AgendaTiming.safeParse(timing);
  if (!tOk.success) fail(file, "expected timing does not validate: " + JSON.stringify(tOk.error.issues));

  // output guarantees
  const inP = c.input.prPhasesCalculated.phases;
  for (const [P, ph] of Object.entries(timing.phases)) {
    if ("cuesRef" in ph || "timerHintsRef" in ph) fail(file, `${P} keeps a ref`);
    if (Object.hasOwn(inP, P)) {
      for (const k of ["minutes", "source", "start", "end"]) if (!isDeepStrictEqual(ph[k], inP[P][k])) fail(file, `${P}.${k} changed`);
    } else if (ph.source !== "no-time" || "minutes" in ph || "start" in ph || "end" in ph) fail(file, `${P} added but not bare no-time`);
  }
  for (const P of Object.keys(inP)) if (!Object.hasOwn(timing.phases, P)) fail(file, `${P} from input dropped`);
  for (const k of ["fit", "resolverNotes"]) if (!isDeepStrictEqual(timing[k], c.input.prPhasesCalculated[k])) fail(file, `${k} changed`);
  for (const x of warnings) if (Object.keys(x).some((k) => !["kind", "phase", "key"].includes(k))) fail(file, "warning keys");

  const got = reduce(c.input, c.levels, c.options);
  if (!isDeepStrictEqual(got.timing, timing)) fail(file, `timing differs\n  expected ${JSON.stringify(timing)}\n  reference ${JSON.stringify(got.timing)}`);
  if (!isDeepStrictEqual(sortW(got.warnings), sortW(warnings))) fail(file, `warnings differ\n  expected ${sortW(warnings)}\n  reference ${sortW(got.warnings)}`);
}
console.log(`${files.length} cases, ${failures} failures`);
process.exit(failures ? 1 : 0);
