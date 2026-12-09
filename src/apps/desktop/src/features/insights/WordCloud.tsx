import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, useTheme } from '@mui/material';
import type { TermStat } from './terms';
import { layoutCloud, type PlacedWord } from './cloud-layout';

export interface WordCloudProps {
  terms: TermStat[];
  height?: number;
  onSelect?: (term: TermStat) => void;
  emptyText?: string;
}

/** 词云：canvas 测宽 + SVG 绘制，字号按词频缩放。 */
export function WordCloud({ terms, height = 420, onSelect, emptyText = '暂无可展示的词' }: WordCloudProps) {
  const theme = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState('');

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = (): void => setWidth(element.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const placed = useMemo(() => {
    if (width <= 0 || terms.length === 0) return [];
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return [];
    const measure = (text: string, fontSize: number): { width: number; height: number } => {
      context.font = `${fontSize}px ${theme.typography.fontFamily ?? 'sans-serif'}`;
      return {
        width: Math.ceil(context.measureText(text).width),
        height: Math.ceil(fontSize * 1.15),
      };
    };
    return layoutCloud(
      terms.map((term) => ({ term: term.term, weight: term.count })),
      { width, height, measure },
    );
  }, [terms, width, height, theme.typography.fontFamily]);

  const countByTerm = useMemo(
    () => new Map(terms.map((term) => [term.term, term])),
    [terms],
  );

  const palette = [
    theme.palette.primary.main,
    theme.palette.secondary.main,
    theme.palette.success.main,
    theme.palette.info.main,
    theme.palette.warning.dark,
    theme.palette.text.secondary,
  ];
  const colorFor = (word: PlacedWord): string => {
    const index = [...word.term].reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length;
    return palette[index] ?? palette[0]!;
  };

  return (
    <Box
      ref={containerRef}
      sx={{ width: '100%', height, position: 'relative', overflow: 'hidden' }}
    >
      {placed.length === 0 ? (
        <Box
          sx={{
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'text.secondary',
          }}
        >
          {terms.length > 0 ? '当前区域放不下词云，请加宽窗口或减少词数' : emptyText}
        </Box>
      ) : (
        <svg
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="主题词云"
        >
          {placed.map((word) => {
            const stat = countByTerm.get(word.term);
            const active = hovered === word.term;
            return (
              <text
                key={word.term}
                x={word.x}
                y={word.y}
                fontSize={word.fontSize}
                fontWeight={word.fontSize >= 30 ? 600 : 400}
                fill={colorFor(word)}
                textAnchor="middle"
                dominantBaseline="middle"
                opacity={active ? 1 : 0.85}
                style={{ cursor: onSelect ? 'pointer' : 'default', transition: 'opacity 0.15s' }}
                onMouseEnter={() => setHovered(word.term)}
                onMouseLeave={() => setHovered('')}
                onClick={() => {
                  if (stat) onSelect?.(stat);
                }}
              >
                <title>{stat ? `${word.term}（出现 ${stat.count} 次 · ${stat.docs} 个文档）` : word.term}</title>
                {word.term}
              </text>
            );
          })}
        </svg>
      )}
    </Box>
  );
}