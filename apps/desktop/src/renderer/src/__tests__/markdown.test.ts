import { describe, expect, it } from 'vitest';
import { blocks } from '../markdown';

describe('the Markdown an agent writes', () => {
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
});
