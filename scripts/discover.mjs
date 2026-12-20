import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

class DiscoveryError extends Error {}

function settings(input) {
  const { queries, region = 'US', language = 'en', days = 30 } = input ?? {};
  if (!Array.isArray(queries) || !queries.length || queries.length > 3 ||
      queries.some(q => typeof q !== 'string' || !q.trim())) {
    throw new DiscoveryError('queries 须为包含 1–3 个非空搜索词的数组。');
  }
  if (typeof region !== 'string' || !/^[A-Za-z]{2}$/.test(region) ||
      typeof language !== 'string' || !/^(?:[a-z]{2}|zh-Hans|zh-Hant)$/.test(language) ||
      !Number.isInteger(days) || days < 1 || days > 3650) {
    throw new DiscoveryError('请检查 region（如 US）、language（如 en）和 days（1–3650 的整数）。');
  }
  return { queries: [...new Set(queries.map(q => q.trim()))], region: region.toUpperCase(), language, days };
}

export async function discover(input, { env = process.env, request = fetch } = {}) {
  const key = env.YOUTUBE_API_KEY?.trim();
  if (!key) throw new DiscoveryError('未设置 YOUTUBE_API_KEY。无需提供密钥，可直接让助手用浏览器搜索 YouTube。');
  const config = settings(input);
  const retrievedAt = new Date();
  const publishedAfter = new Date(retrievedAt.getTime() - config.days * 86400000).toISOString();

  async function list(resource, params) {
    const url = new URL('https://youtube.googleapis.com/youtube/v3/' + resource);
    url.search = new URLSearchParams(params).toString();
    try {
      const response = await request(url, {
        headers: { 'x-goog-api-key': key }, redirect: 'error', signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new DiscoveryError('YouTube 请求失败，HTTP ' + response.status + '。请检查接口权限、参数和配额。');
      const { items } = await response.json();
      if (!Array.isArray(items)) throw new DiscoveryError('YouTube 响应缺少结果列表。');
      return items;
    } catch (error) {
      if (error instanceof DiscoveryError) throw error;
      throw new DiscoveryError('YouTube 网络或响应异常，可重试或让助手用浏览器搜索。');
    }
  }

  const matches = new Map();
  for (const q of config.queries) {
    const results = await list('search', {
      part: 'snippet', type: 'video', videoDuration: 'short', maxResults: '12',
      regionCode: config.region, relevanceLanguage: config.language, publishedAfter, q,
    });
    for (const result of results) {
      const id = result.id?.videoId;
      if (!id) continue;
      if (!matches.has(id)) matches.set(id, new Set());
      matches.get(id).add(q);
    }
  }
  const videos = matches.size ? await list('videos', {
    part: 'snippet,contentDetails,statistics', id: [...matches.keys()].join(','),
  }) : [];
  const details = new Map(videos.map(video => [video.id, video]));
  const candidates = [];
  for (const [id, queries] of matches) {
    const video = details.get(id);
    if (!video) continue;
    const { snippet = {}, contentDetails = {}, statistics = {} } = video;
    candidates.push({
      id, url: 'https://www.youtube.com/watch?v=' + encodeURIComponent(id),
      matchedQueries: [...queries], watched: false, isShort: null,
      title: snippet.title, channelTitle: snippet.channelTitle, publishedAt: snippet.publishedAt,
      duration: contentDetails.duration ?? null, viewCount: statistics.viewCount ?? null,
      likeCount: statistics.likeCount ?? null, commentCount: statistics.commentCount ?? null,
    });
  }
  return {
    ...config, retrievedAt: retrievedAt.toISOString(), publishedAfter,
    notice: '仅 YouTube Data API 搜索元数据，未实看，未确认 Shorts。地区和语言为搜索偏好，不代表观众分布。缺失指标不是零。',
    unavailableCount: matches.size - candidates.length, candidates,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [input, output] = process.argv.slice(2);
    if (!input || !output || process.argv.length !== 4) {
      throw new DiscoveryError('用法：node discover.mjs <queries.json> <out.json>');
    }
    const data = JSON.parse((await readFile(input, 'utf8')).replace(/^\uFEFF/, ''));
    const report = await discover(data);
    await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log('已保存 ' + report.candidates.length + ' 个待核验候选。');
  } catch (error) {
    console.error(error instanceof DiscoveryError ? error.message :
      error.code === 'EEXIST' ? '输出文件已存在，请另选文件名。' : '请检查输入 JSON、文件路径和读写权限。');
    process.exitCode = 1;
  }
}
