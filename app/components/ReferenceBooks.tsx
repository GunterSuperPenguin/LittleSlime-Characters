import { Button, Group, Loader, Paper, Text, Title } from "@mantine/core";
import { useState } from "react";
import type { ReferenceBook } from "../config";
import "./reference-books.css";
import "./sheet.css";

function bookKey(book: ReferenceBook): string {
  return JSON.stringify([book.name, book.url]);
}

function ReferenceReader({ book }: { book: ReferenceBook }) {
  const [loaded, setLoaded] = useState(false);
  const opensExternally = new URL(book.url).hostname === "sites.google.com";

  return (
    <>
      <Group className="reference-reader-header" justify="space-between" gap="sm">
        <Title order={2} className="sheet-title reference-reader-title">{book.name}</Title>
        <Button
          component="a"
          href={book.url}
          target="_blank"
          rel="noopener noreferrer"
          variant={opensExternally ? "filled" : "light"}
        >
          Open in browser
        </Button>
      </Group>
      {opensExternally ? (
        <div className="reference-reader-message">
          <Text className="sheet-muted">Google Sites requires this page to open in a separate browser tab.</Text>
        </div>
      ) : (
        <div className="reference-frame-container">
          {!loaded && (
            <Group className="reference-frame-loading" gap="xs" role="status">
              <Loader size="xs" />
              <Text size="sm">Loading page…</Text>
            </Group>
          )}
          <iframe
            className="reference-frame"
            src={book.url}
            title={book.name}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
          />
        </div>
      )}
    </>
  );
}

export function ReferenceBooks({ books }: { books: readonly ReferenceBook[] }) {
  const [selection, setSelection] = useState<string | null>(null);
  const selected = books.find((book) => bookKey(book) === selection);

  if (!books.length) {
    return (
      <Paper className="sheet-panel" withBorder p="md">
        <Text className="sheet-muted">The active configuration has no reference pages.</Text>
      </Paper>
    );
  }

  return (
    <div className="reference-books">
      <Paper component="nav" aria-label="Reference pages" className="sheet-panel reference-pages" withBorder>
        <ul className="reference-page-list">
          {books.map((book) => {
            const key = bookKey(book);
            return (
              <li key={key}>
                <button
                  type="button"
                  className="reference-page"
                  aria-current={key === selection ? "page" : undefined}
                  onClick={() => setSelection(key)}
                >
                  {book.name}
                </button>
              </li>
            );
          })}
        </ul>
      </Paper>
      <Paper component="section" aria-label="Reference reader" className="sheet-panel reference-reader" withBorder>
        {selected ? (
          <ReferenceReader book={selected} key={bookKey(selected)} />
        ) : (
          <div className="reference-reader-message">
            <Text className="sheet-muted">Select a reference page.</Text>
          </div>
        )}
      </Paper>
    </div>
  );
}
