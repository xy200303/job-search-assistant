import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Alert, Button, Select, Spin, Switch, Tabs, Tooltip, Typography } from 'antd';
import { useAuthStore } from '@/stores/useAuthStore';
import { AimOutlined, FireOutlined, InfoCircleOutlined, MinusOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { useOutletContext } from 'react-router-dom';
import type { WorkspaceContext } from '@/pages/workspace/WorkspaceLayout';
import { useTranslation } from 'react-i18next';
import { HubApiError, hubRequest } from '@/api/client';
import { createGraph, sceneData, type Edge, type Link, type Role, type Scene } from './atlasGraph';
import type { ResumeRow } from './ResumeBook';
import { oneHop } from './oneHop';
import './CareerAtlas.css';

interface IndexPage { version: string; jobs: number; total: number; nodes: Role[]; edges: Edge[] }
interface Posting { job_id: string; title: string; company: string; salary_text: string }
interface Match extends Omit<Link, 'weight'> {
  weighted_skill_coverage: number;
  matched: string[];
  missing: string[] | null;
}
const endpoint = '/api/v1/career/network?';
const percent = (value: number) => (value * 100).toFixed(1) + '%';
const blank = { links: [] as Link[], path: [] as string[], matches: [] as Match[] };

interface SkyProps {
  scene: Scene;
  select: (id: string) => void;
  motion: boolean;
  setMotion: (enabled: boolean) => void;
  index: IndexPage;
}

function Sky({ scene, select, motion, setMotion, index }: SkyProps) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const graph = useRef<ReturnType<typeof createGraph> | null>(null);
  const [failed, setFailed] = useState(false);
  const initialMotion = useEffectEvent(() => motion);
  useEffect(() => {
    if (!scene.roles.length) return;
    try {
      graph.current = createGraph(host.current!, sceneData(scene), select, initialMotion(), () => setFailed(true));
    } catch {
      setFailed(true);
    }
    return () => {
      graph.current?.destroy();
      graph.current = null;
    };
  }, [scene, select]);
  useEffect(() => graph.current?.motion(motion), [motion]);
  return <div className={scene.local ? 'atlas-stage atlas-local' : 'atlas-stage'}>
    <div ref={host} className={'atlas-sky' + (motion && scene.local ? ' atlas-focus' : '')} />
    {failed ? <div className="atlas-fallback">
      <p>{t('atlas.fallback')}</p>
      {sceneData(scene).nodes.filter(role => role.id !== 'self').map(role =>
        <button key={role.id} className="atlas-row" onClick={() => select(role.id)}>{role.name}<b>{role.count}</b></button>)}
    </div> : <footer>
      <div className="atlas-stats">
        <Tooltip title={<>{t(scene.local ? 'atlas.expandHint' : 'atlas.hint')}<br />{t('atlas.legend')}</>}>
          <Button type="text" size="small" aria-label={t('atlas.legend')} icon={<InfoCircleOutlined />} />
        </Tooltip>
        <span>{scene.local ? t('atlas.connected', { count: scene.roles.length - 1 }) :
          `${index.total} ${t('atlas.roles')} · ${index.jobs.toLocaleString()} ${t('atlas.jobs')}`}</span>
      </div>
      <label>{t('atlas.motion')} <Switch size="small" checked={motion} onChange={setMotion} /></label>
      <div className="atlas-tools">
        <Button type="text" aria-label={t('atlas.zoomOut')} icon={<MinusOutlined />} onClick={() => graph.current?.zoom(1 / 1.3)} />
        <Button type="text" aria-label={t('atlas.zoomIn')} icon={<PlusOutlined />} onClick={() => graph.current?.zoom(1.3)} />
        <Button type="text" aria-label={t('atlas.reset')} icon={<AimOutlined />} onClick={() => graph.current?.fit()} />
      </div>
    </footer>}
  </div>;
}

export default function CareerAtlas() {
  const { accessToken, tenantId, chat } = useOutletContext<WorkspaceContext>();
  const { t } = useTranslation();
  const colorScheme = useAuthStore((s) => s.colorScheme);
  const [motion, setMotion] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [browse, setBrowse] = useState(false);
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
    setBrowse(false);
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
  const local = useMemo(() => current && mode === 'overview' && index
    ? oneHop(current.id, index.edges) : undefined, [current, index, mode]);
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
          if (next.version !== page.version || !next.nodes.length) throw new Error();
          page.nodes.push(...next.nodes);
          page.edges.push(...next.edges);
        }
        for (const role of page.nodes) role.name = role.example_title || role.name;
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

  const scene = useMemo<Scene>(() => {
    if (local && current) {
      return {
        roles: [current, ...local.ids.map(key => byId.get(key)!)],
        edges: local.links, local: true, links: [], path: [],
      };
    }
    return {
      roles: index?.nodes || [], edges: index?.edges || [],
      center: personal && resume ? { id: 'self', name: t('atlas.me'), count: 0, skills: [] } : undefined,
      links: result.links, path: result.path,
    };
  }, [byId, index, personal, resume, current, local, t, result]);
  const picker = (value: string, placeholder: string, change: (value: string) => void, search = false) =>
    <Select style={{ width: '100%' }} aria-label={placeholder} placeholder={placeholder} value={value || null}
      prefix={search ? <SearchOutlined /> : undefined} suffix={search ? null : undefined}
      classNames={{ popup: { root: 'atlas-options' } }}
      showSearch={{ optionFilterProp: 'search' }} options={options} onChange={value => change(value)} />;
  const row = (role: Role, detail: string, subtitle?: string) =>
    <button key={role.id} className="atlas-row" onClick={() => select(role.id)}>
      <span>{role.name}{subtitle && <small>{subtitle}</small>}</span><b>{detail}</b>
    </button>;

  return (
    <main id="dsh-workspace-main" tabIndex={-1} className="atlas" aria-label={t('atlas.title')}>
      <header>
        <Typography.Text strong>{t('atlas.title')}</Typography.Text>
        <Tabs size="small" activeKey={mode} items={['overview', 'personal', 'path'].map(key => ({ key, label: t('atlas.' + key) }))}
          onChange={value => {
            setBrowse(false);
            setMode(value);
            setResume('');
            setTarget('');
            if (value !== 'path') setId('');
          }} />
        <div className="atlas-bar">
          {picker('', t('atlas.search'), select, true)}
          {mode === 'overview' && !current && (
            <Button type="text" icon={<FireOutlined />} aria-pressed={browse} onClick={() => setBrowse(!browse)}>
              {t('atlas.browse')}
            </Button>
          )}
          {(current || resume) && <Button type="link" onClick={() => select('')}>{t('atlas.back')}</Button>}
        </div>
      </header>
      <div className="atlas-body">
        <section>
          {index && <Sky key={colorScheme + (local ? id : '')} index={index} scene={scene}
            motion={motion} setMotion={setMotion} select={select} />}
          {busy && <Spin className="atlas-loading" />}
        </section>
        {(error || personal || route || current || browse) && <aside key={mode + id}>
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
            <h3>{t('atlas.groupSkills')}</h3>
            <div className="atlas-tags">{current.skills.map(skill => <span key={skill}>{skill}</span>)}</div>
            <h3 className="atlas-neighbors">{t('atlas.connected', { count: local?.ids.length ?? 0 })}<small>{t('atlas.similarity')}</small></h3>
            {local?.ids.map(key => {
              const role = byId.get(key)!;
              const shared = current.skills.filter(skill => role.skills.includes(skill));
              return row(role, percent(local.neighbors.get(key)!), shared.length ? t('atlas.shared') + ' · ' + shared.join(' / ') : '');
            })}
            {posts.map(job => <p key={job.job_id}>{job.title}<br/>{job.company} · {job.salary_text || t('atlas.unknown')}</p>)}
            {more && <Button loading={posting} onClick={jobs} block>{t(posts.length ? 'atlas.more' : 'atlas.posts')} · {current.count}</Button>}
          </> : index && <>
            <h2>{index.total} {t('atlas.roles')}</h2>
            <p>{index.jobs.toLocaleString()} {t('atlas.jobs')} · {index.version}</p>
            <h3>{t('atlas.browse')}</h3>
            {index.nodes.slice(0, 12).map(role => row(role, role.count.toLocaleString(), role.skills.slice(0, 2).join(' / ')))}
          </>}
          <Button block onClick={chat}>{t('atlas.chat')}</Button>
        </aside>}
      </div>
    </main>
  );
}
