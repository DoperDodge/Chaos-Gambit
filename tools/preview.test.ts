/**
 * Codex animation previews (M8): every card gets a demo, demos are deterministic, and face-down
 * cards are shown doing their job: Traps spring, Counters cancel an enemy card.
 */
import { describe, expect, it } from 'vitest';
import { allCards, apply, cardDef } from '../shared/src/index.js';
import { buildPreview } from '../client/src/app/preview.js';

describe('Codex previews', () => {
  const scripts = new Map(allCards().map((c) => [c.id, buildPreview(c.id)] as const));

  it('every card has a preview whose steps replay cleanly', () => {
    expect(scripts.size).toBe(253);
    for (const [id, sc] of scripts) {
      expect(sc, id).not.toBeNull();
      let s = sc!.start;
      expect(
        s.players[sc!.side].hand.some((h) => h.id === id),
        id,
      ).toBe(true);
      for (const step of sc!.steps) {
        const r = apply(s, step.actor, step.action);
        expect(r.ok, `${id}: ${r.ok ? '' : r.error}`).toBe(true);
        if (r.ok) s = r.state;
      }
    }
  });

  it('is deterministic', () => {
    for (const id of ['TRP-C01', 'CTR-C01', 'ATK-L01', 'RLM-L01', 'CHS-E01'])
      expect(JSON.stringify(buildPreview(id))).toBe(JSON.stringify(scripts.get(id)));
  });

  it('traps spring (all but No Man’s Land, which only lays mines)', () => {
    const traps = allCards().filter((c) => c.trap);
    const unsprung = traps.filter((c) => scripts.get(c.id)?.outcome !== 'sprung').map((c) => c.id);
    expect(unsprung).toEqual(traps.filter((c) => c.trap!.trigger === 'none').map((c) => c.id));
  });

  it('counters that cancel cards are shown cancelling one', () => {
    for (const c of allCards().filter((d) => d.counter?.negates)) {
      const sc = scripts.get(c.id)!;
      expect(sc.outcome, c.id).toBe('cancelled');
      const last = sc.steps[sc.steps.length - 1]!;
      expect(last.actor).not.toBe(sc.side);
      expect(last.action.t).toBe('PLAY_CARD');
    }
  });

  it('No Limits arrives, then dashes with a strike on its first step and its seventh', () => {
    const sc = scripts.get('EFF-M03')!;
    expect(sc.outcome).toBe('dashed');
    expect(sc.steps.map((x) => [x.actor, x.action.t])).toEqual([
      [sc.side, 'PLAY_CARD'],
      [sc.side, 'DASH'],
    ]);
    let s = sc.start;
    const events = sc.steps.flatMap((step) => {
      const r = apply(s, step.actor, step.action);
      if (!r.ok) throw new Error(r.error);
      s = r.state;
      return r.events.map((e) => e.ev);
    });
    const dash = events.find((e) => e.t === 'PIECE_MOVED' && e.path);
    expect(dash && dash.t === 'PIECE_MOVED' ? dash.path : []).toHaveLength(7);
    expect(events.filter((e) => e.t === 'PIECE_CAPTURED')).toHaveLength(2);
  });

  it('ordinary cards are simply played by their owner', () => {
    for (const c of allCards().filter((d) => d.placement !== 'set' && d.id !== 'EFF-M03')) {
      const sc = scripts.get(c.id)!;
      expect(sc.outcome, c.id).toBe('played');
      expect(sc.steps).toHaveLength(1);
      expect(cardDef(c.id)).toBeDefined();
    }
  });
});
