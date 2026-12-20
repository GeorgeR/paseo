# Let plugins render individual Markdown fences

**Proposed for GeorgeR/paseo** · Base `5d35a95` · [Related upstream discussion #8822](https://github.com/getpaseo/paseo/discussions/8822)

A plugin that renders a chart or interactive card currently has to claim an entire assistant message. The first timeline transformer to return a result wins. That makes unrelated features compete for a single message. Keep timeline ownership unchanged and resolve each fenced block when Paseo renders Markdown.

## Proposed client contract

```tsx
// A GenUI-style plugin registers once per client host. Dispose on unload.
const dispose = client.addMarkdownFenceRenderer({
  languages: ["ui", "app"],
  Component: InteractiveBlock,
})

// A message renderer keeps its JavaScript presentation within this subtree.
<Markdown fenceRenderers={{ js: MyCode, javascript: MyCode }}>
  {item.data.text}
</Markdown>
```

For each fence, lowercase the first word of its info string. Match exact labels. Register aliases explicitly so `js` never affects `jsx`. Ignore additional metadata for selection and retain the original source for copying. Leave inline backticks, indented code, tables and prose alone.

1. A matching local renderer wins only inside that Markdown subtree. An intentional override must name its languages. A generic code style supplies no override.
2. Otherwise use the first active global registration for this label on the current host. Disposing it reveals the next registration. This tie-break follows timeline ordering and needs no priority numbers.
3. Otherwise use the built-in Mermaid component for `mermaid`, then standard highlighted code for all remaining labels. Unknown or missing languages retain the normal code presentation.

Give each custom component the language, code, message identity, stable fence index, phase and whether the closing delimiter has arrived. A closed fence can appear inside a still-streaming reply. Keep the component key stable as text arrives. Use the registering plugin's runtime, permissions and error boundary. On failure show the built-in version of this fence directly, avoiding a recursive lookup. Invalidate affected views on registration and disposal. Never run a component from another host. Preserve existing restrictions on actions in untrusted content.

## Compatibility and migration

A transformer still receives the entire original item first. A plugin drawing its own UI or using a private parser keeps control. **Existing calls to Paseo Markdown inherit global handlers by default.** That is an observable change when a handler is installed. A plugin that needs its own rendering for a language supplies a local entry. Do not pre-split messages before timeline transformers run.

For example, a local JavaScript handler wins over a global JS handler. A sibling Markdown view uses the global one. Python stays highlighted. If a private parser claims the message, neither handler runs unless that parser delegates a segment to Paseo.

GenUI can feature-detect the API, register only `ui` and `app` on capable hosts and keep its transformer on older hosts. Never register both paths on the same host. Flow-stream can then accept mixed replies, render the preceding Markdown through Paseo and replace the literal Next table once, in place. Its existing mixed-message guard must be updated with the migration. This proposal adds no table syntax or footer and does not resolve competition between two independent whole-message transformers.

## Executable proof and evidence

The proof is isolated from shipping code. It compares the fork's [MarkdownFenceBlock](../../../packages/app/src/components/markdown/fence/index.tsx) against a React implementation of the proposed lookup. Both use the fork's language parser, Mermaid wrapper and render model. Platform views are replaced with output markers. The new resolver uses maps so inherited object keys cannot select a component.

The replay loads unchanged client entry points and runs the fork's [timeline dispatcher](../../../packages/app/src/plugins/timeline/model.ts). Across four passes, all **80 cases per pass** retained identical transformed rows, IDs, payloads and registration-order decisions. The passes cover the original block, empty registry, active JS/Mermaid/custom fixtures, and removal. The active pass produced **14 expected fixture calls**. Each eligible block ran once.

| Plugin             | Observed with the test settings                           | Bundle SHA-256 prefix |
| ------------------ | --------------------------------------------------------- | --------------------- |
| GenUI              | Claimed UI and yielded ordinary code                      | 97bf230cd866          |
| Beautiful Chat     | Claimed JS and yielded UI and Mermaid                     | 9ddf1228a67d          |
| Better Paseo       | Claimed JS and Mermaid and yielded UI                     | 1d957032cece          |
| Agent Graph Tables | Claimed a view token and delegated the preceding Markdown | 8bfafcb5c310          |

The replay covers five labels, two phases and eight plugin configurations including reversed registration order. It mounts the real Graph Tables Markdown segment. Other replacement views remain opaque, so the replay checks ownership and payloads there, not their internal rendering. It uses synthetic settings, a controlled single-fence input and stubs for native services. The mixed-content check uses representative UI, app and table siblings. It does not run the actual migrated GenUI or Next controls.

### Reproduce locally

Use Node 24 and trusted plugin sources only. The replay executes client modules with Node privileges. Use an isolated dependency folder outside the checkout and set `NODE_PATH` to its `node_modules`. No shipping dependency changes are needed.

```sh
npm install --prefix "$DEPS" --ignore-scripts react@19.1.0 react-dom@19.1.0 typescript@5.9.3 rolldown@1.2.14 zod@4.6.7 @getpaseo/plugin@0.14.0
export NODE_PATH="$DEPS/node_modules"
node docs/proposals/markdown-fences/proof.cjs
export FENCE_PLUGINS='{"genui":"/path/to/genui/index.client.tsx","beautiful-chat":"/path/to/beautiful-chat/index.client.tsx","better-paseo":"/path/to/better-paseo/index.client.ts","agent-graph-tables":"/path/to/agent-graph-tables/index.client.tsx"}'
node docs/proposals/markdown-fences/replay.cjs
```

### Before shipping

- Wire registration, disposal and host isolation through the client SDK and plugin runtime. Provide a subtree-local Markdown prop. Share the resolver across assistant and plugin Markdown.
- The fork uses a shared fence block. Current upstream handles web fences and native Mermaid segmentation separately. Route both paths through the same policy while preserving native highlighting and Markdown selection. Keep the API independent of the highlighting engine.
- Run desktop and device tests with private renderers, delegated Markdown, actual GenUI and Flow-stream. Verify a mixed reply shows its UI and inline Next controls once, including after replay and plugin reload.
- Check partial fences, focus and state retention, malformed diagrams, renderer exceptions, host changes and unloading while mounted. No browser, native, full CI or deployment result is implied by this proof.
