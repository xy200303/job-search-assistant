import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from 'antd';
import { AimOutlined, MinusOutlined, PlusOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';

export interface Posting {
  job_id: string;
  occupation_id: string;
  title: string;
  company: string;
  salary_text: string;
  cities?: string[] | null;
}

export interface Neighborhood {
  center: Posting;
  nearby: Posting[];
}

interface Props {
  data: Neighborhood;
  motion: boolean;
  select: (role: string, job: string) => void;
}

const origin = { left: 0, top: 0, scale: 1 };
const limit = (scale: number) => Math.min(2.5, Math.max(0.45, scale));

export function JobNeighborhood({ data, motion, select }: Props) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const drag = useRef<{ left: number; top: number } | null>(null);
  const [view, setView] = useState(origin);
  const [hover, setHover] = useState('');
  const [paths, setPaths] = useState<string[]>([]);
  const zoom = (factor: number) => setView(previous => ({ ...previous, scale: limit(previous.scale * factor) }));

  useLayoutEffect(() => {
    const frame = host.current!;
    const surface = board.current!;
    const draw = () => {
      const middle = surface.clientWidth / 2;
      const baseline = surface.clientHeight / 2;
      const points = surface.querySelectorAll<HTMLElement>('.atlas-branch i');
      setPaths(Array.from(points, point => {
        const left = point.offsetLeft + point.offsetWidth / 2;
        const top = point.offsetTop + point.offsetHeight / 2;
        const bend = (left + middle) / 2;
        return 'M' + middle + ' ' + baseline + ' C' + bend + ' ' + baseline + ' ' + bend + ' ' + top + ' ' + left + ' ' + top;
      }));
      const fit = Math.min(1, frame.clientWidth / surface.offsetWidth, frame.clientHeight / surface.offsetHeight);
      surface.style.setProperty('--atlas-fit', String(fit));
    };
    const observer = new ResizeObserver(draw);
    observer.observe(frame);
    observer.observe(surface);
    surface.querySelectorAll('.atlas-branch').forEach(point => observer.observe(point));
    draw();
    return () => observer.disconnect();
  }, [data]);

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { left: event.clientX - view.left, top: event.clientY - view.top };
  };
  return <div className="atlas-stage">
    <div className="atlas-viewport" ref={host}
      onPointerDown={start} onLostPointerCapture={() => { drag.current = null; }}
      onPointerMove={event => {
        const anchor = drag.current;
        if (anchor) setView({ ...view, left: event.clientX - anchor.left, top: event.clientY - anchor.top });
      }}
      onWheel={event => zoom(Math.exp(-event.deltaY * 0.001))}>
      <div ref={board} className={'atlas-board' + (motion ? ' atlas-flow' : '')}
        style={{ transform: 'translate(' + view.left + 'px,' + view.top + 'px) scale(calc(' + view.scale + ' * var(--atlas-fit, 1)))' }}>
        <svg aria-hidden="true">
          {paths.slice(0, data.nearby.length).map((path, index) => <path key={data.nearby[index].job_id} d={path}
            className={hover === data.nearby[index].job_id ? 'active' : ''}
            style={{ stroke: 'var(--atlas-hue' + (index % 7) + ')' }} />)}
        </svg>
        <strong className="atlas-center">{data.center.title}</strong>
        {data.nearby.map((post, index) => <button key={post.job_id} className="atlas-branch"
          style={{ gridColumn: index % 2 ? 3 : 1, gridRow: Math.floor(index / 2) + 1 }}
          onClick={() => select(post.occupation_id, post.job_id)}
          onMouseEnter={() => setHover(post.job_id)} onMouseLeave={() => setHover('')}
          onFocus={() => setHover(post.job_id)} onBlur={() => setHover('')}>
          <span>{post.title}</span><i style={{ background: 'var(--atlas-hue' + (index % 7) + ')' }} />
        </button>)}
      </div>
    </div>
    <div className="atlas-tools">
      <Button aria-label={t('atlas.zoomIn')} icon={<PlusOutlined />} onClick={() => zoom(1.25)} />
      <Button aria-label={t('atlas.zoomOut')} icon={<MinusOutlined />} onClick={() => zoom(0.8)} />
      <Button aria-label={t('atlas.reset')} icon={<AimOutlined />} onClick={() => setView(origin)} />
    </div>
    <div className="atlas-hint">{t('atlas.expandHint')}</div>
  </div>;
}
