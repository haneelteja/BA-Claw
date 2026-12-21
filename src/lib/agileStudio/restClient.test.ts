import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAgileStudioTokenCache } from "./oauth";
import { RealAgileStudioClient } from "./restClient";

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

beforeEach(() => {
  clearAgileStudioTokenCache();
  process.env.AGILE_STUDIO_BASE_URL = "https://pega.example.com/prweb/PRRestService";
  process.env.AGILE_STUDIO_TOKEN_URL = "https://pega.example.com/prweb/PRRestService/oauth2/v1/token";
  process.env.AGILE_STUDIO_CLIENT_ID = "test-client-id";
  process.env.AGILE_STUDIO_CLIENT_SECRET = "test-client-secret";
  delete process.env.AGILE_STUDIO_EPIC_CASE_TYPE;
  delete process.env.AGILE_STUDIO_STORY_CASE_TYPE;
  delete process.env.AGILE_STUDIO_FIELD_TITLE;
  delete process.env.AGILE_STUDIO_FIELD_STATUS;
  delete process.env.AGILE_STUDIO_FIELD_SPRINT;
  delete process.env.AGILE_STUDIO_FIELD_POINTS;
  delete process.env.AGILE_STUDIO_BACKLOG_DATA_PAGE;
  delete process.env.AGILE_STUDIO_BACKLOG_PROJECT_PARAM;
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Every test fetches a token first (call #1), then makes its own API call (call #2) — this stubs both in order. */
function stubTokenThen(apiResponse: Response) {
  const fetchMock = vi.mocked(fetch);
  fetchMock.mockResolvedValueOnce(jsonResponse({ access_token: "tok-1", expires_in: 3600 }));
  fetchMock.mockResolvedValueOnce(apiResponse);
  return fetchMock;
}

describe("RealAgileStudioClient", () => {
  it("publishEpic POSTs to /api/v1/cases with the configured case type and bearer token", async () => {
    const fetchMock = stubTokenThen(jsonResponse({ ID: "EPIC-REF-123" }));
    const client = new RealAgileStudioClient();

    const result = await client.publishEpic({ epicId: "epic-1", title: "Authentication" });

    expect(result).toEqual({ ref: "EPIC-REF-123" });
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://pega.example.com/prweb/PRRestService/api/v1/cases");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok-1");
    expect(JSON.parse(init!.body as string)).toEqual({
      caseTypeID: "AgileStudio-Work-Epic",
      content: { Title: "Authentication", SourceEpicId: "epic-1" },
    });
  });

  it("publishStory uses the story case type", async () => {
    stubTokenThen(jsonResponse({ ID: "STORY-REF-456" }));
    const client = new RealAgileStudioClient();

    const result = await client.publishStory({ storyId: "story-1", title: "Sign in" });

    expect(result).toEqual({ ref: "STORY-REF-456" });
  });

  it("honors AGILE_STUDIO_EPIC_CASE_TYPE when set", async () => {
    process.env.AGILE_STUDIO_EPIC_CASE_TYPE = "MyOrg-Work-Epic";
    const fetchMock = stubTokenThen(jsonResponse({ ID: "EPIC-REF-1" }));
    const client = new RealAgileStudioClient();

    await client.publishEpic({ epicId: "epic-1", title: "Authentication" });

    const [, init] = fetchMock.mock.calls[1];
    expect(JSON.parse(init!.body as string).caseTypeID).toBe("MyOrg-Work-Epic");
  });

  it("updateEpic PATCHes the case by ref and never includes sprint/status/points fields (§8 rule 6)", async () => {
    const fetchMock = stubTokenThen(jsonResponse(null, 204));
    const client = new RealAgileStudioClient();

    await client.updateEpic({ epicId: "epic-1", ref: "EPIC-REF-123" });

    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://pega.example.com/prweb/PRRestService/api/v1/cases/EPIC-REF-123");
    expect(init?.method).toBe("PATCH");
    const body = JSON.parse(init!.body as string);
    expect(body).toEqual({ content: { SourceEpicId: "epic-1" } });
    expect(Object.keys(body.content)).not.toEqual(expect.arrayContaining(["Sprint", "Status", "StoryPoints"]));
  });

  it("throws a clear error when the API call fails", async () => {
    stubTokenThen(jsonResponse({ errorDetails: "case type not found" }, 404));
    const client = new RealAgileStudioClient();

    await expect(client.publishEpic({ epicId: "epic-1", title: "X" })).rejects.toThrow(
      "Agile Studio API request failed (404 /api/v1/cases)"
    );
  });
});

describe("RealAgileStudioClient read-back (§6 Outbound)", () => {
  it("fetchWorkItem GETs the case and reads the Agile Studio-owned fields", async () => {
    const fetchMock = stubTokenThen(
      jsonResponse({
        ID: "AS-STORY-1",
        content: { pyStatusWork: "In Progress", Sprint: "Sprint 14", StoryPoints: 5, Title: "Sign in" },
      })
    );
    const client = new RealAgileStudioClient();

    const item = await client.fetchWorkItem({ ref: "AS-STORY-1" });

    expect(item).toEqual({ ref: "AS-STORY-1", status: "In Progress", sprint: "Sprint 14", points: 5 });
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://pega.example.com/prweb/PRRestService/api/v1/cases/AS-STORY-1");
    expect(init?.method).toBe("GET");
  });

  /** §8 rule 7: the read half must not even carry platform-owned content, whatever the remote sends. */
  it("returns no description or acceptance criteria even when the remote supplies them", async () => {
    stubTokenThen(
      jsonResponse({
        ID: "AS-STORY-1",
        content: {
          pyStatusWork: "Open",
          Description: "remote description that must not come across",
          AcceptanceCriteria: "remote AC",
        },
      })
    );
    const client = new RealAgileStudioClient();

    const item = await client.fetchWorkItem({ ref: "AS-STORY-1" });

    expect(Object.keys(item!).sort()).toEqual(["points", "ref", "sprint", "status"]);
    expect(JSON.stringify(item)).not.toContain("remote description");
  });

  it("returns null for a ref the remote no longer has, instead of throwing", async () => {
    stubTokenThen(jsonResponse({ errorDetails: "not found" }, 404));
    const client = new RealAgileStudioClient();

    await expect(client.fetchWorkItem({ ref: "AS-GONE" })).resolves.toBeNull();
  });

  it("still throws on a non-404 failure, which is a real integration fault", async () => {
    stubTokenThen(jsonResponse({ errorDetails: "boom" }, 500));
    const client = new RealAgileStudioClient();

    await expect(client.fetchWorkItem({ ref: "AS-1" })).rejects.toThrow("Agile Studio API request failed (500");
  });

  it("parses story points reported as a string, which Pega does for numeric properties", async () => {
    stubTokenThen(jsonResponse({ ID: "AS-1", content: { StoryPoints: "8" } }));
    const client = new RealAgileStudioClient();

    const item = await client.fetchWorkItem({ ref: "AS-1" });

    expect(item?.points).toBe(8);
  });

  it("treats empty strings and unparseable points as absent, not as 0 or NaN", async () => {
    stubTokenThen(jsonResponse({ ID: "AS-1", content: { Sprint: "   ", StoryPoints: "not-a-number" } }));
    const client = new RealAgileStudioClient();

    const item = await client.fetchWorkItem({ ref: "AS-1" });

    expect(item?.sprint).toBeNull();
    expect(item?.points).toBeNull();
  });

  it("honors the configurable field names, which are the org-specific half", async () => {
    process.env.AGILE_STUDIO_FIELD_STATUS = "WorkStatus";
    process.env.AGILE_STUDIO_FIELD_SPRINT = "IterationName";
    process.env.AGILE_STUDIO_FIELD_POINTS = "Estimate";
    stubTokenThen(
      jsonResponse({ ID: "AS-1", content: { WorkStatus: "Resolved", IterationName: "It 3", Estimate: 13 } })
    );
    const client = new RealAgileStudioClient();

    const item = await client.fetchWorkItem({ ref: "AS-1" });

    expect(item).toEqual({ ref: "AS-1", status: "Resolved", sprint: "It 3", points: 13 });
  });
});

describe("RealAgileStudioClient backlog listing (EPIC 1 Seed)", () => {
  it("reads a data page and maps pxResults, classifying by case type", async () => {
    const fetchMock = stubTokenThen(
      jsonResponse({
        pxResults: [
          { pzInsKey: "AS-E-1", pxObjClass: "AgileStudio-Work-Epic", Title: "Authentication", pyStatusWork: "Open" },
          { pzInsKey: "AS-S-1", pxObjClass: "AgileStudio-Work-Story", Title: "Sign in", StoryPoints: "3" },
        ],
      })
    );
    const client = new RealAgileStudioClient();

    const items = await client.listBacklog({ projectRef: "PROJ-7" });

    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://pega.example.com/prweb/PRRestService/api/v1/data/D_WorkItemList?ProjectID=PROJ-7");
    expect(init?.method).toBe("GET");
    expect(items).toEqual([
      { ref: "AS-E-1", objectType: "Epic", title: "Authentication", status: "Open", sprint: null, points: null },
      { ref: "AS-S-1", objectType: "UserStory", title: "Sign in", status: null, sprint: null, points: 3 },
    ]);
  });

  it("skips rows whose case type is neither an epic nor a story", async () => {
    stubTokenThen(
      jsonResponse({
        pxResults: [
          { pzInsKey: "AS-B-1", pxObjClass: "AgileStudio-Work-Bug", Title: "Crash on save" },
          { pzInsKey: "AS-S-1", pxObjClass: "AgileStudio-Work-Story", Title: "Sign in" },
        ],
      })
    );
    const client = new RealAgileStudioClient();

    const items = await client.listBacklog({ projectRef: "PROJ-7" });

    expect(items.map((i) => i.ref)).toEqual(["AS-S-1"]);
  });

  it("skips rows with no usable ref or no title", async () => {
    stubTokenThen(
      jsonResponse({
        pxResults: [
          { pxObjClass: "AgileStudio-Work-Story", Title: "No ref" },
          { pzInsKey: "AS-S-2", pxObjClass: "AgileStudio-Work-Story", Title: "   " },
          { pzInsKey: "AS-S-3", pxObjClass: "AgileStudio-Work-Story", Title: "Keeps this one" },
        ],
      })
    );
    const client = new RealAgileStudioClient();

    const items = await client.listBacklog({ projectRef: "PROJ-7" });

    expect(items.map((i) => i.ref)).toEqual(["AS-S-3"]);
  });

  it("returns an empty list when the data page has no results", async () => {
    stubTokenThen(jsonResponse({}));
    const client = new RealAgileStudioClient();

    await expect(client.listBacklog({ projectRef: "PROJ-7" })).resolves.toEqual([]);
  });

  it("honors the configurable data page and project parameter", async () => {
    process.env.AGILE_STUDIO_BACKLOG_DATA_PAGE = "D_MyBacklog";
    process.env.AGILE_STUDIO_BACKLOG_PROJECT_PARAM = "ProjectKey";
    const fetchMock = stubTokenThen(jsonResponse({ pxResults: [] }));
    const client = new RealAgileStudioClient();

    await client.listBacklog({ projectRef: "PROJ-7" });

    expect(fetchMock.mock.calls[1][0]).toBe(
      "https://pega.example.com/prweb/PRRestService/api/v1/data/D_MyBacklog?ProjectKey=PROJ-7"
    );
  });
});
