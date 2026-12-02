/**
 * Card registry. Behaviour lives in `defs/<class>.ts`; name, rarity, class and rules text come
 * from `text.ts` (generated from Plan.md Appendix A) so the two can never drift apart.
 */
import { CARD_TEXT, type CardText } from './text.js';
import type { CardDef, CardInfo } from './types.js';

const TEXT_BY_ID: Record<string, CardText | undefined> = Object.create(null) as Record<
  string,
  CardText | undefined
>;
for (const t of CARD_TEXT) TEXT_BY_ID[t.id] = t;

const DEFS: Record<string, CardDef | undefined> = Object.create(null) as Record<string, CardDef | undefined>;
const ORDER = new Map(CARD_TEXT.map((t, i) => [t.id, i]));

export type CardSpec = Omit<CardDef, 'name' | 'rarity' | 'cls' | 'text' | 'anim'> & {
  anim?: CardDef['anim'];
  /** Override the plan text only when an implementation needs a clarified wording. */
  text?: string;
};

export function defineCard(spec: CardSpec): CardDef {
  const t = TEXT_BY_ID[spec.id];
  if (!t) throw new Error(`defineCard: unknown card id ${spec.id}`);
  if (DEFS[spec.id]) throw new Error(`defineCard: duplicate ${spec.id}`);
  const def: CardDef = {
    ...spec,
    name: t.name,
    rarity: t.rarity,
    cls: t.cls,
    text: spec.text ?? t.text,
    anim: spec.anim ?? { template: `${t.cls}.${t.rarity}` },
    hostile: spec.hostile ?? t.cls === 'attack',
  };
  DEFS[spec.id] = def;
  return def;
}

export function cardDef(id: string): CardDef | undefined {
  return DEFS[id];
}

export function mustCard(id: string): CardDef {
  const d = DEFS[id];
  if (!d) throw new Error(`unknown card ${id}`);
  return d;
}

export function cardText(id: string): CardText | undefined {
  return TEXT_BY_ID[id];
}

/** Implemented card definitions in catalog order. */
export function allCards(): CardDef[] {
  return Object.values(DEFS)
    .filter((d): d is CardDef => !!d)
    .sort((a, b) => (ORDER.get(a.id) ?? 0) - (ORDER.get(b.id) ?? 0));
}

/** Every card of the catalog (250), with `implemented` telling whether behaviour exists. */
export function catalogInfo(): CardInfo[] {
  return CARD_TEXT.map((t) => {
    const d = DEFS[t.id];
    const info: CardInfo = {
      id: t.id,
      name: t.name,
      rarity: t.rarity,
      cls: t.cls,
      text: d?.text ?? t.text,
      icon: d?.icon ?? '❔',
      placement: d?.placement ?? 'instant',
      implemented: !!d,
    };
    if (d?.long) info.long = d.long;
    if (d?.flavor) info.flavor = d.flavor;
    if (d?.free) info.free = true;
    if (d?.consumesMove) info.consumesMove = true;
    return info;
  });
}

export function cardInfo(id: string): CardInfo | undefined {
  return catalogInfo().find((c) => c.id === id);
}
