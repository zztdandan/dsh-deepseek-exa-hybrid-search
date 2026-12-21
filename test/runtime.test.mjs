// Offline integration against the installed DSH, not a mocked Cordis context.
// Run with DSH_INSTALL_DIR pointing at the CLI package directory.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as hybrid from "../lib/index.js";

const installDir = process.env.DSH_INSTALL_DIR;
test("installed DSH registers, executes and disposes the hybrid providers", {
  skip: !installDir && "Set DSH_INSTALL_DIR to the installed CLI directory",
}, async (t) => {
  const require = createRequire(resolve(installDir, "package.json"));
  const load = (name) => import(pathToFileURL(require.resolve(name)).href);
  const { Context } = await load("@deepseek-ai/cordis");
  const { default: Web } = await load("@deepseek-ai/dsh-web");
  const ctx = new Context();
  t.after(() => ctx.fiber.dispose());
  const webFiber = ctx.plugin(Web, { searchProvider: "hybrid2", fetchProvider: "hybrid2-fetch" });
  await webFiber.await();
  const fiber = ctx.plugin(hybrid, { deepseekApiKey: "test", exaApiKey: "test" });
  await fiber.await();
  assert.deepEqual(ctx.web.listProviders().search.map((p) => p.id), ["hybrid2"]);
  assert.deepEqual(ctx.web.listProviders().fetch.map((p) => p.id), ["hybrid2-fetch"]);

  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  globalThis.fetch = async (url) => new Response(JSON.stringify(
    String(url).endsWith("/contents")
      ? { results: [{ url: "https://example.com/", text: "Test body" }] }
      : { results: [{ url: "https://example.com/", title: "Test result", snippet: "Test snippet" }] },
  ), { headers: { "content-type": "application/json" } });
  assert.ok((await ctx.web.search({ query: "test", maxResults: 2 })).sources.length > 0);
  assert.equal((await ctx.web.fetch({ url: "https://example.com/" })).body.content, "Test body");
  await fiber.dispose();
  assert.deepEqual(ctx.web.listProviders(), { search: [], fetch: [] });
  await assert.rejects(() => ctx.web.search({ query: "test" }), { code: "WEB_PROVIDER_CONFIGURED_MISSING" });
  await assert.rejects(() => ctx.web.fetch({ url: "https://example.com/" }), { code: "WEB_PROVIDER_CONFIGURED_MISSING" });
});
