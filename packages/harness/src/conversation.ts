/** One question's unsent answer. The host owns how answers are shown and submitted. */
export type AnswerDraft = { selected: string[]; text: string };

export function selectOption(draft: AnswerDraft, label: string, multiSelect: boolean): AnswerDraft {
  if (!multiSelect) return { selected: [label], text: '' };
  const { selected, text } = draft;
  return { selected: selected.includes(label) ? selected.filter(value => value !== label) : [...selected, label], text };
}

export function writeAnswer(draft: AnswerDraft, text: string, multiSelect: boolean): AnswerDraft {
  return { selected: !multiSelect && text.trim() ? [] : draft.selected, text };
}

export function hasAnswer(draft: AnswerDraft): boolean {
  return draft.selected.length > 0 || draft.text.trim().length > 0;
}
