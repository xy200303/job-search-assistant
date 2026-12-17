import { DeleteOutlined, EditOutlined, MoreOutlined, ReloadOutlined } from '@ant-design/icons';
import { App, Button, Dropdown, Input, Modal, Spin, Typography } from 'antd';
import { useEffect, useState, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { careerApi, type CareerChat, type ChatSummary } from '@/api/careerApi';

export interface ChatControls {
  guard: (action: () => void) => void;
  open?: (id?: string) => void;
  renamed?: (saved: CareerChat) => void;
}
export interface CareerOutlet {
  controls: RefObject<ChatControls | null>;
  refreshChats: () => void;
}

interface Props {
  token: string;
  tenant: string;
  controls: CareerOutlet['controls'];
  refresh: number;
  close: () => void;
}

export function ChatSidebar({ token, tenant, controls, refresh, close }: Props) {
  const { t } = useTranslation();
  const { modal, message } = App.useApp();
  const copy = (key: string) => t(`career.dialogue.${key}`);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const active = pathname === '/' && new URLSearchParams(search).get('chat');
  const [items, setItems] = useState<ChatSummary[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState<ChatSummary>();
  const [saving, setSaving] = useState(false);

  useEffect(() => { setPage(1); }, [refresh]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);
    void careerApi.chats(token, tenant, page).then((rows) => {
      if (!live) return;
      setItems((prev) => page === 1 ? rows : [...new Map([...prev, ...rows].map((item) => [item.id, item])).values()]);
      setMore(rows.length === 30);
    }).catch(() => { if (live) setFailed(true); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [token, tenant, page, reload, refresh]);

  function refreshList() {
    setPage(1);
    setReload((value) => value + 1);
  }
  function select(id: string) {
    if (active === id) return close();
    const proceed = () => {
      close();
      if (controls.current?.open) controls.current.open(id);
      else navigate(`/?chat=${encodeURIComponent(id)}`);
    };
    if (controls.current) controls.current.guard(proceed);
    else proceed();
  }
  async function rename() {
    if (!editing?.title.trim() || saving) return;
    setSaving(true);
    try {
      const saved = await careerApi.renameChat(token, tenant, editing.id, editing.title.trim());
      controls.current?.renamed?.(saved);
      setEditing(undefined);
      refreshList();
    } catch { void message.error(copy('error')); }
    finally { setSaving(false); }
  }
  function remove(item: ChatSummary) {
    const confirm = () => modal.confirm({
      title: copy('confirm'), content: item.title, okText: copy('delete'), okButtonProps: { danger: true },
      cancelText: copy('cancel'), onOk: async () => {
        try {
          await careerApi.deleteChat(token, tenant, item.id);
          if (active === item.id) controls.current?.open?.();
          refreshList();
        } catch { void message.error(copy('error')); }
      },
    });
    if (active === item.id && controls.current) controls.current.guard(confirm);
    else confirm();
  }
  return <section className="career-history" aria-label={copy('history')}>
    <Typography.Text type="secondary" className="career-history-label">{copy('history')}</Typography.Text>
    <div className="career-threads" onScroll={({ currentTarget: list }) => {
      if (more && !loading && !failed && list.scrollTop + list.clientHeight >= list.scrollHeight - 36) setPage(page + 1);
    }}>
      {items.map((item) => <div key={item.id} className="career-thread" data-current={item.id === active}>
        <Button type="text" aria-current={active === item.id ? 'page' : undefined} title={item.title} onClick={() => select(item.id)}>
          <span>{item.title}</span>
        </Button>
        <Dropdown trigger={['click']} menu={{ items: [
          { key: 'rename', icon: <EditOutlined />, label: copy('rename') },
          { key: 'delete', danger: true, icon: <DeleteOutlined />, label: copy('delete') },
        ], onClick: ({ key }) => key === 'rename' ? setEditing(item) : remove(item) }}>
          <Button type="text" aria-label={`${copy('more')} · ${item.title}`} icon={<MoreOutlined />} />
        </Dropdown>
      </div>)}
      {loading ? <Spin size="small" /> : failed ? <Button type="text" icon={<ReloadOutlined />} onClick={() => setReload(reload + 1)}>{t('career.common.retry')}</Button>
        : more ? <Button type="link" onClick={() => setPage(page + 1)}>{copy('more')}</Button>
        : !items.length && <Typography.Text type="secondary">{copy('empty')}</Typography.Text>}
    </div>
    <Modal title={copy('rename')} open={Boolean(editing)} onCancel={() => setEditing(undefined)} onOk={rename}
      okText={copy('rename')} cancelText={copy('cancel')} confirmLoading={saving} okButtonProps={{ disabled: !editing?.title.trim() }}>
      <Input maxLength={80} value={editing?.title} onPressEnter={rename} onChange={(event) => editing && setEditing({ ...editing, title: event.target.value })} />
    </Modal>
  </section>;
}
