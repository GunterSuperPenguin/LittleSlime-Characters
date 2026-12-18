import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import {
  defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer, schema as commonmark,
} from "prosemirror-markdown";
import { Schema, type MarkSpec, type NodeSpec } from "prosemirror-model";
import { defaultUrlTransform } from "react-markdown";

// Keep definitions in place, including those without a reference yet.
const tokenizer = new MarkdownIt({ html: false, linkify: true })
  .use(footnote)
  .disable(["footnote_inline", "footnote_tail"]);

// Match the reader's plain <u> extension without turning on raw HTML.
tokenizer.inline.ruler.before("html_inline", "underline", (state, silent) => {
  const open = state.src.startsWith("<u>", state.pos);
  if (!open && !state.src.startsWith("</u>", state.pos)) return false;
  if (!silent) state.push(open ? "underline_open" : "underline_close", "u", open ? 1 : -1);
  state.pos += open ? 3 : 4;
  return true;
});

tokenizer.core.ruler.after("inline", "tasks", (state) => {
  state.tokens.forEach((token, index) => {
    if (token.type !== "inline" || state.tokens[index - 2]?.type !== "list_item_open") return;
    const first = token.children?.[0];
    if (first?.type !== "text" || !/^\[[ xX]\] /.test(token.content)) return;
    const task = new state.Token("task", "input", 0);
    task.attrSet("checked", first.content[1] === " " ? "no" : "yes");
    first.content = first.content.slice(4);
    token.children?.unshift(task);
  });
});

const extraNodes: Record<string, NodeSpec> = {
  footnote_ref: {
    inline: true, group: "inline", attrs: { label: {} },
    toDOM: (node) => ["sup", node.attrs.label],
  },
  footnote: {
    content: "block+", group: "block", attrs: { label: {} },
    toDOM: (node) => ["aside", { class: "markdown-footnote" },
      ["sup", { contenteditable: "false" }, node.attrs.label], ["div", 0]],
  },
  task: {
    inline: true, group: "inline", attrs: { checked: {} },
    toDOM: (node) => ["input", { type: "checkbox", checked: node.attrs.checked || null, disabled: true }],
  },
  table: {
    content: "row+", group: "block", isolating: true,
    toDOM: () => ["table", ["tbody", 0]], parseDOM: [{ tag: "table" }],
  },
  row: {
    content: "cell+", toDOM: () => ["tr", 0], parseDOM: [{ tag: "tr" }],
  },
  cell: {
    content: "inline*", isolating: true,
    attrs: { header: { default: false }, align: { default: null } },
    toDOM: (node) => [node.attrs.header ? "th" : "td", { align: node.attrs.align }, 0],
    parseDOM: [{ tag: "td" }, { tag: "th", attrs: { header: true } }],
  },
};

const extraMarks: Record<string, MarkSpec> = {
  underline: {
    toDOM: () => ["u", 0],
    parseDOM: [{ tag: "u" }, { style: "text-decoration=underline" }],
  },
  strike: {
    toDOM: () => ["del", 0],
    parseDOM: [{ tag: "del" }, { tag: "s" }, { tag: "strike" }, { style: "text-decoration=line-through" }],
  },
};

// Apply the reader's URL policy to pasted links and images as well.
export const schema = new Schema({
  nodes: commonmark.spec.nodes.append(extraNodes).update("image", {
    ...commonmark.nodes.image.spec,
    toDOM: ({ attrs }) => ["img", { ...attrs, src: defaultUrlTransform(attrs.src) }],
  }),
  marks: commonmark.spec.marks.addBefore("code", "underline", extraMarks.underline)
    .addBefore("code", "strike", extraMarks.strike)
    .update("link", {
      ...commonmark.marks.link.spec,
      toDOM: ({ attrs }) => ["a", { ...attrs, href: defaultUrlTransform(attrs.href) }, 0],
    }),
});

export const markdownParser = new MarkdownParser(schema, tokenizer, {
  ...defaultMarkdownParser.tokens,
  underline: { mark: "underline" },
  s: { mark: "strike" },
  softbreak: { node: "hard_break" },
  footnote_ref: { node: "footnote_ref", getAttrs: (token) => ({ label: token.meta?.label }) },
  footnote_reference: { block: "footnote", getAttrs: (token) => ({ label: token.meta?.label }) },
  task: { node: "task", getAttrs: (token) => ({ checked: token.attrGet("checked") === "yes" }) },
  table: { block: "table" },
  thead: { ignore: true },
  tbody: { ignore: true },
  tr: { block: "row" },
  th: { block: "cell", getAttrs: (token) => ({ header: true, align: token.attrGet("style")?.toString().split(":")[1] }) },
  td: { block: "cell", getAttrs: (token) => ({ align: token.attrGet("style")?.toString().split(":")[1] }) },
});

export const markdownSerializer = new MarkdownSerializer({
  ...defaultMarkdownSerializer.nodes,
  bullet_list(state, node) {
    state.renderList(node, "  ", () => "- ");
  },
  footnote_ref(state, node) {
    state.write(`[^${node.attrs.label}]`);
  },
  footnote(state, node) {
    state.wrapBlock("    ", `[^${node.attrs.label}]: `, node, () => state.renderContent(node));
  },
  task(state, node) {
    state.write(node.attrs.checked ? "[x] " : "[ ] ");
  },
  table(state, table) {
    table.forEach((row, _, index) => {
      state.write("|");
      row.forEach((cell) => {
        state.write(" ");
        state.renderInline(cell, false);
        state.write(" |");
      });
      state.ensureNewLine();
      if (index === 0) {
        state.write("|");
        row.forEach(({ attrs: { align } }) => {
          state.write(align === "center" ? ":---:|" : align === "right" ? "---:|" : align === "left" ? ":---|" : "---|");
        });
        state.ensureNewLine();
      }
    });
    state.closeBlock(table);
  },
}, {
  ...defaultMarkdownSerializer.marks,
  underline: { open: "<u>", close: "</u>", mixable: true },
  strike: { open: "~~", close: "~~", mixable: true, expelEnclosingWhitespace: true },
}, { escapeExtraCharacters: /[<|]/g });
