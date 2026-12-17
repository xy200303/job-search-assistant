const assert = require('node:assert/strict');
const test = require('node:test');
const { resolve } = require('node:path');

const root = resolve(__dirname, '../node_modules/.cache/career-tests');
const load = (name) => require(resolve(root, name));
const auth = { token: 'isolated-test', tenantId: 'example' };
let active = auth;
let definition;
global.Page = (page) => { definition = page; };
global.wx = {
  getStorageSync: () => undefined,
  setNavigationBarTitle() {}, setTabBarItem() {},
  showToast() { assert.fail('Unexpected toast'); },
};
load('stores/auth.js').getMpAuth = () => active;
load('utils/career.js').requireMpAuth = () => active;
const { mpCareerApi } = load('api/career.js');
const streamChat = mpCareerApi.sendChat;
const { MpApiError } = load('api/client.js');
load('pages/home/index.js');

test('chunked replies preserve Unicode, tool order and conflict errors; EOF is not success', async () => {
  let pending;
  let chunk;
  global.wx.request = options => {
    pending = options;
    return { onChunkReceived(fn) { chunk = fn; }, abort() {} };
  };
  const events = [];
  const start = () => streamChat(auth.token, auth.tenantId, { text: '测试', consent: true, revision: 0 }, event => events.push(event));
  const emit = event => {
    for (const byte of Buffer.from(`data: ${JSON.stringify(event)}\r\n\r\n`)) chunk({ data: Uint8Array.of(byte).buffer });
  };
  const result = start();
  assert.equal(pending.header['X-Tenant-Id'], auth.tenantId);
  emit({ type: 'tool_start', query: '开发' });
  emit({ type: 'tool_result', search: { query: '开发', results: [] } });
  emit({ type: 'delta', text: '**中文**🚀' });
  assert.deepEqual(events.map(event => event.type), ['tool_start', 'tool_result', 'delta']);
  assert.equal(events[2].text, '**中文**🚀');
  emit({ type: 'done', chat: { id: 'saved', messages: [{ role: 'assistant', content: events[2].text }] } });
  pending.success({ statusCode: 200 });
  assert.equal((await result).id, 'saved');
  const conflict = start();
  emit({ type: 'error', err_key: 'err.career.chat_conflict' });
  await assert.rejects(conflict, { errKey: 'err.career.chat_conflict' });
  const eof = start();
  pending.success({ statusCode: 200 });
  await assert.rejects(eof);
});

function fixture() {
  active = auth;
  const page = { ...definition, data: { ...definition.data }, setData(update) { Object.assign(this.data, update); } };
  page.onShow();
  page.setData({ chat: { id: 'thread', revision: 1, messages: [] }, text: '  未发送草稿  ' });
  const sent = [];
  mpCareerApi.sendChat = async (token, tenant, input) => {
    sent.push(input);
    throw new MpApiError('err.career.chat_conflict', 'changed');
  };
  mpCareerApi.openChat = async () => ({ id: 'thread', revision: 2, messages: [{ role: 'user', content: '来自另一端' }, { role: 'assistant', content: '已读取' }] });
  return { page, sent };
}

test('only an explicit send submits the draft, without a separate checkbox', async () => {
  const { page, sent } = fixture();
  page.reset();
  page.input({ detail: { value: '   ' } });
  await page.perform('send');
  page.input({ detail: { value: '  测试问题  ' } });
  assert.equal(sent.length, 0);
  mpCareerApi.sendChat = async (token, tenant, input) => {
    sent.push(input);
    return { id: 'new', revision: 1, messages: [{ role: 'user', content: input.text }] };
  };
  await page.perform('send');
  assert.deepEqual(sent, [{ id: undefined, revision: 0, text: '测试问题', consent: true }]);
  assert.equal(page.data.text, '');
  assert.equal(Object.hasOwn(page.data, 'consent'), false);
});

test('new chat asks only when needed and cancellation leaves message intact', () => {
  const { page } = fixture();
  let prompts = 0;
  global.wx.showModal = ({ success }) => { prompts++; success({ confirm: false }); };
  page.newChat();
  assert.equal(prompts, 1);
  assert.equal(page.data.text, '  未发送草稿  ');
  assert.equal(page.data.chat.id, 'thread');
  page.setData({ text: '' });
  page.newChat();
  assert.equal(prompts, 1);
  assert.equal(page.data.chat, null);
});

test('current history entry never discards input; cancelled switch makes no request', () => {
  const { page } = fixture();
  let prompts = 0;
  let reads = 0;
  mpCareerApi.openChat = async () => { reads++; };
  global.wx.showModal = ({ success }) => { prompts++; success({ confirm: false }); };
  page.setData({ listing: true });
  page.open({ currentTarget: { dataset: { id: 'thread' } } });
  assert.equal(page.data.listing, false);
  assert.equal(prompts, 0);
  page.open({ currentTarget: { dataset: { id: 'other' } } });
  assert.equal(prompts, 1);
  assert.equal(reads, 0);
  assert.equal(page.data.text, '  未发送草稿  ');
});

test('confirmed switch preserves draft until the requested history loads successfully', async () => {
  const { page } = fixture();
  let reads = 0;
  let notices = 0;
  const toast = global.wx.showToast;
  try {
    global.wx.showModal = ({ success }) => success({ confirm: true });
    global.wx.showToast = () => { notices++; };
    mpCareerApi.openChat = async () => {
      reads++;
      if (reads === 1) throw new Error('offline');
      return { id: 'other', messages: [], revision: 2 };
    };
    const entry = { currentTarget: { dataset: { id: 'other' } } };
    page.open(entry);
    await new Promise((done) => setImmediate(done));
    assert.equal(notices, 1);
    assert.equal(page.data.text, '  未发送草稿  ');
    assert.equal(page.data.chat.id, 'thread');
    page.open(entry);
    await new Promise((done) => setImmediate(done));
    assert.equal(page.data.chat.id, 'other');
    assert.equal(page.data.text, '');
  } finally { global.wx.showToast = toast; }
});

test('a delayed discard decision does not wipe a newer draft or another account', () => {
  const { page } = fixture();
  let confirm;
  global.wx.showModal = ({ success }) => { confirm = () => success({ confirm: true }); };
  page.newChat();
  page.setData({ text: 'edited' });
  confirm();
  assert.equal(page.data.text, 'edited');
  page.newChat();
  active = { token: 'other', tenantId: 'example' };
  page.onShow();
  page.setData({ text: 'edited' });
  confirm();
  assert.equal(page.data.text, 'edited');
});

test('conflict restores the latest revision without resending or losing draft whitespace', async () => {
  const { page, sent } = fixture();
  await page.perform('send');
  assert.equal(page.data.recovery, 'synced');
  assert.equal(page.data.text, '  未发送草稿  ');
  assert.equal(page.data.chat.revision, 2);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].consent, true);
  await page.perform('send');
  assert.equal(sent[1].revision, 2);
});

test('a failed refresh blocks POST; retry only reads history', async () => {
  const { page, sent } = fixture();
  const open = mpCareerApi.openChat;
  mpCareerApi.openChat = async () => { throw new Error('offline'); };
  await page.perform('send');
  assert.equal(page.data.recovery, 'syncFailed');
  await page.perform('send');
  mpCareerApi.openChat = open;
  await page.retrySync();
  assert.equal(sent.length, 1);
  assert.equal(page.data.recovery, 'synced');
  assert.equal(page.data.text, '  未发送草稿  ');
});

test('deleted chat cannot silently become a new conversation', async () => {
  const { page, sent } = fixture();
  mpCareerApi.openChat = async () => { throw new MpApiError('err.career.not_found', 'gone'); };
  await page.perform('send');
  assert.equal(page.data.recovery, 'gone');
  assert.equal(page.data.chat, null);
  await page.perform('send');
  page.keepDraft();
  assert.equal(sent.length, 1);
  assert.equal(page.data.text, '  未发送草稿  ');
  mpCareerApi.sendChat = async (token, tenant, input) => {
    sent.push(input);
    return { id: 'replacement', revision: 1, messages: [{ role: 'user', content: input.text }] };
  };
  await page.perform('send');
  assert.deepEqual(sent[1], { id: undefined, revision: 0, text: '未发送草稿', consent: true });
});

test('previous account cannot update the new account after an outstanding request', async () => {
  const { page } = fixture();
  let finish;
  mpCareerApi.openChat = () => new Promise((resolveRequest) => { finish = resolveRequest; });
  const pending = page.retrySync();
  active = { token: 'different', tenantId: 'example' };
  page.onShow();
  finish({ id: 'thread', revision: 2, messages: [] });
  await pending;
  assert.equal(page.data.chat, null);
  assert.equal(page.data.text, '');
  assert.equal(page.data.busy, false);
});

test('attachment menu separates chat files from one-shot resume import', () => {
  const { page } = fixture();
  let menu, tab, selected;
  wx.showActionSheet = opts => { menu = opts; };
  wx.chooseMessageFile = opts => { selected = opts; };
  wx.switchTab = opts => { tab = opts.url; };
  page.chooseAttachment();
  assert.deepEqual(menu.itemList, [page.data.labels.uploadFile, page.data.labels.uploadResume]);
  menu.success({ tapIndex: 0 });
  assert.equal(selected.type, 'file');
  assert.equal(tab, undefined);
  page.chooseAttachment();
  menu.success({ tapIndex: 1 });
  assert.equal(tab, '/pages/resume/index');
  const { consumeResumePicker } = load('utils/career.js');
  assert.equal(consumeResumePicker(), true);
  assert.equal(consumeResumePicker(), false);
});

test('file-only send uses the attachment and retains it during a conflict', async () => {
  const { page, sent } = fixture();
  page.setData({ text: '', attachment: { path: 'files/example.txt' } });
  await page.perform('send');
  assert.deepEqual(sent[0].paths, ['files/example.txt']);
  assert.equal(sent[0].text, page.data.labels.filePrompt);
  assert.equal(page.data.attachment.path, 'files/example.txt');
});
