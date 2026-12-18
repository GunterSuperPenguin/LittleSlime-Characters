export type TextAlignment = "left" | "center" | "right" | "justify";

// Descriptions have no layout fields. Older Markdown readers ignore this comment.
export function readAlignment(markdown: string) {
  const match = /^<!--align:(center|right|justify)-->\r?\n\r?\n/.exec(markdown);
  return {
    alignment: (match?.[1] ?? "left") as TextAlignment,
    body: match ? markdown.slice(match[0].length) : markdown,
  };
}

export function withAlignment(body: string, alignment: TextAlignment) {
  return alignment === "left" || !body ? body : `<!--align:${alignment}-->\n\n${body}`;
}
