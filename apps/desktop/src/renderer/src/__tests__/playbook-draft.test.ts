import { expect, it } from 'vitest';
import { applyEvent } from '../../../shared/api';
import type { PlaybookDraftView } from '../../../shared/api';
import { chaptersOf, markdownOf } from '../playbook-draft';
import { apply } from '../assistant';

it("takes a draft's PLAYBOOK.md apart at its chapters, not inside a code fence, and puts it back under a new name", () => {
  const md = '# Weekly\n\nOne a week.\n\n## Brief\n\nA builder.\n\n## Craft\n\n```md\n## not a chapter\n```\n';
  const { intro, chapters } = chaptersOf(md);
  expect(intro).toBe('One a week.');
  expect(chapters).toEqual([
    { heading: 'Brief', text: 'A builder.' },
    { heading: 'Craft', text: '```md\n## not a chapter\n```' },
  ]);
  expect(markdownOf('Monthly', intro, chapters)).toBe('# Monthly\n\nOne a week.\n\n## Brief\n\nA builder.\n\n## Craft\n\n```md\n## not a chapter\n```\n');
});

it('marks a draft saved by its id', () => {
  const view = { id: 'd1', draft: { name: 'Weekly', summary: '', markdown: '# Weekly\n', needs: [], keep: ['film.tsx'], leave: [] }, files: [], tooLarge: [] } satisfies PlaybookDraftView;
  const items = applyEvent(applyEvent([], { type: 'playbook-draft', view }), { type: 'playbook-draft-saved', id: 'd1', name: 'Weekly' });
  expect(items).toEqual([{ kind: 'playbook-draft', view, saved: 'Weekly' }]);
  // The panel's conversation marks the card it already shows, rather than adding a row for the event.
  const shown = apply([{ kind: 'playbook-draft', view }], { type: 'playbook-draft-saved', id: 'd1', name: 'Weekly' }, null);
  expect(shown).toEqual([{ kind: 'playbook-draft', view, saved: 'Weekly' }]);
});
