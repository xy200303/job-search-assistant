import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, ConfigProvider, Modal, Segmented, Select, Spin, Switch, theme } from 'antd';
import { AimOutlined, CloseOutlined, MinusOutlined, MoonOutlined, PlusOutlined, SunOutlined, RadarChartOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { HubApiError, hubRequest } from '@/api/client';
import { createGraph, sceneData, type Link, type Role, type Scene } from './atlasGraph';
import type { ResumeRow } from './ResumeBook';
import './CareerAtlas.css';

interface Props { accessToken: string; tenantId: string; close: () => void; chat: () => void }
interface IndexPage { version: string; jobs: number; total: number; nodes: Role[] }
interface Posting { job_id: string; title: string; company: string; salary_text: string }
interface Match extends Omit<Link, 'weight'> {
  weighted_skill_coverage: number;
  matched: string[];
  missing: string[] | null;
}
const endpoint = '/api/v1/career/network?';
const percent = (value: number) => (value * 100).toFixed(1) + '%';
const blank = { links: [] as Link[], path: [] as string[], matches: [] as Match[] };

function Sky({ scene, select, dark }: { scene: Scene; select: (id: string) => void; dark: boolean }) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const graph = useRef<ReturnType<typeof createGraph> | null>(null);
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState('');
  const { motion } = scene;
  useEffect(() => {
    const element = host.current!;
    const observer = new ResizeObserver(() => setSize(element.clientWidth + '/' + element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!size) return;
    const instance = createGraph(host.current!, select, motion);
    graph.current = instance;
    return () => {
      graph.current = null;
      instance.destroy();
    };
  }, [select, motion, size]);

  useEffect(() => {
    if (!size || !host.current || !graph.current) return;
    const instance = graph.current;
    const element = host.current;
    let stale = false;
    async function draw() {
      instance.setData(sceneData(scene, element));
      await instance.render();
      if (stale) return;
      await instance.zoomTo(1, false);
      if (stale) return;
      await instance.translateTo([0, 0], false);
      if (stale) return;
      if (scene.path.length > 0) await instance.fitView({ when: 'overflow' }, motion);
      else if (scene.center) await instance.focusElement(scene.center.id, motion);
      if (!stale) setFailed(false);
    }
    void draw().catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [scene, size, dark, motion]);

  return <div className="atlas-stage">
    <div ref={host} className="atlas-sky" />
    {failed && <Alert type="error" title={t('atlas.failure')} />}
    <div className="atlas-tools">
      <Button aria-label={t('atlas.zoomIn')} icon={<PlusOutlined />} onClick={() => void graph.current?.zoomBy(1.3, motion)} />
      <Button aria-label={t('atlas.zoomOut')} icon={<MinusOutlined />} onClick={() => void graph.current?.zoomBy(1 / 1.3, motion)} />
      <Button aria-label={t('atlas.reset')} icon={<AimOutlined />} onClick={() => void graph.current?.fitView({}, motion)} />
    </div>
    <div className="atlas-hint">{t('atlas.hint')}</div>
  </div>;
}

export default function CareerAtlas({ accessToken, tenantId, close, chat }: Props) {
  const { t } = useTranslation();
  const [dark, setDark] = useState(true);
  const [motion, setMotion] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [radial, setRadial] = useState(false);
  const [index, setIndex] = useState<IndexPage>();
  const [mode, setMode] = useState('overview');
  const [id, setId] = useState('');
  const [target, setTarget] = useState('');
  const [resume, setResume] = useState('');
  const [resumes, setResumes] = useState<ResumeRow[]>([]);
  const [response, setResponse] = useState({ key: '', result: blank });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [retry, setRetry] = useState(0);
  const [posts, setPosts] = useState<Posting[]>([]);
  const [more, setMore] = useState(true);
  const [posting, setPosting] = useState(false);
  const jobsRequest = useRef<AbortController | null>(null);
  const select = useCallback((value: string) => {
    setId(value);
    setMode('overview');
    setTarget('');
    setResume('');
  }, []);
  const personal = mode === 'personal';
  const route = mode === 'path';
  const byId = useMemo(() => new Map(index?.nodes.map(role => [role.id, role])), [index]);
  const options = useMemo(() => index?.nodes.map(role => ({
    value: role.id, label: role.name + ' · ' + role.count, search: [role.name, ...role.skills].join(' '),
  })), [index]);
  const current = byId.get(id);
  const version = index?.version;
  const requestKey = JSON.stringify([version, mode, id, target, resume]);
  const result = requestKey === response.key ? response.result : blank;
  const query = endpoint + 'version=' + encodeURIComponent(version || '');

  useEffect(() => {
    const controller = new AbortController();
    const auth = { accessToken, tenantId, signal: controller.signal };
    const setResult = (result: typeof blank) => setResponse({ key: requestKey, result });
    async function load() {
      setBusy(true);
      setError('');
      setPosts([]);
      setMore(true);
      setPosting(false);
      setResult(blank);
      if (!version) {
        const page = await hubRequest<IndexPage>(endpoint, auth);
        while (page.nodes.length < page.total) {
          const next = await hubRequest<IndexPage>(endpoint + 'version=' + encodeURIComponent(page.version) + '&offset=' + page.nodes.length, auth);
          if (!next.nodes.length) throw new Error();
          page.nodes.push(...next.nodes);
        }
        if (!auth.signal.aborted) setIndex(page);
      } else if (personal && !resume) {
        const rows: ResumeRow[] = [];
        for (;;) {
          const next = await hubRequest<ResumeRow[]>('/api/v1/resumes?offset=' + rows.length, auth);
          rows.push(...next);
          if (next.length < 20) break;
        }
        if (!auth.signal.aborted) setResumes(rows.filter(row => !row.draft));
      } else if (personal) {
        const data = await hubRequest<{ occupations: Match[] }>(query + '&resume=' + encodeURIComponent(resume), auth);
        if (!auth.signal.aborted) setResult({ ...blank, matches: data.occupations, links: data.occupations.map(match => ({
          ...match, weight: match.weighted_skill_coverage,
        })) });
      } else if (id && route && target) {
        const data = await hubRequest<{ path: string[] }>(query + '&id=' + encodeURIComponent(id) + '&to=' + encodeURIComponent(target), auth);
        if (!auth.signal.aborted) setResult({ ...blank, path: data.path });
      } else if (id && !route) {
        const data = await hubRequest<{ neighbors: Link[] }>(query + '&id=' + encodeURIComponent(id), auth);
        if (!auth.signal.aborted) setResult({ ...blank, links: data.neighbors });
      }
    }
    void load().catch(reason => {
      if (!auth.signal.aborted) setError(reason instanceof HubApiError ? reason.message : t('atlas.failure'));
    }).finally(() => { if (!auth.signal.aborted) setBusy(false); });
    return () => { controller.abort(); jobsRequest.current?.abort(); };
  }, [accessToken, tenantId, id, version, personal, resume, query, target, route, retry, requestKey, t]);

  async function jobs() {
    const controller = new AbortController();
    jobsRequest.current = controller;
    setPosting(true);
    try {
      const data = await hubRequest<{ jobs: Posting[]; has_more: boolean }>(
        query + '&jobs=true&id=' + encodeURIComponent(id) + '&offset=' + posts.length,
        { accessToken, tenantId, signal: controller.signal });
      if (controller.signal.aborted) return;
      setPosts([...posts, ...data.jobs]);
      setMore(data.has_more);
    } catch {
      if (!controller.signal.aborted) setError(t('atlas.failure'));
    } finally {
      if (!controller.signal.aborted) setPosting(false);
    }
  }

  const scene = useMemo<Scene>(() => ({
    roles: index?.nodes || [], center: personal && resume ? { id: 'self', name: t('atlas.me'), count: 0, skills: [] } : current,
    links: result.links, path: result.path, radial, motion,
  }), [index, personal, resume, current, t, result, radial, motion]);
  const picker = (value: string, placeholder: string, change: (value: string) => void) =>
    <Select style={{ width: '100%' }} placeholder={placeholder} value={value || undefined}
      showSearch={{ optionFilterProp: 'search' }} options={options} onChange={change} />;
  const row = (role: Role, detail: string, subtitle?: string) =>
    <button key={role.id} className="atlas-row" onClick={() => select(role.id)}>
      <span>{role.name}{subtitle && <small>{subtitle}</small>}</span><b>{detail}</b>
    </button>;

  return <ConfigProvider theme={{ algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm }}>
    <Modal open footer={null} closable={false} onCancel={close} width="100vw" style={{ top: 0, padding: 0, maxWidth: '100vw', margin: 0 }}
      styles={{ container: { padding: 0, borderRadius: 0, overflow: 'hidden' } }}>
      <div className={'atlas' + (dark ? '' : ' atlas-light') + (motion ? ' atlas-motion' : '')}>
        <header>
          <strong><RadarChartOutlined /> {t('atlas.title')}</strong>
          <Segmented value={mode} options={['overview','personal','path'].map(value => ({ value, label: t('atlas.' + value) }))}
            onChange={value => {
              setMode(value);
              setResume('');
              setTarget('');
              if (value !== 'path') setId('');
            }} />
          <label>{t('atlas.motion')} <Switch size="small" checked={motion} onChange={setMotion} /></label>
          <Button type="text" icon={dark ? <SunOutlined /> : <MoonOutlined />} aria-label={t(dark ? 'atlas.light' : 'atlas.dark')} onClick={() => setDark(!dark)} />
          <Button type="text" aria-label={t('atlas.close')} icon={<CloseOutlined />} onClick={close} />
        </header>
        <main>
          <section>
            <div className="atlas-bar">
              {picker('', t('atlas.search'), select)}
              {!scene.center && <Segmented options={[t('atlas.clusters'), t('atlas.orbit')]} value={t(radial ? 'atlas.orbit' : 'atlas.clusters')}
                onChange={value => setRadial(value === t('atlas.orbit'))} />}
              {scene.center && <Button onClick={() => select('')}>{t('atlas.back')}</Button>}
            </div>
            {index && <Sky scene={scene} dark={dark} select={select} />}
            {busy && <Spin className="atlas-loading" />}
          </section>
          <aside>
            {error && <Alert type="error" title={error} action={<Button onClick={() => { setIndex(undefined); setRetry(value => value + 1); }}>{t('atlas.retry')}</Button>} />}
            {personal ? <>
              <h2>{t('atlas.choose')}</h2>
              <Select style={{ width: '100%' }} placeholder={t('atlas.choose')} value={resume || undefined} onChange={setResume}
                options={resumes.map(item => ({ value: item.id, label: item.title }))} />
              {!busy && !resumes.length && <p>{t('atlas.empty')}</p>}
              {!!resume && <h3>{t('atlas.coverage')}</h3>}
              {result.matches.map(match => row(byId.get(match.occupation_id)!, percent(match.weighted_skill_coverage),
                t('atlas.matched') + ' · ' + match.matched.join(' / ') + (match.missing?.length ? '\n' + t('atlas.missing') + ' · ' + match.missing.join(' / ') : '')))}
            </> : route ? <>
              <h2>{t('atlas.path')}</h2>
              {picker(id, t('atlas.from'), setId)}
              {picker(target, t('atlas.to'), setTarget)}
              <p>{t('atlas.note')}</p>
              {id && target && !busy && !result.path.length && <p>{t('atlas.none')}</p>}
              {result.path.map((key, step) => {
                const role = byId.get(key)!;
                const previous = byId.get(result.path[step - 1]);
                return row(role, String(step + 1), role.skills.filter(skill => !previous?.skills.includes(skill)).join(' / '));
              })}
            </> : current ? <>
              <h2>{current.name}</h2>
              <p>{current.count} {t('atlas.jobs')}</p>
              <h3>{t('atlas.skills')}</h3>
              <div className="atlas-tags">{current.skills.map(skill => <span key={skill}>{skill}</span>)}</div>
              <h3>{t('atlas.near')}</h3>
              {result.links.map(link => {
                const role = byId.get(link.occupation_id)!;
                const shared = current.skills.filter(skill => role.skills.includes(skill));
                return row(role, percent(link.weight), shared.length ? t('atlas.shared') + ' · ' + shared.join(' / ') : '');
              })}
              {posts.map(job => <p key={job.job_id}>{job.title}<br/>{job.company} · {job.salary_text || t('atlas.unknown')}</p>)}
              {more && <Button loading={posting} onClick={jobs} block>{t(posts.length ? 'atlas.more' : 'atlas.posts')}</Button>}
            </> : index && <>
              <h2>{index.total} {t('atlas.roles')}</h2>
              <p>{index.jobs.toLocaleString()} {t('atlas.jobs')} · {index.version}</p>
              <p>{t('atlas.legend')}</p>
              <h3>{t('atlas.browse')}</h3>
              {index.nodes.slice(0, 12).map(role => row(role, role.count.toLocaleString(), role.skills.slice(0, 2).join(' / ')))}
            </>}
            <Button block onClick={chat}>{t('atlas.chat')}</Button>
          </aside>
        </main>
      </div>
    </Modal>
  </ConfigProvider>;
}
