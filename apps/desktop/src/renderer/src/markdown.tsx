// The little Markdown the agent writes and a motion's MOTION.md is written in, drawn as React
// elements (never as HTML, so nothing in the text can run): headings, paragraphs, lists, code
// blocks, quotes, rules, tables, hard line breaks, and inline code, bold, italic and links. Anything else stays text.

import { Fragment, type ReactNode, useState } from 'react';
import type { Asset } from '../../shared/api';
import { assetSource } from './asset-preview';

type Media = readonly Pick<Asset, 'path' | 'kind'>[];

function MediaCard({ asset, label }: { asset: Media[number]; label: string }) {
  const [failed, setFailed] = useState(false);
  const Player = asset.kind === 'clip' ? 'video' : 'audio';
  return <span className="reply-media">
    {label}
    {failed ? <code>{asset.path}</code> : <Player controls playsInline preload="none" aria-label={label}
      src={assetSource(asset)} onError={() => setFailed(true)} />}
  </span>;
}

/** Inline spans: `code`, **bold**, *italic* or _italic_, and [text](https://…). */
function inline(text: string, assets?: Media): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\]\((https?:\/\/[^)\s]+|media\/[^)\n]+)\))/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const [whole, code, bold, italic, link, href] = match;
    const key = `${at}`;
    if (code) out.push(<code key={key}>{code.slice(1, -1)}</code>);
    else if (bold) out.push(<strong key={key}>{inline(bold.slice(2, -2), assets)}</strong>);
    else if (italic) out.push(<em key={key}>{inline(italic.slice(1, -1), assets)}</em>);
    else if (href?.startsWith('media/')) {
      const asset = assets?.find(a => a.path === href && (a.kind === 'clip' || a.kind === 'audio'));
      out.push(asset ? <MediaCard key={`${key}:${href}`} asset={asset} label={whole.slice(1, whole.indexOf(']('))} /> : whole);
    } else if (link && href)
      out.push(
        <a key={key} href={href} target="_blank" rel="noreferrer">
          {whole.slice(1, whole.indexOf(']('))}
        </a>,
      );
    last = at + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Inline spans, with a line break (`\n` in the block's text) drawn as one. */
function broken(text: string, assets?: Media): ReactNode[] {
  return text.split('\n').flatMap((line, i) => <Fragment key={i}>{i > 0 && <br />}{inline(line, assets)}</Fragment>);
}

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: string[] }
  | { kind: 'code'; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'rule' }
  | { kind: 'table'; align: Align[]; head: string[]; rows: string[][] };

type Align = 'left' | 'center' | 'right' | undefined;

/** A table row's cells: split at each `|` that is neither escaped nor inside inline code, its outer pipes dropped. */
function cells(line: string): string[] {
  const row = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  const out: string[] = [];
  let cell = '';
  let code = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i]!;
    if (c === '\\' && row[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (c === '`') {
      code = !code;
      cell += c;
    } else if (c === '|' && !code) {
      out.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  out.push(cell.trim());
  return out;
}

const DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** The table starting at line `i`, if one does: a row of headings over a row of dashes with as many cells. */
function tableAt(lines: string[], i: number): { align: Align[]; head: string[] } | undefined {
  const line = lines[i];
  const under = lines[i + 1];
  if (line === undefined || under === undefined || !line.includes('|') || !under.includes('|') || !DELIMITER.test(under)) return undefined;
  const head = cells(line);
  const marks = cells(under);
  if (marks.length !== head.length) return undefined;
  const align = marks.map((mark): Align => (mark.startsWith(':') && mark.endsWith(':') ? 'center' : mark.endsWith(':') ? 'right' : mark.startsWith(':') ? 'left' : undefined));
  return { align, head };
}

const ITEM = /^\s*([-*+]|\d+[.)])\s+/;
/** Whether a line starts an item of a list of this kind (ordered or not). */
const itemOf = (line: string | undefined, ordered: boolean) => line !== undefined && ITEM.test(line) && /^\s*\d/.test(line) === ordered;

/** A line joined to the text before it: after a hard break (two spaces or a backslash at its end) on a line of its own. */
function joined(text: string, line: string): string {
  const hard = /( {2,}|\\)$/.test(text);
  // The line keeps its own end, which says whether the next one breaks after it.
  return hard ? `${text.replace(/( +|\\)$/, '')}\n${line.trimStart()}` : `${text.trimEnd()} ${line.trimStart()}`;
}

/** The text as blocks, line by line. */
export function blocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
    } else if (tableAt(lines, i)) {
      const { align, head } = tableAt(lines, i)!;
      i += 2;
      const rows: string[][] = [];
      // A row has as many cells as the headings: fewer are filled empty, more are dropped.
      while (i < lines.length && lines[i]!.trim() && lines[i]!.includes('|')) {
        const row = cells(lines[i++]!);
        rows.push(head.map((_, j) => row[j] ?? ''));
      }
      out.push({ kind: 'table', align, head, rows });
    } else if (line.startsWith('```')) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith('```')) code.push(lines[i++]!);
      i++;
      out.push({ kind: 'code', text: code.join('\n') });
    } else if (/^#{1,6}\s/.test(line)) {
      const level = line.match(/^#+/)![0].length;
      out.push({ kind: 'heading', level, text: line.slice(level).trim() });
      i++;
    } else if (/^(\s*[-*_]){3,}\s*$/.test(line)) {
      out.push({ kind: 'rule' });
      i++;
    } else if (ITEM.test(line)) {
      const ordered = /^\s*\d/.test(line);
      // An ordered list counts from its first item's number.
      const start = ordered ? Number.parseInt(line.trim(), 10) : 1;
      const items: string[] = [];
      while (itemOf(lines[i], ordered)) {
        let item = lines[i++]!.replace(ITEM, '');
        // a line indented under an item continues it
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]!) && !ITEM.test(lines[i]!)) item = joined(item, lines[i++]!);
        items.push(item.trimEnd());
        // blank lines between two items keep the list one list (a loose list)
        let next = i;
        while (next < lines.length && !lines[next]!.trim()) next++;
        if (next > i && itemOf(lines[next], ordered)) i = next;
      }
      out.push({ kind: 'list', ordered, start, items });
    } else if (line.startsWith('>')) {
      const quote: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('>')) quote.push(lines[i++]!.replace(/^>\s?/, ''));
      out.push({ kind: 'quote', text: quote.join(' ') });
    } else {
      let paragraph = lines[i++]!.trimStart();
      while (i < lines.length && lines[i]!.trim() && !/^(```|#{1,6}\s|>|\s*([-*+]|\d+[.)])\s+)/.test(lines[i]!) && !tableAt(lines, i)) paragraph = joined(paragraph, lines[i++]!);
      out.push({ kind: 'paragraph', text: paragraph.trimEnd() });
    }
  }
  return out;
}

export function Markdown({ source, assets }: { source: string; assets?: Media }) {
  return (
    <div className="markdown">
      {blocks(source).map((block, i) => {
        switch (block.kind) {
          case 'heading': {
            const Tag = `h${Math.min(6, block.level + 2)}` as 'h3';
            return <Tag key={i}>{inline(block.text, assets)}</Tag>;
          }
          case 'paragraph':
            return <p key={i}>{broken(block.text, assets)}</p>;
          case 'list': {
            const items = block.items.map((item, j) => <li key={j}>{broken(item, assets)}</li>);
            return block.ordered ? (
              <ol key={i} start={block.start === 1 ? undefined : block.start}>
                {items}
              </ol>
            ) : (
              <ul key={i}>{items}</ul>
            );
          }
          case 'code':
            return (
              <pre key={i}>
                <code>{block.text}</code>
              </pre>
            );
          case 'quote':
            return <blockquote key={i}>{inline(block.text, assets)}</blockquote>;
          case 'rule':
            return <hr key={i} />;
          case 'table':
            // Wider than the panel, a table scrolls on its own rather than widening the reply.
            return (
              <div key={i} className="markdown-table">
                <table>
                  <thead>
                    <tr>
                      {block.head.map((cell, j) => (
                        <th key={j} style={block.align[j] ? { textAlign: block.align[j] } : undefined}>
                          {inline(cell, assets)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, j) => (
                          <td key={j} style={block.align[j] ? { textAlign: block.align[j] } : undefined}>
                            {inline(cell, assets)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          default:
            return <Fragment key={i} />;
        }
      })}
    </div>
  );
}
