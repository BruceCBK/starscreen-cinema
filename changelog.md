# Changelog

All notable changes to this project will be documented in this file.

The version format follows `a.b.c`.

## 0.0.1 - 2026-03-15

### Added

- 初始化 `StarScreen Cinema` 项目并完成首页、详情页、播放页三页结构
- 支持 CMSV10 / 苹果 CMS 风格数据源接入
- 支持页面内添加、切换、测试多个片源
- 支持搜索、分类、分页、详情解析与多线路播放
- 支持 m3u8 播放与本地 `hls.js` 播放内核
- 新增本地跨域代理，支持 JSON、m3u8 与 ts 分片代理
- 新增首页轮播 Banner、热门榜单、继续观看、精选推荐与分类片单分区
- 新增站点图标、统一卡片尺寸与大屏自适应布局
- 新增本地演示数据源与演示海报资源
- 新增片源验证脚本与已验证片源文档

### Changed

- 优化首页文案，改成更适合普通用户的表达方式
- 优化超宽屏和 4K 屏幕下的布局展示，避免卡片无限放大
- 优化播放链路，修复部分资源站在清单请求时的兼容问题

### Docs

- 新增详细 `readme.md`，帮助小白通过 vibe coding 自己搭建项目
