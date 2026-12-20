// Run only with trusted plugin entry points. This is a headless test, not a sandbox.

const { createHash } = require("node:crypto");

const { build } = require("rolldown");

const stub = new Proxy(() => stub, {
  get(_, key) {
    return key === "then" ? undefined : stub;
  },
});
function dependency(id) {
  if (["react", "react/jsx-runtime", "zod", "@getpaseo/plugin"].includes(id)) return require(id);
  if (id === "@getpaseo/plugin/client/ui") return { Markdown: HostMarkdown };
  return stub;
}
async function load(id, input) {
  const {
    output: [{ code }],
  } = await build({
    input,
    external: /^[^./\\][^:]/,
    output: { format: "cjs", codeSplitting: false, exports: "named" },
    logLevel: "silent",
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", code)(dependency, mod, mod.exports);
  const timelineTransformers = [];
  const renderers = new Map();
  const client = new Proxy(
    {
      rpc: async (c) => {
        if (c.name === "settings.graph-tables.read")
          return { status: "ready", values: { upgradeMarkdownTables: true } };
        return {
          status: "ready",
          values: { preferences: { assistantMarkdown: true }, legacyMigrated: true },
          faces: [],
        };
      },
      addTimelineTransformer(t) {
        timelineTransformers.push(t);
        return () => {
          const i = timelineTransformers.indexOf(t);
          if (i >= 0) timelineTransformers.splice(i, 1);
        };
      },
      addTimelineRenderer(r) {
        renderers.set(r.kind, r.Component);
        return () => renderers.delete(r.kind);
      },
    },
    { get: (o, k) => o[k] ?? stub },
  );
  const dispose = mod.exports.default(client);
  await new Promise(setImmediate);
  console.log(
    id,
    createHash("sha256").update(code).digest("hex").slice(0, 12),
    timelineTransformers.filter((t) => t.query.itemType === "assistant_message").length,
  );
  assert.equal(
    timelineTransformers.filter((t) => t.query.itemType === "assistant_message").length,
    1,
  );
  return { id, timelineTransformers, renderers, dispose };
}
const { transformTimelineItem } = require("../../../packages/app/src/plugins/timeline/model.ts");

const { fixture, Baseline } = require("./proof.cjs");
const { createElement: h } = require("react");
const { renderToStaticMarkup: render } = require("react-dom/server");
const assert = require("node:assert/strict");
let active;
function HostMarkdown({ children, phase = "complete" }) {
  // Only the single, closed fence in these controlled inputs. Production retains Paseo's parser.
  const match = /~~~([\w-]+)\n([^\n]+)\n~~~/.exec(children.replaceAll("```", "~~~"));
  assert.ok(match);
  return h(active, { info: match[1], code: match[2], phase, inheritedStyles: {}, textStyle: {} });
}
async function main() {
  const paths = JSON.parse(process.env.FENCE_PLUGINS);
  const plugins = {};
  for (const id of ["genui", "beautiful-chat", "better-paseo", "agent-graph-tables"]) {
    assert.ok(paths[id], id);
    plugins[id] = await load(id, paths[id]);
  }
  const { register, Fence, calls } = fixture();
  const messages = {
    js: "const x=1",
    ui: 'Text("hello")',
    mermaid: "graph TD",
    "paseo-test": "hello",
    py: "x=1",
  };
  const groups = Object.values(plugins).map((p) => [p]);
  const pair = [plugins["better-paseo"], plugins["beautiful-chat"]];
  groups.push(pair, [...pair].reverse(), [...pair, plugins.genui], [plugins.genui, ...pair]);
  function replay(Component, enabled) {
    active = Component;
    const snapshots = [];
    for (const group of groups)
      for (const phase of ["streaming", "complete"])
        for (const [lang, source] of Object.entries(messages)) {
          const graph = group[0].id === "agent-graph-tables";
          const text =
            "before\n\n```" +
            lang +
            "\n" +
            source +
            "\n```\n\nafter" +
            (graph ? "\n\n<<paseo-view:v_12345>>" : "");
          const input = {
            item: { type: "assistant_message", text, messageId: "m" },
            phase,
            sourceId: "m",
            plugins: group,
          };
          const start = calls.length;
          const rows = transformTimelineItem(input);
          snapshots.push(rows);
          for (const row of rows ?? [])
            assert.ok(group.find((p) => p.id === row.pluginId).renderers.has(row.kind));
          if (phase === "complete") {
            const expected = group.find(
              (p) =>
                ({
                  "agent-graph-tables": true,
                  genui: lang === "ui",
                  "better-paseo": lang !== "ui",
                  "beautiful-chat": !["ui", "mermaid"].includes(lang),
                })[p.id],
            );
            assert.equal(rows?.[0]?.pluginId, expected?.id, group[0].id + "/" + lang);
          }
          // Opaque plugin rows stay opaque. Mount the real graph plugin's host-delegating segment.
          const segment = rows?.find(
            (row) => row.kind === "gt-markdown" && row.data.text.includes("```"),
          );
          if (graph) assert.ok(segment);
          if (!rows || segment) {
            const result = render(
              segment
                ? h(group[0].renderers.get(segment.kind), { item: segment })
                : h(HostMarkdown, { phase }, text),
            );
            const overrides = enabled && ["js", "mermaid", "paseo-test"].includes(lang);
            assert.equal(result.startsWith("fixture/"), overrides);
            assert.equal(calls.length - start, Number(overrides));
          } else assert.equal(calls.length, start);
        }
    return snapshots;
  }
  const before = replay(Baseline, false);
  assert.deepEqual(replay(Fence, false), before);
  const dispose = ["js", "mermaid", "paseo-test"].map((lang) => register([lang], "fixture"));
  assert.deepEqual(replay(Fence, true), before);
  assert.equal(calls.length, 14);
  dispose.forEach((remove) => remove());
  assert.deepEqual(replay(Fence, false), before);
  console.log(
    "PASS",
    before.length,
    "timeline cases per pass,",
    calls.length,
    "fixture invocations",
  );
  for (const p of Object.values(plugins)) if (typeof p.dispose === "function") p.dispose();
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
