// Executable proposal. Construct once per host and use a fresh local map per Markdown subtree.
const { createElement } = require("react");
const {
  getMarkdownFenceLanguage: languageOf,
} = require("../../../packages/app/src/components/markdown/fence/language.ts");

function createRegistry({ MermaidFence, HighlightedCodeBlock }) {
  const builtins = new Map([["mermaid", MermaidFence]]);
  const globals = new Map();
  function addMarkdownFenceRenderer({ languages, Component }) {
    const keys = new Set(languages.map(languageOf));
    if (!keys.size || keys.has(null)) throw new Error("Missing fence language");
    // Retain competing registrations so unloading the first reveals the next.
    const registration = { Component };
    for (const key of keys) {
      const queue = globals.get(key) ?? [];
      queue.push(registration);
      globals.set(key, queue);
    }
    return () => {
      for (const key of keys) {
        const rest = globals.get(key)?.filter((entry) => entry !== registration);
        if (rest?.length) globals.set(key, rest);
        else globals.delete(key);
      }
    };
  }
  function Fence({ info, local, ...props }) {
    const language = languageOf(info);
    const custom = local?.get(language) ?? globals.get(language)?.[0].Component;
    if (custom) return createElement(custom, { ...props, language });
    const builtin = builtins.get(language);
    if (builtin) return createElement(builtin, props);
    const { phase, ...stylesAndCode } = props;
    return createElement(HighlightedCodeBlock, { ...stylesAndCode, language });
  }
  return { addMarkdownFenceRenderer, Fence };
}
module.exports = { createRegistry };
