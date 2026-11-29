"use client";

import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import type { Group } from "three";

/**
 * Scene labels without a React root per label: an <Anchor> inside the Canvas projects its world
 * position to screen space every frame into a shared map, and one plain DOM <LabelLayer> over the
 * canvas moves each label to its anchor. Labels can't drop on mount, and stay crisp DOM text.
 */
export type AnchorMap = Map<string, { x: number; y: number; visible: boolean }>;

const v = new Vector3();

export function Anchor({ id, anchors, position }: { id: string; anchors: AnchorMap; position: [number, number, number] }) {
  const ref = useRef<Group>(null);
  useFrame(({ camera, size }) => {
    if (!ref.current) return;
    // matrixWorld is stale until the first render; update it so frame one projects correctly
    ref.current.updateWorldMatrix(true, false);
    v.setFromMatrixPosition(ref.current.matrixWorld).project(camera);
    anchors.set(id, {
      x: ((v.x + 1) / 2) * size.width,
      y: ((1 - v.y) / 2) * size.height,
      visible: v.z < 1,
    });
  });
  useEffect(() => () => void anchors.delete(id), [anchors, id]);
  return <group ref={ref} position={position} />;
}

export interface LabelSpec {
  id: string;
  text: string;
  /** Colour of the leading state dot (omit for no dot). */
  dot?: string;
  className?: string;
}

/** `top` is the height of whatever floats over the top of the scene (a bar): labels stay below it.
 * Labels are also kept inside the sides, and one that would cover another moves up a row. The
 * first label in the list is placed first, so it keeps its spot. */
export function LabelLayer({
  anchors,
  labels,
  top = 8,
  right = 0,
  avoid,
}: {
  anchors: AnchorMap;
  labels: LabelSpec[];
  top?: number;
  right?: number;
  /** Selector of an element over the scene that labels must stay clear of: they drop below it. */
  avoid?: string;
}) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const root = layer.current;
      if (root) {
        // on a wide screen a panel may cover the right of the scene: labels stay left of it
        const width = root.clientWidth - (root.clientWidth > 900 ? right : 0);
        const placed: { x: number; y: number; w: number; h: number }[] = [];
        const frame0 = root.getBoundingClientRect();
        const block = avoid ? document.querySelector(avoid)?.getBoundingClientRect() : undefined;
        const zone = block ? { left: block.left - frame0.left - 12, right: block.right - frame0.left + 12, bottom: block.bottom - frame0.top } : null;
        for (const el of root.children as HTMLCollectionOf<HTMLElement>) {
          const a = anchors.get(el.dataset.anchor ?? "");
          if (!a || !a.visible) {
            el.style.opacity = "0";
            continue;
          }
          const w = el.offsetWidth;
          const h = el.offsetHeight;
          const x = Math.min(Math.max(a.x, w / 2 + 8), Math.max(w / 2 + 8, width - w / 2 - 8));
          // the highest a label may sit: under the bar, and under the title when it is below one
          const under = zone && x + w / 2 > zone.left && x - w / 2 < zone.right ? zone.bottom + h + 10 : 0;
          const floor = Math.max(top + h + 6, under);
          let y = Math.max(a.y, floor);
          let down = false;
          for (let tries = 0; tries < 10; tries++) {
            const hit = placed.find((p) => Math.abs(p.x - x) < (p.w + w) / 2 + 6 && Math.abs(p.y - y) < Math.max(p.h, h) + 4);
            if (!hit) break;
            // move clear of it: up if there is room under the bar and the title, otherwise down.
            // Once a label has had to go down it keeps going down, so it cannot bounce between two.
            if (!down && hit.y - hit.h - 6 >= floor) y = hit.y - hit.h - 6;
            else {
              down = true;
              y = hit.y + h + 6;
            }
          }
          placed.push({ x, y, w, h });
          el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
          el.style.opacity = "1";
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [anchors, top, right, avoid]);

  return (
    <div className="label-layer" ref={layer} aria-hidden>
      {labels.map((l) => (
        <div key={l.id} data-anchor={l.id} className={`tag ${l.className ?? ""}`}>
          {l.dot && <i className="tag-dot" style={{ background: l.dot, boxShadow: `0 0 8px ${l.dot}` }} />}
          <span>{l.text}</span>
        </div>
      ))}
    </div>
  );
}
