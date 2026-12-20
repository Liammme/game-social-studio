import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

function run(tool, args, input) {
  const result = spawnSync(tool, ['-v', 'error', ...args], {
    input, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.toString().trim() || tool + ' failed');
  return result.stdout;
}

// Paint a two-digit index in the black header; no system fonts or drawtext needed.
function numberFrame(frame, width, index) {
  const digits = ['75557', '26227', '71747', '71717', '55711',
    '74717', '74757', '71111', '75757', '75717'];
  [...String(index).padStart(2, '0')].forEach((digit, pos) => {
    for (let y = 0; y < 15; y++) {
      for (let x = 0; x < 9; x++) {
        if (digits[digit][Math.floor(y / 3)] & (4 >> Math.floor(x / 3))) {
          const offset = ((y + 4) * width + 6 + pos * 12 + x) * 3;
          frame.fill(255, offset, offset + 3);
        }
      }
    }
  });
}

function review(args) {
  const [source, target, cover] = args;
  if (!source || !target || args.length > 3) {
    throw new Error('用法：node review.mjs <本地视频> <新目录> [封面秒数]');
  }
  const file = resolve(source);
  const dir = resolve(target);
  if ([file, dir].some(p => /^[/\\]{2}/.test(p)) || !statSync(file).isFile()) {
    throw new Error('请输入本地文件和本地输出目录。');
  }
  const input = ['-protocol_whitelist', 'file', '-format_whitelist',
    'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,flv,mpeg,mpegts,asf', '-i', file];
  const { streams, format } = JSON.parse(run('ffprobe', [
    ...input, '-show_streams', '-show_format', '-of', 'json',
  ]));
  const v = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!v) throw new Error('没有可用的视频轨。');
  const duration = Number(v.duration) || Number(format.duration);
  if (!(duration > 0 && Number.isFinite(duration))) throw new Error('无法确定视频时长。');
  let coverSeconds = cover === undefined ? null : Number(cover);
  if (cover !== undefined && (!cover.trim() || !(coverSeconds >= 0 && coverSeconds < duration))) {
    throw new Error('封面秒数必须大于等于 0 且小于 ' + duration + '。');
  }
  const [n, d] = v.avg_frame_rate.split('/').map(Number);
  const fps = n > 0 && d > 0 ? n / d : null;
  const rotation = v.side_data_list?.find(s => s.rotation != null)?.rotation ?? Number(v.tags?.rotate || 0);
  const [width, height] = rotation % 180 ? [v.height, v.width] : [v.width, v.height];
  const hasAudio = streams.some(s => s.codec_type === 'audio');
  const warnings = [];
  if (!hasAudio) warnings.push('没有音轨，确认是否需要配音或配乐。');
  if (Math.min(width, height) < 720) warnings.push('短边小于 720 像素，请检查画面和字幕清晰度。');
  if (fps && fps < 24) warnings.push('平均帧率低于 24，请检查动作流畅度。');
  // FFmpeg seeks forward to a frame; the final frame starts before the duration.
  const lastSeek = Math.max(0, Math.floor((duration - 1 / (fps || 24)) * 1000) / 1000);
  if (coverSeconds !== null && coverSeconds > lastSeek) {
    coverSeconds = lastSeek;
    warnings.push('封面时间接近片尾，已按平均帧率回退至 ' + lastSeek + ' 秒。');
  }

  mkdirSync(dir);
  const count = Math.min(20, Math.max(1, Math.ceil(duration * 2)));
  const columns = Math.min(4, count);
  const w = width < height ? 240 : 384;
  const h = width < height ? 426 : 240;
  const filter = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h + 24}:(ow-iw)/2:24+(${h}-ih)/2,setsar=1`;
  const seek = t => ['-ss', String(t), ...input, '-map', '0:' + v.index, '-frames:v', '1'];
  const samples = [];
  const frames = [];
  for (let i = 0; i < count; i++) {
    const seconds = Math.floor(i * lastSeek * 1000 / Math.max(1, count - 1)) / 1000;
    const frame = run('ffmpeg', [...seek(seconds), '-vf', filter, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1']);
    if (frame.length !== w * (h + 24) * 3) {
      warnings.push('未能提取 ' + seconds + ' 秒的画面。');
      continue;
    }
    numberFrame(frame, w, i + 1);
    frames.push(frame);
    samples.push({ index: i + 1, seconds });
  }
  if (!frames.length) throw new Error('未能提取任何画面。');
  const rows = Math.ceil(frames.length / columns);
  run('ffmpeg', ['-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', w + 'x' + (h + 24),
    '-i', 'pipe:0', '-vf', `tile=${columns}x${rows}:padding=4`, '-frames:v', '1',
    '-q:v', '2', '-update', '1', '-n', join(dir, 'contact.jpg')], Buffer.concat(frames));
  if (coverSeconds !== null) {
    const output = join(dir, 'cover.jpg');
    run('ffmpeg', [...seek(coverSeconds), '-q:v', '2', '-update', '1', '-n', output]);
    if (!statSync(output, { throwIfNoEntry: false })?.size) throw new Error('封面提取失败，请选择更早的时间。');
  }
  const report = { durationSeconds: duration, width, height, fps, codec: v.codec_name,
    hasAudio, warnings, samples, coverSeconds };
  const json = JSON.stringify(report, null, 2);
  writeFileSync(join(dir, 'review.json'), json + '\n', { flag: 'wx' });
  console.log(json);
}

try {
  review(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
