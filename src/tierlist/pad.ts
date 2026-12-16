// Gamepad and keyboard input mapped to the same intents (pick up / move / drop / cancel).
import type { Dir } from "./model.ts";

export type Intent = Dir | "grab" | "cancel";

export const PAD_BUTTONS = 17;
export const STICK_ON = 0.6;
export const STICK_OFF = 0.3;

export type PadLike = { connected?: boolean; index?: number; id?: string; buttons: readonly { pressed: boolean; value?: number }[]; axes?: readonly number[] };
/** Per slot: pad key (index:id), pressed state of buttons 0..16 (D-pad merged with the left stick). */
export type PadsMemory = Record<number, { key: string; down: boolean[] }>;

/** Standard mapping: × (0) = pick up/drop, ○ (1) = cancel, D-pad 12-15; left stick acts like the D-pad. */
export function intentFor(button: number): Intent | null {
  if (button === 0) return "grab";
  if (button === 1) return "cancel";
  if (button === 12) return "up";
  if (button === 13) return "down";
  if (button === 14) return "left";
  if (button === 15) return "right";
  return null;
}

function state(pad: PadLike, prev: boolean[] | undefined): boolean[] {
  const down = Array.from({ length: PAD_BUTTONS }, (_, i) => {
    const b = pad.buttons[i];
    return !!b && (b.pressed || (b.value ?? 0) > 0.5);
  });
  // Stick with hysteresis: on above 0.6, off below 0.3.
  const ax = pad.axes ?? [];
  const x = Number.isFinite(ax[0]) ? ax[0] : 0;
  const y = Number.isFinite(ax[1]) ? ax[1] : 0;
  const was = (i: number) => !!prev?.[i];
  const stick = (i: number, v: number) => (was(i) ? v > STICK_OFF : v > STICK_ON);
  down[12] = down[12] || stick(12, -y);
  down[13] = down[13] || stick(13, y);
  down[14] = down[14] || stick(14, -x);
  down[15] = down[15] || stick(15, x);
  return down;
}

/**
 * Polls all pads (pollPad pattern of consolecheat-ex15, per pad). Returns intents on
 * press edges. The first poll of a pad, the first poll after a reconnect and the first
 * poll after a different pad appears in a slot only record the state.
 */
export function pollPads(pads: readonly (PadLike | null | undefined)[] | null | undefined, memory: PadsMemory): { intents: Intent[]; memory: PadsMemory; connected: string[] } {
  const next: PadsMemory = {};
  const intents: Intent[] = [];
  const connected: string[] = [];
  (pads ?? []).forEach((pad, slot) => {
    if (!pad || pad.connected === false) return;
    const index = pad.index ?? slot;
    const key = index + ":" + (pad.id ?? "");
    const prev = memory[index];
    const same = !!prev && prev.key === key;
    const down = state(pad, same ? prev.down : undefined);
    next[index] = { key, down };
    connected.push(pad.id ?? "");
    if (!same) return;
    down.forEach((d, b) => {
      if (!d || prev.down[b]) return;
      const it = intentFor(b);
      if (it) intents.push(it);
    });
  });
  return { intents, memory: next, connected };
}

export type KeyLike = { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; repeat?: boolean };

/** Keyboard on a focused item: arrows, Space/Enter = pick up/drop, Esc = cancel. */
export function keyIntent(e: KeyLike, carrying: boolean): Intent | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key === "ArrowUp") return "up";
  if (e.key === "ArrowDown") return "down";
  if (e.key === "ArrowLeft") return "left";
  if (e.key === "ArrowRight") return "right";
  if (e.repeat) return null;
  if (e.key === " " || e.key === "Spacebar" || e.key === "Enter") return "grab";
  if (e.key === "Escape" && carrying) return "cancel";
  return null;
}
