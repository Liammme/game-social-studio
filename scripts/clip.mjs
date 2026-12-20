// 仅处理可信的本地录屏。无第三方 JS 依赖，不下载素材，不发布。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';

function requireThat(condition, message) {
  if (!condition) throw Error(message);
}

function call(bin, args, cwd) {
  const r = spawnSync(bin, args, { cwd, encoding: 'utf8', maxBuffer: 8 << 20, windowsHide: true });
  if (r.error?.code === 'ENOENT') throw Error('找不到 ' + bin + '，请检查 PATH。');
  if (r.error) throw r.error;
  requireThat(r.status === 0, bin + ' 运行失败\n' + r.stderr.slice(-1200));
  return r;
}

function inspect(file) {
  const data = call('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file',
    '-show_format', '-show_streams', '-of', 'json', file]);
  const { streams, format } = JSON.parse(data.stdout);
  const video = streams.find(s => s.codec_type === 'video');
  const audio = streams.find(s => s.codec_type === 'audio');
  requireThat(video && !video.disposition?.attached_pic, '请使用第一条视频轨为实机画面的录屏。');
  const duration = Number(video.duration || format.duration);
  requireThat(duration > 0 && Number.isFinite(duration), '无法确定片长，请先重新封装录屏。');
  if (audio) {
    requireThat(Math.abs(Number(audio.start_time || 0) - Number(video.start_time || 0)) < 0.1,
      '输入音画起点相差过大，请先校正源文件。');
  }
  return { video, audio, duration };
}

function slug(value) {
  requireThat(typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(value)
    && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(value), '编号请用小写英文、数字、下划线、短横线，首位用字母或数字，避免设备保留名。');
}

function timecode(frames) {
  const ms = Math.round(frames * 1000 / 30);
  const pad = n => String(n).padStart(2, '0');
  return pad(Math.floor(ms / 3600000)) + ':' + pad(Math.floor(ms / 60000) % 60)
    + ':' + pad(Math.floor(ms / 1000) % 60) + ',' + String(ms % 1000).padStart(3, '0');
}

function validate(plan, media) {
  slug(plan.batch);
  requireThat(plan.burn === undefined || typeof plan.burn === 'boolean', 'burn 只接受 true 或 false。');
  requireThat([720, 1080].includes(plan.width) && ['pad', 'crop'].includes(plan.fit), 'width 必须为 720 或 1080，fit 为 pad 或 crop。');
  requireThat(Array.isArray(plan.edits) && plan.edits.length >= 1 && plan.edits.length <= 12, '一批需包含 1 到 12 条成片。');
  const ids = new Set();
  for (const edit of plan.edits) {
    slug(edit.id);
    requireThat(edit.title === undefined || (typeof edit.title === 'string' && edit.title.length <= 100 && !/[\r\n<>]/.test(edit.title)), 'title 仅允许 100 个字符以内的单行纯文本。');
    requireThat(!ids.has(edit.id), '成片编号重复 ' + edit.id);
    ids.add(edit.id);
    requireThat(Array.isArray(edit.shots) && edit.shots.length >= 1 && edit.shots.length <= 12, '每条视频需包含 1 到 12 个片段。');
    let frames = 0;
    let n = 0;
    edit.srt = '';
    for (const shot of edit.shots) {
      const { start, end, caption = '' } = shot;
      requireThat(Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end <= media.duration + 0.001 && end - start >= 0.49,
        edit.id + ' 有时间段不合法或超出片长，单段请至少留半秒。');
      requireThat(typeof caption === 'string' && !/[\r\n<>{}\\]/.test(caption) && caption.length <= 100, '字幕请用不超过 100 个字符的单行纯文本，不含尖括号、花括号和反斜杠。');
      shot.frames = Math.round((end - start) * 30);
      if (caption.trim()) {
        edit.srt += ++n + '\n' + timecode(frames) + ' --> ' + timecode(frames + shot.frames) + '\n' + caption.trim() + '\n\n';
      }
      frames += shot.frames;
    }
    requireThat(frames <= 2700, '单条时长请限制在 90 秒内。');
    edit.seconds = frames / 30;
    console.log(edit.id, edit.seconds.toFixed(2) + ' 秒，字幕 ' + n + ' 条');
  }
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function cut(source, media, plan, edit, out) {
  const w = plan.width, h = w / 9 * 16;
  const frame = plan.fit === 'pad'
    ? 'scale=' + w + ':' + h + ':force_original_aspect_ratio=decrease:force_divisible_by=2,pad=' + w + ':' + h + ':(ow-iw)/2:(oh-ih)/2:color=0x10131a'
    : 'scale=' + w + ':' + h + ':force_original_aspect_ratio=increase:force_divisible_by=2,crop=' + w + ':' + h;
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-xerror', '-n'];
  const graph = [];
  let labels = '';
  edit.shots.forEach(({ start, frames }, i) => {
    args.push('-ss', String(start), '-t', String(frames / 30 + 0.12), '-protocol_whitelist', 'file', '-threads', '2', '-i', source);
    graph.push('[' + i + ':v:0]fps=30,trim=end_frame=' + frames + ',setpts=PTS-STARTPTS,' + frame + ',setsar=1,format=yuv420p[v' + i + ']');
    labels += '[v' + i + ']';
    if (media.audio) {
      graph.push('[' + i + ':a:0]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad,atrim=end_sample=' + frames * 1600 + ',asetpts=PTS-STARTPTS[a' + i + ']');
      labels += '[a' + i + ']';
    }
  });
  const a = media.audio ? '1[vout][aout]' : '0[vout]';
  graph.push(labels + 'concat=n=' + edit.shots.length + ':v=1:a=' + a);
  const burn = Boolean(plan.burn && edit.srt);
  if (burn) graph.push("[vout]subtitles=" + edit.id + ".srt:force_style='FontSize=15,Outline=1,MarginV=56,Alignment=2'[sub]");
  args.push('-filter_complex', graph.join(';'), '-map', burn ? '[sub]' : '[vout]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-r', '30');
  if (media.audio) args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '160k');
  call('ffmpeg', [...args, '-map_metadata', '-1', '-map_chapters', '-1', '-movflags', '+faststart', out], dirname(out));
  const { video, audio, duration } = inspect(out);
  const [num, den] = video.avg_frame_rate.split('/').map(Number);
  requireThat(video.width === w && video.height === h && video.codec_name === 'h264' &&
    Math.abs(num / den - 30) < 0.02 && Math.abs(duration - edit.seconds) < 0.09, edit.id + ' 视频验收失败，请检查帧率、尺寸和片长。');
  requireThat(Boolean(media.audio) === Boolean(audio), '音轨检查失败');
  let loudness = null, peak = null;
  const warnings = [];
  if (audio) {
    requireThat(audio.codec_name === 'aac' && Math.abs(Number(audio.duration) - duration) < 0.1, '音轨时长或格式异常');
    const r = call('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-protocol_whitelist', 'file',
      '-i', out, '-vn', '-af', 'ebur128=peak=true:framelog=verbose', '-f', 'null', '-']);
    const summary = r.stderr.split('Summary:').at(-1);
    loudness = Number(summary.match(/\bI:\s*([-\d.]+)\s*LUFS/)?.[1]);
    peak = Number(summary.match(/Peak:\s*([-\d.]+)\s*dBFS/)?.[1]);
    if (!Number.isFinite(loudness) || !Number.isFinite(peak) || loudness < -35) warnings.push('响度极低或测量无效，请确认有声。');
    if (peak >= -1) warnings.push('真峰值接近满刻度，请检查爆音。');
  } else warnings.push('无音轨，请确认是否需要补录声音。');
  return { width: w, height: h, fps: num / den, videoSeconds: duration, audioSeconds: audio ? Number(audio.duration) : null, integratedLUFS: loudness, truePeakDbTP: peak, warnings };
}

async function main() {
  const argv = process.argv.slice(2);
  requireThat(argv.length === 1 || (argv.length === 2 && argv[1] === '--render'), '用法 node clip.mjs plan.json [--render]');
  const planFile = realpathSync(argv[0]);
  const root = dirname(planFile);
  const config = readFileSync(planFile, 'utf8').replace(/^\uFEFF/, '');
  const plan = JSON.parse(config);
  requireThat(typeof plan.source === 'string' && !/[\\/:]/.test(plan.source) && basename(plan.source) === plan.source &&
    ['.mp4', '.mov', '.mkv', '.webm'].includes(extname(plan.source).toLowerCase()), 'source 只填同目录下的录屏文件名。');
  const source = realpathSync(join(root, plan.source));
  requireThat(dirname(source) === root && statSync(source).isFile(), '源文件必须和配置文件位于同一目录。');
  const media = inspect(source);
  requireThat(['1:1', undefined, 'N/A'].includes(media.video.sample_aspect_ratio), '请先转为方形像素视频。');
  console.log('录屏共', media.duration, '秒。', media.audio ? '保留第一条音轨。' : '警告，录屏无音轨。');
  validate(plan, media);
  const folder = join(root, 'out-' + plan.batch);
  requireThat(!existsSync(folder), '输出目录已存在，请使用新的 batch。');
  if (argv.length === 1) {
    console.log('预检完成，未生成视频。需要导出时请在命令末尾加 --render。');
    return;
  }
  mkdirSync(folder);
  writeFileSync(join(folder, 'plan.json'), config, { flag: 'wx' });
  const report = { batch: plan.batch, sourceSHA256: await digest(source), status: '待人工复核', files: [] };
  for (const edit of plan.edits) {
    const file = join(folder, edit.id + '.mp4');
    if (edit.srt) writeFileSync(join(folder, edit.id + '.srt'), edit.srt, { flag: 'wx' });
    const check = cut(source, media, plan, edit, file);
    const sha256 = await digest(file);
    if (report.files.some(x => x.sha256 === sha256)) check.warnings.push('本批内有相同视频，请复核。');
    report.files.push({ id: edit.id, title: edit.title || '', subtitles: edit.srt ? (plan.burn ? 'burned' : 'sidecar') : 'none', sha256, ...check });
    console.log(edit.id, check.warnings.join(' '));
  }
  writeFileSync(join(folder, 'report.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
  console.log('已导出到', folder, '请人工复核后再发布。');
}

main().catch(error => {
  console.error('停止。' + error.message);
  process.exitCode = 1;
});
