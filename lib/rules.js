'use strict';
/**
 * LeadRadar 内置线索判定规则引擎（L1 词表粗筛 + 规则打分）。
 *
 * 设计来源：一套在真实业务里跑过十批采集验证的「动态池子」方法论：
 *  - 线索 = 有实体生意的商家 + 正在为内容产出（拍/剪）犯难 + 不是同行供给侧。
 *  - 判定先过六族需求词表粗筛，再按 100 分表打分定档：
 *    需求强度 40 + 商家身份 30 + 行业匹配 15 + 时效活跃 10 + 触达可行性 5。
 *  - 档位：≥70 高（且身份须 ≥15，硬门防同行问价）/ 45–69 中 / 25–44 低 / <25 观察。
 *  - 精准度分级：痛点在「剪」= 全精准；痛点在「拍」= 半精准，需求强度封顶 20/40。
 *  - 分类：A 买方信号 / B 痛点信号 / C 学习信号 / D 同行信号 / E 噪声。
 *
 * 注意：这是规则引擎，不是 AI。它保召回、给证据，最终是否触达请人工复核。
 */

// —— 六族需求词表（L1 粗筛）——
const FAMILIES = {
  help: { // 求助话：商家需求方说的是求助话，不是采购话
    label: '求助话',
    demand: 34,
    words: ['有没有会剪辑', '有没有会拍', '找剪辑', '找人剪', '谁会剪辑', '帮忙剪辑', '求剪辑', '联系我', '找拍摄', '有没有会拍摄', '求推荐剪辑', '哪里找剪辑']
  },
  review: { // 求看号：作者邀商家留言看号，商家自报身份+痛点
    label: '求看号',
    demand: 24,
    words: ['帮我看看', '帮忙看看', '帮我看一下', '看看我的账号', '求指点', '指点一下', '帮我看下', '求大神', '帮看看']
  },
  busy: { // 忙不过来：有素材/有店，没时间没人手
    label: '忙不过来',
    demand: 30,
    words: ['忙不过来', '没时间剪', '没人剪', '剪不完', '没时间拍', '素材没人剪', '拍了没剪', '拍了没时间', '一个人忙', '顾不上拍', '没空剪']
  },
  price: { // 问价变体
    label: '问价变体',
    demand: 28,
    words: ['多少钱', '怎么收费', '收费多少', '带价来', '划算吗', '价格多少', '贵不贵', '收费标准', '什么价']
  },
  ai: { // AI 制作意向（须与商家身份同现才算强信号，规则里单独处理）
    label: 'AI 制作',
    demand: 26,
    words: ['AI视频', 'AI制作', 'AI生成', '数字人', '智能剪辑', '自动剪辑', 'AI剪辑', 'ai视频', 'ai制作']
  },
  outsource: { // 外包意向
    label: '外包意向',
    demand: 32,
    words: ['长期合作', '包月', '找团队', '外包', '找人合作', '代剪', '代做视频', '帮我剪', '托管剪辑']
  }
};

// 「问拍」信号：痛点在拍摄而不是剪辑 → 半精准，需求强度封顶 20
const SHOOT_WORDS = ['不知道拍什么', '不会拍', '没人拍', '该怎么拍', '怎么拍', '拍什么好', '拍啥', '没有素材拍', '不会拍摄'];

// 商家身份信号（昵称/正文/签名里出现即加分）
const IDENTITY_WORDS = ['店', '老板', '开店', '门店', '实体店', '店里', '我家店', '我们店', '商家', '厂家', '公司', '工作室', '档口', '摊位', '门市', '馆', '餐厅', '饭店'];

// 行业词（命中给行业匹配分；本产品面向「给商家代剪短视频」的服务方，行业不限）
const INDUSTRY_WORDS = {
  '餐饮': ['餐饮', '饭店', '餐厅', '火锅', '烧烤', '小吃', '面馆', '食堂', '厨', '菜', '卤味', '羊汤', '砂锅', '快餐', '奶茶', '咖啡', '烘焙'],
  '美业': ['美容', '美发', '美甲', '美睫', '纹绣', '皮肤管理', '养生', '足浴', '理发'],
  '装修': ['装修', '装饰', '木工', '全屋定制', '建材', '瓷砖', '门窗', '家装'],
  '汽修汽配': ['汽修', '汽车美容', '洗车', '镀膜', '轮胎', '改装', '4S'],
  '零售门店': ['服装', '女装', '鞋店', '超市', '便利店', '水果', '花店', '母婴', '眼镜', '手机店'],
  '本地服务': ['家政', '婚纱', '摄影', '宠物', '健身', '瑜伽', '口腔', '诊所', '培训', '民宿', '酒店']
};

// 同行/供给侧信号（剪辑师、编导、代运营在卖服务）→ D 类，原则上不是线索
const PEER_WORDS = ['剪辑师接单', '接单剪辑', '专业剪辑接单', '编导接单', '代运营', '代剪接单', '剪辑接单', '本人剪辑师', '我是剪辑师', '承接剪辑', '剪辑工作室接单'];

// 学习信号（问的是技术本身，最大误判源）→ C 类降档
const LEARN_WORDS = ['怎么剪', '用什么软件', '剪映怎么', '教程', '怎么加字幕', '怎么调色', '怎么去水印', '怎么剪辑视频', '学剪辑', '剪辑怎么学'];

// 噪声/排除：孤词问物价、招聘（招人≠找外包，需人工看）、无关闲聊
const RECRUIT_WORDS = ['招聘', '招人', '招剪辑师', '招学徒'];

function hitWords(text, words) {
  const t = String(text || '');
  return words.filter(w => t.indexOf(w) >= 0);
}

function daysSince(tsSec) {
  if (!tsSec) return null;
  const now = Math.floor(Date.now() / 1000);
  return Math.max(0, Math.floor((now - tsSec) / 86400));
}

/**
 * 对一条候选（评论或发帖）打分。
 * item: { nickname, text, signature, createTime(秒), hasProfile(bool) }
 * 返回 { category, scoreDemand, scoreIdentity, scoreIndustry, scoreFresh, scoreReach,
 *        totalScore, tier, industry, reason, hits }
 */
function scoreItem(item) {
  const text = String(item.text || '');
  const nick = String(item.nickname || '');
  const sig = String(item.signature || '');
  const all = nick + ' ' + text + ' ' + sig;

  const famHits = {};   // 族名 -> 命中词
  let famDemand = 0;
  Object.keys(FAMILIES).forEach(k => {
    const hits = hitWords(all, FAMILIES[k].words);
    if (hits.length) {
      famHits[k] = hits;
      famDemand = Math.max(famDemand, FAMILIES[k].demand + Math.min(4, (hits.length - 1) * 2));
    }
  });
  const shootHits = hitWords(all, SHOOT_WORDS);
  const peerHits = hitWords(all, PEER_WORDS);
  const learnHits = hitWords(all, LEARN_WORDS);
  const recruitHits = hitWords(all, RECRUIT_WORDS);
  const idHits = hitWords(nick + ' ' + text + ' ' + sig, IDENTITY_WORDS);

  // —— 身份分（30）——
  let scoreIdentity = 0;
  if (idHits.length) scoreIdentity = Math.min(30, 16 + idHits.length * 4);
  if (/店|馆|餐厅|饭店|公司|工作室|厂家/.test(nick)) scoreIdentity = Math.max(scoreIdentity, 24);

  // —— 行业分（15）——
  let industry = '';
  let scoreIndustry = 0;
  Object.keys(INDUSTRY_WORDS).forEach(name => {
    const h = hitWords(all, INDUSTRY_WORDS[name]);
    if (h.length && scoreIndustry < 15) { industry = name; scoreIndustry = Math.min(15, 8 + h.length * 3); }
  });

  // —— 需求分（40）——
  let scoreDemand = famDemand;
  // AI 制作词须与商家身份同现，单独出现多半是工具党/同行
  if (famHits.ai && !famHits.help && !famHits.outsource && scoreIdentity < 15) {
    scoreDemand = Math.min(scoreDemand, 12);
  }
  // 半精准：只有「问拍」信号、没有「问剪」信号时，需求封顶 20
  const hasEditDemand = !!(famHits.help || famHits.busy || famHits.price || famHits.outsource);
  const halfPrecision = shootHits.length > 0 && !hasEditDemand;
  if (halfPrecision) scoreDemand = Math.min(Math.max(scoreDemand, 16), 20);
  if (shootHits.length && hasEditDemand) scoreDemand = Math.min(40, scoreDemand + 2);
  scoreDemand = Math.min(40, scoreDemand);

  // —— 时效分（10）——
  const d = daysSince(item.createTime);
  let scoreFresh = 5;
  if (d !== null) scoreFresh = d <= 1 ? 10 : d <= 3 ? 8 : d <= 7 ? 6 : d <= 30 ? 3 : 1;

  // —— 触达可行性（5）——
  const scoreReach = item.hasProfile ? 5 : 2;

  // —— 分类 ——
  let category = 'E';
  if (peerHits.length) category = 'D';
  else if (famHits.price || famHits.outsource || famHits.help) category = 'A';
  else if (famHits.busy || famHits.review || shootHits.length || famHits.ai) category = 'B';
  else if (learnHits.length) category = 'C';

  let totalScore = scoreDemand + scoreIdentity + scoreIndustry + scoreFresh + scoreReach;

  // 同行供给侧：总分封顶到观察区，原则上不入库为线索
  if (category === 'D') totalScore = Math.min(totalScore, 20);
  // 学习信号且无明确商家需求：降档
  if (category === 'C' && !hasEditDemand) totalScore = Math.min(totalScore, 44);

  // —— 档位 ——
  let tier = '观察';
  if (totalScore >= 70 && scoreIdentity >= 15) tier = '高';
  else if (totalScore >= 45) tier = '中';
  else if (totalScore >= 25) tier = '低';

  // —— 判定证据（给人看的理由，必须能回溯到原文）——
  const parts = [];
  Object.keys(famHits).forEach(k => parts.push('命中' + FAMILIES[k].label + '（' + famHits[k].slice(0, 3).join('、') + '）'));
  if (shootHits.length) parts.push(halfPrecision ? '痛点在「拍」属半精准，需求已封顶 20' : '含问拍信号（' + shootHits.slice(0, 2).join('、') + '）');
  if (idHits.length) parts.push('商家身份信号：' + idHits.slice(0, 3).join('、'));
  if (industry) parts.push('行业：' + industry);
  if (peerHits.length) parts.push('⚠ 含同行/供给侧信号（' + peerHits.slice(0, 2).join('、') + '），已压档');
  if (learnHits.length && category === 'C') parts.push('⚠ 主要是学习信号（问技术），已降档');
  if (recruitHits.length) parts.push('注：含招聘词（' + recruitHits[0] + '），招人≠外包，入库前请人工确认');
  if (!parts.length) parts.push('未命中需求词表，仅凭身份/活跃入库观察');
  if (tier === '高' && scoreIdentity < 15) parts.push('总分够高档线但身份分未过 15 分硬门，已降为中档');

  return {
    category, scoreDemand, scoreIdentity, scoreIndustry, scoreFresh, scoreReach,
    totalScore, tier, industry,
    reason: parts.join('；'),
    hits: { families: famHits, shoot: shootHits, peer: peerHits, learn: learnHits }
  };
}

/**
 * 粗筛：一条评论/帖子是否值得进打分环节。
 * 返回 true 表示命中任一需求族或问拍信号（保召回）；同行/纯学习直接排除。
 */
function roughFilter(item) {
  const all = String(item.nickname || '') + ' ' + String(item.text || '') + ' ' + String(item.signature || '');
  if (hitWords(all, PEER_WORDS).length) return false;
  for (const k of Object.keys(FAMILIES)) {
    if (hitWords(all, FAMILIES[k].words).length) return true;
  }
  if (hitWords(all, SHOOT_WORDS).length) return true;
  return false;
}

const RULES_DOC = {
  families: Object.keys(FAMILIES).map(k => ({ key: k, label: FAMILIES[k].label, words: FAMILIES[k].words })),
  shootWords: SHOOT_WORDS,
  scoring: [
    { name: '需求强度', max: 40, desc: '命中需求词族的强度；只有「问拍」信号时封顶 20（半精准）' },
    { name: '商家身份', max: 30, desc: '昵称/正文/签名里的商家信号；高档线索身份分必须 ≥15（硬门）' },
    { name: '行业匹配', max: 15, desc: '命中餐饮/美业/装修/汽修/零售/本地服务等行业词' },
    { name: '时效活跃', max: 10, desc: '内容越新分越高：1 天内 10 分，7 天内 6 分，30 天外 1 分' },
    { name: '触达可行性', max: 5, desc: '能拿到对方主页标识记 5 分' }
  ],
  tiers: [
    { tier: '高', range: '≥70 且身份 ≥15', desc: '优先触达队列（触达前仍建议人工抽检）' },
    { tier: '中', range: '45–69', desc: '先回评互动培育，有回应再转私信' },
    { tier: '低', range: '25–44', desc: '入库观察，二次命中再升档复核' },
    { tier: '观察', range: '<25', desc: '一般不入库' }
  ],
  categories: [
    { key: 'A', desc: '买方信号：问价、找合作、公开求助找拍剪' },
    { key: 'B', desc: '痛点信号：忙不过来、求看号、不知道拍什么' },
    { key: 'C', desc: '学习信号：问技术/软件，最大误判源，已自动降档' },
    { key: 'D', desc: '同行信号：剪辑师/服务商在卖服务，已压档，原则上不是线索' },
    { key: 'E', desc: '噪声：无明确信号' }
  ]
};

module.exports = { scoreItem, roughFilter, RULES_DOC, FAMILIES };
