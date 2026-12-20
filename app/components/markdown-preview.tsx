import type { Element, Root, RootContent } from "hast";
import type {} from "mdast-util-to-hast";
import type { CSSProperties } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { lineAlignmentPattern, readAlignment } from "./markdown-alignment";
import "./markdown.css";

// Interpret only our plain underline tags and allowlisted alignment comments.
function enableFormatting() {
  function wrapChildren(parent: Root | Element) {
    const children: RootContent[] = [];
    let underline: Element | null = null;
    for (const child of parent.children) {
      if (child.type === "element") wrapChildren(child);
      const marker = child.type === "raw" && lineAlignmentPattern.exec(child.value);
      if (marker && parent.type === "element") {
        const style = `text-align:${marker[1]}`;
        if (parent.tagName === "li") {
          // Tight lists omit the paragraph. Keep its alignment off nested lists.
          const content = children.splice(0).filter((node) => node.type !== "doctype");
          children.push({ type: "element", tagName: "div", properties: { style }, children: content });
        } else {
          parent.properties = { ...parent.properties, align: undefined, style };
        }
      } else if (child.type === "raw" && child.value === "<u>" && !underline) {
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
    if (parent.type === "element" && parent.tagName === "pre") {
      const code = children[0];
      if (code?.type === "element" && code.tagName === "code") {
        const info = String(code.data?.meta ?? code.properties?.className ?? "");
        const match = lineAlignmentPattern.exec(info);
        if (match) {
          parent.properties = { ...parent.properties, style: `text-align:${match[1]}` };
          if (!code.data?.meta) delete code.properties?.className;
        }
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
        rehypePlugins={[enableFormatting]}
        skipHtml
      >
        {body}
      </Markdown>
    </div>
  );
}
