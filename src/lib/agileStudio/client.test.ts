import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAgileStudioClient, isAgileStudioConfigured, missingAgileStudioEnv } from "./client";
import { RealAgileStudioClient } from "./restClient";

const KEYS = [
  "AGILE_STUDIO_BASE_URL",
  "AGILE_STUDIO_TOKEN_URL",
  "AGILE_STUDIO_CLIENT_ID",
  "AGILE_STUDIO_CLIENT_SECRET",
] as const;

const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("getAgileStudioClient", () => {
  it("stays on the stub with nothing configured", () => {
    expect(isAgileStudioConfigured()).toBe(false);
    expect(getAgileStudioClient()).not.toBeInstanceOf(RealAgileStudioClient);
  });

  /**
   * The regression this guards: a base URL on its own used to switch every
   * publish to the real client, which then threw on the first token request.
   * Pasting an instance URL in before its OAuth registration exists must not
   * replace a working stub with a hard failure.
   */
  it("stays on the stub when only the base URL is set", () => {
    process.env.AGILE_STUDIO_BASE_URL = "https://pega.example.com/prweb/PRRestService";

    expect(isAgileStudioConfigured()).toBe(false);
    expect(getAgileStudioClient()).not.toBeInstanceOf(RealAgileStudioClient);
    expect(missingAgileStudioEnv()).toEqual([
      "AGILE_STUDIO_TOKEN_URL",
      "AGILE_STUDIO_CLIENT_ID",
      "AGILE_STUDIO_CLIENT_SECRET",
    ]);
  });

  it("names only what is still missing, so an operator knows which half is incomplete", () => {
    process.env.AGILE_STUDIO_BASE_URL = "https://pega.example.com/prweb/PRRestService";
    process.env.AGILE_STUDIO_TOKEN_URL = "https://pega.example.com/prweb/PRRestService/oauth2/v1/token";
    process.env.AGILE_STUDIO_CLIENT_ID = "id";

    expect(missingAgileStudioEnv()).toEqual(["AGILE_STUDIO_CLIENT_SECRET"]);
  });

  it("switches to the real client once all four are set", () => {
    process.env.AGILE_STUDIO_BASE_URL = "https://pega.example.com/prweb/PRRestService";
    process.env.AGILE_STUDIO_TOKEN_URL = "https://pega.example.com/prweb/PRRestService/oauth2/v1/token";
    process.env.AGILE_STUDIO_CLIENT_ID = "id";
    process.env.AGILE_STUDIO_CLIENT_SECRET = "secret";

    expect(isAgileStudioConfigured()).toBe(true);
    expect(missingAgileStudioEnv()).toEqual([]);
    expect(getAgileStudioClient()).toBeInstanceOf(RealAgileStudioClient);
  });

  it("treats an empty string as unset, since a blank line in .env is not configuration", () => {
    process.env.AGILE_STUDIO_BASE_URL = "https://pega.example.com/prweb/PRRestService";
    process.env.AGILE_STUDIO_TOKEN_URL = "";
    process.env.AGILE_STUDIO_CLIENT_ID = "id";
    process.env.AGILE_STUDIO_CLIENT_SECRET = "secret";

    expect(isAgileStudioConfigured()).toBe(false);
  });
});
