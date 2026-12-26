import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { blocks, Markdown } from '../markdown';

describe('the Markdown an agent writes', () => {
  it('plays only indexed media links in replies, including bold links and list items', () => {
    const source = '**[播放片头预览 MP4](media/tiger-v7-A-preview.mp4)**\n\n- [Listen](media/A B.wav)\n- [Missing](media/no.mp4)\n- [Outside](media/../private.mp4)\n- `[Code](media/A B.wav)`';
    const html = renderToStaticMarkup(createElement(Markdown, { source, assets: [
      { path: 'media/tiger-v7-A-preview.mp4', kind: 'clip' }, { path: 'media/A B.wav', kind: 'audio' },
    ] }));
    expect(html).toContain('<video controls');
    expect(html).toContain('oms-preview://film/project/media/tiger-v7-A-preview.mp4');
    expect(html).toContain('<audio controls');
    expect(html).toContain('media/A%20B.wav');
    expect(html.match(/oms-preview:/g)).toHaveLength(2);
    expect(renderToStaticMarkup(createElement(Markdown, { source }))).not.toContain('oms-preview:');
  });

  it('keeps a list whose items are apart one list, numbered on, each heading on a line above its words', () => {
    // An agent's reply as it was written: items a blank line apart, each a bold heading, a hard break and indented words.
    const reply = [
      '我会优先改这四点：',
      '',
      '1. **先修正旁白与月相的同步**  ',
      '   现在月亮从第 1 秒就开始变化。  ',
      '   建议 0–4.5 秒保持细月牙。',
      '',
      '2. **第二句把视觉主角从标题换成月亮**  ',
      '   第二句开始时，标题缩小并上移。',
      '',
      '3. **让 Night 数字更有进程感**',
      '',
      '4. **最后一秒为下一场做准备**',
      '',
      '另外，`A SHORT EXPLAINER` 比较泛。',
    ].join('\n');
    expect(blocks(reply)).toEqual([
      { kind: 'paragraph', text: '我会优先改这四点：' },
      {
        kind: 'list',
        ordered: true,
        start: 1,
        items: [
          '**先修正旁白与月相的同步**\n现在月亮从第 1 秒就开始变化。\n建议 0–4.5 秒保持细月牙。',
          '**第二句把视觉主角从标题换成月亮**\n第二句开始时，标题缩小并上移。',
          '**让 Night 数字更有进程感**',
          '**最后一秒为下一场做准备**',
        ],
      },
      { kind: 'paragraph', text: '另外，`A SHORT EXPLAINER` 比较泛。' },
    ]);
  });

  it('counts an ordered list from its first number, and ends a list where the other kind begins', () => {
    expect(blocks('3. Third\n4. Fourth\n\n- A point')).toEqual([
      { kind: 'list', ordered: true, start: 3, items: ['Third', 'Fourth'] },
      { kind: 'list', ordered: false, start: 1, items: ['A point'] },
    ]);
  });

  it('joins a paragraph’s lines with a space, and breaks it only where a line ends in two spaces or a backslash', () => {
    expect(blocks('One\ntwo  \nthree\\\nfour')).toEqual([{ kind: 'paragraph', text: 'One two\nthree\nfour' }]);
  });

  it('draws a table under the paragraph it follows: headings, alignments and rows, a pipe in code or escaped kept in its cell', () => {
    const reply = [
      'For example:',
      '| City | Narrative motif | Opening |',
      '|---|:---:|--:|',
      '| 北京 | A pigeon | Taking flight at dawn |',
      '| 重庆 | `a | b` | A \\| B | dropped |',
      '| 成都 |',
      '',
      'This gives the series a shared identity.',
    ].join('\n');
    expect(blocks(reply)).toEqual([
      { kind: 'paragraph', text: 'For example:' },
      {
        kind: 'table',
        align: [undefined, 'center', 'right'],
        head: ['City', 'Narrative motif', 'Opening'],
        rows: [
          ['北京', 'A pigeon', 'Taking flight at dawn'],
          ['重庆', '`a | b`', 'A | B'],
          ['成都', '', ''],
        ],
      },
      { kind: 'paragraph', text: 'This gives the series a shared identity.' },
    ]);
  });

  it('leaves lines with a pipe as text when no row of dashes with as many cells follows the first', () => {
    expect(blocks('a | b\nc | d')).toEqual([{ kind: 'paragraph', text: 'a | b c | d' }]);
    expect(blocks('a | b\n|---|---|---|')).toEqual([{ kind: 'paragraph', text: 'a | b |---|---|---|' }]);
  });
});
