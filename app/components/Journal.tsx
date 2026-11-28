import {
  ActionIcon,
  Button,
  Group,
  Modal,
  NativeSelect,
  Paper,
  Stack,
  Tabs,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import { Bold, Italic, NotebookPen, Plus, Strikethrough, Trash2, Underline } from "lucide-react";
import { useRef, useState, type RefObject } from "react";
import { JOURNAL_FONT_MAX, JOURNAL_FONT_MIN, type Character, type JournalNote } from "../model";
import { MarkdownPreview } from "./MarkdownPreview";
import "./sheet.css";
import "./journal.css";

const untitled = "Untitled note";
const markdownLimit = 100_000;
const alignmentOptions = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
  { value: "justify", label: "Justified" },
];
const fontSizes = Array.from({ length: JOURNAL_FONT_MAX - JOURNAL_FONT_MIN + 1 }, (_, index) => `${index + JOURNAL_FONT_MIN}`);
const fontOptions = [
  { value: "sans", label: "Sans serif" },
  { value: "serif", label: "Serif" },
  { value: "monospace", label: "Monospace" },
];
const fontFamilies: Record<JournalNote["fontFamily"], string> = {
  sans: "var(--mantine-font-family)",
  serif: "Georgia, 'Times New Roman', serif",
  monospace: "var(--mantine-font-family-monospace)",
};
const marks = [
  { label: "Bold", Icon: Bold, opening: "**", closing: "**" },
  { label: "Italic", Icon: Italic, opening: "*", closing: "*" },
  { label: "Underline", Icon: Underline, opening: "<u>", closing: "</u>" },
  { label: "Strikethrough", Icon: Strikethrough, opening: "~~", closing: "~~" },
];

type Mark = (typeof marks)[number];

type TextEdit = { value: string; start: number; end: number };

function wrapsSelection(before: string, after: string, { opening, closing }: Mark) {
  if (opening === "*") {
    const left = before.match(/\*+$/)?.[0].length ?? 0;
    const right = after.match(/^\*+/)?.[0].length ?? 0;
    return Math.min(left, right) % 2 === 1;
  }
  return before.endsWith(opening) && after.startsWith(closing);
}

function formatSelection(value: string, start: number, end: number, mark: Mark): TextEdit {
  const { opening, closing } = mark;
  const selected = value.slice(start, end);
  const content = selected.trim();
  if (selected && !content) return { value, start, end };
  if (content) {
    start += selected.length - selected.trimStart().length;
    end = start + content.length;
  }
  const before = value.slice(0, start);
  const after = value.slice(end);
  const paragraphs = content.split(/(\r?\n[\t ]*\r?\n(?:[\t ]*\r?\n)*)/);
  if (paragraphs.length > 1) {
    const formatted = paragraphs.map((part, index) => index % 2 ? part : formatSelection(part, 0, part.length, mark).value).join("");
    return { value: before + formatted + after, start, end: start + formatted.length };
  }
  if (wrapsSelection(before, after, mark)) {
    const left = before.slice(0, -opening.length);
    return { value: left + content + after.slice(closing.length), start: left.length, end: left.length + content.length };
  }
  const includesWrapper = opening === closing
    ? wrapsSelection(content, content, mark)
    : content.startsWith(opening) && content.endsWith(closing);
  if (content.length >= opening.length + closing.length && includesWrapper) {
    const unwrapped = content.slice(opening.length, -closing.length);
    return { value: before + unwrapped + after, start, end: start + unwrapped.length };
  }
  return { value: before + opening + content + closing + after, start: start + opening.length, end: end + opening.length };
}

function NoteEditor({ note, onUpdate, onRemove, titleRef }: {
  note: JournalNote;
  onUpdate: (note: JournalNote) => void;
  onRemove: () => void;
  titleRef: RefObject<HTMLInputElement>;
}) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const [markError, setMarkError] = useState(false);

  function applyMark(mark: Mark) {
    const input = editor.current;
    if (!input) return;
    const edit = formatSelection(input.value, input.selectionStart, input.selectionEnd, mark);
    if (edit.value.length > markdownLimit) {
      setMarkError(true);
      return;
    }
    setMarkError(false);
    onUpdate({ ...note, markdown: edit.value });
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(edit.start, edit.end);
    });
  }

  return (
    <Paper className="sheet-panel journal-editor" withBorder p="md">
      <Stack gap="md">
        <Group align="end" wrap="nowrap" gap="sm">
          <TextInput
            className="journal-title-input"
            ref={titleRef}
            label="Note title"
            maxLength={100}
            value={note.title}
            onChange={(event) => onUpdate({ ...note, title: event.currentTarget.value })}
            onBlur={(event) => {
              const title = event.currentTarget.value.trim() || untitled;
              if (title !== note.title) onUpdate({ ...note, title });
            }}
          />
          <ActionIcon aria-label="Delete note" title="Delete note" color="red.4" variant="subtle" size="lg" onClick={onRemove}>
            <Trash2 size={18} />
          </ActionIcon>
        </Group>
        <fieldset className="journal-layout">
          <legend>Note appearance</legend>
          <div className="journal-layout-fields">
            <NativeSelect
              label="Alignment"
              data={alignmentOptions}
              value={note.alignment}
              onChange={(event) => onUpdate({ ...note, alignment: event.currentTarget.value as JournalNote["alignment"] })}
            />
            <NativeSelect
              label="Font size (px)"
              data={fontSizes}
              value={String(note.fontSize)}
              onChange={(event) => onUpdate({ ...note, fontSize: Number(event.currentTarget.value) })}
            />
            <NativeSelect
              label="Font family"
              data={fontOptions}
              value={note.fontFamily}
              onChange={(event) => onUpdate({ ...note, fontFamily: event.currentTarget.value as JournalNote["fontFamily"] })}
            />
          </div>
        </fieldset>
        <Tabs defaultValue="write" keepMounted={false}>
          <Tabs.List aria-label="Note view">
            <Tabs.Tab value="write">Write</Tabs.Tab>
            <Tabs.Tab value="preview">Preview</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="write" pt="sm">
            <Stack gap="xs">
              <Group gap={4} role="group" aria-label="Text formatting">
                {marks.map((mark) => (
                  <ActionIcon
                    key={mark.label}
                    aria-label={mark.label}
                    title={mark.label}
                    variant="subtle"
                    color="violet.3"
                    size="lg"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyMark(mark)}
                  >
                    <mark.Icon size={18} />
                  </ActionIcon>
                ))}
              </Group>
              <Textarea
                ref={editor}
                label="Markdown"
                aria-label="Note Markdown"
                className="journal-markdown-input"
                rows={13}
                resize="vertical"
                value={note.markdown}
                maxLength={markdownLimit}
                onChange={(event) => {
                  setMarkError(false);
                  onUpdate({ ...note, markdown: event.currentTarget.value });
                }}
                error={markError ? "This formatting would exceed the note length limit." : undefined}
              />
            </Stack>
          </Tabs.Panel>
          <Tabs.Panel value="preview" pt="sm">
            <div className="journal-preview">
              {note.markdown.trim() ? (
                <MarkdownPreview markdown={note.markdown} style={{
                  textAlign: note.alignment,
                  fontSize: note.fontSize,
                  fontFamily: fontFamilies[note.fontFamily],
                }} />
              ) : <Text className="sheet-muted" size="sm">This note is empty.</Text>}
            </div>
          </Tabs.Panel>
        </Tabs>
      </Stack>
    </Paper>
  );
}

export function Journal({ character, onChange }: {
  character: Character;
  onChange: (character: Character) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const selected = character.journal.find(({ id }) => id === selectedId) ?? character.journal[0];
  const removing = character.journal.find(({ id }) => id === removingId);

  function setNotes(journal: JournalNote[]) {
    onChange({ ...character, journal });
  }

  function addNote() {
    const note: JournalNote = {
      id: crypto.randomUUID(),
      title: untitled,
      markdown: "",
      alignment: "left",
      fontSize: 16,
      fontFamily: "sans",
    };
    setNotes([...character.journal, note]);
    setSelectedId(note.id);
    requestAnimationFrame(() => {
      titleInput.current?.focus();
      titleInput.current?.select();
    });
  }

  return (
    <section aria-labelledby="journal-title">
      <Group justify="space-between" mb="md">
        <Title order={2} id="journal-title" className="sheet-title">Journal</Title>
        <Button leftSection={<Plus size={17} />} onClick={addNote}>New note</Button>
      </Group>
      {selected ? (
        <div className="journal-grid">
          <nav className="journal-notes" aria-label="Journal notes">
            {character.journal.map((note) => (
              <button
                key={note.id}
                type="button"
                className="journal-note-link"
                aria-current={note.id === selected.id ? "true" : undefined}
                onClick={() => setSelectedId(note.id)}
              >
                <NotebookPen size={16} aria-hidden="true" />
                <span>{note.title.trim() || untitled}</span>
              </button>
            ))}
          </nav>
          <NoteEditor
            key={selected.id}
            note={selected}
            titleRef={titleInput}
            onUpdate={(updated) => setNotes(character.journal.map((note) => note.id === updated.id ? updated : note))}
            onRemove={() => setRemovingId(selected.id)}
          />
        </div>
      ) : (
        <Paper className="sheet-panel" withBorder p="lg">
          <Text className="sheet-muted" size="sm">This character has no journal notes.</Text>
        </Paper>
      )}
      <Modal opened={!!removing} onClose={() => setRemovingId(null)} title="Delete note" centered>
        {removing && (
          <Stack>
            <Text>Delete “{removing.title.trim() || untitled}” from this journal?</Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setRemovingId(null)}>Cancel</Button>
              <Button color="red" onClick={() => {
                setNotes(character.journal.filter(({ id }) => id !== removing.id));
                setRemovingId(null);
              }}>Delete note</Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </section>
  );
}
