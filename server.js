'use strict';
/**
 * LeadRadar 线索雷达 — 本地工作台服务（纯 Node.js 零第三方依赖）。
 *
 * 只监听 127.0.0.1：这是一个装在你自己电脑上用的工具，不是网站。
 * 全部数据（线索、池子、批次）存在本机 data.json；你的 API token 存在本机
 * config.json（已被 .gitignore 排除），两者都不经过任何第三方服务器。
 * 抓取时，本服务只会直连你在「设置」页配置的数据服务商 API。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const { loadConfig, saveConfig, maskToken } = require('./lib/config');
const store = require('./lib/store');
const rules = require('./lib/rules');
const providers = require('./lib/providers');

const PUBLIC_DIR = path.join(__dirname, 'public');
const cfg = loadConfig();
const PORT = parseInt(process.env.PORT || cfg.port || '8640', 10);

let DB = store.loadData();
function persist() { store.saveData(DB); }

// ——— 抓取任务（内存中运行，异步轮询服务商）———
const jobs = new Map();
let jobSeq = 0;

function todayStr() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function publicJob(job) {
  return {
    id: job.id, provider: job.provider, action: job.action, actionLabel: job.actionLabel,
    params: job.params, status: job.status, error: job.error || '',
    cost: job.cost, count: job.items ? job.items.length : 0,
    items: job.items || [], user: job.user || null,
    candidates: job.candidates || null, createdAt: job.createdAt
  };
}

async function runJob(job) {
  const provider = providers.getProvider(job.provider);
  try {
    const action = provider.actions[job.action];
    const token = loadConfig()[provider.needsToken] || '';
    const out = await action.run(token, job.params);
    job.items = out.items || [];
    job.user = out.user || null;
    job.cost = (typeof out.cost === 'number') ? out.cost : null;
    job.status = 'done';
  } catch (e) {
    job.status = 'error';
    job.error = e.message || '抓取失败';
  }
}

// ——— 筛线索：把抓取结果变成候选线索 ———
function buildCandidate(item, job) {
  let base;
  if (item.kind === 'comment') {
    base = {
      nickname: item.nickname, text: item.text, signature: '',
      createTime: item.createTime, hasProfile: !!item.secUid,
      douyinId: item.secUid, commentText: item.text,
      videoTitle: item.sourceTitle || '', videoUrl: item.sourceUrl || ''
    };
  } else { // post：发帖人即线索（作者线），正文是帖子文案
    base = {
      nickname: item.authorNickname, text: item.title, signature: item.authorSignature || '',
      createTime: item.createTime, hasProfile: !!item.authorSecUid,
      douyinId: item.authorSecUid, commentText: item.title,
      videoTitle: item.title, videoUrl: item.url || ''
    };
  }
  const s = rules.scoreItem(base);
  return {
    platform: '抖音',
    nickname: base.nickname || '(无昵称)',
    douyinId: base.douyinId || '',
    profileUrl: base.douyinId ? 'https://www.douyin.com/user/' + base.douyinId : '',
    industry: s.industry || '',
    city: item.ipLabel || '',
    comment: base.commentText || '',
    category: s.category,
    scoreDemand: s.scoreDemand, scoreIdentity: s.scoreIdentity,
    scoreIndustry: s.scoreIndustry, scoreFresh: s.scoreFresh, scoreReach: s.scoreReach,
    totalScore: s.totalScore, tier: s.tier, reason: s.reason,
    videoTitle: base.videoTitle, videoUrl: base.videoUrl,
    keyword: Object.keys(s.hits.families).map(k => rules.FAMILIES[k].label).join('、'),
    batchDate: todayStr(), status: '未触达', note: '', account: '', isExample: false
  };
}

function screenJob(job, mode) {
  const items = (job.items || []).filter(i => i.kind === 'comment' || i.kind === 'post');
  const out = [];
  items.forEach(item => {
    if (mode !== 'all') {
      const probe = item.kind === 'comment'
        ? { nickname: item.nickname, text: item.text, signature: '' }
        : { nickname: item.authorNickname, text: item.title, signature: item.authorSignature || '' };
      if (!rules.roughFilter(probe)) return;
    }
    out.push(buildCandidate(item, job));
  });
  out.sort((a, b) => b.totalScore - a.totalScore);
  return out;
}

// ——— HTTP 基础 ———
function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function sendJSON(res, code, obj) { send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8'); }
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 2000000) req.destroy(); });
    req.on('end', () => {
      if (!body) return resolve({});
      try { resolve(JSON.parse(body)); } catch (e) { reject(new Error('请求内容不是合法 JSON')); }
    });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const p = url.pathname;
  try {
    // —— 静态文件 ——
    if (req.method === 'GET' && (p === '/' || p.startsWith('/public/') || /\.(css|js|png|svg)$/.test(p))) {
      const rel = p === '/' ? 'index.html' : p.replace(/^\/(public\/)?/, '');
      const file = path.join(PUBLIC_DIR, path.normalize(rel));
      if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file)) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
      return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'text/plain; charset=utf-8');
    }

    // —— 元信息：provider 列表、规则、配置状态（token 只给掩码）——
    if (p === '/api/meta' && req.method === 'GET') {
      const c = loadConfig();
      return sendJSON(res, 200, {
        providers: providers.describeProviders(),
        rules: rules.RULES_DOC,
        config: { hasGuaikeiToken: !!c.guaikeiToken, guaikeiTokenMasked: maskToken(c.guaikeiToken), port: PORT }
      });
    }
    if (p === '/api/config' && req.method === 'POST') {
      const body = await readBody(req);
      const patch = {};
      if (typeof body.guaikeiToken === 'string') patch.guaikeiToken = body.guaikeiToken.trim();
      saveConfig(patch);
      const c = loadConfig();
      return sendJSON(res, 200, { ok: true, hasGuaikeiToken: !!c.guaikeiToken, guaikeiTokenMasked: maskToken(c.guaikeiToken) });
    }
    if (p === '/api/config/test' && req.method === 'POST') {
      const body = await readBody(req);
      const provider = providers.getProvider(body.provider || 'douyin');
      if (!provider) return sendJSON(res, 404, { ok: false, message: '未知的数据源' });
      if (!provider.implemented) return sendJSON(res, 200, { ok: false, message: provider.name + '：尚未接入' });
      const token = loadConfig()[provider.needsToken] || '';
      const r = await provider.probe(token);
      return sendJSON(res, 200, r);
    }

    // —— 数据 ——
    if (p === '/api/data' && req.method === 'GET') {
      return sendJSON(res, 200, { leads: DB.leads, pools: DB.pools, batches: DB.batches });
    }
    if (p === '/api/examples/clear' && req.method === 'POST') {
      const before = DB.leads.length + DB.pools.length + DB.batches.length;
      DB.leads = DB.leads.filter(x => !x.isExample);
      DB.pools = DB.pools.filter(x => !x.isExample);
      DB.batches = DB.batches.filter(x => !x.isExample);
      persist();
      return sendJSON(res, 200, { ok: true, removed: before - (DB.leads.length + DB.pools.length + DB.batches.length) });
    }

    // —— 线索 ——
    const leadMatch = p.match(/^\/api\/lead\/(\d+)$/);
    if (leadMatch && req.method === 'POST') {
      const body = await readBody(req);
      const lead = DB.leads.find(l => l.id === parseInt(leadMatch[1], 10));
      if (!lead) return sendJSON(res, 404, { error: '线索不存在' });
      if (typeof body.status === 'string') lead.status = body.status;
      if (typeof body.note === 'string') lead.note = body.note;
      persist();
      return sendJSON(res, 200, { ok: true });
    }
    if (leadMatch && req.method === 'DELETE') {
      const id = parseInt(leadMatch[1], 10);
      DB.leads = DB.leads.filter(l => l.id !== id);
      persist();
      return sendJSON(res, 200, { ok: true });
    }
    if (p === '/api/leads/import' && req.method === 'POST') {
      const body = await readBody(req);
      const incoming = Array.isArray(body.leads) ? body.leads : [];
      let added = 0, skipped = 0;
      const seen = new Set(DB.leads.map(l => l.platform + '|' + (l.douyinId || l.nickname)));
      incoming.forEach(c => {
        const key = (c.platform || '抖音') + '|' + (c.douyinId || c.nickname);
        if (seen.has(key)) { skipped++; return; }
        seen.add(key);
        const lead = Object.assign({}, c, { id: store.nextId(DB.leads), createdAt: new Date().toISOString() });
        DB.leads.push(lead);
        added++;
      });
      if (added > 0 && body.batchTitle) {
        const tiers = { '高': 0, '中': 0, '低': 0, '观察': 0 };
        incoming.forEach(c => { if (tiers[c.tier] !== undefined) tiers[c.tier]++; });
        DB.batches.push({
          id: store.nextId(DB.batches), date: todayStr(), title: String(body.batchTitle),
          videoCount: 0, commentCount: Number(body.sourceCount) || 0,
          cost: (typeof body.cost === 'number') ? body.cost : null,
          highCount: tiers['高'], midCount: tiers['中'], lowCount: tiers['低'], watchCount: tiers['观察'],
          note: '由抓取页入库：新增 ' + added + ' 条，跳过重复 ' + skipped + ' 条', isExample: false
        });
      }
      persist();
      return sendJSON(res, 200, { ok: true, added, skipped });
    }

    // —— 池子 ——
    if (p === '/api/pools' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body.nickname) return sendJSON(res, 400, { error: '池子昵称不能为空' });
      if (DB.pools.some(x => x.platform === (body.platform || '抖音') && x.nickname === body.nickname)) {
        return sendJSON(res, 200, { ok: true, duplicate: true });
      }
      const pool = {
        id: store.nextId(DB.pools), platform: body.platform || '抖音', nickname: String(body.nickname),
        authorType: body.authorType || '其他', status: body.status || '候选',
        enrolledDate: todayStr(), pullBatches: 0, pullComments: 0, producedLeads: 0,
        yieldRate: null, lastPullDate: '', lastProduceDate: '',
        note: body.note || '', eliminateReason: '', isExample: false
      };
      DB.pools.push(pool);
      persist();
      return sendJSON(res, 200, { ok: true, pool });
    }
    const poolMatch = p.match(/^\/api\/pool\/(\d+)$/);
    if (poolMatch && req.method === 'POST') {
      const body = await readBody(req);
      const pool = DB.pools.find(x => x.id === parseInt(poolMatch[1], 10));
      if (!pool) return sendJSON(res, 404, { error: '池子不存在' });
      if (typeof body.status === 'string') {
        pool.status = body.status;
        if (body.status === '已淘汰') pool.eliminateReason = String(body.eliminateReason || pool.eliminateReason || '');
        else pool.eliminateReason = '';
      }
      if (typeof body.note === 'string') pool.note = body.note;
      persist();
      return sendJSON(res, 200, { ok: true });
    }
    if (poolMatch && req.method === 'DELETE') {
      const id = parseInt(poolMatch[1], 10);
      DB.pools = DB.pools.filter(x => x.id !== id);
      persist();
      return sendJSON(res, 200, { ok: true });
    }

    // —— 抓取任务 ——
    if (p === '/api/fetch' && req.method === 'POST') {
      const body = await readBody(req);
      const provider = providers.getProvider(body.provider || 'douyin');
      if (!provider) return sendJSON(res, 404, { error: '未知的数据源' });
      if (!provider.implemented) {
        return sendJSON(res, 400, { error: provider.platform + '数据源尚未接入（接口位已预留），当前版本请使用抖音' });
      }
      const action = provider.actions[body.action];
      if (!action) return sendJSON(res, 400, { error: '未知功能：' + body.action });
      const token = loadConfig()[provider.needsToken] || '';
      if (!token) {
        return sendJSON(res, 400, { error: '尚未配置 API token。请先到「设置」页填入你在 guaikei.com 获取的 token，再回来抓取。', code: 'NO_TOKEN' });
      }
      const missing = (action.fields || []).filter(f => f.required && !String((body.params || {})[f.key] || '').trim());
      if (missing.length) return sendJSON(res, 400, { error: '请先填写：' + missing.map(f => f.label).join('、') });
      const job = {
        id: ++jobSeq, provider: provider.id, action: body.action, actionLabel: action.label,
        params: body.params || {}, status: 'running', items: null, candidates: null,
        cost: null, error: '', createdAt: new Date().toISOString()
      };
      jobs.set(job.id, job);
      runJob(job); // 异步执行，前端轮询 /api/jobs/:id
      return sendJSON(res, 200, { ok: true, job: publicJob(job) });
    }
    if (p === '/api/jobs' && req.method === 'GET') {
      return sendJSON(res, 200, { jobs: Array.from(jobs.values()).map(publicJob).reverse() });
    }
    const jobMatch = p.match(/^\/api\/jobs\/(\d+)$/);
    if (jobMatch && req.method === 'GET') {
      const job = jobs.get(parseInt(jobMatch[1], 10));
      if (!job) return sendJSON(res, 404, { error: '任务不存在（服务重启后任务记录会清空）' });
      return sendJSON(res, 200, { job: publicJob(job) });
    }
    const screenMatch = p.match(/^\/api\/jobs\/(\d+)\/screen$/);
    if (screenMatch && req.method === 'POST') {
      const job = jobs.get(parseInt(screenMatch[1], 10));
      if (!job) return sendJSON(res, 404, { error: '任务不存在' });
      if (job.status !== 'done') return sendJSON(res, 400, { error: '任务还没跑完，等状态变成「完成」再筛' });
      const body = await readBody(req);
      job.candidates = screenJob(job, body.mode === 'all' ? 'all' : 'filter');
      return sendJSON(res, 200, { ok: true, candidates: job.candidates });
    }

    return send(res, 404, 'not found', 'text/plain; charset=utf-8');
  } catch (e) {
    return sendJSON(res, 500, { error: e.message || '服务器内部错误' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('');
  console.log('  LeadRadar 线索雷达已启动');
  console.log('  在浏览器打开： http://127.0.0.1:' + PORT + '/');
  console.log('  线索 ' + DB.leads.length + ' 条 · 池子 ' + DB.pools.length + ' 个（数据只存在本机 data.json）');
  console.log('  关闭窗口或按 Ctrl+C 即可停止。');
  console.log('');
});
