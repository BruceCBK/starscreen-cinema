import {
  buildImageUrl,
  buildPageLink,
  clampEpisodeIndex,
  createEmptyState,
  createMediaCard,
  escapeHtml,
  fetchDetail,
  fetchList,
  formatDateLabel,
  hydrateMediaCard,
  parsePlayLines,
  pickLineIndex,
  resolveSource,
  setActiveSourceId,
  stripHtml,
  truncateText,
} from "./core.js";
import { initShell, showToast } from "./shell.js";

const state = {
  source: null,
  vodId: "",
  detail: null,
  lines: [],
  lineIndex: 0,
};

const detailPoster = document.getElementById("detailPoster");
const detailPosterFallback = document.getElementById("detailPosterFallback");
const detailRemark = document.getElementById("detailRemark");
const detailTitle = document.getElementById("detailTitle");
const detailMeta = document.getElementById("detailMeta");
const detailFacts = document.getElementById("detailFacts");
const detailDescription = document.getElementById("detailDescription");
const lineTabs = document.getElementById("lineTabs");
const episodeList = document.getElementById("episodeList");
const playNowBtn = document.getElementById("playNowBtn");
const backHomeBtn = document.getElementById("backHomeBtn");
const relatedTitle = document.getElementById("relatedTitle");
const relatedMeta = document.getElementById("relatedMeta");
const relatedGrid = document.getElementById("relatedGrid");

function getQuery() {
  const params = new URLSearchParams(window.location.search);
  state.vodId = params.get("id") || "";
  state.source = resolveSource(params.get("source"));
  setActiveSourceId(state.source.id);
}

function renderPoster(detail) {
  if (detail.vod_pic) {
    detailPoster.src = buildImageUrl(detail.vod_pic, state.source.apiBase);
    detailPoster.hidden = false;
    detailPosterFallback.hidden = true;
    detailPoster.addEventListener("error", () => {
      detailPoster.hidden = true;
      detailPosterFallback.hidden = false;
    }, { once: true });
  } else {
    detailPoster.hidden = true;
    detailPosterFallback.hidden = false;
  }

  detailPosterFallback.textContent = detail.vod_name || "影片详情";
}

function renderFacts(detail) {
  const facts = [
    { label: "分类", value: detail.type_name || "未分类" },
    { label: "更新时间", value: formatDateLabel(detail.vod_time) },
    { label: "导演", value: detail.vod_director || "暂无信息" },
    { label: "主演", value: truncateText(detail.vod_actor || "暂无信息", 28) },
  ];

  detailFacts.innerHTML = facts
    .map((item) => `
      <div class="fact-card">
        <span class="field-label">${escapeHtml(item.label)}</span>
        <strong>${escapeHtml(item.value)}</strong>
      </div>
    `)
    .join("");
}

function renderEpisodes() {
  const currentLine = state.lines[state.lineIndex];
  if (!currentLine) {
    lineTabs.innerHTML = "";
    episodeList.innerHTML = "";
    return;
  }

  lineTabs.innerHTML = state.lines
    .map((line, index) => `
      <button type="button" class="line-btn ${index === state.lineIndex ? "is-active" : ""}" data-line-index="${index}">
        ${escapeHtml(line.name)}
        ${line.hasM3u8 ? '<span class="source-chip">推荐</span>' : ""}
      </button>
    `)
    .join("");

  episodeList.innerHTML = currentLine.episodes
    .map((episode, index) => {
      const href = buildPageLink("play.html", {
        source: state.source.id,
        id: state.vodId,
        line: state.lineIndex,
        ep: index,
      });
      return `
        <a class="episode-btn ${index === 0 ? "is-active" : ""}" href="${escapeHtml(href)}">
          ${escapeHtml(episode.name)}
        </a>
      `;
    })
    .join("");

  const playHref = buildPageLink("play.html", {
    source: state.source.id,
    id: state.vodId,
    line: state.lineIndex,
    ep: clampEpisodeIndex(currentLine, 0),
  });
  playNowBtn.href = playHref;
}

function renderDetail(detail) {
  state.detail = detail;
  state.lines = parsePlayLines(detail);
  state.lineIndex = Math.max(0, pickLineIndex(state.lines, 0));

  renderPoster(detail);
  detailRemark.textContent = detail.vod_remarks || detail.type_name || "详情已就绪";
  detailTitle.textContent = detail.vod_name || "未命名影片";
  detailMeta.textContent = `${detail.type_name || "未分类"} · ${detail.vod_play_from || "暂无线路信息"}`;
  detailDescription.textContent = stripHtml(detail.vod_content || "暂无剧情简介");
  renderFacts(detail);
  renderEpisodes();

  backHomeBtn.href = buildPageLink("index.html", {
    source: state.source.id,
  });
}

async function renderRelated(detail) {
  relatedGrid.innerHTML = "";
  if (!detail.type_id) {
    relatedTitle.textContent = "当前接口没有返回分类 ID";
    relatedMeta.textContent = "无法自动拉取同类推荐，但不影响详情和播放页使用。";
    relatedGrid.append(
      createEmptyState({
        title: "暂无同类推荐",
        description: "部分采集源不会在详情接口中带出分类 ID，这是正常情况。",
        actionLabel: "返回首页",
        actionHref: buildPageLink("index.html", { source: state.source.id }),
      }),
    );
    return;
  }

  try {
    const data = await fetchList(state.source, {
      page: 1,
      typeId: detail.type_id,
      keyword: "",
    });

    const relatedList = (data.list || []).filter((item) => String(item.vod_id) !== String(state.vodId)).slice(0, 6);
    relatedTitle.textContent = `${detail.type_name || "同类片单"} 推荐`;
    relatedMeta.textContent = `自动从同分类里拉取 ${relatedList.length} 条内容。`;

    if (!relatedList.length) {
      relatedGrid.append(
        createEmptyState({
          title: "没有找到更多同类内容",
          description: "你可以返回首页继续浏览，或切换别的数据源查看。",
          actionLabel: "返回首页",
          actionHref: buildPageLink("index.html", { source: state.source.id }),
        }),
      );
      return;
    }

    relatedList.forEach((item) => {
      relatedGrid.append(createMediaCard(item, state.source.id));
    });

    await Promise.all(
      relatedList.map(async (item) => {
        try {
          const relatedDetail = await fetchDetail(state.source, item.vod_id);
          const card = relatedGrid.querySelector(`[data-vod-id="${item.vod_id}"]`);
          if (card) {
            hydrateMediaCard(card, relatedDetail, state.source);
          }
        } catch (error) {
          return;
        }
      }),
    );
  } catch (error) {
    relatedTitle.textContent = "同类推荐加载失败";
    relatedMeta.textContent = error.message;
    relatedGrid.append(
      createEmptyState({
        title: "同类推荐暂时不可用",
        description: error.message || "请稍后重试，或切换其他数据源。",
        actionLabel: "返回首页",
        actionHref: buildPageLink("index.html", { source: state.source.id }),
      }),
    );
  }
}

async function loadDetailPage() {
  if (!state.vodId) {
    document.querySelector(".detail-main").prepend(
      createEmptyState({
        title: "缺少影片 ID",
        description: "请从首页重新进入详情页，这样系统才能知道要展示哪一部影片。",
        actionLabel: "回到首页",
        actionHref: buildPageLink("index.html", { source: state.source.id }),
      }),
    );
    return;
  }

  try {
    const detail = await fetchDetail(state.source, state.vodId);
    renderDetail(detail);
    renderRelated(detail);
  } catch (error) {
    document.querySelector(".detail-main").innerHTML = "";
    document.querySelector(".detail-main").append(
      createEmptyState({
        title: "影片详情加载失败",
        description: error.message || "请检查数据源状态，或返回首页重新尝试。",
        actionLabel: "返回首页",
        actionHref: buildPageLink("index.html", { source: state.source.id }),
      }),
    );
    showToast(error.message || "读取详情失败", "error");
  }
}

getQuery();

initShell({
  currentPage: "detail",
  pageSourceId: state.source?.id,
  onSourceChange: async (source) => {
    window.location.href = buildPageLink("index.html", { source: source.id });
  },
});

lineTabs.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-line-index]");
  if (!button) {
    return;
  }
  state.lineIndex = Number(button.dataset.lineIndex || 0);
  renderEpisodes();
});

loadDetailPage();
