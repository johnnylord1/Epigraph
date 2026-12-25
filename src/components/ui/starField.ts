/** Where the stars of the night sky sit, and how each one looks at a given moment. */

export interface Star {
  /** Position as a share of the sky's width and height. */
  x: number;
  y: number;
  /** Diameter in CSS pixels. */
  size: number;
  opacity: number;
  /** Seconds for one way of the twinkle, and seconds before it starts. */
  duration: number;
  delay: number;
}

export interface Sparkle {
  x: number;
  y: number;
  scale: number;
  duration: number;
  delay: number;
}

/** A four-pointed star on a 20 × 20 square. */
export const SPARK_PATH = "M10 0L11.3 8.7L20 10L11.3 11.3L10 20L8.7 11.3L0 10L8.7 8.7Z";

const SIZES = [0.9, 1.3, 2];

export function starField(count: number, seed: number): { dots: Star[]; sparkles: Sparkle[] } {
  let s = seed * 9301 + 49297;
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  const dots = Array.from({ length: count }, (_, i): Star => ({
    x: rnd(),
    y: rnd(),
    size: SIZES[i % 3] * (0.8 + rnd() * 0.5),
    opacity: 0.45 + rnd() * 0.55,
    duration: 2.4 + rnd() * 5,
    delay: rnd() * 6,
  }));

  const sparkles = Array.from({ length: Math.max(2, Math.round(count / 45)) }, (): Sparkle => {
    const x = 8 + rnd() * 84;
    let y = 6 + rnd() * 80;
    if (x < 40 && y < 40) y += 44;
    return { x: x / 100, y: y / 100, scale: 0.6 + rnd() * 0.7, duration: 4 + rnd() * 4, delay: rnd() * 5 };
  });

  return { dots, sparkles };
}

const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;
const between = (from: number, to: number, t: number) => from + (to - from) * ease(t);

/** Dims to a quarter, then comes back slightly larger; the next round runs the other way. */
export function twinkleAt(seconds: number, { duration, delay }: { duration: number; delay: number }) {
  const rounds = Math.max(0, seconds - delay) / duration;
  const part = rounds % 1;
  const t = Math.floor(rounds) % 2 === 0 ? part : 1 - part;
  return {
    opacity: t < 0.6 ? between(1, 0.25, t / 0.6) : between(0.25, 1, (t - 0.6) / 0.4),
    scale: between(1, 1.25, t),
  };
}

/** Opens and closes while it makes an eighth of a turn. */
export function sparkAt(seconds: number, { duration, delay }: { duration: number; delay: number }) {
  const part = (Math.max(0, seconds - delay) / duration) % 1;
  const t = part < 0.5 ? part * 2 : 2 - part * 2;
  return {
    opacity: between(0.2, 0.9, t),
    scale: between(0.55, 1, t),
    turn: between(0, Math.PI / 4, t),
  };
}
