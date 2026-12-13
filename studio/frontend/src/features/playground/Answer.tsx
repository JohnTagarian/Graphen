import type {ReactNode} from 'react';
import type {Chunk} from './types';

/** The SDK cites evidence as `[chunk_id]` (graphen_sdk/retrieval/query.py `_CITATION`). */
const CITATION = /\[([^[\]]+)\]/g;
const LIST_ITEM = /^\s*(?:[-*•]|\d+[.)])\s+/;
const ORDERED = /^\s*\d+[.)]\s+/;

/** Rank chip that selects one retrieved chunk in the evidence panel. */
export function Citation({chunk, active, label, onSelect}: {chunk: Chunk; active?: boolean; label?: string; onSelect: (chunkId: string) => void}) {
  const source = chunk.sources[0];
  return <button type="button" className="citation pg-citation" aria-label={label ?? `Citation ${chunk.rank}`} data-active={active ? '' : undefined}
    title={source ? `Chunk ${chunk.rank} · ${source.document_id} · ${source.version}` : `Chunk ${chunk.rank}`}
    onClick={() => onSelect(chunk.chunk_id)}>[{chunk.rank}]</button>;
}

/**
 * Readable answer: blank-line separated paragraphs, simple bullet/numbered lists, and inline citation chips for
 * chunk IDs saved with this result. Unknown bracketed text stays literal; model output is never parsed as HTML.
 */
export function AnswerText({text, chunks, active, onCite}: {text: string; chunks: Chunk[]; active?: string; onCite: (chunkId: string) => void}) {
  const byId = new Map(chunks.map(chunk => [chunk.chunk_id, chunk]));
  function inline(value: string, base: string) {
    const parts: ReactNode[] = [];
    let cursor = 0;
    for (const match of value.matchAll(CITATION)) {
      const index = match.index ?? 0;
      if (index > cursor) parts.push(value.slice(cursor, index));
      const chunk = byId.get(match[1]);
      parts.push(chunk ? <Citation key={base + index} chunk={chunk} active={chunk.chunk_id === active} onSelect={onCite}/> : match[0]);
      cursor = index + match[0].length;
    }
    if (cursor < value.length) parts.push(value.slice(cursor));
    return parts;
  }
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map(block => block.replace(/^\n+|\n+$/g, '')).filter(block => block.trim());
  return <div className="answer pg-answer">
    {blocks.map((block, index) => {
      const lines = block.split('\n');
      if (lines.every(line => LIST_ITEM.test(line))) {
        const items = lines.map((line, item) => <li key={item}>{inline(line.replace(LIST_ITEM, ''), `${index}.${item}.`)}</li>);
        return ORDERED.test(lines[0]) ? <ol key={index}>{items}</ol> : <ul key={index}>{items}</ul>;
      }
      return <p key={index}>{inline(block, `${index}.`)}</p>;
    })}
  </div>;
}
