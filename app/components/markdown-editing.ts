import { baseKeymap, toggleMark } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { liftListItem, sinkListItem, splitListItem, wrapRangeInList } from "prosemirror-schema-list";
import { AllSelection, EditorState, TextSelection, type Command, type Selection } from "prosemirror-state";
import type { TextAlignment } from "./markdown-alignment";
import { markdownParser, schema } from "./markdown-document";

const { nodes, marks } = schema;
type List = "bullet_list" | "ordered_list";
type InlineFormat = "strong" | "em" | "underline" | "strike";
export type Format = InlineFormat | List;

// Ctrl+A selects the document outside its blocks. Use the first and last
// editable positions so an existing list can be switched or unwrapped.
function listSelection({ selection }: EditorState) {
  return selection instanceof AllSelection ? TextSelection.between(selection.$from, selection.$to) : selection;
}

function currentList({ $from, $to }: Selection) {
  for (let depth = $from.sharedDepth($to.pos); depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type === nodes.bullet_list || node.type === nodes.ordered_list) {
      return { node, pos: $from.before(depth) };
    }
  }
}

export function isActive(state: EditorState, format: Format) {
  if (format === "bullet_list" || format === "ordered_list") return currentList(listSelection(state))?.node.type === nodes[format];
  const { empty, $from, from, to } = state.selection;
  return empty
    ? !!marks[format].isInSet(state.storedMarks ?? $from.marks())
    : state.doc.rangeHasMark(from, to, marks[format]);
}

export function toggleFormat(format: Format): Command {
  if (format !== "bullet_list" && format !== "ordered_list") return toggleMark(marks[format]);
  const type = nodes[format];
  return (state, dispatch) => {
    const selection = listSelection(state);
    const list = currentList(selection);
    if (list?.node.type === type) {
      const selected = selection === state.selection ? state : state.apply(state.tr.setSelection(selection));
      return liftListItem(nodes.list_item)(selected, dispatch);
    }
    const tr = state.tr.setSelection(selection);
    if (list) {
      tr.setNodeMarkup(list.pos, type, { tight: true });
    } else {
      // Split selected lines before wrapping so a pasted multiline paragraph becomes separate items.
      const breaks: number[] = [];
      state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
        if (node.type === nodes.hard_break) breaks.push(pos);
      });
      for (const pos of breaks.reverse()) tr.delete(pos, pos + 1).split(pos);
      const range = tr.selection.$from.blockRange(tr.selection.$to);
      if (!range || !wrapRangeInList(tr, range, type, { tight: true })) return false;
    }
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}

function inlineRule(pattern: RegExp, format: InlineFormat) {
  return new InputRule(pattern, (state, match, start, end) => {
    const mark = marks[format];
    const text = match[1];
    return state.tr.insertText(text, start, end).addMark(start, start + text.length, mark.create()).removeStoredMark(mark);
  }, { inCodeMark: false });
}

const plugins = [
  history(),
  inputRules({ rules: [
    wrappingInputRule(/^[-+*] $/, nodes.bullet_list, { tight: true }),
    wrappingInputRule(/^(\d+)\. $/, nodes.ordered_list, (match) => ({ order: Number(match[1]), tight: true })),
    wrappingInputRule(/^> $/, nodes.blockquote),
    textblockTypeInputRule(/^(#{1,6}) $/, nodes.heading, (match) => ({ level: match[1].length })),
    inlineRule(/\*\*([^*]+)\*\*$/, "strong"),
    inlineRule(/(?<!\*)\*([^*]+)\*$/, "em"),
    inlineRule(/~~([^~]+)~~$/, "strike"),
    inlineRule(/<u>([^<]+)<\/u>$/, "underline"),
  ] }),
  keymap({
    "Mod-z": undo,
    "Mod-y": redo,
    "Shift-Mod-z": redo,
    Backspace: undoInputRule,
    Enter: splitListItem(nodes.list_item),
    Tab: sinkListItem(nodes.list_item),
    "Shift-Tab": liftListItem(nodes.list_item),
    "Shift-Enter": (state, dispatch) => {
      if (state.selection.$from.parent.type.spec.code) return false;
      dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
      return true;
    },
  }),
  keymap(baseKeymap),
];

export function createEditorState(body: string) {
  return EditorState.create({ doc: markdownParser.parse(body), plugins });
}

// Positions are relative to the original document. A range ending at the
// beginning of a line excludes it, even for a backward selection.
function selectedLines(state: EditorState, fallback: TextAlignment) {
  const { from, to, empty } = state.selection;
  const blocks: { pos: number; before?: number; after?: number; alignment: TextAlignment; base: TextAlignment }[] = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return;
    if (!empty && to === pos + 1) return false;
    const base = node.attrs.align ?? fallback;
    const block = { pos, base, alignment: node.attrs.textAlign ?? base };
    let before: number | undefined;
    let after: number | undefined;
    // A hard break belongs to the preceding line. Only the two boundaries
    // of the selection may need splitting, even across many selected lines.
    function boundary(at: number) {
      if (at < from) before = at;
      else if (after === undefined && at + 1 >= to) after = at;
    }
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.type === nodes.hard_break) boundary(start);
      if (child.isText && node.type.spec.code) {
        for (const match of child.text!.matchAll(/\n/g)) boundary(start + match.index);
      }
    });
    blocks.push({ ...block, before, after });
    return false;
  });
  return blocks;
}

export function selectionAlignment(state: EditorState, fallback: TextAlignment) {
  const lines = selectedLines(state, fallback);
  const alignment = lines[0]?.alignment;
  return lines.every((line) => line.alignment === alignment) ? alignment : undefined;
}

export function alignLines(alignment: TextAlignment, fallback: TextAlignment = "left"): Command {
  return (state, dispatch) => {
    const tr = state.tr;
    function split(at: number) {
      // Split first so the two ends of the old line break map to opposite sides.
      tr.split(at).delete(at + 2, at + 3);
    }

    for (const line of selectedLines(state, fallback).reverse()) {
      if (line.alignment === alignment) continue;
      if (line.after !== undefined) split(line.after);
      if (line.before !== undefined) split(line.before);
      const pos = line.before === undefined ? line.pos : line.before + 1;
      tr.setNodeAttribute(pos, "textAlign", alignment === line.base ? null : alignment);
    }
    if (!tr.docChanged) return false;
    const { anchor, head } = state.selection;
    if (state.selection instanceof TextSelection) {
      tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(anchor, -1), tr.mapping.map(head, -1)));
    }
    tr.setStoredMarks(state.storedMarks);
    dispatch?.(tr);
    return true;
  };
}
