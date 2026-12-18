import { randomUUID } from 'node:crypto';
import type { AgentEvent, LiveQuestion } from '../../shared/api';

function questions(value: unknown): LiveQuestion[] {
  if (!Array.isArray(value) || !value.length) throw new Error('Missing questions.');
  const seen = new Set<string>();
  return value.map((q) => {
    if (typeof q?.question !== 'string' || !q.question.trim() || seen.has(q.question) || !Array.isArray(q.options)) throw new Error('Invalid question.');
    seen.add(q.question);
    const options = q.options.map((o: LiveQuestion['options'][number]) => {
      if (typeof o?.label !== 'string') throw new Error('Invalid option.');
      return { label: o.label, description: typeof o.description === 'string' ? o.description : '' };
    });
    return { question: q.question, multiSelect: q.multiSelect === true, options };
  });
}

/** A live RPC belongs to this window and turn. Never remember its answer as an approval. */
export class Interviews {
  private pending = new Map<string, (answer: unknown) => void>();

  get waiting() {
    return this.pending.size > 0;
  }

  answer(id: unknown, value: unknown) {
    const submit = typeof id === 'string' && this.pending.get(id);
    if (!submit) throw new Error('This question is no longer open.');
    submit(value);
  }

  async request(value: unknown, emit: (event: AgentEvent) => void, signal: AbortSignal) {
    if (signal.aborted) return { outcome: 'cancelled' };
    const interview = questions(value);
    const id = randomUUID();
    return new Promise<object>((resolve) => {
      const cancel = () => this.answer(id, null);
      this.pending.set(id, (input) => {
        const answers: Record<string, string> = Object.create(null);
        if (input !== null) {
          if (!Array.isArray(input) || input.length !== interview.length) throw new Error('Answer each question.');
          interview.forEach((q, i) => {
            const values = input[i];
            if (!Array.isArray(values) || !values.length || (!q.multiSelect && values.length !== 1) ||
                values.some((v) => typeof v !== 'string' || !v.trim())) throw new Error('Invalid answer.');
            answers[q.question] = values.join(', ');
          });
        }
        this.pending.delete(id);
        signal.removeEventListener('abort', cancel);
        resolve(input === null ? { outcome: 'cancelled' } : { outcome: 'accepted', answers });
        emit({ type: 'tool-result', id, ok: true, text: input === null ? 'Cancelled.' : Object.values(answers).join('\n') });
      });
      signal.addEventListener('abort', cancel, { once: true });
      emit({ type: 'tool', id, name: 'ask_user_question', summary: interview.map(q => q.question).join(' '), interview });
    });
  }
}

/** Grok sends tool discovery, tool updates and the MCP request on separate streams.
 * Only the validated Studio call creates the question. No join by title or arrival order. */
export function studioQuestions(emit: (event: AgentEvent) => void) {
  const calls = new Set<string>();
  let asked = false;
  return (event: AgentEvent) => {
    if (event.type === 'tool' && event.name === 'ask_person') {
      calls.add(event.id);
      return;
    }
    if (event.type === 'tool-result' && calls.delete(event.id)) return;
    if (event.type !== 'asked') return emit(event);
    if (asked) throw new Error('A question is already open. Wait for the next user message.');
    asked = true;
    const id = randomUUID();
    emit({ type: 'tool', id, name: 'ask_person', summary: 'Asking you', ask: event.ask });
    emit({ type: 'tool-result', id, ok: true, text: 'Asked.' });
  };
}
