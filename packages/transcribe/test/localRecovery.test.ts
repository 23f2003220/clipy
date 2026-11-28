import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { readWavInfo } from "../src/audio.js";
import { planChunks } from "../src/chunking.js";
import { LOCAL_CHUNKING, transcribeLocal } from "../src/local.js";
import { modelStatus } from "../src/models.js";
import { tempDir, writeTestWav } from "./helpers.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function setup(mode: string, seconds = 600) {
  const root = tempDir();
  roots.push(root);
  const dir = join(root, "english-fast");
  mkdirSync(dir);
  writeFileSync(join(dir, "model.int8.onnx"), "not a model");
  writeFileSync(join(dir, "tokens.txt"), "a 0\n");
  writeFileSync(join(dir, ".installed.json"), JSON.stringify({ version: "parakeet-tdt-ctc-110m-en-int8-1" }));
  expect(modelStatus("english-fast", root).installed).toBe(true);
  const engine = join(root, "fake-engine.cjs");
  copyFileSync(fileURLToPath(new URL("./fixtures/fake-engine.cjs", import.meta.url)), engine);
  writeFileSync(join(root, "mode.txt"), mode);
  const wavPath = writeTestWav(seconds, root);
  const info = await readWavInfo(wavPath);
  const progress: number[] = [];
  const input = { wavPath, info, silences: async () => [], onProgress: (f: number) => progress.push(f) };
  const count = (name: string) => readFileSync(join(root, name), "utf8").trim().split("\n").length;
  return { run: () => transcribeLocal(input, "english-fast", root, engine), progress, count,
    plan: planChunks([], info.durationSec, LOCAL_CHUNKING["english-fast"]) };
}

describe("local transcription crash recovery", () => {
  it("keeps successful pieces and records only the crashed piece as a gap", async () => {
    const { run, plan, progress, count } = await setup("once");
    const result = await run();
    expect(plan).toHaveLength(5);
    expect(result.gaps).toHaveLength(1);
    expect(result.gaps?.[0].reason).toBe("the local model could not transcribe this part");
    expect(result.segments).toHaveLength(plan.length - 1);
    expect(count("starts.txt")).toBe(2);
    expect(count("decodes.txt")).toBe(plan.length);
    expect(progress.length).toBeGreaterThan(1);
    expect(progress.every((p, i) => p >= 0 && p <= 1 && (i === 0 || p >= progress[i - 1]))).toBe(true);
    expect(progress[progress.length - 1]).toBe(1);
  }, 15000);

  it("fails after attempting every piece when every decode crashes", async () => {
    const { run, plan, count } = await setup("always-exit");
    await expect(run()).rejects.toThrow("Local transcription failed on every part of this recording.");
    expect(count("decodes.txt")).toBe(plan.length);
    expect(count("starts.txt")).toBe(plan.length);
  }, 15000);

  it("reports a model-loading exception without retrying", async () => {
    const { run, count } = await setup("load-throw", 2);
    await expect(run()).rejects.toThrow("Local transcription failed: the speech model could not be loaded: fake model load failure");
    expect(count("starts.txt")).toBe(1);
  });

  it("stops after three children die before reporting a piece", async () => {
    const { run, count } = await setup("load-exit", 2);
    await expect(run()).rejects.toThrow("Local transcription failed on every part of this recording.");
    expect(count("starts.txt")).toBe(3);
  }, 15000);
});
