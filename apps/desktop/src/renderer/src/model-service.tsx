// Models' form for a model service (ADR 0031, docs/tech/model-services.md): a maker picked from the catalogue, its way
// in (region and billing) where it has more than one, then a key and a model from its list, the rest folded away; a
// server on this machine with its own models; any other service by its address. Settings (settings.tsx) keeps the
// form's state, and saves, tests and removes it.

import { Check, KeyRound, ListRestart, Loader, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CatalogueModel, Maker, Offering, ProviderInput, ProviderView } from '../../shared/api';
import { Translated, usePreferences, SystemMessage } from './preferences';
import { ServiceMark } from './provider-logo';
import { reason } from './reason';
import { Select } from './select';

/** A form for a service added by its address. */
export const BY_ADDRESS: ProviderInput = { name: '', protocol: 'openai', baseUrl: 'https://', model: '', key: '' };

const makerName = (maker: Maker, chinese: boolean): string => (chinese ? maker.zh : maker.name);

/** How a maker is paid for, or that it runs on this computer: its tile's and its plugin row's second line. */
const makerNote = (maker: Maker, tr: (text: string, values?: Record<string, string>) => string): string =>
  maker.local ? tr('On this computer') : maker.plan ? tr('Pay as you go or {0}', { 0: maker.plan }) : tr('Pay as you go');

/** A new provider's name: its maker's, with its plan and its region where the maker has more than one. */
export function wayName(maker: Maker, way: Offering, chinese: boolean): string {
  const regions = new Set(maker.offerings.map((o) => o.region)).size > 1;
  const plan = way.billing === 'plan' && maker.plan ? ` ${maker.plan}` : '';
  const region = !regions ? '' : chinese ? (way.region === 'cn' ? '（国内）' : '（国际）') : way.region === 'cn' ? ' (China)' : ' (International)';
  return `${makerName(maker, chinese)}${plan}${region}`;
}

/** A form for a way in: its name, protocol, address and default model, and no key yet. */
export const fromWay = (maker: Maker, way: Offering, chinese: boolean): ProviderInput => ({
  name: wayName(maker, way, chinese),
  offering: way.id,
  protocol: way.protocol,
  baseUrl: way.baseUrl,
  model: way.models[0]?.id ?? '',
  key: '',
});

/** A saved provider's form: on its way in, or by its address where it names none (ADR 0044). */
export const fromView = (p: ProviderView): ProviderInput => ({
  id: p.id, name: p.name, ...(p.offering ? { offering: p.offering } : {}), protocol: p.protocol, baseUrl: p.baseUrl, model: p.model, key: '',
});

/** The maker and way in a form is on, or null for a service added by its address. */
export function wayOf(catalogue: Maker[], form: ProviderInput): { maker: Maker; way: Offering } | null {
  for (const maker of catalogue) {
    const way = maker.offerings.find((o) => o.id === form.offering);
    if (way) return { maker, way };
  }
  return null;
}

/**
 * The makers as tiles, and a last one for a service added by its address. `chosen` is a maker's id, or 'address';
 * `added`, the makers the person already has a service on, said on their tile in place of how they are paid.
 */
export function ServiceTiles({ catalogue, chosen, added = [], onChoose }: { catalogue: Maker[]; chosen: string; added?: string[]; onChoose(maker: Maker | null): void }) {
  const { t: tr, chinese } = usePreferences();
  return (
    <fieldset className="presets">
      <legend className="label">
        <Translated text="Service" />
      </legend>
      {catalogue.map((maker) => (
        <button
          key={maker.id}
          type="button"
          className={`preset${chosen === maker.id ? ' selected' : ''}`}
          aria-pressed={chosen === maker.id}
          data-maker={maker.id}
          onClick={() => chosen !== maker.id && onChoose(maker)}
        >
          <span className="preset-name">
            <ServiceMark mark={maker.mark} name={maker.name} className="preset-mark" />
            <strong>{makerName(maker, chinese)}</strong>
          </span>
          <span>{added.includes(maker.id) ? tr('Added') : makerNote(maker, tr)}</span>
        </button>
      ))}
      <button type="button" className={`preset${chosen === 'address' ? ' selected' : ''}`} aria-pressed={chosen === 'address'} data-maker="address" onClick={() => chosen !== 'address' && onChoose(null)}>
        <span className="preset-name">
          <ServiceMark mark={null} name="+" className="preset-mark" />
          <strong>{tr('Another service')}</strong>
        </span>
        <span>{tr('By its address')}</span>
      </button>
    </fieldset>
  );
}

/** A maker's region and billing, as two choices of the pairs it has; nothing for a maker with one way in. */
export function WayChoice({ maker, way, onWay }: { maker: Maker; way: Offering; onWay(way: Offering): void }) {
  const { t: tr } = usePreferences();
  if (maker.offerings.length < 2) return null;
  const regions = [...new Set(maker.offerings.map((o) => o.region))];
  const billings = [...new Set(maker.offerings.map((o) => o.billing))];
  // A choice keeps the other one where the maker has that pair, else takes its first.
  const pick = (region: Offering['region'], billing: Offering['billing']) =>
    maker.offerings.find((o) => o.region === region && o.billing === billing) ?? maker.offerings.find((o) => o.region === region) ?? way;
  const row = (label: string, values: string[], current: string, name: (value: string) => string, choose: (value: string) => void) =>
    values.length > 1 && (
      <div className="way-choice" role="radiogroup" aria-label={label}>
        <span className="label">{label}</span>
        {values.map((value) => (
          <button key={value} type="button" role="radio" aria-checked={value === current} className={value === current ? 'selected' : ''} data-value={value} onClick={() => value !== current && choose(value)}>
            {name(value)}
          </button>
        ))}
      </div>
    );
  return (
    <div className="way-choices">
      {row(tr('Region'), regions, way.region, (r) => tr(r === 'cn' ? 'Mainland China' : 'International'), (r) => onWay(pick(r as Offering['region'], way.billing)))}
      {row(tr('Billing'), billings, way.billing, (b) => (b === 'plan' ? (maker.plan ?? tr('Plan')) : tr('Pay as you go')), (b) => onWay(pick(way.region, b as Offering['billing'])))}
      {way.billing === 'plan' && maker.plan && <p className="hint">{tr('Use the key your {0} subscription made, not a pay-as-you-go one.', { 0: maker.plan })}</p>}
    </div>
  );
}

/** A model as the agent menu lists it: its name, its context, and its price where the service is paid by the token. */
export interface ModelRow {
  id: string;
  name: string;
  /** Its context window, as `1M` or `256K`. */
  context?: string;
  /** US$ per million tokens in and out, on a metered way in only. */
  price?: string;
  /** The one the agent runs when none is chosen, where it says which. */
  default?: boolean;
}

/** Makers known by their models' names, the first that matches naming one; the rest are Other. */
const MAKERS: [string, RegExp][] = [
  ['xAI', /grok/],
  ['Anthropic', /claude|opus|sonnet|haiku|fable/],
  ['OpenAI', /gpt|codex|openai|\bo\d/],
  ['Google', /gemini|gemma/],
  ['Meta', /llama/],
  ['Qwen', /qwen/],
  ['DeepSeek', /deepseek/],
  ['Moonshot', /kimi|moonshot/],
  ['Mistral', /mistral|mixtral|codestral|devstral/],
  ['Zhipu', /glm/],
  ['MiniMax', /minimax/],
];

/**
 * A long list in groups by maker, known by the model's name or id: the groups in the order the list first names them,
 * each in the list's own order; first, under no heading, what no maker makes and the agent puts first (its Auto); the
 * rest last, as Other. A short list stays one group.
 */
export function byMaker(models: ModelRow[], grouped: boolean): { maker: string | null; models: ModelRow[] }[] {
  if (!grouped) return [{ maker: null, models }];
  const makerOf = (m: ModelRow) => MAKERS.find(([, known]) => known.test(`${m.id} ${m.name}`.toLowerCase()))?.[0];
  const lead = models.findIndex((m) => makerOf(m));
  const first = lead < 0 ? [] : models.slice(0, lead);
  const groups = new Map<string, ModelRow[]>();
  const other: ModelRow[] = [];
  for (const m of lead < 0 ? models : models.slice(lead)) {
    const maker = makerOf(m);
    if (!maker) other.push(m);
    else groups.set(maker, [...(groups.get(maker) ?? []), m]);
  }
  return [
    ...(first.length ? [{ maker: null, models: first }] : []),
    ...[...groups].map(([maker, rows]) => ({ maker, models: rows })),
    ...(other.length ? [{ maker: 'Other', models: other }] : []),
  ];
}

/** A context window as the lists write it. */
const contextOf = (tokens: number | undefined): string | undefined =>
  tokens ? (tokens >= 1_000_000 ? `${Math.round(tokens / 100_000) / 10}M` : `${Math.round(tokens / 1000)}K`) : undefined;

/**
 * The models a service offers the agent: its way in's, or, for one by its address or on this machine, those it lists
 * itself less those it says cannot read images or call tools (main/agent/test-connection.ts), asked as it is shown.
 * Null while asked.
 */
export function useServiceModels(provider: ProviderView | undefined, catalogue: Maker[]): ModelRow[] | null {
  const found = provider ? wayOf(catalogue, fromView(provider)) : null;
  const own = found && !found.maker.local ? found.way : null;
  const [listed, setListed] = useState<{ for: string; ids: string[] } | null>(null);
  useEffect(() => {
    if (!provider || own || !(provider.ready || provider.needsModel)) return;
    let live = true;
    window.studio.serviceModels(fromView(provider)).then(
      (ids) => live && setListed({ for: provider.id, ids }),
      () => live && setListed({ for: provider.id, ids: [] }),
    );
    return () => {
      live = false;
    };
  }, [provider?.id, own]);
  if (!provider) return [];
  // While openmotion.studio has not answered, the model it was saved with is the one there is (ADR 0044).
  if (own && !own.models.length) return [{ id: provider.model, name: provider.model }];
  if (own) {
    const metered = own.billing === 'metered';
    return own.models.map((m) => ({
      id: m.id,
      name: m.name,
      ...(contextOf(m.context) ? { context: contextOf(m.context) } : {}),
      ...(metered && m.cost ? { price: `$${m.cost.input}/$${m.cost.output}` } : {}),
    }));
  }
  if (!(provider.ready || provider.needsModel)) return [];
  return listed?.for === provider.id ? listed.ids.map((id) => ({ id, name: id })) : null;
}

/**
 * Models as rows to pick from, the one in use checked: its name and context on the left, its price on the right where
 * there is one, under the list's title; a long list (OpenRouter's) is filtered by what is typed at the title's right.
 * Six rows show at once, the rest scroll, opening on the one in use; a long one is grouped by maker (`byMaker`), and the
 * agent's default is tagged.
 */
export function ModelList({ models, current, onPick }: { models: ModelRow[] | null; current: string | null; onPick(model: string): void }) {
  const { t: tr } = usePreferences();
  const [filter, setFilter] = useState('');
  const rows = useRef<HTMLSpanElement>(null);
  const listed = models !== null && models.length > 0;
  useEffect(() => {
    rows.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
  }, [listed, current]);
  const head = (
    <span className="model-head">
      <span className="agent-menu-label">{tr('Model')}</span>
      {models && models.length > 12 && (
        <label className="model-filter">
          <Search size={13} aria-hidden="true" />
          <input type="search" aria-label={tr('Find a model')} placeholder={tr('Find a model')} value={filter} onChange={(e) => setFilter(e.target.value)} autoFocus />
        </label>
      )}
    </span>
  );
  if (!models) return <>{head}<span className="note"><Loader size={12} className="spin" /> {tr('Asking it for its models…')}</span></>;
  if (!models.length) return <>{head}<span className="note">{tr('It lists no model that reads images and calls tools: choose one in Settings, under Assistants.')}</span></>;
  const words = filter.trim().toLowerCase();
  const shown = words ? models.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(words)) : models;
  return (
    <span className="model-list" role="group" aria-label={tr('Model')}>
      {head}
      <span className="model-rows" ref={rows}>
        {byMaker(shown, models.length > 12).flatMap((group) => [
          ...(group.maker ? [<span key={`maker:${group.maker}`} className="model-maker" role="presentation">{group.maker === 'Other' ? tr('Other') : group.maker}</span>] : []),
          ...group.models.map((m) => (
          <button key={m.id} type="button" role="menuitemradio" aria-checked={m.id === current} className={m.id === current ? 'current' : ''} data-model={m.id} onClick={() => onPick(m.id)}>
            <span className="model-check" aria-hidden="true">{m.id === current && <Check size={13} />}</span>
            <span className="model-name">
              {m.name}
              {m.context && <span className="model-context">{m.context}</span>}
              {m.default && <span className="model-default">{tr('Default')}</span>}
            </span>
            {m.price && (
              <span className="model-price" title={tr('US$ per million tokens in and out')}>
                {m.price}
              </span>
            )}
          </button>
          )),
        ])}
      </span>
    </span>
  );
}

/** A model as the list shows it: its name, its context, and, paid by the token, its price. */
export function modelLabel(model: CatalogueModel, plan: boolean): string {
  const context = model.context ? ` · ${model.context >= 1_000_000 ? `${Math.round(model.context / 100_000) / 10}M` : `${Math.round(model.context / 1000)}K`}` : '';
  const price = !plan && model.cost ? ` · $${model.cost.input}/$${model.cost.output}` : '';
  return `${model.name}${context}${price}`;
}

/**
 * The fields: for a way in off this machine, the key and a model from its list, the name and its fixed protocol and
 * address folded away; for a server on this machine, its address and a model it lists; for a service by its address,
 * everything, its models listed on asking.
 */
export function ServiceFields({
  form,
  edit,
  stored,
  maker,
  way,
  catalogueError,
}: {
  form: ProviderInput;
  edit(change: Partial<ProviderInput>): void;
  stored: ProviderView | undefined;
  maker: Maker | null;
  way: Offering | null;
  /** Why the ways in have no models: openmotion.studio could not be asked (ADR 0044). */
  catalogueError?: string;
}) {
  const { t, t: tr } = usePreferences();
  const local = !!maker?.local;
  const listedHere = !way || local;
  const [listed, setListed] = useState<string[] | null>(null);
  const [listing, setListing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  async function list() {
    setListing(true);
    setListError(null);
    try {
      setListed(await window.studio.serviceModels(form));
    } catch (e) {
      setListError(reason(e));
    } finally {
      setListing(false);
    }
  }
  // A server on this machine is asked for its models as soon as it is shown.
  useEffect(() => {
    setListed(null);
    if (local) void list();
  }, [form.offering, local]);

  const key = !local && (
    <label className="wide">
      <Translated text="Key" />
      <input
        type="password"
        value={form.key}
        autoComplete="off"
        required={!!way && !stored?.hasKey}
        placeholder={stored?.hasKey ? tr('Stored: leave empty to keep it') : way ? tr("Paste {0}'s key", { 0: maker!.name }) : tr('None for a server on this computer')}
        onChange={(e) => edit({ key: e.target.value })}
      />
      <span className="hint">
        <KeyRound size={12} /> {tr('Sealed with this computer’s keychain. The Studio never shows it again.')}
      </span>
    </label>
  );
  const plan = way?.billing === 'plan';
  const model = way && !local ? (
    <label className="wide">
      <Translated text="Default model" />
      <Select
        aria-label={t('Model')}
        value={form.model}
        onValueChange={(next) => edit({ model: next })}
        options={[
          ...way.models.map((m) => ({ value: m.id, label: modelLabel(m, plan) })),
          ...(form.model && !way.models.some((m) => m.id === form.model) ? [{ value: form.model, label: form.model, disabled: true }] : []),
        ]}
      />
      {!way.models.length && catalogueError && (
        <span className="hint error">
          <SystemMessage text={catalogueError} error />
        </span>
      )}
      <span className="hint">
        {plan ? tr('Paid by the subscription. Each reads images and calls tools.') : tr('Price in US$ per million tokens in and out. Each reads images and calls tools.')}{' '}
        {tr('Switch to another of its models at any time at the top of the assistant.')}
      </span>
    </label>
  ) : (
    <label className="wide">
      <Translated text="Default model" />
      <span className="model-row">
        <Select
          aria-label={t('Model')}
          editable
          className="mono"
          value={form.model}
          placeholder={tr("The model's id at this service")}
          onValueChange={(next) => edit({ model: next })}
          options={(listed ?? []).map((id) => ({ value: id, label: id }))}
        />
        <button type="button" className="button" disabled={listing} onClick={() => void list()} data-action="list-models">
          {listing ? <Loader size={14} className="spin" /> : <ListRestart size={14} />}
          {tr('List its models')}
        </button>
      </span>
      <span className="hint">
        {listError ?? (listed && !listed.length ? tr('It lists no models: type its id.') : tr('Saving shows it a picture: the Studio needs a model that reads images.'))}
      </span>
    </label>
  );
  const address = (
    <label className="wide">
      {tr('Address')}
      {form.protocol === 'openai' ? tr(' (before /chat/completions)') : ''}
      <input type="text" className="mono" value={form.baseUrl} readOnly={!listedHere} onChange={(e) => edit({ baseUrl: e.target.value })} />
    </label>
  );
  const name = (
    <label>
      <Translated text="Name" />
      <input type="text" value={form.name} onChange={(e) => edit({ name: e.target.value })} />
    </label>
  );
  const protocol = (
    <label>
      <Translated text="Protocol" />
      <Select
        aria-label={t('Protocol')}
        value={form.protocol}
        disabled={!!way}
        onValueChange={(next) => edit({ protocol: next as ProviderInput['protocol'] })}
        options={[
          { value: 'anthropic', label: 'Anthropic Messages' },
          { value: 'openai', label: 'OpenAI Chat Completions' },
        ]}
      />
    </label>
  );

  return (
    <div className="fields">
      {stored?.needsModel && (
        <p className="error wide" role="alert">
          {tr('{0} is not known to read images and call tools. Pick a model that does: the agent runs only on one.', { 0: stored.model })}
        </p>
      )}
      {!way ? (
        <>
          {name}
          {protocol}
          {address}
          {key}
          {model}
        </>
      ) : (
        <>
          {local && address}
          {key}
          {model}
          <details className="wide advanced">
            <summary>{tr('Advanced: name, protocol and address')}</summary>
            <div className="fields">
              {name}
              {protocol}
              {!local && address}
              <span className="hint wide">{tr('Rename it to add a second account of the same service.')}</span>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
