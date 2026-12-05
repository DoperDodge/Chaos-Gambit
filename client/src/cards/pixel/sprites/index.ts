import type { Rows } from '../draw';
import { CREATURES } from './creatures';
import { GENERATED } from './gen';
import { OBJECTS } from './objects';
import { TERRAIN } from './terrain';

/** Every sprite by key. Later sets win on a clash (there should be none; a test checks). */
export const SPRITES: Readonly<Record<string, Rows>> = {
  ...TERRAIN,
  ...OBJECTS,
  ...CREATURES,
  ...GENERATED,
};

export const SPRITE_SETS = { TERRAIN, OBJECTS, CREATURES, GENERATED } as const;
