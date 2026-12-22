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
            className="text-link underline decoration-link/40 underline-offset-4 transition-colors hover:decoration-link"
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
          className="mt-12 mb-4 text-[1.625rem] leading-tight font-medium tracking-tight text-balance"
        >
          {renderInline(block.children)}
        </h2>
      ) : (
        <h3
          key={index}
          className="mt-9 mb-3 text-[1.3125rem] leading-snug font-semibold text-balance"
        >
          {renderInline(block.children)}
        </h3>
      );
    case "paragraph":
      return (
        <p key={index} className="my-5">
          {renderInline(block.children)}
        </p>
      );
    case "quote":
      return (
        <blockquote
          key={index}
          className="my-8 border-l-2 border-gold py-1 pl-6 text-[1.08em] italic"
        >
          {block.paragraphs.map((paragraph, i) => (
            <p key={i} className="my-2">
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
          className={`my-5 space-y-2 pl-6 marker:text-gold-strong ${block.ordered ? "list-decimal" : "list-disc"}`}
        >
          {block.items.map((item, i) => (
            <li key={i}>{renderInline(item)}</li>
          ))}
        </Tag>
      );
    }
    case "rule":
      return <hr key={index} className="mx-auto my-12 w-24 border-gold/60" />;
  }
}

export function MessageBody({ body }: { body: string }) {
  return (
    <div className="font-serif text-[1.1875rem] leading-[1.75] break-words *:first:mt-0 *:last:mb-0">
      {parseMarkdown(body).map(renderBlock)}
    </div>
  );
}
