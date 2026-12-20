// 本地生成 Buffer CLI 的 YouTube Shorts 输入文件。无联网、上传、登录或发布动作。
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

function need(ok, msg) {
  if (!ok) throw Error(msg);
}

async function main() {
  const [folder, id, mode, ...extra] = process.argv.slice(2);
  need(!extra.length && id && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(id) && (!mode || mode === '--schedule'),
    '用法 node prepare.mjs 输出目录 成片编号 [--schedule]');
  const root = realpathSync(folder);
  const rows = JSON.parse(readFileSync(join(root, 'queue.json'), 'utf8').replace(/^\uFEFF/, ''));
  const list = rows.filter(x => x.id === id);
  need(list.length === 1, '找不到唯一的成片编号。');
  const row = list[0];
  need(row.state === '待确认' && !row.postId && !row.sentAt && !row.externalLink,
    '发现已有任务或回执，先在托管平台核对，禁止重复建单。');
  for (const value of [row.channelId, row.assetId]) {
    need(typeof value === 'string' && /^[\w-]{1,150}$/.test(value), '请填真实的 channelId 和 assetId。');
  }
  need(row.video === id + '.mp4', '片名与编号不符。');
  const source = realpathSync(join(root, row.video));
  need(dirname(source) === root, '请核对成片位置。');
  const hash = createHash('sha256');
  for await (const part of createReadStream(source)) hash.update(part);
  need(hash.digest('hex') === row.sha256, '视频已变更，请重新确认。');
  need(typeof row.title === 'string' && row.title.trim() && row.title.length <= 100 && !/[<>]/.test(row.title), '请核对标题。');
  need(typeof row.description === 'string' && row.description.trim() && row.description.length <= 5000 && !/[<>]/.test(row.description), '请填不带尖括号的视频简介。');
  for (const key of ['aiAssisted', 'madeForKids', 'isAiGenerated']) {
    need(typeof row[key] === 'boolean', '请按真实情况把 ' + key + ' 明确填为 true 或 false。');
  }
  const schedule = mode === '--schedule';
  if (schedule) {
    need(row.approved === true && row.privacy === 'public', '仅在确认公开、批准排期后生成正式输入。');
    need(Date.parse(row.dueAt) > Date.now() && new Date(row.dueAt).toISOString() === row.dueAt, '核对 UTC 排期，禁止使用过去时间。');
  }
  const payload = {
    channelId: row.channelId, text: row.description, aiAssisted: row.aiAssisted,
    schedulingType: 'automatic', mode: schedule ? 'customScheduled' : 'addToQueue',
    saveToDraft: !schedule, ...(schedule ? { dueAt: row.dueAt } : {}),
    assets: [{ video: { id: row.assetId } }],
    metadata: { youtube: {
      title: row.title, type: 'short', categoryId: '20', privacy: schedule ? 'public' : 'private',
      madeForKids: row.madeForKids, isAiGenerated: row.isAiGenerated
    } }
  };
  const file = id + (schedule ? '.schedule.json' : '.draft.json');
  writeFileSync(join(root, file), JSON.stringify(payload, null, 2), { flag:'wx' });
  console.log(file, '仅生成本地输入。未提交。');
}

main().catch(error => {
  console.error('停止。' + (error.code === 'EEXIST' ? '已有输入文件，先核对平台和原记录。' : error.message));
  process.exitCode = 1;
});
