import { parseMarkdown, type Block, type Inline } from "@repo/content";
import type { ReactNode } from "react";

/**
 * Renders a message body. The body is stored as plain text in a small
 * Markdown subset; this parses it into a typed tree and renders THAT with
 * React, which escapes every string. Nothing is ever injected as HTML, so
 * markup typed by an author is shown as text, and links are limited to the
 * schemes `parseMarkdown` allows (http, https, mailto, same-site paths).
 */
function renderInline(nodes: Inline[]): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.text;
      case "strong":
        return <strong key={index}>{renderInline(node.children)}</strong>;
      case "em":
        return <em key={index}>{renderInline(node.children)}</em>;
      case "link": {
        const external = /^https?:/i.test(node.href);
        return (
          <a
            key={index}
            href={node.href}
            className="underline underline-offset-4 hover:text-primary"
            {...(external
              ? { target: "_blank", rel: "noopener noreferrer nofollow ugc" }
              : {})}
          >
            {renderInline(node.children)}
          </a>
        );
      }
    }
  });
}

function renderBlock(block: Block, index: number): ReactNode {
  switch (block.type) {
    case "heading":
      return block.level === 2 ? (
        <h2
          key={index}
          className="mt-10 mb-3 text-2xl font-semibold tracking-tight text-balance"
        >
          {renderInline(block.children)}
        </h2>
      ) : (
        <h3
          key={index}
          className="mt-8 mb-2 text-xl font-semibold tracking-tight text-balance"
        >
          {renderInline(block.children)}
        </h3>
      );
    case "paragraph":
      return (
        <p key={index} className="my-4 leading-8">
          {renderInline(block.children)}
        </p>
      );
    case "quote":
      return (
        <blockquote
          key={index}
          className="my-6 border-l-4 border-border pl-5 text-muted-foreground italic"
        >
          {block.paragraphs.map((paragraph, i) => (
            <p key={i} className="my-2 leading-8">
              {renderInline(paragraph)}
            </p>
          ))}
        </blockquote>
      );
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          key={index}
          className={`my-4 space-y-2 pl-6 leading-8 ${block.ordered ? "list-decimal" : "list-disc"}`}
        >
          {block.items.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </Tag>
      );
    }
    case "rule":
      return <hr key={index} className="my-8 border-border" />;
  }
}

export function MessageBody({ body }: { body: string }) {
  return (
    <div className="text-lg break-words">
      {parseMarkdown(body).map(renderBlock)}
    </div>
  );
}
