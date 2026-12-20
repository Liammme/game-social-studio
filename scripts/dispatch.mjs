#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';

const [action, root, key, receipt, ...extra] = process.argv.slice(2);
const check = (ok, message) => { if (!ok) throw new Error(message); };
const nonempty = value => typeof value === 'string' && value.trim() !== '';
const json = async file => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
const now = () => new Date().toISOString();

function slug(value) {
  check(nonempty(value) && /^[\p{L}\p{N}_-]{1,80}$/u.test(value) &&
    !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(value), '标识只允许文字、数字、下划线和短横线，不能用系统保留名');
  return value.normalize('NFC');
}

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}

async function stage(records, manifest, created) {
  const { items } = await json(manifest);
  check(Array.isArray(items) && items.length, '清单需要非空 items 数组');
  for (const item of items) {
    const [platform, account, contentId] = [item.platform, item.account, item.contentId].map(slug);
    const key = [platform, account, contentId].join('/');
    const dest = join(root, 'packages', platform, account, contentId);
    const same = records.filter(r => r.platform.toLowerCase() === platform.toLowerCase() &&
      r.account.toLowerCase() === account.toLowerCase());
    check(!same.some(r => r.contentId.toLowerCase() === contentId.toLowerCase()), '重复内容 ID：' + key);
    await mkdir(dirname(dest), { recursive: true });
    await mkdir(dest);
    created.push(dest);
    const files = {};
    for (const field of ['video', 'copy', 'cover']) {
      if (field === 'cover' && item.cover === undefined) continue;
      check(nonempty(item[field]), key + ' 缺少文件：' + field);
      const source = resolve(dirname(manifest), item[field]);
      const ext = extname(source);
      check(/^\.[a-z0-9]{1,10}$/i.test(ext), '文件需要有效扩展名：' + field);
      files[field] = field + ext;
      await copyFile(source, join(dest, files[field]));
    }
    const digest = await sha256(join(dest, files.video));
    check(!same.some(r => r.sha256 === digest), '重复视频：' + key);
    const at = now();
    records.push({ key, platform, account, contentId, files, sha256: digest, createdAt: at,
      status: 'STAGED', history: [{ status: 'STAGED', at }] });
  }
}

function timestamp(value) {
  check(nonempty(value) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value.slice(0, 10)).toISOString().startsWith(value.slice(0, 10)),
    '需提供带时区的 ISO 8601 时间');
  return Date.parse(value);
}

async function mark(records) {
  const row = records.find(r => r.key === key);
  check(row, '未找到记录：' + key);
  const data = await json(receipt);
  const { status, note, platformId, scheduledAt, url, publishedAt } = data;
  const allowed = {
    STAGED: ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'HOLD'],
    DRAFT: ['SCHEDULED', 'PUBLISHED', 'HOLD'],
    SCHEDULED: ['PUBLISHED', 'HOLD'],
    HOLD: ['STAGED', 'DRAFT', 'SCHEDULED', 'PUBLISHED'],
    PUBLISHED: [],
  };
  check(allowed[row.status].includes(status), '不允许状态转换：' + row.status + ' → ' + status);
  const event = { status, at: now() };
  if (row.status === 'HOLD') {
    check(data.verified === true && nonempty(note), '请先核实平台结果，并提供 verified:true 和 note');
    event.verified = true;
  }
  if (status === 'HOLD') check(nonempty(note), 'HOLD 需要 note');
  if (nonempty(note)) event.note = note;
  if (status === 'DRAFT' || status === 'SCHEDULED') {
    check(nonempty(platformId), '缺少 platformId');
    event.platformId = platformId;
  }
  if (status === 'SCHEDULED') {
    check(timestamp(scheduledAt) > Date.now(), '预约时间必须在未来');
    event.scheduledAt = scheduledAt;
  }
  if (status === 'PUBLISHED') {
    check(timestamp(publishedAt) <= Date.now(), '实发时间不能在未来');
    check(nonempty(url) && /^https?:\/\//i.test(url), '请提供公开作品 URL');
    const link = new URL(url);
    check(!link.username && !link.password && !/^(localhost|127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(link.hostname),
      '请提供无凭据的公开作品 URL');
    event.url = link.href;
    event.publishedAt = publishedAt;
  }
  row.status = status;
  row.history.push(event);
}

async function run() {
  check(root && !extra.length && ((action === 'status' && !key) || (action === 'stage' && key && !receipt)
    || (action === 'mark' && key && receipt)), '用法：node dispatch.mjs stage <目录> <清单.json> | mark <目录> <key> <回执.json> | status <目录>');
  const ledger = join(root, 'ledger.json');
  if (action === 'status') return json(ledger);
  await mkdir(root, { recursive: true });
  const lock = join(root, '.dispatch-lock');
  await mkdir(lock);
  const created = [];
  const tmp = join(lock, randomUUID() + '.json');
  try {
    const records = await json(ledger).catch(err => {
      if (err.code === 'ENOENT' && action === 'stage') return [];
      throw err;
    });
    check(Array.isArray(records), '台账格式异常，停止写入');
    const start = records.length;
    if (action === 'stage') await stage(records, key, created);
    else await mark(records);
    await writeFile(tmp, JSON.stringify(records, null, 2) + '\n');
    await rename(tmp, ledger);
    return action === 'stage' ? records.slice(start) : records.find(r => r.key === key);
  } catch (err) {
    for (const dir of created) await rm(dir, { recursive: true });
    throw err;
  } finally {
    await rm(lock, { recursive: true });
  }
}

run().then(result => console.log(JSON.stringify(result, null, 2))).catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
