import * as echarts from 'echarts';
import { useEffect, useRef } from 'react';
import { useAuthStore } from '@/stores/useAuthStore';
import { type ChartCssPalette, readChartCssPalette } from '@/theme/antdTheme';

export interface EChartProps {
  buildOption: (palette: ChartCssPalette) => echarts.EChartsOption;
  height?: number;
}

export function EChart({ buildOption, height = 280 }: EChartProps) {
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
    // Defer one frame so Ant Design 6 CSS variables on documentElement are up to date after theme switch
    const raf = requestAnimationFrame(applyOption);

    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      instance.dispose();
    };
  }, [buildOption, colorScheme, locale]);

  return <div ref={containerRef} style={{ width: '100%', height }} />;
}
