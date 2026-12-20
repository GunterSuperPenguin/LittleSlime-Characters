import MarkdownIt, { type Token } from "markdown-it";
import footnote from "markdown-it-footnote";
import {
  defaultMarkdownParser, defaultMarkdownSerializer, MarkdownParser, MarkdownSerializer, schema as commonmark,
} from "prosemirror-markdown";
import { Schema, type MarkSpec, type NodeSpec } from "prosemirror-model";
import { defaultUrlTransform } from "react-markdown";
import { alignmentMarker, lineAlignmentPattern } from "./markdown-alignment";

// Keep definitions in place, including those without a reference yet.
const tokenizer = new MarkdownIt({ html: false, linkify: true })
  .use(footnote)
  .disable(["footnote_inline", "footnote_tail"]);

// Read line layout before tokenizing inline content. Literal comments escaped
// by the serializer and comments inside inline code remain ordinary text.
tokenizer.core.ruler.before("inline", "line_alignment", (state) => {
  state.tokens.forEach((token, index) => {
    if (token.type !== "inline" && token.type !== "fence") return;
    const fence = token.type === "fence";
    const source = fence ? token.info : token.content;
    const match = lineAlignmentPattern.exec(source);
    if (!match) return;
    // Escaped backslashes come in pairs. A remaining one escapes the comment.
    let start = match.index;
    while (source[start - 1] === "\\") start--;
    if ((match.index - start) % 2) return;
    if (fence) token.info = source.slice(0, match.index).trimEnd();
    else token.content = source.slice(0, match.index);
    const block = fence ? token : state.tokens[index - 1];
    block.attrSet("textAlign", match[1]);
  });
});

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
    attrs: { header: { default: false }, align: { default: null }, textAlign: { default: null } },
    toDOM: (node) => [node.attrs.header ? "th" : "td", { align: node.attrs.textAlign ?? node.attrs.align }, 0],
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

function alignable(spec: NodeSpec): NodeSpec {
  return {
    ...spec,
    attrs: { ...spec.attrs, textAlign: { default: null } },
    toDOM(node) {
      const dom = spec.toDOM!(node);
      if (!node.attrs.textAlign || !Array.isArray(dom)) return dom;
      const style = { style: `text-align: ${node.attrs.textAlign}` };
      if (dom[1] === 0) return [dom[0], style, 0];
      return [dom[0], { ...dom[1], ...style }, dom[2]];
    },
  };
}

// Apply the reader's URL policy to pasted links and images as well.
export const schema = new Schema({
  nodes: commonmark.spec.nodes.append(extraNodes)
    .update("paragraph", alignable(commonmark.nodes.paragraph.spec))
    .update("heading", alignable(commonmark.nodes.heading.spec))
    .update("code_block", alignable(commonmark.nodes.code_block.spec))
    .update("image", {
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

function cellAttrs(token: Token) {
  return {
    header: token.tag === "th",
    align: token.attrGet("style")?.toString().split(":")[1],
    textAlign: token.attrGet("textAlign"),
  };
}

export const markdownParser = new MarkdownParser(schema, tokenizer, {
  ...defaultMarkdownParser.tokens,
  paragraph: { block: "paragraph", getAttrs: (token) => ({ textAlign: token.attrGet("textAlign") }) },
  heading: { block: "heading", getAttrs: (token) => ({ level: Number(token.tag.slice(1)), textAlign: token.attrGet("textAlign") }) },
  fence: { block: "code_block", getAttrs: (token) => ({ params: token.info, textAlign: token.attrGet("textAlign") }) },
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
  th: { block: "cell", getAttrs: cellAttrs },
  td: { block: "cell", getAttrs: cellAttrs },
});

export const markdownSerializer = new MarkdownSerializer({
  ...defaultMarkdownSerializer.nodes,
  paragraph(state, node) {
    state.renderInline(node);
    state.write(alignmentMarker(node.attrs.textAlign));
    state.closeBlock(node);
  },
  heading(state, node) {
    state.write("#".repeat(node.attrs.level) + " ");
    state.renderInline(node, false);
    state.write(alignmentMarker(node.attrs.textAlign));
    state.closeBlock(node);
  },
  code_block(state, node, parent, index) {
    const { params, textAlign } = node.attrs;
    const info = textAlign ? `${params} ${alignmentMarker(textAlign)}` : params;
    const block = node.type.create({ params: info }, node.content);
    defaultMarkdownSerializer.nodes.code_block(state, block, parent, index);
  },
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
        state.write(alignmentMarker(cell.attrs.textAlign) + " |");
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
