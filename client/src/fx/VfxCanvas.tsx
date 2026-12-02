import { useLayoutEffect, useRef } from 'react';
import type { Side } from '@cg/shared';
import { attachBoard, detachBoard } from './vfx';
import styles from './Vfx.module.css';

/** The VFX canvas: rendered as a child of the main Board so it covers it exactly. */
export function VfxCanvas({
  board,
  w,
  h,
  orientation,
  size,
}: {
  board: number;
  w: number;
  h: number;
  orientation: Side;
  size: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const el = canvas?.parentElement;
    if (!canvas || !el) return;
    attachBoard({ canvas, el, board, w, h, orientation, size });
  }, [board, w, h, orientation, size]);
  useLayoutEffect(() => {
    const canvas = ref.current;
    return () => detachBoard(canvas);
  }, []);
  return <canvas ref={ref} className={styles.canvas} aria-hidden="true" />;
}
