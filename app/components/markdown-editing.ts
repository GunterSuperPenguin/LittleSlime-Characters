import { baseKeymap, toggleMark } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { liftListItem, sinkListItem, splitListItem, wrapRangeInList } from "prosemirror-schema-list";
import { AllSelection, EditorState, TextSelection, type Command, type Selection } from "prosemirror-state";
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
