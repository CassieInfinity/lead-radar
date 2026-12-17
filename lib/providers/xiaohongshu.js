'use strict';
/**
 * 小红书 provider —— 接口位预留，尚未接入。
 *
 * 如实说明：当前版本不能抓取小红书数据。本文件只定义将来接入时需要实现的
 * provider 接口形状（id / platform / implemented / actions / probe），
 * 方便贡献者按同一契约接入新的数据源。接入完成前，界面会明确标注「待接入」，
 * 所有抓取动作都会给出友好提示而不是假装执行。
 */
module.exports = {
  id: 'xiaohongshu',
  platform: '小红书',
  name: '小红书（接口位已预留 · 待接入）',
  implemented: false,
  needsToken: null,
  actions: {},
  async probe() {
    return { ok: false, message: '小红书数据源尚未接入，当前版本只能使用抖音（Guaikei）' };
  }
};
