import * as echarts from 'echarts';
import { useEffect, useRef } from 'react';
import { useAuthStore } from '@/stores/useAuthStore';
import { type ChartCssPalette, readChartCssPalette } from '@/theme/antdTheme';

export interface EChartProps {
  buildOption: (palette: ChartCssPalette) => echarts.EChartsOption;
  height?: number;
  onNodeClick?: (id: string) => void;
}

export function EChart({ buildOption, height = 280, onNodeClick }: EChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const colorScheme = useAuthStore((s) => s.colorScheme);
  const locale = useAuthStore((s) => s.locale);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const instance = echarts.init(el);
    const applyOption = () => {
      const palette = readChartCssPalette(el);
      instance.setOption(buildOption(palette), true);
    };
    const handleClick = (params: unknown) => {
      if (!onNodeClick) return;
      const event = params as { dataType?: string; data?: { id?: unknown } };
      if (event.dataType === 'node' && typeof event.data?.id === 'string') {
        onNodeClick(event.data.id);
      }
    };
    if (onNodeClick) instance.on('click', handleClick);
    // Defer one frame so Ant Design 6 CSS variables on documentElement are up to date after theme switch
    const raf = requestAnimationFrame(applyOption);

    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      if (onNodeClick) instance.off('click', handleClick);
      instance.dispose();
    };
  }, [buildOption, colorScheme, locale, onNodeClick]);

  return <div ref={containerRef} style={{ width: '100%', height }} />;
}
