import type { Element, Root, RootContent } from "hast";
import type {} from "mdast-util-to-hast";
import type { CSSProperties } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { readAlignment } from "./markdown-alignment";
import "./markdown.css";

// Recognize only plain underline tags. Other raw HTML never becomes rendered elements.
function enableUnderline() {
  function wrapChildren(parent: Root | Element) {
    const children: RootContent[] = [];
    let underline: Element | null = null;
    for (const child of parent.children) {
      if (child.type === "element") wrapChildren(child);
      if (child.type === "raw" && child.value === "<u>" && !underline) {
        underline = { type: "element", tagName: "u", properties: {}, children: [] };
        children.push(underline);
      } else if (child.type === "raw" && child.value === "</u>" && underline) {
        underline = null;
      } else if (underline && child.type !== "doctype") {
        underline.children.push(child);
      } else {
        children.push(child);
      }
    }
    if (underline) children.splice(children.indexOf(underline), 1, ...underline.children);
    if (parent.type === "root") parent.children = children;
    else parent.children = children.filter((child) => child.type !== "doctype");
  }

  return wrapChildren;
}

export function MarkdownPreview({ markdown, className, style }: {
  markdown: string;
  className?: string;
  style?: CSSProperties;
}) {
  const { alignment, body } = readAlignment(markdown);
  return (
    <div className={className ? `markdown-preview ${className}` : "markdown-preview"} style={alignment === "left" ? style : { ...style, textAlign: alignment }}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        remarkRehypeOptions={{ footnoteLabel: "Сноски", footnoteBackLabel: "Вернуться к ссылке на сноску" }}
        rehypePlugins={[enableUnderline]}
        skipHtml
      >
        {body}
      </Markdown>
    </div>
  );
}
