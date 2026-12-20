const assert = require("node:assert/strict");
const { createElement: h } = require("react");
const { renderToStaticMarkup: render } = require("react-dom/server");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const ts = require("typescript");
const { createRegistry } = require("./registry.cjs");
const root = resolve(__dirname, "../../../packages/app/src/components/markdown/fence");

// Exercise the fork's actual JSX dispatch and Mermaid wrapper. Replace the two platform
// views at their boundary so no native build, browser or diagram webview is needed.
function loadComponent(file, imports) {
  const { outputText } = ts.transpileModule(readFileSync(resolve(root, file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("exports", "require", outputText)(exports, (id) => imports[id] ?? require(id));
  return exports;
}
function MermaidFenceHost({ code, phase }) {
  const model = require(resolve(root, "mermaid/render-model.ts")).createMermaidRenderModel({
    source: code,
    phase,
    colorScheme: "light",
    rejected: false,
    cached: null,
  });
  return "diagram/" + model.phase + "/" + model.source;
}
const mermaid = loadComponent("mermaid/index.tsx", { "./host": { MermaidFenceHost } });
const highlighted = {
  HighlightedCodeBlock: ({ language, code }) => "code/" + language + "/" + code,
};
const { MarkdownFenceBlock: Baseline } = loadComponent("index.tsx", {
  "./language": require(resolve(root, "language.ts")),
  "./mermaid": mermaid,
  "@/components/highlighted-code-block": highlighted,
});
function fixture() {
  const registry = createRegistry({ ...mermaid, ...highlighted });
  const calls = [];
  function register(languages, name) {
    return registry.addMarkdownFenceRenderer({
      languages,
      Component: ({ language, code }) => {
        calls.push(language);
        return name + "/" + code;
      },
    });
  }
  return { ...registry, calls, register };
}
function check() {
  const { Fence, register, calls } = fixture();
  const draw = (Component, info, local, phase = "complete") =>
    render(
      h(Component, { info, local, phase, code: "graph TD", textStyle: {}, inheritedStyles: {} }),
    );
  for (const phase of ["streaming", "complete"]) {
    for (const info of [
      null,
      "",
      "js",
      "py",
      "ts",
      "Mermaid title",
      "constructor",
      "__proto__",
      "paseo-test",
    ]) {
      const output = draw(Fence, info, undefined, phase);
      // The old plain-object lookup also matches inherited properties. Treat these as code.
      if (info === "constructor" || info === "__proto__")
        assert.equal(output, "code/" + info + "/graph TD");
      else assert.equal(output, draw(Baseline, info, undefined, phase));
    }
  }
  const remove = register(["js", "javascript"], "custom");
  const removeSecond = register(["js"], "second");
  const local = new Map([["js", () => "local"]]);
  assert.equal(draw(Fence, "JS meta", local), "local");
  assert.deepEqual(calls, []);
  assert.equal(draw(Fence, "JS meta"), "custom/graph TD");
  assert.equal(draw(Fence, "javascript"), "custom/graph TD");
  for (const info of ["py", "ts", "jsx", "mermaid"])
    assert.equal(draw(Fence, info), draw(Baseline, info));
  remove();
  remove();
  assert.equal(draw(Fence, "js"), "second/graph TD");
  removeSecond();
  assert.equal(draw(Fence, "js"), draw(Baseline, "js"));
  const restore = register(["mermaid"], "alternate");
  assert.equal(draw(Fence, "mermaid"), "alternate/graph TD");
  restore();
  assert.equal(draw(Fence, "mermaid"), "diagram/complete/graph TD");
  register(["ui", "app"], "genui");
  const next = "| 1 | Inspect |";
  const mixed = render(
    h(
      "article",
      null,
      "Intro",
      h(Fence, { info: "ui", code: "Card" }),
      h(Fence, { info: "app", code: "App" }),
      next,
    ),
  );
  assert.equal(mixed, "<article>Introgenui/Cardgenui/App" + next + "</article>");
  console.log(
    "PASS: fallback parity, scope, selective overrides, cleanup, Mermaid and mixed content",
  );
}
if (require.main === module) check();
module.exports = { fixture, Baseline };
