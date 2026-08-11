import assert from "node:assert/strict";
import test from "node:test";

const developmentPreviewMeta = /\bname=["']codex-preview["']/i;

test("renders production ASAS metadata", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  const response = await worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type") ?? "",
    /^text\/html\b/i,
  );
  const html = await response.text();
  assert.match(html, /<title>ASAS — Progress System<\/title>/i);
  assert.doesNotMatch(html, developmentPreviewMeta);
});

test("security harness is a server-side 404 without the staging flag and renders with it", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("harness-test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  const request = () => new Request("http://localhost/__security-test", {
    headers: {
      accept: "text/html",
      "oai-authenticated-user-id": "render-test-provider-subject",
      "oai-authenticated-user-email": "render-test@example.com",
    },
  });
  const baseEnv = {
    DB: {},
    BUCKET: {},
    ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) },
  };
  const context = {
    waitUntil() {},
    passThroughOnException() {},
  };

  const productionResponse = await worker.fetch(
    request(),
    { ...baseEnv, ASAS_SECURITY_HARNESS_ENABLED: "false" },
    context,
  );
  assert.equal(productionResponse.status, 404);

  const stagingResponse = await worker.fetch(
    request(),
    { ...baseEnv, ASAS_SECURITY_HARNESS_ENABLED: "true" },
    context,
  );
  assert.equal(stagingResponse.status, 200);
  assert.match(await stagingResponse.text(), /Two-user security harness/i);
});
