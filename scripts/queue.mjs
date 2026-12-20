// 读取本地剪辑报告，生成一份待核排期。不会联网、登录或投递。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, createReadStream, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';

function check(ok, text) {
  if (!ok) throw Error(text);
}

async function main() {
  const [dir, first, ...ids] = process.argv.slice(2);
  check(dir && first && ids.length && ids.length <= 12, '用法 node queue.mjs 输出目录 起始UTC时间 视频编号 [视频编号…]');
  const start = Date.parse(first);
  check(/^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(first) && Number.isFinite(start)
    && new Date(start).toISOString().slice(0,16) + 'Z' === first, '请用 UTC 格式 YYYY-MM-DDTHH:mmZ。');
  check(start > Date.now(), '起始时间必须在未来。');
  const root = realpathSync(dir);
  const report = JSON.parse(readFileSync(join(root, 'report.json'), 'utf8'));
  const seen = new Set();
  const queue = [];
  for (const id of ids) {
    const file = report.files.find(x => x.id === id);
    check(file && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(id), '报告不含该视频编号。');
    check(!seen.has(file.sha256), '同一视频重复排期。');
    check(file.warnings?.length === 0, '视频有待处理提示，请回查 report.json。');
    check(file.subtitles !== 'sidecar', '字幕未嵌入，请先确认成片版本。');
    check(file.title?.trim(), '请在配置中为视频填写 title 后重新导出。');
    const source = realpathSync(join(root, id + '.mp4'));
    check(dirname(source) === root, '成片路径异常。');
    const hash = createHash('sha256');
    for await (const buf of createReadStream(source)) hash.update(buf);
    check(hash.digest('hex') === file.sha256, '视频与剪辑报告不一致，请复核成片。');
    seen.add(file.sha256);
    const dueAt = new Date(start + queue.length * 86400000).toISOString();
    queue.push({ id, video: id + '.mp4', title: file.title, sha256: file.sha256, dueAt, state: '待确认',
      description: '', aiAssisted: null, madeForKids: null, isAiGenerated: null, approved: false, privacy: 'private',
      channelId: null, assetId: null, postId: null, sentAt: null, externalLink: null });
  }
  const target = join(root, 'queue.json');
  writeFileSync(target, JSON.stringify(queue, null, 2), { flag: 'wx' });
  console.log('已生成本地排期', target);
  for (const item of queue) console.log(item.id, item.dueAt, item.title);
  console.log('仅作排期参考，尚未发布或上传。');
}

main().catch(error => {
  console.error('停止。' + (error.code === 'EEXIST' ? '这批已有排期，请先查原记录。' : error.message));
  process.exitCode = 1;
});
