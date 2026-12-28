import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { readPlugin } from "../src/plugin.ts";
import { temporaryDirectory } from "./temporary-project.ts";

/** Makes a folder with these files, and returns it. */
function createFolder(context: TestContext, files: Record<string, string>): string {
  const folder = temporaryDirectory(context);
  mkdirSync(join(folder, ".claude-plugin"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
}

const MANIFEST = ".claude-plugin/plugin.json";
const SERVERS = { server: { command: "cat" } };
const NAMED_65 = JSON.stringify({ name: "a".repeat(65) });

test("reads a plugin's name and version", (context) => {
  const folder = createFolder(context, { [MANIFEST]: '{"name":"my-plugin","version":"1.2.0"}' });
  assert.deepEqual(readPlugin(folder), { name: "my-plugin", version: "1.2.0", directory: folder });
});

test("a plugin needs no version", (context) => {
  const folder = createFolder(context, { [MANIFEST]: '{"name":"my-plugin"}' });
  assert.equal(readPlugin(folder).version, null);
});

const refused = [
  { title: "no manifest", files: {}, message: /Lab needs a \.claude-plugin\/plugin\.json in / },
  { title: "a broken manifest", manifest: '{"name":', message: /plugin\.json isn't valid JSON: / },
  { title: "an empty manifest", manifest: "", message: /plugin\.json isn't valid JSON: / },
  { title: "a manifest that is a list", manifest: "[]", message: /name.*not undefined/ },
  { title: "no name", manifest: "{}", message: /name.*not undefined/ },
  { title: "a space in its name", manifest: '{"name":"my plugin"}', message: /not "my plugin"/ },
  { title: "a path as its name", manifest: '{"name":"../out"}', message: /not "\.\.\/out"/ },
  { title: "a name of 65 characters", manifest: NAMED_65, message: /up to 64 letters/ },
  { title: "the name plain", manifest: '{"name":"plain"}', message: /can't be called plain/ },
];

for (const { title, manifest, message } of refused) {
  test(`refuses a plugin with ${title}`, (context) => {
    const files = manifest === undefined ? {} : { [MANIFEST]: manifest };
    assert.throws(() => readPlugin(createFolder(context, files)), message);
  });
}

test("accepts a plugin with a name of 64 characters", (context) => {
  const name = "a".repeat(64);
  const folder = createFolder(context, { [MANIFEST]: JSON.stringify({ name }) });
  assert.equal(readPlugin(folder).name, name);
});

test("refuses a plugin whose manifest is a folder", (context) => {
  const folder = createFolder(context, {});
  mkdirSync(join(folder, MANIFEST));
  assert.throws(() => readPlugin(folder), /plugin\.json can't be read: EISDIR/);
});

test("refuses a plugin that isn't there", () => {
  assert.throws(() => readPlugin("/nowhere"), /there is no folder \/nowhere/);
});

const withServers = [
  { title: ".mcp.json", files: { ".mcp.json": JSON.stringify({ mcpServers: SERVERS }) } },
  { title: ".mcp.json without a heading", files: { ".mcp.json": JSON.stringify(SERVERS) } },
  { title: "a .mcp.json that can't be read", files: { ".mcp.json": "{" } },
  { title: "the manifest", mcpServers: SERVERS },
  { title: "a file that the manifest names", mcpServers: "./servers.json" },
  { title: "a bundle", mcpServers: "./server.mcpb" },
  { title: "a list", mcpServers: ["./servers.json"] },
];

for (const { title, files = {}, mcpServers } of withServers) {
  test(`refuses a plugin with MCP servers in ${title}`, (context) => {
    const manifest = JSON.stringify({ name: "my-plugin", mcpServers });
    const folder = createFolder(context, { [MANIFEST]: manifest, ...files });
    assert.throws(() => readPlugin(folder), /my-plugin has MCP servers.*Lab can't start/);
  });
}

const withLanguageServer = [
  { title: ".lsp.json", files: { ".lsp.json": JSON.stringify(SERVERS) } },
  { title: "a .lsp.json that can't be read", files: { ".lsp.json": "{" } },
  { title: ".lsp.json only", files: { ".lsp.json": JSON.stringify(SERVERS) }, lspServers: {} },
  { title: "the manifest", lspServers: SERVERS },
  { title: "a file that the manifest names", lspServers: "./servers.json" },
  { title: "a list", lspServers: ["./servers.json"] },
];

for (const { title, files = {}, lspServers } of withLanguageServer) {
  test(`refuses a plugin with a language server in ${title}`, (context) => {
    const manifest = JSON.stringify({ name: "my-plugin", lspServers });
    const folder = createFolder(context, { [MANIFEST]: manifest, ...files });
    assert.throws(() => readPlugin(folder), /my-plugin has a language server.*Lab can't start/);
  });
}

const withoutServers = [
  { title: "an empty .mcp.json", files: { ".mcp.json": "{}" } },
  { title: "an empty heading", files: { ".mcp.json": '{"mcpServers":{}}' } },
  { title: "an empty .lsp.json", files: { ".lsp.json": "{}" } },
  { title: "none in its manifest", files: {}, mcpServers: {}, lspServers: {} },
  { title: "an empty list in its manifest", files: {}, mcpServers: [] },
];

for (const { title, files, mcpServers, lspServers } of withoutServers) {
  test(`accepts a plugin with ${title}`, (context) => {
    const manifest = JSON.stringify({ name: "my-plugin", mcpServers, lspServers });
    const folder = createFolder(context, { [MANIFEST]: manifest, ...files });
    assert.equal(readPlugin(folder).name, "my-plugin");
  });
}
