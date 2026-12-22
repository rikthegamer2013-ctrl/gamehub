// Shows an AI answer the way it is meant to look: bold, lists, tables, code and formulas, instead of the
// raw symbols (**, #, $\frac{1}{2}$). Everything becomes React elements, so an answer can never inject HTML.
import { useEffect, useState } from 'react';

// the formula library is only downloaded when an answer contains a formula
let katex = null;
let loading = null;
const loadKatex = () =>
  (loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')])
    .then(([m]) => (katex = m.default))
    .catch((e) => {
      loading = null;
      throw e;
    }));

function Formula({ tex, block }) {
  const [, ready] = useState(!!katex);
  useEffect(() => {
    let gone = false;
    if (!katex) loadKatex().then(() => !gone && ready(true), () => {});
    return () => {
      gone = true;
    };
  }, []);
  const Tag = block ? 'div' : 'span';
  if (!katex) return <Tag className="formula">{tex}</Tag>;
  // KaTeX escapes its input, and "trust" (links, pictures) is off by default
  const html = katex.renderToString(tex, { displayMode: block, throwOnError: false, maxSize: 20, maxExpand: 300, strict: false });
  return <Tag className="formula" dangerouslySetInnerHTML={{ __html: html }} />;
}

const ENTITIES = { '&nbsp;': '\u00a0', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&amp;': '&' };
const clean = (s) => s.replace(/&(?:nbsp|lt|gt|quot|#39|amp);/g, (e) => ENTITIES[e]);

const INLINE = new RegExp(
  [
    '(`+)([\\s\\S]*?[^`])\\1(?!`)', // 1,2 code
    '\\$\\$([\\s\\S]+?)\\$\\$', // 3 formula
    '\\\\\\[([\\s\\S]+?)\\\\\\]', // 4 formula
    '\\\\\\(([\\s\\S]+?)\\\\\\)', // 5 formula
    '\\$(?![\\s$])((?:\\\\.|[^$\\\\\\n])*?[^\\s$\\\\])\\$(?!\\d)', // 6 formula; "$5 and $10" is money
    '\\\\([\\\\`*_{}\\[\\]()#+\\-.!|>~$])', // 7 escaped symbol
    '\\*\\*(?=\\S)([\\s\\S]*?\\S)\\*\\*', // 8 bold
    '(?<![\\w])__(?=\\S)([\\s\\S]*?\\S)__(?!\\w)', // 9 bold
    '\\*(?=[^\\s*])([^*\\n]*?[^\\s*])\\*(?!\\*)', // 10 italics
    '(?<![\\w])_(?=[^\\s_])([^_\\n]*?[^\\s_])_(?!\\w)', // 11 italics
    '~~(?=\\S)([\\s\\S]*?\\S)~~', // 12 crossed out
    '\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)', // 13,14 link
    '(https?:\\/\\/[^\\s<>()]+[^\\s<>().,;:!?\'"])', // 15 bare address
    '(<br\\s*\\/?>|\\n)', // 16 new line
  ].join('|'),
  'g',
);

function inline(s, depth = 0) {
  if (depth > 6) return clean(s);
  const out = [];
  let last = 0;
  for (const m of s.matchAll(INLINE)) {
    if (m.index > last) out.push(clean(s.slice(last, m.index)));
    last = m.index + m[0].length;
    const k = m.index;
    const sub = (t) => inline(t, depth + 1);
    if (m[2] !== undefined) out.push(<code key={k}>{m[2].trim()}</code>);
    else if (m[3] ?? m[4]) out.push(<Formula key={k} tex={(m[3] ?? m[4]).trim()} block />);
    else if (m[5] ?? m[6]) out.push(<Formula key={k} tex={(m[5] ?? m[6]).trim()} />);
    else if (m[7]) out.push(m[7]);
    else if (m[8] ?? m[9]) out.push(<strong key={k}>{sub(m[8] ?? m[9])}</strong>);
    else if (m[10] ?? m[11]) out.push(<em key={k}>{sub(m[10] ?? m[11])}</em>);
    else if (m[12]) out.push(<s key={k}>{sub(m[12])}</s>);
    else if (m[13]) out.push(<a key={k} href={m[14]} target="_blank" rel="noreferrer">{sub(m[13])}</a>);
    else if (m[15]) out.push(<a key={k} href={m[15]} target="_blank" rel="noreferrer">{m[15]}</a>);
    else out.push(<br key={k} />);
  }
  if (last < s.length) out.push(clean(s.slice(last)));
  return out;
}

const FENCE = /^\s*(```+|~~~+)\s*([\w+#.-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/;
const QUOTE = /^\s*>\s?/;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const MATH_OPEN = /^\s*(\$\$|\\\[)/;
const isTable = (lines, i) => lines[i].includes('|') && DIVIDER.test(lines[i + 1] || '') && lines[i + 1].includes('-');
// "|" inside a formula or code does not start a new cell
const cells = (line) =>
  line.trim().replace(/^\||\|$/g, '').match(/(?:\\.|`[^`]*`|\$[^$]*\$|[^|])+|(?<=\|)(?=\|)/g)?.map((c) => c.trim()) || [];

function blocks(text, depth = 0) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = i;
    let m;
    if (!line.trim()) {
      i++;
    } else if ((m = FENCE.exec(line))) {
      const body = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(m[1]); i++) body.push(lines[i]);
      i++;
      out.push(<pre key={key}><code>{body.join('\n')}</code></pre>);
    } else if ((m = MATH_OPEN.exec(line))) {
      const close = m[1] === '$$' ? '$$' : '\\]';
      const rest = lines.slice(i).join('\n').slice(m[0].length);
      const end = rest.indexOf(close);
      if (end < 0) {
        out.push(<p key={key}>{inline(line)}</p>);
        i++;
      } else {
        out.push(<Formula key={key} tex={rest.slice(0, end).trim()} block />);
        i += rest.slice(0, end).split('\n').length;
        const after = rest.slice(end + close.length).split('\n')[0].trim();
        if (after) out.push(<p key={key + 'a'}>{inline(after)}</p>);
      }
    } else if ((m = HEADING.exec(line))) {
      out.push(<p key={key} className={`h h${m[1].length}`}>{inline(m[2])}</p>);
      i++;
    } else if (RULE.test(line)) {
      out.push(<hr key={key} />);
      i++;
    } else if (isTable(lines, i)) {
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(cells(lines[i]));
      out.push(
        <div className="table-wrap" key={key}>
          <table>
            <thead><tr>{head.map((c, k) => <th key={k}>{inline(c)}</th>)}</tr></thead>
            <tbody>{rows.map((r, k) => <tr key={k}>{head.map((_, n) => <td key={n}>{inline(r[n] || '')}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
    } else if (QUOTE.test(line) && depth < 4) {
      const body = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) body.push(lines[i].replace(QUOTE, ''));
      out.push(<blockquote key={key}>{blocks(body.join('\n'), depth + 1)}</blockquote>);
    } else if ((m = ITEM.exec(line)) && depth < 6) {
      const indent = m[1].length;
      const ordered = /\d/.test(m[2]);
      const items = [];
      const start = parseInt(m[2], 10) || 1;
      while (i < lines.length) {
        const n = ITEM.exec(lines[i]);
        if (!n || n[1].length < indent || n[1].length > indent + 1 || /\d/.test(n[2]) !== ordered) break;
        const body = [n[3]];
        // everything indented deeper belongs to this item (also after an empty line)
        for (i++; i < lines.length; i++) {
          const l = lines[i];
          if (!l.trim()) {
            let j = i;
            while (j < lines.length && !lines[j].trim()) j++;
            const next = lines[j] || '';
            if (/^\s/.test(next) && next.search(/\S/) > indent + 1) {
              body.push('');
              continue;
            }
            // an empty line between two items of the same list
            if (ITEM.exec(next)?.[1].length === indent) i = j;
            break;
          }
          if (l.search(/\S/) <= indent + 1) {
            if (ITEM.test(l) || HEADING.test(l) || FENCE.test(l) || RULE.test(l) || MATH_OPEN.test(l) || isTable(lines, i)) break;
          }
          body.push(l.slice(Math.min(l.search(/\S/), indent + m[2].length + 1)));
        }
        items.push(<li key={i}>{blocks(body.join('\n'), depth + 1)}</li>);
      }
      out.push(ordered ? <ol key={key} start={start}>{items}</ol> : <ul key={key}>{items}</ul>);
    } else {
      const body = [line];
      for (i++; i < lines.length; i++) {
        const l = lines[i];
        if (!l.trim() || FENCE.test(l) || HEADING.test(l) || RULE.test(l) || ITEM.test(l) || QUOTE.test(l) || MATH_OPEN.test(l) || isTable(lines, i)) break;
        body.push(l);
      }
      out.push(<p key={key}>{inline(body.map((l) => l.trim()).join('\n'))}</p>);
    }
  }
  return out;
}

export default function Rich({ text }) {
  return <div className="rich">{blocks(text)}</div>;
}
