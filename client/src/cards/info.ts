import { catalogInfo, mustCard, type CardInfo } from '@cg/shared';

let byId: Map<string, CardInfo> | null = null;
/** Display data for a card id (definition merged with plan text). */
export function infoOf(id: string): CardInfo {
  byId ??= new Map(catalogInfo().map((c) => [c.id, c]));
  const hit = byId.get(id);
  if (hit) return hit;
  const d = mustCard(id);
  return {
    id,
    name: d.name,
    rarity: d.rarity,
    cls: d.cls,
    text: d.text,
    icon: d.icon,
    placement: d.placement,
    implemented: true,
  };
}
