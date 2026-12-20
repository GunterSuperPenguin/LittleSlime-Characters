import assert from "node:assert/strict";
import { after, test } from "node:test";
import { MantineProvider } from "@mantine/core";
import { AllSelection, TextSelection } from "prosemirror-state";
import { redo, undo } from "prosemirror-history";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});
after(() => vite.close());
const { alignLines, createEditorState, selectionAlignment, toggleFormat, isActive } = await vite.ssrLoadModule("/app/components/markdown-editing.ts");
const { markdownParser, markdownSerializer } = await vite.ssrLoadModule("/app/components/markdown-document.ts");
const { readAlignment, withAlignment } = await vite.ssrLoadModule("/app/components/markdown-alignment.ts");
const { MarkdownEditor } = await vite.ssrLoadModule("/app/components/markdown-editor.tsx");
const { MarkdownPreview } = await vite.ssrLoadModule("/app/components/markdown-preview.tsx");
const { Journal } = await vite.ssrLoadModule("/app/features/journal/journal.tsx");

function editor(value, anchor = 1, head = anchor) {
  let state = createEditorState(value);
  function dispatch(tr) {
    state = state.apply(tr);
  }
  dispatch(state.tr.setSelection(TextSelection.create(state.doc, anchor, head)));
  return {
    get state() { return state; },
    get value() { return markdownSerializer.serialize(state.doc); },
    selectAll() { dispatch(state.tr.setSelection(new AllSelection(state.doc))); },
    run(command) { assert.ok(command(state, dispatch)); },
    insert(text) { dispatch(state.tr.insertText(text)); },
  };
}

for (const [format, result] of [
  ["strong", "**word**"],
  ["em", "*word*"],
  ["underline", "<u>word</u>"],
  ["strike", "~~word~~"],
]) {
  test(`${format} toggles a backward selection without exposing syntax`, () => {
    const field = editor("a word b", 7, 3);
    field.run(toggleFormat(format));
    assert.equal(field.state.doc.textContent, "a word b");
    assert.equal(field.value, `a ${result} b`);
    assert.equal(field.state.selection.anchor, 7);
    assert.equal(field.state.selection.head, 3);
    assert.ok(isActive(field.state, format));
    field.run(toggleFormat(format));
    assert.equal(field.value, "a word b");
  });

  test(`${format} at a caret affects subsequent typing and supports undo`, () => {
    const field = editor("");
    field.run(toggleFormat(format));
    assert.equal(field.value, "");
    assert.ok(isActive(field.state, format));
    field.insert("word");
    assert.equal(field.value, result);
    field.run(undo);
    assert.equal(field.value, "");
    field.run(redo);
    assert.equal(field.value, result);
  });
}

test("list controls wrap selected lines, switch type and lift items back into paragraphs", () => {
  const field = editor("one\ntwo\n\nthree", 1, 8);
  field.run(toggleFormat("bullet_list"));
  assert.equal(field.value, "- one\n- two\n\nthree");
  assert.ok(isActive(field.state, "bullet_list"));
  field.run(toggleFormat("ordered_list"));
  assert.equal(field.value, "1. one\n2. two\n\nthree");
  field.run(toggleFormat("ordered_list"));
  assert.equal(field.value, "one\n\ntwo\n\nthree");
});

test("numbered list can start from an empty paragraph", () => {
  const field = editor("");
  field.run(toggleFormat("ordered_list"));
  field.insert("first");
  assert.equal(field.value, "1. first");
});

test("select all switches and removes a list without nesting it", () => {
  const field = editor("one\n\ntwo");
  field.selectAll();
  field.run(toggleFormat("bullet_list"));
  field.selectAll();
  assert.ok(isActive(field.state, "bullet_list"));
  field.run(toggleFormat("ordered_list"));
  assert.equal(field.value, "1. one\n2. two");
  field.selectAll();
  field.run(toggleFormat("ordered_list"));
  assert.equal(field.value, "one\n\ntwo");
});

test("existing formatting, lists, tables, links and code survive a Markdown round trip", () => {
  for (const value of [
    "# Title\n\n***bold italic*** ~~old~~ <u>under</u>",
    "> quote\n\n3. three\n4. four\n   - nested",
    "See here[^note].\n\n[^note]: *Explanation*\n\n    Second paragraph.\n\n[^unused]: Later",
    "- [x] done\n- [ ] pending",
    "| **one** | two |\n| :--- | ---: |\n| 1 | 2 |",
    "[link](https://example.org) and `**literal**`",
    "~~~js\nconst x = '<u>'\n~~~",
  ]) {
    const doc = markdownParser.parse(value);
    doc.check();
    const saved = markdownSerializer.serialize(doc);
    assert.ok(markdownParser.parse(saved).eq(doc), saved);
  }
});

function lines(doc) {
  const result = [];
  doc.descendants((node) => {
    if (node.isTextblock) result.push([node.textContent, node.attrs.textAlign]);
  });
  return result;
}

test("a caret or partial selection aligns only its paragraph and preserves marks and history", () => {
  for (const [anchor, head] of [[6, 6], [7, 9], [9, 6]]) {
    const field = editor("one\n\n**two**\n\nthree", anchor, head);
    const original = field.state.doc;
    field.run(alignLines("center"));
    assert.deepEqual(lines(field.state.doc), [["one", null], ["two", "center"], ["three", null]]);
    assert.equal(field.state.selection.anchor, anchor);
    assert.equal(field.state.selection.head, head);
    assert.equal(selectionAlignment(field.state, "left"), "center");
    assert.ok(markdownParser.parse(field.value).eq(field.state.doc));
    field.run(undo);
    assert.ok(field.state.doc.eq(original));
    field.run(redo);
    field.run(alignLines("left"));
    assert.ok(field.state.doc.eq(original));
  }
});

test("backward selection includes partial lines and excludes an end at the next line start", () => {
  const field = editor("one\n\ntwo\n\nthree\n\nfour", 18, 7);
  field.run(alignLines("right"));
  assert.deepEqual(lines(field.state.doc), [["one", null], ["two", "right"], ["three", "right"], ["four", null]]);
  field.selectAll();
  assert.equal(selectionAlignment(field.state, "left"), undefined);
  field.run(alignLines("justify"));
  assert.ok(lines(field.state.doc).every(([, alignment]) => alignment === "justify"));
});

test("soft and hard breaks isolate lines, including a caret immediately before a break", () => {
  for (const separator of ["\n", "  \n"]) {
    const field = editor(["one", "two", "three"].join(separator), 8);
    field.run(alignLines("right"));
    assert.deepEqual(lines(field.state.doc), [["one", null], ["two", "right"], ["three", null]]);
    assert.equal(field.state.selection.$head.parent.textContent, "two");
    assert.equal(field.state.selection.$head.parentOffset, 3);
    assert.ok(markdownParser.parse(field.value).eq(field.state.doc));
    field.run(undo);
    assert.equal(field.state.selection.head, 8);
    assert.equal(field.state.doc.childCount, 1);
  }
  const field = editor("one\ntwo\nthree", 9, 2);
  field.run(alignLines("center"));
  assert.deepEqual(lines(field.state.doc), [["onetwo", "center"], ["three", null]]);
  assert.equal(field.state.selection.$anchor.parent.textContent, "three");
  assert.equal(field.state.selection.$anchor.parentOffset, 0);
});

test("aligning an empty line keeps the format for subsequent typing", () => {
  const field = editor("");
  field.run(toggleFormat("strong"));
  field.run(alignLines("right"));
  field.insert("word");
  assert.equal(field.value, "**word**<!--line:right-->");
});

test("literal backslashes and escaped layout comments survive an alignment change", () => {
  for (const value of ["path\\\\", "\\<!--line:right-->", "`<!--line:right-->`"]) {
    const field = editor(value);
    assert.equal(selectionAlignment(field.state, "left"), "left");
    field.run(alignLines("center"));
    assert.ok(markdownParser.parse(field.value).eq(field.state.doc), field.value);
  }
});

test("left alignment overrides an inherited layout on a single list item only", () => {
  const field = editor("- one\n  - nested\n- two", 4);
  field.run(alignLines("left", "center"));
  assert.equal(selectionAlignment(field.state, "center"), "left");
  assert.deepEqual(lines(field.state.doc), [["one", "left"], ["nested", null], ["two", null]]);
  const markdown = withAlignment(field.value, "center");
  assert.ok(markdownParser.parse(readAlignment(markdown).body).eq(field.state.doc));
  const html = renderToStaticMarkup(createElement(MarkdownPreview, { markdown }));
  assert.match(html, /<div style="text-align:left">one<\/div>/);
  assert.match(html, /<li>nested<\/li>/);
  assert.match(html, /<li>two<\/li>/);
  assert.doesNotMatch(html, /<!--line:/);
});

test("headings, quoted paragraphs, cells and code lines keep their own alignment after saving", () => {
  for (const [value, position] of [
    ["# title\n\nnext", 2],
    ["> quote\n\nnext", 3],
    ["| a | b |\n|---|---|", 4],
    ["~~~js\nabc\ndef\nghi\n~~~", 6],
  ]) {
    const field = editor(value, position);
    field.run(alignLines("right"));
    const saved = markdownParser.parse(field.value);
    assert.ok(saved.eq(field.state.doc), field.value);
    assert.equal(lines(saved).filter(([, align]) => align === "right").length, 1);
    const html = renderToStaticMarkup(createElement(MarkdownPreview, { markdown: field.value }));
    assert.equal(html.match(/text-align:right/g)?.length, 1, html);
    assert.doesNotMatch(html, /<!--line:/);
  }
});

test("alignment persists in descriptions and stays invisible in the reader", () => {
  const body = "**bold** <u>word</u>\n\n1. one\n2. two";
  assert.equal(withAlignment(body, "left"), body);
  assert.equal(withAlignment("", "right"), "");
  const markdown = withAlignment(body, "center");
  assert.deepEqual(readAlignment(markdown), { alignment: "center", body });
  const html = renderToStaticMarkup(createElement(MarkdownPreview, { markdown }));
  assert.match(html, /text-align:center/);
  assert.match(html, /<strong>bold<\/strong> <u>word<\/u>/);
  assert.match(html, /<ol>/);
  assert.doesNotMatch(html, /<!--align:/);
});

test("shared icon toolbar has both list types, alignment and shortcuts, with fonts only in the journal", () => {
  function render(component, props) {
    return renderToStaticMarkup(createElement(MantineProvider, null, createElement(component, props)));
  }
  const description = render(MarkdownEditor, { label: "Description", value: "**draft**", maxLength: 40 });
  const note = { id: "1", markdown: "**draft**", title: "Test", fontSize: 18, fontFamily: "serif", alignment: "right" };
  const journal = render(Journal, { character: { journal: [note] } });
  for (const html of [description, journal]) {
    const buttons = html.match(/<button\b[^>]*aria-pressed[^>]*>/g);
    assert.equal(buttons.length, 10);
    for (const button of buttons) assert.match(button, /type="button"/);
    for (const key of ["B", "I", "U"]) assert.ok(html.includes(`aria-keyshortcuts="Control+${key}"`));
    assert.doesNotMatch(html, /<textarea|Просмотр|Предпросмотр|\*\*draft\*\*/);
  }
  assert.doesNotMatch(description, /<select/);
  assert.equal(journal.match(/<select\b/g).length, 2);
  assert.match(journal, /font-size:18px/);
  assert.match(journal, /text-align:right/);
});
