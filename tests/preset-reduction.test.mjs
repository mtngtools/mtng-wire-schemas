// fixtures/preset-reduction/ — preset reduction, as a contract both languages' reducers run
// (mtng-dotnet-mono ADR-0012's transport; ADR-0045; mtngtools/mtng-dotnet-mono#1409). This side
// validates each case's input half — the input against PresetReductionInput, every level's library
// against PhaseLibrary — asserts each rejected case is refused, and holds every expected half to
// the guarantees upstream's §Preset reduction states for any output. Which value each field takes
// is the reducers' to agree on: the files are the contract. An input may leave out prId and
// prPhasesCalculated (mtngtools/mtng-dotnet-mono#1438, #1431): with no timing, reduction starts from
// no phases.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { PhaseLibrary, PresetReductionInput } from "../src/documents/phases.ts";
import { agendaTiming } from "../src/shared/meeting-data.ts";
import { issuesOf, root } from "./support.mjs";

const dir = new URL("fixtures/preset-reduction/", root);
const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
const cases = await Promise.all(
  files.map(async (file) => ({ file, ...JSON.parse(await readFile(new URL(file, dir), "utf8")) })),
);

/** Upstream's §Options, in the spellings a case writes them; each language has its own options class. */
const options = {
  presetDefaultHandling: ["Always", "IfPhaseExists", "IfNothingSet", "Never"],
  cueHintDefaultHandling: ["Always", "IfPhaseExists", "IfNothingSet", "Never"],
  phaseAddHandling: ["SourceOnly", "SourceOrLoad"],
  presetOverrideHandling: ["Replace"],
  keyCaseHandling: ["Exact", "IgnoreCase"],
  keySpaceHandling: ["Exact", "Trim"],
};

/** Upstream's §Warnings: the kinds a warning has. */
const warningKinds = ["KeyNotFound", "RefNotFound", "AmbiguousKeyMatch", "ChainIgnored"];

const isRejected = (c) => c.expected?.rejected === true;

test("the set is not empty, and has rejected cases", () => {
  assert.ok(cases.length > 0, "fixtures/preset-reduction/ holds cases");
  assert.ok(cases.some(isRejected), "at least one case asserts the schema refuses its input");
});

test("every case is { name, input, levels, options?, expected }, named for its file", () => {
  for (const c of cases) {
    const keys = Object.keys(c).filter((k) => k !== "file").sort();
    const required = ["expected", "input", "levels", "name"];
    assert.ok(
      isDeepStrictEqual(keys, required) || isDeepStrictEqual(keys, [...required, "options"].sort()),
      `${c.file}: keys are name, input, levels, expected and optionally options — got ${keys}`,
    );
    assert.equal(`${c.name}.json`, c.file, `${c.file}: name matches the file`);
    assert.ok(Array.isArray(c.levels), `${c.file}: levels is an array, highest first`);
  }
});

test("every level is { name?, library }, and every option is upstream's", () => {
  for (const c of cases) {
    for (const [index, level] of c.levels.entries()) {
      const keys = Object.keys(level).sort();
      assert.ok(
        isDeepStrictEqual(keys, ["library"]) || isDeepStrictEqual(keys, ["library", "name"]),
        `${c.file}: level ${index + 1} is { name?, library }`,
      );
      if ("name" in level) {
        assert.equal(typeof level.name, "string", `${c.file}: level ${index + 1}'s name is a string`);
      }
    }
    for (const [option, value] of Object.entries(c.options ?? {})) {
      assert.ok(options[option]?.includes(value), `${c.file}: option ${option} = ${value} is upstream's`);
    }
  }
});

test("every input half validates — the input against PresetReductionInput, every library against PhaseLibrary — and each rejected case is refused", () => {
  for (const c of cases) {
    const results = [
      ["input", PresetReductionInput.safeParse(c.input)],
      ...c.levels.map((level, index) => [`levels[${index}].library`, PhaseLibrary.safeParse(level.library)]),
    ];
    const failures = results.filter(([, result]) => !result.success);

    if (isRejected(c)) {
      assert.ok(failures.length > 0, `${c.file}: the schema must refuse this case's input half`);
      assert.deepEqual(Object.keys(c.expected), ["rejected"], `${c.file}: a rejected case expects nothing else`);
    } else {
      assert.deepEqual(
        failures.map(([where]) => where),
        [],
        `${c.file}: the input half must validate\n${failures.map(([where, result]) => `${where}: ${issuesOf(result).join("; ")}`).join("\n")}`,
      );
    }
  }
});

const reduced = cases.filter((c) => !isRejected(c));

test("every expected half is { timing, warnings }, its timing an AgendaTiming", () => {
  for (const c of reduced) {
    assert.deepEqual(Object.keys(c.expected).sort(), ["timing", "warnings"], `${c.file}: expected is { timing, warnings }`);
    const result = agendaTiming.safeParse(c.expected.timing);
    assert.ok(result.success, `${c.file}: expected timing validates\n${issuesOf(result).join("\n")}`);
  }
});

test("expected: no key or ref remains, and every input phase is output with its timing as it came", () => {
  for (const c of reduced) {
    // A timing left out is no phases: every output phase is then an added one.
    const input = c.input.prPhasesCalculated ?? { phases: {} };
    const output = c.expected.timing;

    for (const [phase, entry] of Object.entries(output.phases)) {
      assert.ok(!("cuesRef" in entry) && !("timerHintsRef" in entry), `${c.file}: ${phase} keeps no ref`);
      if (Object.hasOwn(input.phases, phase)) {
        for (const member of ["minutes", "source", "start", "end"]) {
          assert.deepEqual(entry[member], input.phases[phase][member], `${c.file}: ${phase}.${member} passes through`);
        }
      } else {
        assert.equal(entry.source, "no-time", `${c.file}: added ${phase} is a no-time phase`);
        for (const member of ["minutes", "start", "end"]) {
          assert.ok(!(member in entry), `${c.file}: added ${phase} carries no ${member}`);
        }
      }
    }

    for (const phase of Object.keys(input.phases)) {
      assert.ok(Object.hasOwn(output.phases, phase), `${c.file}: input ${phase} is output`);
    }
    for (const member of ["fit", "resolverNotes"]) {
      assert.deepEqual(output[member], input[member], `${c.file}: ${member} passes through, untouched by warnings`);
    }
  }
});

test("expected: every warning is { kind, phase?, key }, in upstream's kinds", () => {
  for (const c of reduced) {
    assert.ok(Array.isArray(c.expected.warnings), `${c.file}: warnings is an array`);
    for (const warning of c.expected.warnings) {
      const keys = Object.keys(warning).sort();
      assert.ok(
        isDeepStrictEqual(keys, ["key", "kind"]) || isDeepStrictEqual(keys, ["key", "kind", "phase"]),
        `${c.file}: a warning is { kind, phase?, key } — got ${keys}`,
      );
      assert.ok(warningKinds.includes(warning.kind), `${c.file}: ${warning.kind} is one of upstream's kinds`);
      assert.equal(typeof warning.key, "string", `${c.file}: a warning names its key`);
      if ("phase" in warning) {
        assert.ok(["intro", "talk", "qa"].includes(warning.phase), `${c.file}: ${warning.phase} is a phase`);
      }
    }
  }
});

const byName = (name) => {
  const found = cases.find((c) => c.name === name);
  assert.ok(found, `fixtures/preset-reduction/${name}.json exists`);

  return found;
};

test("pass-no-pr-id-same-reduction is warn-once-per-kind-phase-and-key with no prId, expecting the same output", () => {
  const without = byName("pass-no-pr-id-same-reduction");
  const withId = byName("warn-once-per-kind-phase-and-key");
  const { prId, ...rest } = withId.input;

  assert.equal(typeof prId, "string", "the source case passes a prId");
  assert.ok(!("prId" in without.input), "the case passes no prId");
  assert.deepEqual(without.input, rest, "the inputs differ only by prId");
  assert.deepEqual(without.levels, withId.levels);
  assert.deepEqual(without.options, withId.options);
  assert.deepEqual(without.expected, withId.expected, "reduction is the same without it");
});

test("add-from-absent-timing carries preset keys and no timing", () => {
  const c = byName("add-from-absent-timing");

  assert.ok(!("prPhasesCalculated" in c.input), "the case leaves the timing out");
  assert.ok(Object.keys(c.input).some((key) => key.endsWith("Preset")), "the case carries preset keys");
});
