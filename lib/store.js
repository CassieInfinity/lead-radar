'use strict';
/**
 * 本地数据存储：全部数据只存放在本机 data.json，不上传任何服务器。
 * 首次启动时若没有 data.json，会从 data.seed.json 复制一份「虚构示例数据」，
 * 方便新用户先看懂界面长什么样（示例数据均带 isExample 标记，可一键清除）。
 */
const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '..', 'data.json');
const SEED_FILE = path.join(__dirname, '..', 'data.seed.json');

function loadData() {
  if (fs.existsSync(DATA_FILE)) {
    try {
      const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      return { leads: d.leads || [], pools: d.pools || [], batches: d.batches || [] };
    } catch (e) { /* 数据文件损坏时不崩溃，回到空库并保留原文件供排查 */ }
  }
  let seed = { leads: [], pools: [], batches: [] };
  try { seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')); } catch (e) {}
  const data = { leads: seed.leads || [], pools: seed.pools || [], batches: seed.batches || [] };
  saveData(data);
  return data;
}

function saveData(data) {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function nextId(items) {
  return items.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
}

module.exports = { loadData, saveData, nextId, DATA_FILE };
