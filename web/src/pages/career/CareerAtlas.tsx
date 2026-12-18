import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Alert, Button, ConfigProvider, Segmented, Select, Spin, Switch } from 'antd';
import { buildAntdTheme } from '@/theme/antdTheme';
import { AimOutlined, ArrowLeftOutlined, MinusOutlined, MoonOutlined, PlusOutlined, SunOutlined, RadarChartOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { HubApiError, hubRequest } from '@/api/client';
import { createGraph, sceneData, type Edge, type Link, type Role, type Scene } from './atlasGraph';
import type { ResumeRow } from './ResumeBook';
import { JobNeighborhood, type Neighborhood, type Posting } from './JobNeighborhood';
import './CareerAtlas.css';

interface Props { accessToken: string; tenantId: string; close: () => void; chat: () => void }
interface IndexPage { version: string; jobs: number; total: number; nodes: Role[]; edges: Edge[] }
interface Match extends Omit<Link, 'weight'> {
  weighted_skill_coverage: number;
  matched: string[];
  missing: string[] | null;
}
const endpoint = '/api/v1/career/network?';
const percent = (value: number) => (value * 100).toFixed(1) + '%';
const blank = { links: [] as Link[], path: [] as string[], matches: [] as Match[], jobs: undefined as Neighborhood | undefined };

function Sky({ scene, select, motion }: { scene: Scene; select: (id: string) => void; motion: boolean }) {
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
  return <div className="atlas-stage">
    <div ref={host} className="atlas-sky" />
    {failed ? <div className="atlas-fallback">
      <p>{t('atlas.fallback')}</p>
      {sceneData(scene).nodes.filter(role => role.id !== 'self').map(role =>
        <button key={role.id} className="atlas-row" onClick={() => select(role.id)}>{role.name}<b>{role.count}</b></button>)}
    </div> : <>
      <div className="atlas-tools">
        <Button aria-label={t('atlas.zoomIn')} icon={<PlusOutlined />} onClick={() => graph.current?.zoom(1.3)} />
        <Button aria-label={t('atlas.zoomOut')} icon={<MinusOutlined />} onClick={() => graph.current?.zoom(1 / 1.3)} />
        <Button aria-label={t('atlas.reset')} icon={<AimOutlined />} onClick={() => graph.current?.fit()} />
      </div>
      <div className="atlas-hint">{t('atlas.hint')}</div>
    </>}
  </div>;
}

export default function CareerAtlas({ accessToken, tenantId, close, chat }: Props) {
  const { t } = useTranslation();
  const [dark, setDark] = useState(true);
  const [motion, setMotion] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [browse, setBrowse] = useState(false);
  const [index, setIndex] = useState<IndexPage>();
  const [mode, setMode] = useState('overview');
  const [id, setId] = useState('');
  const [jobId, setJobId] = useState('');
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
  const select = useCallback((value: string, postingId = '') => {
    setBrowse(false);
    setId(value);
    setJobId(postingId);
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
  const requestKey = JSON.stringify([version, mode, id, jobId, target, resume]);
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
      } else if (id && !route) {
        const params = new URLSearchParams({ id, job_id: jobId, expand: 'true' });
        const jobs = await hubRequest<Neighborhood>(query + '&' + params, auth);
        if (!auth.signal.aborted) setResult({ ...blank, jobs });
      }
    }
    void load().catch(reason => {
      if (!auth.signal.aborted) setError(reason instanceof HubApiError ? reason.message : t('atlas.failure'));
    }).finally(() => { if (!auth.signal.aborted) setBusy(false); });
    return () => { controller.abort(); jobsRequest.current?.abort(); };
  }, [accessToken, tenantId, id, jobId, version, personal, resume, query, target, route, retry, requestKey, t]);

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
    roles: index?.nodes || [], edges: index?.edges || [], center: result === blank ? undefined : personal && resume
      ? { id: 'self', name: t('atlas.me'), count: 0, skills: [] } : current,
    links: result.links, path: result.path,
  }), [index, personal, resume, current, t, result]);
  const picker = (value: string, placeholder: string, change: (value: string) => void) =>
    <Select style={{ width: '100%' }} placeholder={placeholder} value={value || null}
      classNames={{ popup: { root: 'atlas-options' } }}
      showSearch={{ optionFilterProp: 'search' }} options={options} onChange={value => change(value)} />;
  const row = (role: Role, detail: string, subtitle?: string) =>
    <button key={role.id} className="atlas-row" onClick={() => select(role.id)}>
      <span>{role.name}{subtitle && <small>{subtitle}</small>}</span><b>{detail}</b>
    </button>;

  return <ConfigProvider theme={{ ...buildAntdTheme(dark ? 'dark' : 'light'), inherit: false }}>
      <div id="dsh-workspace-main" tabIndex={-1} className={'atlas' + (dark ? '' : ' atlas-light')}>
        <header>
          <Button type="text" aria-label={t('atlas.close')} icon={<ArrowLeftOutlined />} onClick={close} />
          <strong><RadarChartOutlined /> {t('atlas.title')}</strong>
          <Segmented value={mode} options={['overview','personal','path'].map(value => ({ value, label: t('atlas.' + value) }))}
            onChange={value => {
              setBrowse(false);
              setMode(value);
              setJobId('');
              setResume('');
              setTarget('');
              if (value !== 'path') setId('');
            }} />
          <label>{t('atlas.motion')} <Switch size="small" checked={motion} onChange={setMotion} /></label>
          <Button type="text" icon={dark ? <SunOutlined /> : <MoonOutlined />} aria-label={t(dark ? 'atlas.light' : 'atlas.dark')} onClick={() => setDark(!dark)} />
        </header>
        <div className="atlas-body">
          <section>
            <div className="atlas-bar">
              {picker('', t('atlas.search'), select)}
              {mode === 'overview' && !current && <Button aria-pressed={browse} onClick={() => setBrowse(!browse)}>{t('atlas.browse')}</Button>}
              {(current || resume) && <Button onClick={() => select('')}>{t('atlas.back')}</Button>}
            </div>
            {result.jobs ? <JobNeighborhood key={result.jobs.center.job_id} data={result.jobs} motion={motion} select={select} />
              : index && (!current || route) && <Sky key={String(dark)} scene={scene} motion={motion} select={select} />}
            {busy && <Spin className="atlas-loading" />}
          </section>
          {(error || personal || route || current || browse) && <aside key={mode + id + jobId}>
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
              <h2>{result.jobs?.center.title || (jobId ? t('atlas.loading') : current.name)}</h2>
              {result.jobs && <p>{result.jobs.center.company || t('atlas.unknown')}<br/>
                {result.jobs.center.cities?.join(' / ') || t('atlas.unknown')} · {result.jobs.center.salary_text || t('atlas.unknown')}</p>}
              <h3>{t('atlas.groupSkills')}</h3>
              <div className="atlas-tags">{current.skills.map(skill => <span key={skill}>{skill}</span>)}</div>
              {result.jobs && <h3>{t('atlas.near')} · {result.jobs.nearby.length}</h3>}
              {result.jobs?.nearby.map(job => <button key={job.job_id} className="atlas-row"
                onClick={() => select(job.occupation_id, job.job_id)}>
                <span>{job.title}<small>{job.company || t('atlas.unknown')} · {job.salary_text || t('atlas.unknown')}</small></span>
              </button>)}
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
        {index && !current && !resume && <footer>
          <span>{index.total} {t('atlas.roles')} · {index.jobs.toLocaleString()} {t('atlas.jobs')}</span>
          <span>{t('atlas.legend')}</span>
        </footer>}
      </div>
  </ConfigProvider>;
}
