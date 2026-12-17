import { Fragment, type ReactNode } from "react";

/**
 * Tiny, XSS-safe markdown renderer for admin-edited pages. It never uses innerHTML:
 * text becomes React text nodes, so any HTML typed by an admin is shown literally.
 * Supports: ## / ### headings, paragraphs, -/* lists, 1. lists, **bold**, *italic*, [text](https://link).
 */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\((?:https:\/\/|\/)[^)\s]+\))/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={`${key}-${i++}`}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith("*")) out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>);
    else {
      const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!;
      out.push(<a key={`${key}-${i++}`} href={href} rel="noopener noreferrer" target={href.startsWith("/") ? undefined : "_blank"}>{label}</a>);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let para: string[] = [];
  const flushPara = () => { if (para.length) { blocks.push(<p key={blocks.length}>{inline(para.join(" "), `p${blocks.length}`)}</p>); para = []; } };
  const flushList = () => {
    if (list) {
      const items = list.items.map((it, i) => <li key={i}>{inline(it, `l${blocks.length}-${i}`)}</li>);
      blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
      list = null;
    }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const ul = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*(?:\d+|[০-৯]+)[.)]\s+(.*)$/.exec(line);
    if (/^###\s+/.test(line)) { flushPara(); flushList(); blocks.push(<h3 key={blocks.length}>{inline(line.replace(/^###\s+/, ""), `h${blocks.length}`)}</h3>); }
    else if (/^##\s+/.test(line)) { flushPara(); flushList(); blocks.push(<h2 key={blocks.length}>{inline(line.replace(/^##\s+/, ""), `h${blocks.length}`)}</h2>); }
    else if (ul || ol) {
      flushPara();
      const ordered = !!ol;
      if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
      list.items.push((ul ?? ol)![1]);
    } else if (!line.trim()) { flushPara(); flushList(); }
    else { flushList(); para.push(line); }
  }
  flushPara(); flushList();
  return <div className="prose-content"><Fragment>{blocks}</Fragment></div>;
}
