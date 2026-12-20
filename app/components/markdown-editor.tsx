import { ActionIcon, Group, Input } from "@mantine/core";
import { useIsomorphicEffect } from "@mantine/hooks";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Italic, List, ListOrdered,
  Strikethrough, Underline, type LucideIcon,
} from "lucide-react";
import { Slice } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { readAlignment, withAlignment, type TextAlignment } from "./markdown-alignment";
import { markdownParser, markdownSerializer } from "./markdown-document";
import { alignLines, createEditorState, isActive, selectionAlignment, toggleFormat, type Format } from "./markdown-editing";
import "prosemirror-view/style/prosemirror.css";
import "./markdown.css";

type Tool<T> = { value: T; label: string; icon: LucideIcon; shortcut?: string };
const marks: Tool<Format>[] = [
  { value: "strong", label: "Жирный", icon: Bold, shortcut: "B" },
  { value: "em", label: "Курсив", icon: Italic, shortcut: "I" },
  { value: "underline", label: "Подчёркнутый", icon: Underline, shortcut: "U" },
  { value: "strike", label: "Зачёркнутый", icon: Strikethrough },
];
const lists: Tool<Format>[] = [
  { value: "bullet_list", label: "Маркированный список", icon: List },
  { value: "ordered_list", label: "Нумерованный список", icon: ListOrdered },
];
const alignments: Tool<TextAlignment>[] = [
  { value: "left", label: "По левому краю", icon: AlignLeft },
  { value: "center", label: "По центру", icon: AlignCenter },
  { value: "right", label: "По правому краю", icon: AlignRight },
  { value: "justify", label: "По ширине", icon: AlignJustify },
];

function ToolGroup<T extends string>({ tools, active, apply }: {
  tools: Tool<T>[];
  active: (value: T) => boolean;
  apply: (value: T) => void;
}) {
  return (
    <Group gap={2} wrap="nowrap">
      {tools.map(({ value, label, icon: Icon, shortcut }) => (
        <ActionIcon
          key={value}
          type="button"
          aria-label={label}
          aria-pressed={active(value)}
          aria-keyshortcuts={shortcut && `Control+${shortcut}`}
          title={shortcut ? `${label} (Ctrl+${shortcut})` : label}
          variant={active(value) ? "light" : "subtle"}
          color="violet.3"
          size={30}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => apply(value)}
        >
          <Icon size={17} aria-hidden="true" />
        </ActionIcon>
      ))}
    </Group>
  );
}

function handleShortcut(view: EditorView, event: KeyboardEvent) {
  if (!event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || event.isComposing) return false;
  const tool = marks.find(({ shortcut }) => shortcut && (event.key.toUpperCase() === shortcut || event.code === `Key${shortcut}`));
  if (!tool) return false;
  if (!event.repeat) toggleFormat(tool.value)(view.state, view.dispatch);
  return true;
}

type EditorProps = {
  label: string;
  value: string;
  onChange: (markdown: string) => void;
  maxLength: number;
  required?: boolean;
  layout?: {
    alignment: TextAlignment;
    style: CSSProperties;
    controls: ReactNode;
  };
};

export function MarkdownEditor({ label, value, onChange, maxLength, required, layout }: EditorProps) {
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [state, setState] = useState<EditorState>();
  const [tooLong, setTooLong] = useState(false);
  // Legacy note settings and description headers are inherited defaults only.
  const { body, alignment } = layout ? { body: value, alignment: layout.alignment } : readAlignment(value);
  const lastBody = useRef(body);

  function save(nextBody: string) {
    const next = layout ? nextBody : withAlignment(nextBody, alignment);
    setTooLong(next.length > maxLength);
    if (next.length > maxLength) return false;
    lastBody.current = nextBody;
    if (next !== value) onChange(next);
    return true;
  }

  // The view outlives individual renders. Keep its change handler current without
  // rebuilding the document, which would lose the selection and undo history.
  const commit = useRef(save);
  useIsomorphicEffect(() => { commit.current = save; });
  useIsomorphicEffect(() => {
    const editor = new EditorView(host.current, {
      state: createEditorState(lastBody.current),
      attributes: {
        id, role: "textbox", "aria-multiline": "true", "aria-labelledby": id + "-label",
        "aria-required": String(!!required), class: "markdown-preview",
      },
      handleKeyDown: handleShortcut,
      handlePaste(view, event) {
        const data = event.clipboardData;
        const text = data?.getData("text/plain");
        if (!text || data?.getData("text/html") || view.state.selection.$from.parent.type.spec.code) return false;
        const doc = markdownParser.parse(text);
        const inline = doc.childCount === 1 && doc.firstChild?.type.name === "paragraph";
        if (inline && doc.textContent === text && !doc.firstChild?.firstChild?.marks.length) return false;
        const slice = inline ? Slice.maxOpen(doc.content) : new Slice(doc.content, 0, 0);
        view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
        return true;
      },
      dispatchTransaction(tr) {
        const next = editor.state.apply(tr);
        if (tr.docChanged && !commit.current(markdownSerializer.serialize(next.doc))) {
          editor.updateState(editor.state);
          return;
        }
        editor.updateState(next);
        setState(next);
      },
    });
    view.current = editor;
    setState(editor.state);
    return () => {
      view.current = null;
      editor.destroy();
    };
  }, [id, required]);

  useIsomorphicEffect(() => {
    if (!view.current || lastBody.current === body) return;
    lastBody.current = body;
    const next = createEditorState(body);
    view.current.updateState(next);
    setState(next);
    setTooLong(false);
  }, [body]);

  function apply(format: Format) {
    const editor = view.current;
    if (!editor) return;
    toggleFormat(format)(editor.state, editor.dispatch);
    editor.focus();
  }

  function align(next: TextAlignment) {
    const editor = view.current;
    if (!editor) return;
    alignLines(next, alignment)(editor.state, editor.dispatch);
    editor.focus();
  }

  const selectedAlignment = state ? selectionAlignment(state, alignment) : alignment;
  const active = (format: Format) => !!state && isActive(state, format);
  return (
    <div className="markdown-editor">
      <Input.Label id={id + "-label"} required={required} onClick={() => view.current?.focus()}>{label}</Input.Label>
      <Group className="markdown-tools" gap="xs" role="group" aria-label="Форматирование текста">
        <ToolGroup tools={marks} active={active} apply={apply} />
        <ToolGroup tools={lists} active={active} apply={apply} />
        <ToolGroup tools={alignments} active={(option) => selectedAlignment === option} apply={align} />
        {layout?.controls}
      </Group>
      <div ref={host} style={{ ...layout?.style, textAlign: alignment }} />
      {tooLong && <Input.Error role="alert">Текст с форматированием превышает лимит в {maxLength} символов.</Input.Error>}
    </div>
  );
}
