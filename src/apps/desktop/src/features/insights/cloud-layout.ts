/** 词云的螺旋布局：从中心向外逐个放置，矩形碰撞检测，不依赖第三方库。 */

export interface CloudWord {
  term: string;
  weight: number;
}

export interface PlacedWord {
  term: string;
  x: number;
  y: number;
  fontSize: number;
  width: number;
  height: number;
}

export interface CloudLayoutOptions {
  width: number;
  height: number;
  /** 测量文本在指定字号下的宽高（由宿主注入 canvas 测量） */
  measure: (text: string, fontSize: number) => { width: number; height: number };
  minFontSize?: number;
  maxFontSize?: number;
  /** 词与词之间的最小间距 */
  padding?: number;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function overlaps(a: Rect, b: Rect, padding: number): boolean {
  return !(
    a.right + padding <= b.left ||
    a.left >= b.right + padding ||
    a.bottom + padding <= b.top ||
    a.top >= b.bottom + padding
  );
}

/** 按权重缩放到 [minFontSize, maxFontSize]，权重差用平方根压缩。 */
export function fontSizeFor(weight: number, minWeight: number, maxWeight: number, min: number, max: number): number {
  if (maxWeight <= minWeight) return (min + max) / 2;
  const ratio = Math.sqrt((weight - minWeight) / (maxWeight - minWeight));
  return min + (max - min) * ratio;
}

export function layoutCloud(words: CloudWord[], options: CloudLayoutOptions): PlacedWord[] {
  const { width, height, measure } = options;
  if (width <= 0 || height <= 0 || words.length === 0) return [];

  const minFontSize = options.minFontSize ?? 13;
  const maxFontSize = options.maxFontSize ?? 52;
  const padding = options.padding ?? 4;

  const sorted = [...words].sort((a, b) => b.weight - a.weight);
  const maxWeight = sorted[0]?.weight ?? 1;
  const minWeight = sorted[sorted.length - 1]?.weight ?? 1;
  const centerX = width / 2;
  const centerY = height / 2;

  const placed: PlacedWord[] = [];
  const rects: Rect[] = [];

  for (const word of sorted) {
    const fontSize = fontSizeFor(word.weight, minWeight, maxWeight, minFontSize, maxFontSize);
    const size = measure(word.term, fontSize);
    const halfWidth = size.width / 2;
    const halfHeight = size.height / 2;
    if (size.width > width || size.height > height) continue;

    const step = 0.22;
    const growth = 1.7;
    let found = false;
    for (let t = 0; t < 700; t += step) {
      // 椭圆螺旋：横向铺得更开，适配宽屏
      const angle = t;
      const radius = growth * t;
      const x = centerX + Math.cos(angle) * radius * 2.1;
      const y = centerY + Math.sin(angle) * radius;
      const rect: Rect = {
        left: x - halfWidth,
        top: y - halfHeight,
        right: x + halfWidth,
        bottom: y + halfHeight,
      };
      if (
        rect.left < 0 ||
        rect.top < 0 ||
        rect.right > width ||
        rect.bottom > height
      ) {
        continue;
      }
      if (rects.some((existing) => overlaps(rect, existing, padding))) continue;
      rects.push(rect);
      placed.push({
        term: word.term,
        x,
        y,
        fontSize,
        width: size.width,
        height: size.height,
      });
      found = true;
      break;
    }
    if (!found) continue;
  }

  return placed;
}