'use strict';
/**
 * Provider 注册表：每个平台一个 provider 文件，统一契约见 xiaohongshu.js 注释。
 * 新增平台 = 在本目录加一个文件 + 在这里登记一行，界面会自动多出入口。
 */
const douyin = require('./douyin-guaikei');
const xiaohongshu = require('./xiaohongshu');

const PROVIDERS = [douyin, xiaohongshu];

function getProvider(id) {
  return PROVIDERS.find(p => p.id === id) || null;
}

function describeProviders() {
  return PROVIDERS.map(p => ({
    id: p.id,
    platform: p.platform,
    name: p.name,
    implemented: p.implemented,
    needsToken: p.needsToken || null,
    actions: Object.keys(p.actions || {}).map(k => ({
      key: k, label: p.actions[k].label, desc: p.actions[k].desc, fields: p.actions[k].fields
    }))
  }));
}

module.exports = { PROVIDERS, getProvider, describeProviders };
