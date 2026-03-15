const STORAGE_KEYS = {
  sources: "tv-browser.sources",
  activeSourceId: "tv-browser.active-source-id",
  presetVersion: "tv-browser.preset-version",
  watchHistory: "tv-browser.watch-history",
};

const PRESET_VERSION = "2026-03-15-v2";

const detailMemoryCache = new Map();

function readJsonStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function getDetailCacheKey(sourceId, vodId) {
  return `tv-browser.detail.${sourceId}.${vodId}`;
}

function readSessionDetail(key) {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function writeSessionDetail(key, value) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    return;
  }
}

export function createPresetSources() {
  const origin = window.location.origin;
  return [
    {
      id: "demo-local",
      name: "演示数据源",
      apiBase: `${origin}/mock-cms/`,
      description: "打开页面就能直接体验完整流程。",
    },
    {
      id: "lziapi",
      name: "量子资源",
      apiBase: "https://cj.lziapi.com/api.php/provide/vod/",
      description: "更新快，适合日常看剧和找新片。",
    },
    {
      id: "apibdzy",
      name: "百度资源",
      apiBase: "https://api.apibdzy.com/api.php/provide/vod/",
      description: "内容比较全，适合作为备用片源。",
    },
    {
      id: "wujinapi",
      name: "无尽资源",
      apiBase: "https://api.wujinapi.me/api.php/provide/vod/",
      description: "动漫和剧集比较多，更新也比较勤。",
    },
    {
      id: "moduapi",
      name: "魔都资源",
      apiBase: "https://caiji.moduapi.cc/api.php/provide/vod/",
      description: "片单丰富，适合当常用备用片源。",
    },
    {
      id: "360zy",
      name: "360资源",
      apiBase: "https://360zy.com/api.php/provide/vod/",
      description: "电影内容比较全，适合找新片。",
    },
    {
      id: "ffzy",
      name: "非凡资源",
      apiBase: "https://cj.ffzyapi.com/api.php/provide/vod/",
      description: "整体比较稳，适合长时间使用。",
    },
    {
      id: "suoni",
      name: "索尼资源",
      apiBase: "https://suoniapi.com/api.php/provide/vod/",
      description: "综艺和剧集更新较快，追更体验不错。",
    },
    {
      id: "dyttzy",
      name: "电影天堂资源",
      apiBase: "http://caiji.dyttzyapi.com/api.php/provide/vod/from/dyttm3u8/at/m3u8/",
      description: "适合补充一些热门电影和剧集。",
    },
  ];
}

function repairLocalDemoSource(sources) {
  const expectedBase = `${window.location.origin}/mock-cms/`;
  return sources.map((source) => {
    if (source.id !== "demo-local") {
      return source;
    }
    return {
      ...source,
      apiBase: expectedBase,
    };
  });
}

function upgradePresetSourcesIfNeeded(storedSources) {
  const repairedSources = repairLocalDemoSource(storedSources);
  const currentVersion = window.localStorage.getItem(STORAGE_KEYS.presetVersion);
  if (currentVersion === PRESET_VERSION) {
    return repairedSources;
  }

  const presetMap = new Map(createPresetSources().map((source) => [source.id, source]));
  const merged = repairedSources.map((source) => {
    if (!presetMap.has(source.id)) {
      return source;
    }
    return {
      ...source,
      ...presetMap.get(source.id),
    };
  });

  presetMap.forEach((presetSource, presetId) => {
    if (!merged.some((source) => source.id === presetId)) {
      merged.push(presetSource);
    }
  });

  window.localStorage.setItem(STORAGE_KEYS.presetVersion, PRESET_VERSION);
  writeJsonStorage(STORAGE_KEYS.sources, merged);
  return merged;
}

export function getSources() {
  const stored = readJsonStorage(STORAGE_KEYS.sources, []);
  if (!stored.length) {
    const presets = createPresetSources();
    writeJsonStorage(STORAGE_KEYS.sources, presets);
    window.localStorage.setItem(STORAGE_KEYS.presetVersion, PRESET_VERSION);
    return presets;
  }

  return upgradePresetSourcesIfNeeded(stored);
}

export function ensureSources() {
  return getSources();
}

export function saveSources(sources) {
  writeJsonStorage(STORAGE_KEYS.sources, sources);
  return sources;
}

export function getWatchHistory(limit = 8) {
  const items = readJsonStorage(STORAGE_KEYS.watchHistory, []);
  return items
    .filter((item) => item && item.sourceId && item.vodId)
    .sort((left, right) => Number(right.updatedAt || 0) - Number(left.updatedAt || 0))
    .slice(0, limit);
}

export function upsertWatchHistory(entry) {
  const items = readJsonStorage(STORAGE_KEYS.watchHistory, []);
  const normalized = {
    ...entry,
    updatedAt: Date.now(),
  };

  const filtered = items.filter((item) => !(String(item.sourceId) === String(entry.sourceId) && String(item.vodId) === String(entry.vodId)));
  const nextItems = [normalized, ...filtered].slice(0, 24);
  writeJsonStorage(STORAGE_KEYS.watchHistory, nextItems);
  return normalized;
}

export function getSourceById(id) {
  return getSources().find((source) => source.id === id) || null;
}

export function getActiveSourceId() {
  const sources = getSources();
  const saved = window.localStorage.getItem(STORAGE_KEYS.activeSourceId);
  if (saved && sources.some((source) => source.id === saved)) {
    return saved;
  }
  const fallback = sources[0]?.id || "";
  if (fallback) {
    window.localStorage.setItem(STORAGE_KEYS.activeSourceId, fallback);
  }
  return fallback;
}

export function setActiveSourceId(id) {
  if (id) {
    window.localStorage.setItem(STORAGE_KEYS.activeSourceId, id);
  }
}

export function getActiveSource() {
  return getSourceById(getActiveSourceId()) || getSources()[0] || null;
}

export function resolveSource(sourceId) {
  const source = (sourceId && getSourceById(sourceId)) || getActiveSource() || getSources()[0] || null;
  if (source) {
    setActiveSourceId(source.id);
  }
  return source;
}

export function createSourceId() {
  return `source-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeApiBase(rawValue) {
  let value = `${rawValue || ""}`.trim();
  if (!value) {
    throw new Error("请输入 CMS 接口地址");
  }

  if (!/^(https?:)?\/\//i.test(value) && !value.startsWith("/")) {
    value = `https://${value}`;
  }

  let url;
  try {
    url = new URL(value, window.location.origin);
  } catch (error) {
    throw new Error("接口地址格式不正确，请检查后重试");
  }

  url.hash = "";
  url.search = "";

  if (!url.pathname.endsWith("/")) {
    url.pathname = `${url.pathname}/`;
  }

  return url.toString();
}

export function upsertSource(sourceInput) {
  const normalized = {
    id: sourceInput.id || createSourceId(),
    name: `${sourceInput.name || ""}`.trim() || "未命名数据源",
    apiBase: normalizeApiBase(sourceInput.apiBase),
    description: `${sourceInput.description || ""}`.trim(),
  };

  const sources = getSources();
  const index = sources.findIndex((item) => item.id === normalized.id);

  if (index >= 0) {
    sources[index] = normalized;
  } else {
    sources.unshift(normalized);
  }

  saveSources(sources);
  setActiveSourceId(normalized.id);
  return normalized;
}

export function removeSource(sourceId) {
  const sources = getSources().filter((source) => source.id !== sourceId);
  saveSources(sources);

  if (getActiveSourceId() === sourceId) {
    const fallback = sources[0]?.id || "";
    if (fallback) {
      setActiveSourceId(fallback);
    }
  }

  return sources;
}

export function escapeHtml(value) {
  return `${value || ""}`
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function stripHtml(value) {
  return `${value || ""}`.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

export function truncateText(value, maxLength = 110) {
  const content = stripHtml(value);
  if (content.length <= maxLength) {
    return content || "暂无简介";
  }
  return `${content.slice(0, maxLength).trim()}...`;
}

export function formatDateLabel(value) {
  if (!value) {
    return "未知时间";
  }
  return `${value}`.slice(0, 10).replace(/-/g, ".");
}

export function formatCount(value) {
  const number = Number(value || 0);
  if (number >= 100000000) {
    return `${(number / 100000000).toFixed(1)} 亿`;
  }
  if (number >= 10000) {
    return `${(number / 10000).toFixed(1)} 万`;
  }
  return `${number || 0}`;
}

export function buildPageLink(pageName, params = {}) {
  const url = new URL(pageName, window.location.href);
  url.search = "";

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, value);
    }
  });

  return `${url.pathname}${url.search}`;
}

export function replaceQuery(params = {}) {
  const url = new URL(window.location.href);
  url.search = "";

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, value);
    }
  });

  window.history.replaceState({}, "", `${url.pathname}${url.search}`);
}

export function buildCmsUrl(source, params = {}) {
  const baseUrl = typeof source === "string" ? source : source.apiBase;
  const url = new URL(baseUrl, window.location.origin);
  url.search = "";

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, value);
    }
  });

  return url.toString();
}

export function buildProxyUrl(targetUrl) {
  return `/proxy?url=${encodeURIComponent(targetUrl)}`;
}

export function absolutizeUrl(value, baseUrl) {
  const raw = `${value || ""}`.trim();
  if (!raw) {
    return "";
  }

  if (raw.startsWith("data:") || raw.startsWith("blob:")) {
    return raw;
  }

  if (raw.startsWith("//")) {
    return `${window.location.protocol}${raw}`;
  }

  try {
    return new URL(raw, baseUrl || window.location.origin).toString();
  } catch (error) {
    return raw;
  }
}

function isCrossOrigin(url) {
  try {
    return new URL(url, window.location.origin).origin !== window.location.origin;
  } catch (error) {
    return false;
  }
}

export function buildImageUrl(value, baseUrl) {
  const absolute = absolutizeUrl(value, baseUrl);
  if (!absolute) {
    return "";
  }
  return isCrossOrigin(absolute) ? buildProxyUrl(absolute) : absolute;
}

export function buildPlayableUrl(value, baseUrl) {
  const absolute = absolutizeUrl(value, baseUrl);
  if (!absolute) {
    return "";
  }
  return isCrossOrigin(absolute) ? buildProxyUrl(absolute) : absolute;
}

export function isM3u8Url(value) {
  return /\.m3u8($|\?)/i.test(`${value || ""}`);
}

export function isLikelyPlayableUrl(value) {
  return /\.(m3u8|mp4|webm|mov|m4v)($|\?)/i.test(`${value || ""}`);
}

async function parseJsonResponse(response) {
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(text ? `接口未返回 JSON：${text.slice(0, 80)}` : "接口返回为空");
  }

  if (!response.ok) {
    throw new Error(data?.msg || `请求失败：${response.status}`);
  }

  return data;
}

export async function requestJson(targetUrl) {
  const response = await window.fetch(buildProxyUrl(targetUrl), {
    cache: "no-store",
    headers: {
      Accept: "application/json, text/plain, */*",
    },
  });

  return parseJsonResponse(response);
}

export async function fetchList(source, { page = 1, typeId = "", keyword = "" } = {}) {
  return requestJson(buildCmsUrl(source, {
    ac: "list",
    pg: page,
    t: typeId,
    wd: keyword,
  }));
}

export async function fetchDetail(source, vodId, { force = false } = {}) {
  const cacheKey = getDetailCacheKey(source.id, vodId);
  if (!force) {
    if (detailMemoryCache.has(cacheKey)) {
      return detailMemoryCache.get(cacheKey);
    }

    const sessionCache = readSessionDetail(cacheKey);
    if (sessionCache) {
      detailMemoryCache.set(cacheKey, sessionCache);
      return sessionCache;
    }
  }

  const data = await requestJson(buildCmsUrl(source, {
    ac: "detail",
    ids: vodId,
  }));

  const detail = Array.isArray(data.list) ? data.list[0] : null;
  if (!detail) {
    throw new Error("没有读取到影片详情");
  }

  detailMemoryCache.set(cacheKey, detail);
  writeSessionDetail(cacheKey, detail);
  return detail;
}

export async function probeSource(source) {
  const data = await fetchList(source, { page: 1 });
  return {
    classes: Array.isArray(data.class) ? data.class.length : 0,
    total: Number(data.total || 0),
    pageCount: Number(data.pagecount || 0),
  };
}

export function parseEpisodes(rawValue) {
  return `${rawValue || ""}`
    .split("#")
    .map((entry, index) => {
      const content = entry.trim();
      if (!content) {
        return null;
      }

      const parts = content.split("$");
      const url = parts.pop()?.trim();
      const name = parts.join("$").trim() || `第${index + 1}集`;

      if (!url) {
        return null;
      }

      return {
        name,
        url,
        isM3u8: isM3u8Url(url),
        isDirect: isLikelyPlayableUrl(url),
      };
    })
    .filter(Boolean);
}

export function parsePlayLines(detail) {
  const names = `${detail?.vod_play_from || ""}`.split("$$$");
  const groups = `${detail?.vod_play_url || ""}`.split("$$$");
  const length = Math.max(names.length, groups.length);

  const parsedLines = Array.from({ length }, (_, index) => {
    const episodes = parseEpisodes(groups[index] || "");
    return {
      index,
      name: names[index]?.trim() || `线路${index + 1}`,
      episodes,
      hasM3u8: episodes.some((episode) => episode.isM3u8),
      hasDirectMedia: episodes.some((episode) => episode.isDirect),
    };
  }).filter((line) => line.episodes.length > 0);

  const filtered = parsedLines.filter((line) => line.hasDirectMedia);
  return filtered.length ? filtered : parsedLines;
}

export function pickLineIndex(lines, requestedIndex) {
  const numericIndex = Number(requestedIndex);
  if (Number.isInteger(numericIndex) && lines[numericIndex]) {
    return numericIndex;
  }

  const m3u8LineIndex = lines.findIndex((line) => line.hasM3u8);
  if (m3u8LineIndex >= 0) {
    return m3u8LineIndex;
  }
  return lines[0] ? 0 : -1;
}

export function clampEpisodeIndex(line, requestedIndex) {
  if (!line) {
    return -1;
  }

  const numericIndex = Number(requestedIndex);
  if (Number.isInteger(numericIndex) && line.episodes[numericIndex]) {
    return numericIndex;
  }
  return 0;
}

export function createPaginationRange(currentPage, totalPages) {
  const current = Number(currentPage || 1);
  const total = Number(totalPages || 1);

  if (total <= 1) {
    return [1];
  }

  const pages = new Set([1, total, current, current - 1, current + 1, current - 2, current + 2]);
  const sorted = [...pages].filter((page) => page >= 1 && page <= total).sort((left, right) => left - right);
  const result = [];

  sorted.forEach((page, index) => {
    const previous = sorted[index - 1];
    if (typeof previous === "number" && page - previous > 1) {
      result.push("...");
    }
    result.push(page);
  });

  return result;
}

export function createEmptyState({ title, description, actionLabel = "返回首页", actionHref = "./index.html" }) {
  const wrapper = document.createElement("div");
  wrapper.className = "empty-state";
  wrapper.innerHTML = `
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(description)}</p>
    <a class="primary-btn" href="${escapeHtml(actionHref)}">${escapeHtml(actionLabel)}</a>
  `;
  return wrapper;
}

export function renderCardSkeletons(container, count = 8) {
  container.innerHTML = "";
  Array.from({ length: count }, () => {
    const skeleton = document.createElement("div");
    skeleton.className = "card-skeleton";
    container.append(skeleton);
  });
}

export function createMediaCard(item, sourceId) {
  const card = document.createElement("article");
  card.className = "media-card";
  card.dataset.vodId = item.vod_id;

  const title = item.vod_name || "未命名影片";
  const description = item.vod_remarks ? `当前状态：${item.vod_remarks}` : "正在补充海报与剧情简介...";
  const detailHref = buildPageLink("detail.html", {
    source: sourceId,
    id: item.vod_id,
  });

  card.innerHTML = `
    <a class="card-link" href="${escapeHtml(detailHref)}">
      <div class="poster-box">
        <img class="poster-image" alt="${escapeHtml(title)}" hidden>
        <div class="poster-fallback">${escapeHtml(title)}</div>
        <span class="poster-badge">${escapeHtml(item.vod_remarks || item.type_name || "刚刚更新")}</span>
      </div>
      <div class="card-body">
        <div class="card-chip-row">
          <span class="mini-chip">${escapeHtml(item.type_name || "未分类")}</span>
          <span class="mini-chip">${escapeHtml(formatDateLabel(item.vod_time))}</span>
        </div>
        <h3 class="card-title">${escapeHtml(title)}</h3>
        <p class="card-meta">线路：${escapeHtml(item.vod_play_from || "等待详情补全")}</p>
        <p class="card-description">${escapeHtml(description)}</p>
      </div>
    </a>
  `;

  return card;
}

export function hydrateMediaCard(card, detail, source) {
  if (!card || !detail) {
    return;
  }

  const poster = card.querySelector(".poster-image");
  const fallback = card.querySelector(".poster-fallback");
  const description = card.querySelector(".card-description");
  const meta = card.querySelector(".card-meta");
  const badge = card.querySelector(".poster-badge");

  if (poster && detail.vod_pic) {
    poster.src = buildImageUrl(detail.vod_pic, source.apiBase);
    poster.hidden = false;
    poster.addEventListener("error", () => {
      poster.hidden = true;
      if (fallback) {
        fallback.hidden = false;
      }
    }, { once: true });
    if (fallback) {
      fallback.hidden = true;
    }
  }

  if (description) {
    description.textContent = truncateText(detail.vod_content || detail.vod_remarks || "暂无剧情简介", 90);
  }

  if (meta) {
    meta.textContent = `主演：${truncateText(detail.vod_actor || "暂无演员信息", 26)}`;
  }

  if (badge) {
    badge.textContent = detail.vod_remarks || detail.type_name || "详情已加载";
  }
}
