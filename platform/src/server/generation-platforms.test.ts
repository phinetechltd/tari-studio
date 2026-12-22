import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { resetEnvCache } from "@/lib/env";

import { generationPlatforms, modeUnavailable } from "./higgsfield";

const BASE = { DATABASE_URL: "postgresql://x@localhost/x", AUTH_SECRET: "a-test-secret-that-is-long-enough-0123" };
const KEYS = ["GENERATION_PROVIDER", "GENERATION_FALLBACK", "HF_CREDENTIALS", "BYTEPLUS_API_KEY", "BYTEPLUS_VIDEO_MODEL"] as const;
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

function setEnv(values: Partial<Record<(typeof KEYS)[number], string>>) {
  Object.assign(process.env, BASE);
  for (const k of KEYS) {
    if (values[k] === undefined) delete process.env[k];
    else process.env[k] = values[k];
  }
  resetEnvCache();
}

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetEnvCache();
});

describe("which platforms a generation may use", () => {
  it("uses the chosen platform first and the other one when it has its key", () => {
    setEnv({ GENERATION_PROVIDER: "byteplus", BYTEPLUS_API_KEY: "ark-x", HF_CREDENTIALS: "id:secret" });
    assert.deepEqual(generationPlatforms(), ["byteplus", "higgsfield"]);
    setEnv({ GENERATION_PROVIDER: "higgsfield", BYTEPLUS_API_KEY: "ark-x", HF_CREDENTIALS: "id:secret" });
    assert.deepEqual(generationPlatforms(), ["higgsfield", "byteplus"]);
  });

  it("keeps to the chosen platform when falling back is off, or the other has no key", () => {
    setEnv({ GENERATION_PROVIDER: "byteplus", GENERATION_FALLBACK: "off", BYTEPLUS_API_KEY: "ark-x", HF_CREDENTIALS: "id:secret" });
    assert.deepEqual(generationPlatforms(), ["byteplus"]);
    setEnv({ GENERATION_PROVIDER: "byteplus", BYTEPLUS_API_KEY: "ark-x" });
    assert.deepEqual(generationPlatforms(), ["byteplus"]);
  });

  it("goes straight to the other platform when the chosen one has no key", () => {
    setEnv({ GENERATION_PROVIDER: "byteplus", HF_CREDENTIALS: "id:secret" });
    assert.deepEqual(generationPlatforms(), ["higgsfield"]);
  });

  it("never falls back from the simulator", () => {
    setEnv({ GENERATION_PROVIDER: "simulator", BYTEPLUS_API_KEY: "ark-x", HF_CREDENTIALS: "id:secret" });
    assert.deepEqual(generationPlatforms(), ["simulator"]);
  });

  it("offers a kind of generation when any platform in the chain makes it", () => {
    // BytePlus on Seedance 1 cannot change or extend a clip; Higgsfield can.
    setEnv({ GENERATION_PROVIDER: "byteplus", BYTEPLUS_VIDEO_MODEL: "seedance-1-0-pro-250528", BYTEPLUS_API_KEY: "ark-x", HF_CREDENTIALS: "id:secret" });
    assert.equal(modeUnavailable("extend"), null);
    setEnv({ GENERATION_PROVIDER: "byteplus", GENERATION_FALLBACK: "off", BYTEPLUS_VIDEO_MODEL: "seedance-1-0-pro-250528", BYTEPLUS_API_KEY: "ark-x", HF_CREDENTIALS: "id:secret" });
    assert.match(modeUnavailable("extend") ?? "", /not available/);
  });
});
