'use strict';
/* LeadRadar 前端：单页七个页面，全部数据来自本机 /api 接口。 */
var STATUSES = ['未触达', '已回评', '已私信', '已回复', '深聊中', '约试剪', '成交', '无效'];
var META = null;
var DATA = { leads: [], pools: [], batches: [] };
var curProvider = 'douyin';
var curAction = 'search';
var curJobId = null;
var pollTimer = null;

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function $(id) { return document.getElementById(id); }
function api(path, opts) {
  return fetch(path, opts).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (j) {
      if (!r.ok) throw new Error(j.error || ('请求失败 HTTP ' + r.status));
      return j;
    });
  });
}
function daysOf(dstr) {
  if (!dstr) return null;
  var t = new Date(); t.setHours(0, 0, 0, 0);
  var d = new Date(dstr + 'T00:00:00');
  if (isNaN(d)) return null;
  return Math.round((t - d) / 86400000);
}
function freshInfo(dstr) {
  var n = daysOf(dstr);
  if (n === null) return { label: '无日期', cls: 'dead', days: 9999 };
  if (n <= 0) return { label: '今日', cls: '', days: n };
  if (n === 1) return { label: '昨日', cls: '', days: n };
  if (n <= 3) return { label: n + '天前 · 近3天', cls: '', days: n };
  if (n <= 7) return { label: n + '天前 · 近一周', cls: 'week', days: n };
  if (n <= 14) return { label: n + '天前 · 近两周', cls: 'old', days: n };
  if (n <= 30) return { label: n + '天前 · 近一月', cls: 'old', days: n };
  return { label: n + '天前 · 已过期', cls: 'dead', days: n };
}
function fmtDate(tsSec) {
  if (!tsSec) return '';
  var d = new Date(tsSec * 1000);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function showPage(pg) {
  ['ov', 'fetch', 'leads', 'pools', 'batches', 'rules', 'settings'].forEach(function (p) {
    $('pg-' + p).style.display = p === pg ? '' : 'none';
  });
  document.querySelectorAll('.menu button').forEach(function (b) {
    b.className = b.getAttribute('data-page') === pg ? 'on' : '';
  });
  if (pg === 'fetch') renderFetch();
}
document.querySelectorAll('.menu button').forEach(function (b) {
  b.addEventListener('click', function () { showPage(b.getAttribute('data-page')); });
});

/* ————— 总览 ————— */
function renderOv() {
  var byTier = {}, byStatus = {};
  DATA.leads.forEach(function (l) { byTier[l.tier] = (byTier[l.tier] || 0) + 1; byStatus[l.status] = (byStatus[l.status] || 0) + 1; });
  var cost = DATA.batches.reduce(function (s, b) { return s + (Number(b.cost) || 0); }, 0);
  var h = '<div class="stat"><b>' + DATA.leads.length + '</b><span>线索总数</span></div>';
  ['高', '中', '低', '观察'].forEach(function (t) { h += '<div class="stat"><b>' + (byTier[t] || 0) + '</b><span>' + t + '意向</span></div>'; });
  h += '<div class="stat"><b>' + DATA.pools.length + '</b><span>池子</span></div>';
  h += '<div class="stat"><b>' + DATA.batches.length + '</b><span>采集批次</span></div>';
  h += '<div class="stat"><b>' + (cost ? '¥' + cost.toFixed(2) : '—') + '</b><span>累计采集成本</span></div>';
  $('ov-stats').innerHTML = h;
  var touched = DATA.leads.filter(function (l) { return l.status !== '未触达' && l.status !== '无效'; }).length;
  var replied = DATA.leads.filter(function (l) { return ['已回复', '深聊中', '约试剪', '成交'].indexOf(l.status) >= 0; }).length;
  var trial = DATA.leads.filter(function (l) { return ['约试剪', '成交'].indexOf(l.status) >= 0; }).length;
  var deal = (byStatus['成交'] || 0);
  $('ov-funnel').innerHTML = '<h3>触达漏斗（全库累计）</h3><div class="kv">'
    + '<div>全部线索：<b>' + DATA.leads.length + '</b></div>'
    + '<div>已触达：<b>' + touched + '</b></div>'
    + '<div>已回复：<b>' + replied + '</b></div>'
    + '<div>约试剪：<b>' + trial + '</b></div>'
    + '<div>成交：<b>' + deal + '</b></div></div>'
    + '<p class="muted">触达安全建议：先回评互动、再私信；单号每天私信首发 ≤10 条、逐条个性化、不带联系方式。详见「判定规则」页与 README 的合规声明。</p>';
  var hasEx = DATA.leads.some(function (l) { return l.isExample; }) || DATA.pools.some(function (l) { return l.isExample; });
  $('ov-example').style.display = hasEx ? '' : 'none';
}

/* ————— 线索库 ————— */
function renderLeads() {
  var q = $('q').value.trim();
  var ft = $('f-tier').value, fs = $('f-status').value, ff = $('f-fresh').value;
  var list = DATA.leads.filter(function (l) {
    if (ft && l.tier !== ft) return false;
    if (fs && l.status !== fs) return false;
    if (ff) { var d = freshInfo(l.batchDate).days; if (ff === 'week' && d > 7) return false; if (ff === 'older' && d <= 7) return false; }
    if (q) {
      var hay = (l.nickname || '') + ' ' + (l.comment || '') + ' ' + (l.industry || '') + ' ' + (l.reason || '');
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  });
  list.sort(function (a, b) { return (b.totalScore || 0) - (a.totalScore || 0); });
  $('lead-count').textContent = '（' + list.length + ' 条）';
  if (!list.length) { $('lead-list').innerHTML = '<div class="card muted">没有符合条件的线索。去「抓取」页抓一批回来吧。</div>'; return; }
  $('lead-list').innerHTML = list.map(function (l) {
    var fi = freshInfo(l.batchDate);
    var opts = STATUSES.map(function (s) { return '<option ' + (s === l.status ? 'selected' : '') + '>' + s + '</option>'; }).join('');
    var home = l.profileUrl ? '<a href="' + esc(l.profileUrl) + '" target="_blank" rel="noopener">打开主页</a>' : '';
    var src = l.videoUrl ? '<a href="' + esc(l.videoUrl) + '" target="_blank" rel="noopener">' + esc(l.videoTitle || '来源作品') + '</a>' : esc(l.videoTitle || '');
    return '<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
      + '<span class="nick">' + esc(l.nickname) + '</span>'
      + (l.isExample ? '<span class="tag-ex">示例·虚构</span>' : '')
      + '<span class="tier tier-' + esc(l.tier) + '">' + esc(l.tier) + '意向</span>'
      + '<span class="score">' + (l.totalScore || 0) + '分</span>'
      + '<span class="muted">需求' + (l.scoreDemand || 0) + ' · 身份' + (l.scoreIdentity || 0) + ' · 行业' + (l.scoreIndustry || 0) + ' · 时效' + (l.scoreFresh || 0) + ' · 触达' + (l.scoreReach || 0) + '</span>'
      + '<span class="fresh ' + fi.cls + '">' + esc(l.batchDate || '') + ' · ' + fi.label + '</span></div>'
      + '<div class="muted" style="margin-top:4px">' + esc(l.platform || '') + (l.industry ? ' · ' + esc(l.industry) : '') + (l.city ? ' · ' + esc(l.city) : '') + (l.category ? ' · 分类 ' + esc(l.category) : '') + '</div>'
      + '<div class="comment">' + esc(l.comment) + '</div>'
      + (l.reason ? '<div class="reason">判定证据：' + esc(l.reason) + '</div>' : '')
      + '<div class="src">来源作品：' + src + (home ? ' · ' + home : '') + '</div>'
      + '<div class="ctl"><select id="st-' + l.id + '">' + opts + '</select>'
      + '<input id="nt-' + l.id + '" type="text" placeholder="备注" value="' + esc(l.note || '') + '">'
      + '<button class="btn small" onclick="saveLead(' + l.id + ')">保存</button>'
      + '<button class="btn small danger" onclick="delLead(' + l.id + ')">删除</button>'
      + '<span class="muted" id="sv-' + l.id + '"></span></div></div>';
  }).join('');
}
function saveLead(id) {
  var st = $('st-' + id).value, nt = $('nt-' + id).value;
  api('/api/lead/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: st, note: nt }) })
    .then(function () {
      DATA.leads.forEach(function (l) { if (l.id === id) { l.status = st; l.note = nt; } });
      $('sv-' + id).textContent = '已保存 ✓'; renderOv();
    }).catch(function (e) { $('sv-' + id).textContent = '保存失败：' + e.message; });
}
function delLead(id) {
  if (!confirm('确定删除这条线索？')) return;
  api('/api/lead/' + id, { method: 'DELETE' }).then(function () {
    DATA.leads = DATA.leads.filter(function (l) { return l.id !== id; });
    renderLeads(); renderOv();
  });
}

/* ————— 池子台账 ————— */
var POOL_STATUSES = ['候选', '白名单', '观察', '已淘汰'];
function renderPools() {
  if (!DATA.pools.length) { $('pool-list').innerHTML = '<div class="card muted">暂无池子。用上面的表单新增，或在抓取页「搜索用户」里一键入池。</div>'; return; }
  $('pool-list').innerHTML = DATA.pools.map(function (p) {
    var yr = (p.yieldRate === null || p.yieldRate === undefined) ? '—' : (p.yieldRate * 100).toFixed(1) + '%';
    var opts = POOL_STATUSES.map(function (s) { return '<option ' + (s === p.status ? 'selected' : '') + '>' + s + '</option>'; }).join('');
    return '<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
      + '<span class="nick">' + esc(p.nickname) + '</span>'
      + (p.isExample ? '<span class="tag-ex">示例·虚构</span>' : '')
      + '<span class="poolst">' + esc(p.status || '') + '</span>'
      + '<span class="muted">' + esc(p.platform || '') + ' · ' + esc(p.authorType || '') + '</span></div>'
      + '<div class="muted" style="margin-top:5px">入册 ' + esc(p.enrolledDate || '') + ' · 拉取 ' + (p.pullBatches || 0) + ' 批 / ' + (p.pullComments || 0) + ' 条评论 · 产出线索 ' + (p.producedLeads || 0) + ' 条 · 产出率 ' + yr
      + (p.lastPullDate ? ' · 最近拉取 ' + esc(p.lastPullDate) : '') + '</div>'
      + (p.note ? '<div class="reason">' + esc(p.note) + '</div>' : '')
      + (p.eliminateReason ? '<div class="reason" style="color:#c5221f">淘汰原因：' + esc(p.eliminateReason) + '</div>' : '')
      + '<div class="ctl"><select id="ps-' + p.id + '">' + opts + '</select>'
      + '<input id="pn-' + p.id + '" type="text" placeholder="备注" value="' + esc(p.note || '') + '">'
      + '<button class="btn small" onclick="savePool(' + p.id + ')">保存</button>'
      + '<button class="btn small danger" onclick="delPool(' + p.id + ')">删除</button>'
      + '<span class="muted" id="psv-' + p.id + '"></span></div></div>';
  }).join('');
}
function savePool(id) {
  var st = $('ps-' + id).value, nt = $('pn-' + id).value;
  var reason = '';
  if (st === '已淘汰') { reason = prompt('淘汰原因（会记入台账）:', '') || ''; }
  api('/api/pool/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: st, note: nt, eliminateReason: reason }) })
    .then(function () {
      DATA.pools.forEach(function (x) { if (x.id === id) { x.status = st; x.note = nt; x.eliminateReason = st === '已淘汰' ? reason : ''; } });
      $('psv-' + id).textContent = '已保存 ✓'; renderPools();
    }).catch(function (e) { $('psv-' + id).textContent = '保存失败：' + e.message; });
}
function delPool(id) {
  if (!confirm('确定删除这个池子？')) return;
  api('/api/pool/' + id, { method: 'DELETE' }).then(function () {
    DATA.pools = DATA.pools.filter(function (x) { return x.id !== id; });
    renderPools(); renderOv();
  });
}

/* ————— 批次 ————— */
function renderBatches() {
  if (!DATA.batches.length) { $('batch-list').innerHTML = '<div class="card muted">暂无批次。每次从抓取页入库线索，会自动生成一条批次记录。</div>'; return; }
  var list = DATA.batches.slice().sort(function (a, b) { return b.id - a.id; });
  $('batch-list').innerHTML = list.map(function (b) {
    return '<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
      + '<span class="nick">' + esc(b.title || ('批次 #' + b.id)) + '</span>'
      + (b.isExample ? '<span class="tag-ex">示例·虚构</span>' : '')
      + '<span class="muted">' + esc(b.date || '') + '</span></div>'
      + '<div class="muted" style="margin-top:5px">评论 ' + (b.commentCount || 0) + ' 条 · 花费 ' + (b.cost === null || b.cost === undefined ? '—' : '¥' + Number(b.cost).toFixed(2))
      + ' · 入库 高 ' + (b.highCount || 0) + ' / 中 ' + (b.midCount || 0) + ' / 低 ' + (b.lowCount || 0) + ' / 观察 ' + (b.watchCount || 0) + '</div>'
      + (b.note ? '<div class="reason">' + esc(b.note) + '</div>' : '') + '</div>';
  }).join('');
}

/* ————— 规则 ————— */
function renderRules() {
  if (!META) return;
  var r = META.rules;
  var h = '<div class="card"><h3>六族需求词表（L1 粗筛，命中才进打分）</h3>';
  r.families.forEach(function (f) {
    h += '<p style="margin:8px 0 2px"><b>' + esc(f.label) + '</b></p><div class="word-cloud">' + f.words.map(function (w) { return '<span>' + esc(w) + '</span>'; }).join('') + '</div>';
  });
  h += '<p style="margin:10px 0 2px"><b>问拍信号（半精准，需求封顶 20）</b></p><div class="word-cloud">' + r.shootWords.map(function (w) { return '<span>' + esc(w) + '</span>'; }).join('') + '</div></div>';
  h += '<div class="card"><h3>100 分打分表</h3><table><tr><th>维度</th><th>满分</th><th>说明</th></tr>'
    + r.scoring.map(function (s) { return '<tr><td>' + esc(s.name) + '</td><td>' + s.max + '</td><td>' + esc(s.desc) + '</td></tr>'; }).join('') + '</table></div>';
  h += '<div class="card"><h3>档位</h3><table><tr><th>档位</th><th>分数线</th><th>打法</th></tr>'
    + r.tiers.map(function (t) { return '<tr><td><span class="tier tier-' + esc(t.tier) + '">' + esc(t.tier) + '</span></td><td>' + esc(t.range) + '</td><td>' + esc(t.desc) + '</td></tr>'; }).join('') + '</table></div>';
  h += '<div class="card"><h3>评论五分类</h3><table><tr><th>分类</th><th>含义</th></tr>'
    + r.categories.map(function (c) { return '<tr><td><b>' + esc(c.key) + '</b></td><td>' + esc(c.desc) + '</td></tr>'; }).join('') + '</table>'
    + '<p class="muted">规则引擎只负责粗筛+打分+给证据，不是 AI 判定。入库前请扫一眼判定证据；高档线索正式触达前建议人工抽检（精准率 ≥70% 再放量）。</p></div>';
  h += '<div class="card"><h3>池子动态机制</h3><p class="reason">候选 → 白名单（拉过且产出达标）→ 观察（产出下滑）→ 已淘汰（留痕）。淘汰触发：连续 2 批零产出 / 超 14 天无对题新作 / 选题漂移 / 账号异常。每天先检索新池子，不要只吃老池子；好池子的评论区里冒头的新账号，顺手入候选（滚雪球）。</p></div>';
  $('rules-body').innerHTML = h;
}

/* ————— 抓取 ————— */
function renderFetch() {
  if (!META) return;
  $('fetch-notoken').style.display = META.config.hasGuaikeiToken ? 'none' : '';
  $('provider-tabs').innerHTML = META.providers.map(function (p) {
    if (!p.implemented) return '<button disabled>' + esc(p.platform) + ' · 待接入</button>';
    return '<button class="' + (p.id === curProvider ? 'on' : '') + '" onclick="pickProvider(\'' + p.id + '\')">' + esc(p.platform) + '</button>';
  }).join('');
  var prov = META.providers.find(function (p) { return p.id === curProvider; });
  if (!prov || !prov.implemented) { $('action-cards').innerHTML = ''; $('fetch-form').innerHTML = ''; return; }
  if (!prov.actions.some(function (a) { return a.key === curAction; })) curAction = prov.actions[0].key;
  $('action-cards').innerHTML = prov.actions.map(function (a) {
    return '<div class="acard ' + (a.key === curAction ? 'on' : '') + '" onclick="pickAction(\'' + a.key + '\')"><b>' + esc(a.label) + '</b><p>' + esc(a.desc) + '</p></div>';
  }).join('');
  renderFetchForm();
}
function pickProvider(id) { curProvider = id; renderFetch(); }
function pickAction(key) { curAction = key; renderFetch(); }
function curActionDef() {
  var prov = META.providers.find(function (p) { return p.id === curProvider; });
  return prov.actions.find(function (a) { return a.key === curAction; });
}
function renderFetchForm(prefill) {
  var a = curActionDef();
  var h = '<h3>' + esc(a.label) + '</h3>';
  a.fields.forEach(function (f) {
    var v = prefill && prefill[f.key] !== undefined ? prefill[f.key] : (f.def !== undefined ? f.def : '');
    h += '<div class="field"><label>' + esc(f.label) + (f.required ? ' *' : '') + '</label>';
    if (f.type === 'select') {
      h += '<select id="ff-' + f.key + '">' + f.options.map(function (o) {
        return '<option value="' + o.v + '" ' + (String(o.v) === String(v) ? 'selected' : '') + '>' + esc(o.t) + '</option>';
      }).join('') + '</select>';
    } else if (f.type === 'number') {
      h += '<input type="number" id="ff-' + f.key + '" value="' + esc(v) + '" min="' + (f.min || 1) + '" max="' + (f.max || 999) + '">';
    } else {
      h += '<input type="text" id="ff-' + f.key + '" value="' + esc(v) + '" placeholder="' + esc(f.placeholder || '') + '">';
    }
    h += '</div>';
  });
  h += '<button class="btn" id="btn-fetch">开始抓取</button> <span class="muted">抓取按返回条数计费（约 0.01 元/条，以服务商为准）。任务在后台跑，大任务可能要几分钟，不要重复点。</span>';
  $('fetch-form').innerHTML = h;
  $('btn-fetch').addEventListener('click', startFetch);
}
function startFetch() {
  var a = curActionDef();
  var params = {};
  a.fields.forEach(function (f) {
    var el = $('ff-' + f.key);
    params[f.key] = f.type === 'number' || f.type === 'select' ? Number(el.value) : el.value.trim();
  });
  $('btn-fetch').disabled = true;
  api('/api/fetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: curProvider, action: curAction, params: params }) })
    .then(function (r) {
      curJobId = r.job.id;
      renderJob(r.job);
      startPolling();
    })
    .catch(function (e) {
      $('btn-fetch').disabled = false;
      alert(e.message);
    });
}
function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(function () {
    if (!curJobId) { clearInterval(pollTimer); return; }
    api('/api/jobs/' + curJobId).then(function (r) {
      renderJob(r.job);
      if (r.job.status !== 'running') { clearInterval(pollTimer); pollTimer = null; var b = $('btn-fetch'); if (b) b.disabled = false; }
    }).catch(function () {});
  }, 2500);
}
function jobHead(job) {
  var pill = job.status === 'running' ? '<span class="pill run"><span class="spin"></span> 抓取中…</span>'
    : job.status === 'done' ? '<span class="pill done">完成 · ' + job.count + ' 条' + (job.cost !== null && job.cost !== undefined ? ' · 花费 ¥' + Number(job.cost).toFixed(2) : '') + '</span>'
    : '<span class="pill err">失败</span>';
  return '<div class="jhead"><b>' + esc(job.actionLabel) + '</b>' + pill
    + '<span class="muted">' + esc(JSON.stringify(job.params)) + '</span></div>'
    + (job.status === 'error' ? '<p style="color:#c5221f">' + esc(job.error) + '</p>' : '')
    + (job.status === 'running' ? '<p class="muted">数据服务商在后台处理任务，完成后自动显示结果。可以先去别的页面，结果不会丢（但别关服务窗口）。</p>' : '');
}
function renderJob(job) {
  var h = jobHead(job);
  if (job.status === 'done') {
    if (job.user) h += '<p class="muted">博主：' + esc(job.user.nickname || '') + '（粉丝 ' + esc(job.user.follower_count || job.user.fans || '—') + '）</p>';
    h += renderItems(job);
    if (job.candidates) h += renderCandidates(job);
  }
  $('job-area').innerHTML = '<div class="card job">' + h + '</div>';
}
function renderItems(job) {
  var items = job.items || [];
  if (!items.length) return '<p class="muted">这次没有返回结果。换个关键词或放宽时间窗再试（没结果不等于失败，可能是这个关键词下确实没内容）。</p>';
  var kind = items[0].kind;
  var h = '';
  if (kind === 'user') {
    h += '<table><tr><th>账号</th><th>抖音号</th><th>粉丝</th><th>简介</th><th></th></tr>'
      + items.map(function (u, i) {
        return '<tr><td><b>' + esc(u.nickname) + '</b>' + (u.enterprise ? '<br><span class="muted">' + esc(u.enterprise) + '</span>' : '') + '</td>'
          + '<td>' + esc(u.uniqueId) + '</td><td>' + esc(u.fans) + '</td><td>' + esc(u.signature) + '</td>'
          + '<td><button class="btn small" onclick="poolFromUser(' + i + ')">一键入池</button></td></tr>';
      }).join('') + '</table>'
      + '<p class="muted">用户搜索返回的是账号，不是线索。把高产账号入池后，用「博主作品」巡检他的新作，再拉评论筛线索。</p>';
    window._jobItems = items;
    return h;
  }
  // post / comment 列表，可勾选后筛线索
  h += '<div style="margin:10px 0"><button class="btn" onclick="screenJob(false)">🔍 筛线索（词表粗筛＋自动打分）</button> '
    + '<button class="btn ghost" onclick="screenJob(true)">全部打分（不粗筛）</button></div>';
  if (kind === 'comment') {
    h += '<table><tr><th></th><th>评论者</th><th>评论内容</th><th>时间</th><th>赞</th></tr>'
      + items.map(function (c, i) {
        return '<tr><td><input type="checkbox" class="it-chk" data-i="' + i + '" checked></td><td><b>' + esc(c.nickname) + '</b><br><span class="muted">' + esc(c.ipLabel || '') + '</span></td>'
          + '<td>' + esc(c.text) + '</td><td>' + fmtDate(c.createTime) + '</td><td>' + (c.diggCount || 0) + '</td></tr>';
      }).join('') + '</table>';
  } else {
    h += '<table><tr><th></th><th>作品</th><th>作者</th><th>发布时间</th><th></th></tr>'
      + items.map(function (p, i) {
        return '<tr><td><input type="checkbox" class="it-chk" data-i="' + i + '" checked></td>'
          + '<td>' + (p.url ? '<a href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.title || '(无标题)') + '</a>' : esc(p.title)) + '</td>'
          + '<td><b>' + esc(p.authorNickname) + '</b></td><td>' + fmtDate(p.createTime) + '</td>'
          + '<td><button class="btn small ghost" onclick="fetchCommentsFor(\'' + esc(p.url || '') + '\')">拉它的评论</button></td></tr>';
      }).join('') + '</table>'
      + '<p class="muted">搜作品筛的是「发帖人线索」（作者线）：商家本人发帖求助，帖子文案就是证据。想挖评论区，把对题作品逐个「拉它的评论」再筛。</p>';
  }
  window._jobItems = items;
  return h;
}
function fetchCommentsFor(url) {
  if (!url) { alert('这个作品没有可用链接'); return; }
  curAction = 'comments';
  renderFetch();
  renderFetchForm({ url: url, limit: 50 });
  window.scrollTo(0, 0);
}
function poolFromUser(i) {
  var u = (window._jobItems || [])[i];
  if (!u) return;
  api('/api/pools', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nickname: u.nickname, authorType: '其他', note: '由用户搜索入池' + (u.uniqueId ? '，抖音号 ' + u.uniqueId : '') }) })
    .then(function (r) {
      if (r.duplicate) { alert('这个账号已经在池子台账里了'); return; }
      DATA.pools.push(r.pool); renderPools(); renderOv();
      alert('已入池：' + u.nickname);
    }).catch(function (e) { alert(e.message); });
}
function screenJob(all) {
  api('/api/jobs/' + curJobId + '/screen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: all ? 'all' : 'filter' }) })
    .then(function (r) {
      return api('/api/jobs/' + curJobId);
    })
    .then(function (r) { renderJob(r.job); })
    .catch(function (e) { alert(e.message); });
}
function renderCandidates(job) {
  var cs = job.candidates || [];
  var h = '<h3 style="margin-top:18px">筛出的候选线索（' + cs.length + ' 条）</h3>';
  if (!cs.length) { return h + '<p class="muted">没有命中线索的条目。同行接单、纯学习、纯噪声已被规则压掉/排除。可以换「全部打分」看看完整分布。</p>'; }
  h += '<table><tr><th><input type="checkbox" id="cand-all" checked></th><th>分/档</th><th>对象</th><th>原文（证据）</th><th>判定证据</th></tr>'
    + cs.map(function (c, i) {
      return '<tr><td><input type="checkbox" class="cand-chk" data-i="' + i + '" ' + (c.totalScore >= 25 ? 'checked' : '') + '></td>'
        + '<td><span class="score">' + c.totalScore + '</span><br><span class="tier tier-' + esc(c.tier) + '">' + esc(c.tier) + '</span><br><span class="muted">' + esc(c.category) + '类</span></td>'
        + '<td><b>' + esc(c.nickname) + '</b>' + (c.industry ? '<br><span class="muted">' + esc(c.industry) + '</span>' : '') + '</td>'
        + '<td>' + esc(c.comment) + (c.videoUrl ? '<br><a href="' + esc(c.videoUrl) + '" target="_blank" rel="noopener">来源作品</a>' : '') + '</td>'
        + '<td class="reason">' + esc(c.reason) + '</td></tr>';
    }).join('') + '</table>'
    + '<div style="margin-top:10px"><button class="btn" onclick="importCandidates()">📥 入库所选线索</button> <span class="muted">入库后到「线索库」跟进；同平台同账号已存在的会自动跳过。</span></div>';
  window._cands = cs;
  setTimeout(function () {
    var all = $('cand-all');
    if (all) all.addEventListener('change', function () {
      document.querySelectorAll('.cand-chk').forEach(function (c) { c.checked = all.checked; });
    });
  }, 0);
  return h;
}
function importCandidates() {
  var picked = [];
  document.querySelectorAll('.cand-chk').forEach(function (c) { if (c.checked) picked.push(window._cands[Number(c.getAttribute('data-i'))]); });
  if (!picked.length) { alert('先勾选要入库的线索'); return; }
  api('/api/jobs/' + curJobId).then(function (r) {
    var job = r.job;
    return api('/api/leads/import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ leads: picked, batchTitle: job.actionLabel + ' · ' + new Date().toLocaleString(), sourceCount: job.count, cost: job.cost })
    });
  }).then(function (r) {
    alert('入库完成：新增 ' + r.added + ' 条，跳过重复 ' + r.skipped + ' 条');
    return refreshData();
  }).then(function () { showPage('leads'); })
    .catch(function (e) { alert(e.message); });
}

/* ————— 设置 ————— */
function renderSettings() {
  if (!META) return;
  $('cfg-status').textContent = META.config.hasGuaikeiToken
    ? '当前状态：已配置 token（' + META.config.guaikeiTokenMasked + '）'
    : '当前状态：未配置 token，抓取页暂时不可用';
}
$('btn-save-token').addEventListener('click', function () {
  var v = $('cfg-token').value.trim();
  if (!v) { alert('先把 token 粘贴到输入框'); return; }
  api('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guaikeiToken: v }) })
    .then(function (r) {
      META.config.hasGuaikeiToken = r.hasGuaikeiToken; META.config.guaikeiTokenMasked = r.guaikeiTokenMasked;
      $('cfg-token').value = '';
      renderSettings();
      alert('已保存到本机 config.json');
    }).catch(function (e) { alert(e.message); });
});
$('btn-test-token').addEventListener('click', function () {
  $('cfg-status').textContent = '正在测试连通性…';
  api('/api/config/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'douyin' }) })
    .then(function (r) { $('cfg-status').textContent = (r.ok ? '✅ ' : '❌ ') + r.message; })
    .catch(function (e) { $('cfg-status').textContent = '❌ ' + e.message; });
});

/* ————— 初始化 ————— */
function refreshData() {
  return api('/api/data').then(function (d) {
    DATA = d; renderOv(); renderLeads(); renderPools(); renderBatches();
  });
}
$('q').addEventListener('input', renderLeads);
$('f-tier').addEventListener('change', renderLeads);
$('f-status').addEventListener('change', renderLeads);
$('f-fresh').addEventListener('change', renderLeads);
STATUSES.forEach(function (s) { var o = document.createElement('option'); o.textContent = s; $('f-status').appendChild(o); });
$('btn-add-pool').addEventListener('click', function () {
  var nick = $('pool-nick').value.trim();
  if (!nick) { alert('先填作者昵称'); return; }
  api('/api/pools', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nickname: nick, authorType: $('pool-type').value }) })
    .then(function (r) {
      if (r.duplicate) { alert('这个池子已经在册了'); return; }
      DATA.pools.push(r.pool); $('pool-nick').value = '';
      renderPools(); renderOv();
    }).catch(function (e) { alert(e.message); });
});
$('btn-clear-examples').addEventListener('click', function () {
  if (!confirm('清除全部虚构示例数据？（只删带示例标记的，不动你的真实数据）')) return;
  api('/api/examples/clear', { method: 'POST' }).then(function () { return refreshData(); });
});

api('/api/meta').then(function (m) {
  META = m; renderRules(); renderSettings(); renderFetch();
  return refreshData();
}).catch(function (e) {
  document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif">服务连接失败：' + esc(e.message) + '<br>请确认启动窗口还开着，然后刷新本页。</div>';
});
