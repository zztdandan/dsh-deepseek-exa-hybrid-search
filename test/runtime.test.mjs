// Offline integration against the installed DSH, not a mocked Cordis context.
// Run with DSH_INSTALL_DIR pointing at the CLI package directory.
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as hybrid from "../lib/index.js";

const installDir = process.env.DSH_INSTALL_DIR;
test("DSH accepts the package on 0.3.0-rc.4 and 0.4.0-rc.1 without exemptions", {
  skip: !installDir && "Set DSH_INSTALL_DIR to the installed CLI directory",
}, async (t) => {
  const require = createRequire(resolve(installDir, "package.json"));
  const { evaluatePluginCompatibility } = await import(pathToFileURL(require.resolve("@deepseek-ai/dsh-app-boot")).href);
  if (!evaluatePluginCompatibility) return t.skip("This DSH predates the compatibility checker");
  const manifest = createRequire(import.meta.url)("../package.json");
  for (const version of ["0.3.0-rc.4", "0.4.0-rc.1"]) {
    assert.equal(evaluatePluginCompatibility(manifest, {}, version), undefined, version);
  }
});

test("installed DSH registers, executes and disposes the hybrid providers", {
  skip: !installDir && "Set DSH_INSTALL_DIR to the installed CLI directory",
}, async (t) => {
  const require = createRequire(resolve(installDir, "package.json"));
  const { Context } = await import(pathToFileURL(require.resolve("@deepseek-ai/cordis")).href);
  // In a pnpm source checkout, dsh-base owns the Web dependency, not the CLI.
  let webEntry;
  try {
    webEntry = require.resolve("@deepseek-ai/dsh-web");
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    const fromBase = createRequire(require.resolve("@deepseek-ai/dsh-base/package.json"));
    webEntry = fromBase.resolve("@deepseek-ai/dsh-web");
  }
  const { default: Web } = await import(pathToFileURL(webEntry).href);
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
