import {
  buildImageUrl,
  buildPageLink,
  clampEpisodeIndex,
  createEmptyState,
  createMediaCard,
  createPaginationRange,
  escapeHtml,
  fetchDetail,
  fetchList,
  formatCount,
  formatDateLabel,
  getWatchHistory,
  getSources,
  hydrateMediaCard,
  parsePlayLines,
  pickLineIndex,
  renderCardSkeletons,
  replaceQuery,
  resolveSource,
  setActiveSourceId,
  truncateText,
} from "./core.js";
import { initShell, showToast } from "./shell.js";

const state = {
  source: null,
  page: 1,
  typeId: "",
  keyword: "",
  requestToken: 0,
  bannerIndex: 0,
  bannerTimer: 0,
};

const FEATURED_LIMIT = 5;
const SHELF_LIMIT = 5;
const SHELF_CONFIGS = [
  {
    key: "movie",
    title: "电影热映",
    subtitle: "适合今晚直接点开的电影内容。",
    patterns: [/电影|剧情片|动作片|喜剧片|爱情片|科幻片|恐怖片|悬疑片|犯罪片|奇幻片|战争片|动画片|纪录片/i],
  },
  {
    key: "drama",
    title: "剧集精选",
    subtitle: "追更和补剧都更顺手。",
    patterns: [/剧|短剧|大陆剧|国产剧|欧美剧|韩剧|日剧|港剧|台剧|海外剧|泰剧/i],
  },
  {
    key: "anime",
    title: "动漫热播",
    subtitle: "动画、番剧和长线更新都在这里。",
    patterns: [/动漫|动画|番剧|少儿/i],
  },
  {
    key: "show",
    title: "综艺上新",
    subtitle: "适合轻松看看、边吃边追。",
    patterns: [/综艺|真人秀|脱口秀|晚会|音乐/i],
  },
];

const featuredStage = document.getElementById("featuredStage");
const heroStats = document.getElementById("heroStats");
const rankingTitle = document.getElementById("rankingTitle");
const rankingMeta = document.getElementById("rankingMeta");
const rankingList = document.getElementById("rankingList");
const continueSection = document.getElementById("continueSection");
const continueMeta = document.getElementById("continueMeta");
const continueGrid = document.getElementById("continueGrid");
const spotlightSection = document.getElementById("spotlightSection");
const spotlightTitle = document.getElementById("spotlightTitle");
const spotlightMeta = document.getElementById("spotlightMeta");
const spotlightGrid = document.getElementById("spotlightGrid");
const categoryShelves = document.getElementById("categoryShelves");
const resultsTitle = document.getElementById("resultsTitle");
const resultsMeta = document.getElementById("resultsMeta");
const categoryTabs = document.getElementById("categoryTabs");
const resultsGrid = document.getElementById("resultsGrid");
const pagination = document.getElementById("pagination");
const searchForm = document.getElementById("searchForm");
const searchInput = document.getElementById("searchInput");
const clearSearchBtn = document.getElementById("clearSearchBtn");

function readQueryState() {
  const params = new URLSearchParams(window.location.search);
  state.page = Math.max(1, Number(params.get("pg") || 1));
  state.typeId = params.get("t") || "";
  state.keyword = params.get("wd") || "";
  state.source = resolveSource(params.get("source"));
  setActiveSourceId(state.source.id);
}

function syncQuery() {
  replaceQuery({
    source: state.source?.id,
    pg: state.page > 1 ? state.page : "",
    t: state.typeId,
    wd: state.keyword,
  });
}

function isDefaultHomeView() {
  return !state.keyword && !state.typeId;
}

function clearBannerRotation() {
  if (state.bannerTimer) {
    window.clearInterval(state.bannerTimer);
    state.bannerTimer = 0;
  }
}

function setActiveBanner(index) {
  const slides = [...featuredStage.querySelectorAll(".feature-slide")];
  const dots = [...featuredStage.querySelectorAll(".feature-dot")];
  if (!slides.length) {
    return;
  }

  state.bannerIndex = (index + slides.length) % slides.length;
  slides.forEach((slide, slideIndex) => {
    slide.classList.toggle("is-active", slideIndex === state.bannerIndex);
  });
  dots.forEach((dot, dotIndex) => {
    dot.classList.toggle("is-active", dotIndex === state.bannerIndex);
  });
}

function startBannerRotation(total) {
  clearBannerRotation();
  if (total <= 1 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }

  state.bannerTimer = window.setInterval(() => {
    setActiveBanner(state.bannerIndex + 1);
  }, 6500);
}

function buildPlayLinkFromDetail(detail) {
  const lines = parsePlayLines(detail);
  const lineIndex = Math.max(0, pickLineIndex(lines, 0));
  const episodeIndex = Math.max(0, clampEpisodeIndex(lines[lineIndex], 0));
  return buildPageLink("play.html", {
    source: state.source.id,
    id: detail.vod_id,
    line: lineIndex,
    ep: episodeIndex,
  });
}

function renderHeroStats(data) {
  const stats = [
    { label: "当前片源", value: state.source.name },
    { label: "分类数量", value: `${Array.isArray(data.class) ? data.class.length : 0} 个` },
    { label: "影片总数", value: formatCount(data.total) },
    { label: "当前页码", value: `第 ${data.page || 1} / ${data.pagecount || 1} 页` },
  ];

  heroStats.innerHTML = stats
    .map((item) => `
      <div class="stat-card">
        <span>${escapeHtml(item.label)}</span>
        <strong>${escapeHtml(item.value)}</strong>
      </div>
    `)
    .join("");
}

function renderFeatured(details) {
  clearBannerRotation();

  if (!details.length) {
    featuredStage.innerHTML = `
      <div class="feature-empty">
        <p class="eyebrow">今日主推</p>
        <h1>正在为你整理片单</h1>
        <p class="hero-copy">稍等片刻，推荐内容马上出现。</p>
      </div>
    `;
    return;
  }

  featuredStage.innerHTML = `
    <div class="feature-carousel">
      ${details.map((detail, index) => {
        const detailHref = buildPageLink("detail.html", {
          source: state.source.id,
          id: detail.vod_id,
        });
        const playHref = buildPlayLinkFromDetail(detail);
        const posterUrl = buildImageUrl(detail.vod_pic, state.source.apiBase);
        const description = truncateText(detail.vod_content || detail.vod_remarks || "暂无剧情简介", 138);
        return `
          <article class="feature-slide ${index === 0 ? "is-active" : ""}" data-feature-index="${index}">
            <div class="feature-backdrop" ${posterUrl ? `style="background-image:url('${escapeHtml(posterUrl)}')"` : ""}></div>
            <div class="feature-wash"></div>
            <div class="feature-grid">
              <div class="feature-copy-wrap">
                <p class="eyebrow">主推片单</p>
                <h1>${escapeHtml(detail.vod_name || "未命名影片")}</h1>
                <p class="hero-copy">${escapeHtml(description)}</p>
                <div class="card-chip-row feature-chip-row">
                  <span class="source-chip">${escapeHtml(detail.type_name || "精选推荐")}</span>
                  <span class="mini-chip">${escapeHtml(detail.vod_remarks || "正在热播")}</span>
                  <span class="mini-chip">${escapeHtml(formatDateLabel(detail.vod_time))}</span>
                </div>
                <div class="feature-actions">
                  <a class="primary-btn" href="${escapeHtml(playHref)}">立即播放</a>
                  <a class="ghost-btn" href="${escapeHtml(detailHref)}">查看详情</a>
                </div>
              </div>
              <a class="feature-poster-link" href="${escapeHtml(detailHref)}">
                <div class="feature-poster-shell">
                  ${posterUrl ? `<img class="poster-image" src="${escapeHtml(posterUrl)}" alt="${escapeHtml(detail.vod_name || "影片海报")}">` : `<div class="poster-fallback large">${escapeHtml(detail.vod_name || "影片海报")}</div>`}
                </div>
              </a>
            </div>
          </article>
        `;
      }).join("")}

      <div class="feature-nav ${details.length <= 1 ? "is-hidden" : ""}">
        <button type="button" class="feature-arrow" data-feature-action="prev">‹</button>
        <button type="button" class="feature-arrow" data-feature-action="next">›</button>
      </div>

      <div class="feature-dots ${details.length <= 1 ? "is-hidden" : ""}">
        ${details.map((_, index) => `
          <button type="button" class="feature-dot ${index === 0 ? "is-active" : ""}" data-feature-dot="${index}" aria-label="切换到第 ${index + 1} 张推荐"></button>
        `).join("")}
      </div>
    </div>
  `;

  state.bannerIndex = 0;
  startBannerRotation(details.length);
}

function renderRanking(list) {
  rankingTitle.textContent = isDefaultHomeView() ? "今日人气" : "当前榜单";
  rankingMeta.textContent = isDefaultHomeView()
    ? "按当前片源整理，热度高的内容先放在前面。"
    : "根据当前筛选结果，帮你快速锁定值得先看的内容。";

  rankingList.innerHTML = list
    .slice(0, 10)
    .map((item, index) => {
      const detailHref = buildPageLink("detail.html", {
        source: state.source.id,
        id: item.vod_id,
      });
      return `
        <a class="rank-item" href="${escapeHtml(detailHref)}">
          <span class="rank-no ${index < 3 ? "is-hot" : ""}">${index + 1}</span>
          <span class="rank-copy">
            <strong>${escapeHtml(item.vod_name || "未命名影片")}</strong>
            <span>${escapeHtml(item.vod_remarks || item.type_name || "值得一看")}</span>
          </span>
        </a>
      `;
    })
    .join("");
}

function createContinueCard(entry) {
  const article = document.createElement("article");
  article.className = "continue-card";

  const posterUrl = buildImageUrl(entry.poster || "", entry.apiBase || state.source.apiBase);
  const targetHref = entry.playHref || buildPageLink("detail.html", {
    source: entry.sourceId,
    id: entry.vodId,
  });

  article.innerHTML = `
    <a class="continue-link" href="${escapeHtml(targetHref)}">
      <div class="continue-poster">
        ${posterUrl ? `<img class="poster-image" src="${escapeHtml(posterUrl)}" alt="${escapeHtml(entry.title || "继续观看")}">` : `<div class="poster-fallback">${escapeHtml(entry.title || "继续观看")}</div>`}
      </div>
      <div class="continue-body">
        <span class="source-chip">继续观看</span>
        <h3>${escapeHtml(entry.title || "未命名影片")}</h3>
        <p>${escapeHtml(entry.episodeName || entry.remark || "回到上次看到的位置")}</p>
        <span class="continue-action">继续播放</span>
      </div>
    </a>
  `;
  return article;
}

function renderContinueWatching() {
  const historyItems = getWatchHistory(4);
  continueGrid.innerHTML = "";

  if (!historyItems.length) {
    continueSection.hidden = false;
    continueMeta.textContent = "你开始播放过的影片会出现在这里，方便下次直接接着看。";
    continueGrid.append(
      createEmptyState({
        title: "还没有继续观看记录",
        description: "先挑一部影片开始播放，回来这里就能直接续看了。",
        actionLabel: "去首页看看",
        actionHref: buildPageLink("index.html", { source: state.source?.id || "" }),
      }),
    );
    return;
  }

  continueSection.hidden = false;
  continueMeta.textContent = `最近为你保留了 ${historyItems.length} 条观看记录。`;
  historyItems.forEach((entry) => {
    continueGrid.append(createContinueCard(entry));
  });
}

async function renderSpotlight(items, requestToken) {
  spotlightGrid.innerHTML = "";
  if (!items.length) {
    spotlightSection.hidden = true;
    return;
  }

  spotlightSection.hidden = false;
  spotlightTitle.textContent = isDefaultHomeView() ? "今晚值得点开的内容" : "这页内容也值得看看";
  spotlightMeta.textContent = isDefaultHomeView() ? "先看这几部，再往下翻更多内容。" : "根据当前筛选结果整理了几部更值得先点开的影片。";

  items.forEach((item) => {
    spotlightGrid.append(createMediaCard(item, state.source.id));
  });

  await hydrateCards(items, requestToken, spotlightGrid);
}

function pickShelfCategories(classes = []) {
  const availableClasses = classes.filter((item) => item && item.type_id && item.type_name);
  const usedTypeIds = new Set();
  const selected = [];

  SHELF_CONFIGS.forEach((config) => {
    const matched = availableClasses.find((item) => {
      const typeId = String(item.type_id);
      return !usedTypeIds.has(typeId) && config.patterns.some((pattern) => pattern.test(item.type_name || ""));
    });

    if (matched) {
      usedTypeIds.add(String(matched.type_id));
      selected.push({
        ...matched,
        ...config,
      });
    }
  });

  availableClasses.forEach((item, index) => {
    if (selected.length >= 4) {
      return;
    }

    const typeId = String(item.type_id);
    if (usedTypeIds.has(typeId)) {
      return;
    }

    usedTypeIds.add(typeId);
    selected.push({
      ...item,
      key: `fallback-${index}`,
      title: `${item.type_name}推荐`,
      subtitle: "按当前片源为你整理的分类片单。",
    });
  });

  return selected.slice(0, 4);
}

async function renderCategoryShelves(classes, requestToken) {
  categoryShelves.innerHTML = "";
  if (!isDefaultHomeView()) {
    categoryShelves.hidden = true;
    return;
  }

  const shelves = pickShelfCategories(classes);
  if (!shelves.length) {
    categoryShelves.hidden = true;
    return;
  }

  categoryShelves.hidden = false;
  categoryShelves.innerHTML = shelves
    .map((shelf) => `
      <section class="surface-card shelf-panel" data-shelf-key="${escapeHtml(shelf.key)}">
        <div class="section-head compact-head shelf-head">
          <div>
            <p class="section-label">分类片单</p>
            <h2 class="section-title small-title">${escapeHtml(shelf.title)}</h2>
          </div>
          <div class="shelf-meta-block">
            <p class="section-meta shelf-meta">${escapeHtml(shelf.subtitle)}</p>
            <a class="text-link" href="${escapeHtml(buildPageLink("index.html", { source: state.source.id, t: shelf.type_id }))}">查看全部</a>
          </div>
        </div>
        <div class="media-grid home-grid shelf-grid"></div>
      </section>
    `)
    .join("");

  const shelfTasks = shelves.map(async (shelf) => {
    const panel = categoryShelves.querySelector(`[data-shelf-key="${shelf.key}"]`);
    const grid = panel?.querySelector(".shelf-grid");
    const meta = panel?.querySelector(".shelf-meta");
    if (!grid) {
      return;
    }

    renderCardSkeletons(grid, SHELF_LIMIT);

    try {
      const shelfData = await fetchList(state.source, {
        page: 1,
        typeId: shelf.type_id,
      });
      if (requestToken !== state.requestToken) {
        return;
      }

      const shelfList = (shelfData.list || []).slice(0, SHELF_LIMIT);
      grid.innerHTML = "";
      if (!shelfList.length) {
        panel.remove();
        return;
      }

      if (meta) {
        meta.textContent = `当前分类约有 ${formatCount(shelfData.total)} 部内容。`;
      }

      shelfList.forEach((item) => {
        grid.append(createMediaCard(item, state.source.id));
      });
      await hydrateCards(shelfList, requestToken, grid);
    } catch (error) {
      panel.remove();
    }
  });

  await Promise.all(shelfTasks);

  if (!categoryShelves.children.length) {
    categoryShelves.hidden = true;
  }
}

function renderCategories(classes = []) {
  const buttons = [
    { type_id: "", type_name: "全部" },
    ...classes,
  ];

  categoryTabs.innerHTML = buttons
    .map((item) => `
      <button
        type="button"
        class="tag-btn ${String(item.type_id) === String(state.typeId) ? "is-active" : ""}"
        data-type-id="${escapeHtml(item.type_id)}"
      >
        ${escapeHtml(item.type_name)}
      </button>
    `)
    .join("");
}

function renderPagination(currentPage, totalPages) {
  if (Number(totalPages || 0) <= 1) {
    pagination.innerHTML = "";
    return;
  }

  const pages = createPaginationRange(currentPage, totalPages);
  const previousPage = Math.max(1, currentPage - 1);
  const nextPage = Math.min(totalPages, currentPage + 1);

  pagination.innerHTML = `
    <button type="button" class="page-btn ${currentPage <= 1 ? "is-disabled" : ""}" data-page="${previousPage}">上一页</button>
    ${pages
      .map((page) => {
        if (page === "...") {
          return `<span class="page-btn is-disabled">...</span>`;
        }
        return `
          <button type="button" class="page-btn ${Number(page) === Number(currentPage) ? "is-active" : ""}" data-page="${page}">
            ${page}
          </button>
        `;
      })
      .join("")}
    <button type="button" class="page-btn ${currentPage >= totalPages ? "is-disabled" : ""}" data-page="${nextPage}">下一页</button>
  `;
}

function renderResults(list, data) {
  const displayList = isDefaultHomeView() && list.length > FEATURED_LIMIT ? list.slice(FEATURED_LIMIT) : list;

  resultsTitle.textContent = state.keyword
    ? `“${state.keyword}” 的搜索结果`
    : state.typeId
      ? `当前分类共找到 ${list.length} 部影片`
      : displayList.length ? "更多精彩内容" : "最新片单";
  resultsMeta.textContent = isDefaultHomeView() && list.length > 5
    ? `当前页共整理出 ${list.length} 部影片，前 ${FEATURED_LIMIT} 部已放到上方轮播推荐区，下面继续看更多内容。`
    : `共 ${formatCount(data.total)} 条数据，当前显示第 ${data.page || 1} 页，支持翻页切换。`;

  resultsGrid.innerHTML = "";
  if (!displayList.length) {
    resultsGrid.append(
      createEmptyState({
        title: "当前筛选没有匹配结果",
        description: "你可以切换分类、清空关键词，或者打开右上角的片源管理，换一个片源再试试看。",
      }),
    );
    pagination.innerHTML = "";
    return;
  }

  displayList.forEach((item) => {
    resultsGrid.append(createMediaCard(item, state.source.id));
  });

  renderPagination(Number(data.page || 1), Number(data.pagecount || 1));
}

async function hydrateCards(list, requestToken, container = resultsGrid) {
  const queue = [...list];
  const workerCount = Math.min(4, queue.length);

  async function worker() {
    while (queue.length) {
      const item = queue.shift();
      if (!item) {
        return;
      }

      try {
        const detail = await fetchDetail(state.source, item.vod_id);
        if (requestToken !== state.requestToken) {
          return;
        }
        const card = container.querySelector(`[data-vod-id="${item.vod_id}"]`);
        if (card) {
          hydrateMediaCard(card, detail, state.source);
        }
      } catch (error) {
        continue;
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, worker));
}

async function loadHomeData() {
  if (!state.source) {
    return;
  }

  const requestToken = Date.now();
  state.requestToken = requestToken;
  syncQuery();

  renderCardSkeletons(resultsGrid, 8);
  resultsTitle.textContent = "正在载入片单...";
  resultsMeta.textContent = "影片信息和封面会陆续补全。";
  renderContinueWatching();

  try {
    const data = await fetchList(state.source, {
      page: state.page,
      typeId: state.typeId,
      keyword: state.keyword,
    });

    if (requestToken !== state.requestToken) {
      return;
    }

    const list = Array.isArray(data.list) ? data.list : [];

    renderHeroStats(data);
    renderCategories(Array.isArray(data.class) ? data.class : []);
    renderRanking(list);

    const featuredItems = list.slice(0, FEATURED_LIMIT);
    if (featuredItems.length) {
      const featuredDetails = (await Promise.all(
        featuredItems.map(async (item) => {
          try {
            return await fetchDetail(state.source, item.vod_id);
          } catch (error) {
            return null;
          }
        }),
      )).filter(Boolean);

      if (requestToken !== state.requestToken) {
        return;
      }
      renderFeatured(featuredDetails);
    } else {
      renderFeatured([]);
    }

    renderResults(list, data);
    renderSpotlight(list.slice(FEATURED_LIMIT, FEATURED_LIMIT + 4), requestToken);
    renderCategoryShelves(Array.isArray(data.class) ? data.class : [], requestToken);
    hydrateCards(list, requestToken);
  } catch (error) {
    resultsGrid.innerHTML = "";
    resultsGrid.append(
      createEmptyState({
        title: "首页数据读取失败",
        description: error.message || "请检查片源地址是否可用，或者在片源管理里重新测试一下。",
      }),
    );
    resultsTitle.textContent = "加载失败";
    resultsMeta.textContent = state.source ? `当前片源：${state.source.name}` : "还没有选中片源";
    categoryTabs.innerHTML = "";
    pagination.innerHTML = "";
    featuredStage.innerHTML = "";
    rankingList.innerHTML = "";
    spotlightSection.hidden = true;
    categoryShelves.hidden = true;
    clearBannerRotation();
    showToast(error.message || "读取首页失败", "error");
  }
}

function bindEvents() {
  searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    state.keyword = searchInput.value.trim();
    state.page = 1;
    loadHomeData();
  });

  clearSearchBtn.addEventListener("click", () => {
    searchInput.value = "";
    state.keyword = "";
    state.typeId = "";
    state.page = 1;
    loadHomeData();
  });

  categoryTabs.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-type-id]");
    if (!button) {
      return;
    }
    state.typeId = button.dataset.typeId || "";
    state.page = 1;
    loadHomeData();
  });

  pagination.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-page]");
    if (!button || button.classList.contains("is-disabled")) {
      return;
    }
    state.page = Math.max(1, Number(button.dataset.page || 1));
    loadHomeData();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  featuredStage.addEventListener("click", (event) => {
    const actionButton = event.target.closest("button[data-feature-action]");
    if (actionButton) {
      const action = actionButton.dataset.featureAction;
      setActiveBanner(action === "prev" ? state.bannerIndex - 1 : state.bannerIndex + 1);
      startBannerRotation(featuredStage.querySelectorAll(".feature-slide").length);
      return;
    }

    const dotButton = event.target.closest("button[data-feature-dot]");
    if (dotButton) {
      setActiveBanner(Number(dotButton.dataset.featureDot || 0));
      startBannerRotation(featuredStage.querySelectorAll(".feature-slide").length);
    }
  });
}

readQueryState();
searchInput.value = state.keyword;

initShell({
  currentPage: "home",
  pageSourceId: state.source?.id,
  onSourceChange: async (source) => {
    state.source = source;
    state.page = 1;
    state.typeId = "";
    state.keyword = "";
    searchInput.value = "";
    await loadHomeData();
  },
});

bindEvents();
getSources();
loadHomeData();
window.addEventListener("beforeunload", clearBannerRotation);
