'use strict';
/**
 * 抖音 provider（已实现）：数据来自第三方数据服务商 Guaikei（www.guaikei.com）的按量 API。
 * 使用者自备 token（在「设置」页填入，只存本机 config.json）。
 *
 * 接口模式（与官方文档一致）：先 POST 创建任务拿到任务 id，再轮询 GET info 取结果；
 * errcode=0 完成，errcode=1 处理中，其他值为错误。计费约为 0.01 元/返回条数（以服务商为准）。
 * 本模块只读公开数据：不登录任何抖音账号、不发私信、不做任何触达动作。
 */
const https = require('https');

const HOST = 'www.guaikei.com';

function requestJson(method, pathWithQuery, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = https.request({
      host: HOST, path: pathWithQuery, method,
      headers: Object.assign({ 'Accept': 'application/json' }, data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {})
    }, res => {
      let buf = '';
      res.on('data', c => { buf += c; });
      res.on('end', () => {
        if (res.statusCode === 401 || res.statusCode === 403) {
          return reject(new Error('token 无效或无权限（HTTP ' + res.statusCode + '），请到「设置」页检查 token'));
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error('数据服务商返回 HTTP ' + res.statusCode + '，请稍后重试'));
        }
        try { resolve(JSON.parse(buf)); }
        catch (e) { reject(new Error('数据服务商返回了无法解析的内容，请稍后重试')); }
      });
    });
    req.on('error', e => reject(new Error('连不上数据服务商（' + e.message + '），请检查网络')));
    req.setTimeout(60000, () => { req.destroy(new Error('请求超时，请稍后重试')); });
    if (data) req.write(data);
    req.end();
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function friendlyErr(r) {
  const msg = (r && (r.errmsg || r.msg || r.message)) || '';
  if (/余额|不足|balance/i.test(msg)) return '账户余额不足，请到 guaikei.com 充值后再试';
  if ((r && r.errcode === 410) || /gone/i.test(msg)) return 'token 无效或已过期（服务商返回 410），请到「设置」页检查 token，可先点「测试连通性」确认';
  if (/token|auth|unauthor|登录|权限/i.test(msg)) return 'token 无效或无权限，请到「设置」页检查 token';
  if (/限频|频繁|rate/i.test(msg)) return '触发服务商限频，请等几分钟再试，不要连续重复提交';
  return '数据服务商返回错误' + (r && r.errcode !== undefined ? '（errcode ' + r.errcode + (msg ? '：' + msg : '') + '）' : (msg ? '：' + msg : ''));
}

async function createAndPoll(token, createPath, createBody, infoPath) {
  const sep = createPath.indexOf('?') >= 0 ? '&' : '?';
  const created = await requestJson('POST', createPath + sep + 'token=' + encodeURIComponent(token), createBody);
  if (!created || created.errcode !== 0) throw new Error(friendlyErr(created));
  const tid = created.id;
  let delay = 2000;
  // 大任务可能要十几分钟；这里最多轮询约 10 分钟，超时把任务号告诉用户，避免重复扣费重提
  for (let i = 0; i < 90; i++) {
    const q = tid ? ('id=' + encodeURIComponent(tid)) : '';
    const r = await requestJson('GET', infoPath + '?' + q + (q ? '&' : '') + 'token=' + encodeURIComponent(token));
    if (r && r.errcode === 0) return r;
    if (r && r.errcode === 1) { await sleep(delay); delay = Math.min(delay * 1.4, 20000); continue; }
    throw new Error(friendlyErr(r));
  }
  throw new Error('任务处理超时（任务号 ' + (tid || '未知') + '）。任务可能仍在服务商侧处理，请勿重复提交以免重复扣费，稍后再来抓取页查看或重新查询');
}

function normPost(p) {
  return {
    kind: 'post',
    awemeId: p.aweme_id || '',
    title: p.desc || '',
    url: p.url || p.share_url || '',
    authorNickname: p.author_nickname || '',
    authorSecUid: p.author_sec_uid || '',
    authorSignature: p.author_signature || '',
    createTime: p.create_time || 0
  };
}

const ACTIONS = {
  search: {
    label: '关键词搜作品',
    desc: '按关键词搜抖音作品（找发帖人求助帖、求看号帖、内容话题帖）',
    fields: [
      { key: 'keyword', label: '关键词', type: 'text', required: true, placeholder: '如：有没有会剪辑的 / 帮我看看账号 / 没时间剪' },
      { key: 'sort', label: '排序', type: 'select', options: [{ v: 1, t: '最多点赞（找大帖）' }, { v: 2, t: '最新发布（抢新鲜）' }, { v: 0, t: '综合' }], def: 1 },
      { key: 'time', label: '时间窗', type: 'select', options: [{ v: 7, t: '近 7 天' }, { v: 1, t: '近 1 天' }, { v: 180, t: '近半年' }, { v: 0, t: '不限' }], def: 7 },
      { key: 'contentType', label: '内容类型', type: 'select', options: [{ v: 0, t: '不限' }, { v: 1, t: '视频' }, { v: 2, t: '图文' }], def: 0 },
      { key: 'limit', label: '返回条数', type: 'number', def: 20, min: 1, max: 100 }
    ],
    async run(token, p) {
      const r = await createAndPoll(token,
        '/api/douyin/general-search/keyword',
        { keyword: p.keyword, sort_type: Number(p.sort) || 0, publish_time: Number(p.time) || 0, filter_duration: 0, content_type: Number(p.contentType) || 0, limit: Number(p.limit) || 20 },
        '/api/douyin/general-search/info');
      return { cost: r.cost, items: (r.data || []).map(normPost) };
    }
  },
  comments: {
    label: '拉取评论',
    desc: '粘贴一个作品链接，拉取它的评论（线索主要来自评论原文，获客建议至少拉 50 条）',
    fields: [
      { key: 'url', label: '作品链接', type: 'text', required: true, placeholder: 'https://www.douyin.com/video/… 或图文链接' },
      { key: 'limit', label: '拉取条数', type: 'number', def: 50, min: 1, max: 500 }
    ],
    async run(token, p) {
      const r = await createAndPoll(token,
        '/api/douyin/comment/url',
        { url: p.url, limit: Number(p.limit) || 50 },
        '/api/douyin/comment/info');
      const items = (r.data || []).map(c => ({
        kind: 'comment',
        cid: c.cid || '',
        text: c.text || '',
        nickname: c.user_nickname || '',
        secUid: c.user_sec_uid || '',
        uid: c.user_uid || '',
        createTime: c.create_time || 0,
        diggCount: c.digg_count || 0,
        ipLabel: c.ip_label || '',
        sourceUrl: p.url,
        sourceTitle: ''
      }));
      return { cost: r.cost, items };
    }
  },
  usersearch: {
    label: '搜索用户',
    desc: '按关键词搜账号（扩池子台账用；搜到的是账号不是线索，可一键入池）',
    fields: [
      { key: 'keyword', label: '关键词', type: 'text', required: true, placeholder: '如：餐饮编导 / 教商家做抖音 / 城市+行业' },
      { key: 'fans', label: '粉丝量级', type: 'select', options: [{ v: 0, t: '不限' }, { v: 1, t: '1000 以下' }, { v: 2, t: '1000–1万' }, { v: 3, t: '1万–10万' }, { v: 4, t: '10万–100万' }, { v: 5, t: '100万以上' }], def: 0 },
      { key: 'type', label: '账号类型', type: 'select', options: [{ v: 0, t: '不限' }, { v: 1, t: '普通用户' }, { v: 2, t: '企业号' }, { v: 3, t: '达人' }], def: 0 },
      { key: 'limit', label: '返回条数', type: 'number', def: 20, min: 1, max: 100 }
    ],
    async run(token, p) {
      const r = await createAndPoll(token,
        '/api/douyin/user-search/keyword',
        { keyword: p.keyword, fans: Number(p.fans) || 0, type: Number(p.type) || 0, limit: Number(p.limit) || 20 },
        '/api/douyin/user-search/info');
      const items = (r.data || []).map(u => ({
        kind: 'user',
        nickname: u.nickname || u.user_nickname || '',
        uniqueId: u.unique_id || u.douyin_id || '',
        secUid: u.sec_uid || u.user_sec_uid || '',
        fans: u.follower_count || u.fans || u.fans_count || '',
        signature: u.signature || u.user_signature || '',
        enterprise: u.enterprise_verify_reason || u.verify_info || u.custom_verify || ''
      }));
      return { cost: r.cost, items };
    }
  },
  posts: {
    label: '博主作品',
    desc: '输入博主主页链接或 sec_uid，看他最近的作品（池子巡检用；挑对题新作再拉评论）',
    fields: [
      { key: 'user', label: '博主主页链接或 sec_uid', type: 'text', required: true, placeholder: 'https://www.douyin.com/user/… 或 MS4wLjAB…' },
      { key: 'limit', label: '作品条数', type: 'number', def: 10, min: 0, max: 100 }
    ],
    async run(token, p) {
      const url = /^https?:\/\//.test(p.user) ? p.user : 'https://www.douyin.com/user/' + p.user;
      const r = await createAndPoll(token,
        '/api/douyin/post/url',
        { url, limit: Number(p.limit) || 0 },
        '/api/douyin/post/info');
      const data = r.data || {};
      const items = (data.post || []).map(normPost);
      return { cost: r.cost, items, user: data.user || null };
    }
  }
};

/** 连通性测试：用一个不存在的任务 id 调 info 接口，不产生费用，只验证 token 与网络。 */
async function probe(token) {
  if (!token) return { ok: false, message: '还没填 token' };
  try {
    const r = await requestJson('GET', '/api/douyin/general-search/info?id=00000000-0000-0000-0000-000000000000&token=' + encodeURIComponent(token));
    if (r && typeof r.errcode !== 'undefined') {
      const msg = String(r.errmsg || '');
      if (/token|auth|登录|权限/i.test(msg)) return { ok: false, message: '接口可达，但 token 可能无效：' + msg };
      return { ok: true, message: '接口可达，token 已被服务商接受（本次测试不产生费用）' };
    }
    return { ok: false, message: '接口有响应但格式异常，请稍后重试' };
  } catch (e) {
    return { ok: false, message: e.message };
  }
}

module.exports = {
  id: 'douyin',
  platform: '抖音',
  name: '抖音 · Guaikei 数据 API',
  implemented: true,
  needsToken: 'guaikeiToken',
  actions: ACTIONS,
  probe
};
