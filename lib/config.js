'use strict';
/**
 * 本地配置读写。config.json 只存在于使用者自己的电脑上，已被 .gitignore 排除。
 * token 只从这里读，绝不写进日志、绝不回传完整值给前端（前端只看掩码）。
 */
const fs = require('fs');
const path = require('path');

const CONFIG_FILE = path.join(__dirname, '..', 'config.json');
const DEFAULTS = { guaikeiToken: '', port: 8640 };

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      return Object.assign({}, DEFAULTS, raw);
    }
  } catch (e) { /* 配置损坏时回落到默认值，界面会引导重新填写 */ }
  return Object.assign({}, DEFAULTS);
}

function saveConfig(patch) {
  const cfg = Object.assign(loadConfig(), patch || {});
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
  return cfg;
}

function maskToken(token) {
  if (!token) return '';
  if (token.length <= 8) return '••••';
  return token.slice(0, 4) + '••••' + token.slice(-4);
}

module.exports = { loadConfig, saveConfig, maskToken, CONFIG_FILE };
