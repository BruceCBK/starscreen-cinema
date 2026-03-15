import {
  buildPageLink,
  buildPlayableUrl,
  clampEpisodeIndex,
  createEmptyState,
  escapeHtml,
  fetchDetail,
  parsePlayLines,
  pickLineIndex,
  replaceQuery,
  resolveSource,
  setActiveSourceId,
  stripHtml,
  upsertWatchHistory,
} from "./core.js";
import { initShell, showToast } from "./shell.js";

const HLS_CDN_LIST = [
  "/assets/vendor/hls.min.js",
  "https://fastly.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.min.js",
  "https://unpkg.com/hls.js@1.5.20/dist/hls.min.js",
];

const state = {
  source: null,
  vodId: "",
  lineIndex: 0,
  episodeIndex: 0,
  detail: null,
  lines: [],
  hls: null,
  isSwitchingSource: false,
};

const videoPlayer = document.getElementById("videoPlayer");
const playerHint = document.getElementById("playerHint");
const playerTitle = document.getElementById("playerTitle");
const playerMeta = document.getElementById("playerMeta");
const playerDescription = document.getElementById("playerDescription");
const playLineTabs = document.getElementById("playLineTabs");
const playEpisodeList = document.getElementById("playEpisodeList");
const playlistTitle = document.getElementById("playlistTitle");
const backDetailBtn = document.getElementById("backDetailBtn");
const prevEpisodeBtn = document.getElementById("prevEpisodeBtn");
const nextEpisodeBtn = document.getElementById("nextEpisodeBtn");

function getQuery() {
  const params = new URLSearchParams(window.location.search);
  state.vodId = params.get("id") || "";
  state.lineIndex = Number(params.get("line") || 0);
  state.episodeIndex = Number(params.get("ep") || 0);
  state.source = resolveSource(params.get("source"));
  setActiveSourceId(state.source.id);
}

function syncQuery() {
  replaceQuery({
    source: state.source.id,
    id: state.vodId,
    line: state.lineIndex,
    ep: state.episodeIndex,
  });
}

function destroyHls() {
  if (state.hls) {
    state.hls.destroy();
    state.hls = null;
  }
}

function setPlayerHint(message) {
  playerHint.textContent = message;
}

function loadScript(url) {
  return new Promise((resolve, reject) => {
    const existed = document.querySelector(`script[data-hls-src="${url}"]`);
    if (existed) {
      if (window.Hls) {
        resolve();
      } else {
        existed.addEventListener("load", resolve, { once: true });
        existed.addEventListener("error", reject, { once: true });
      }
      return;
    }

    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.dataset.hlsSrc = url;
    script.addEventListener("load", resolve, { once: true });
    script.addEventListener("error", () => reject(new Error(`无法加载脚本：${url}`)), { once: true });
    document.head.append(script);
  });
}

async function ensureHlsLibrary() {
  if (window.Hls) {
    return true;
  }

  for (const url of HLS_CDN_LIST) {
    try {
      await loadScript(url);
      if (window.Hls) {
        return true;
      }
    } catch (error) {
      continue;
    }
  }

  return false;
}

function getCurrentLine() {
  return state.lines[state.lineIndex] || null;
}

function getCurrentEpisode() {
  const line = getCurrentLine();
  return line?.episodes[state.episodeIndex] || null;
}

function renderSelectors() {
  playLineTabs.innerHTML = state.lines
    .map((line, index) => `
      <button type="button" class="line-btn ${index === state.lineIndex ? "is-active" : ""}" data-line-index="${index}">
        ${escapeHtml(line.name)}
        ${line.hasM3u8 ? '<span class="source-chip">推荐</span>' : ""}
      </button>
    `)
    .join("");

  const line = getCurrentLine();
  if (!line) {
    playEpisodeList.innerHTML = "";
    return;
  }

  playlistTitle.textContent = `${line.name} · 共 ${line.episodes.length} 集`;
  playEpisodeList.innerHTML = line.episodes
    .map((episode, index) => `
      <button type="button" class="episode-btn ${index === state.episodeIndex ? "is-active" : ""}" data-episode-index="${index}">
        ${escapeHtml(episode.name)}
      </button>
    `)
    .join("");

  prevEpisodeBtn.classList.toggle("is-muted", state.episodeIndex <= 0);
  nextEpisodeBtn.classList.toggle("is-muted", state.episodeIndex >= line.episodes.length - 1);
}

async function attachPlayer(sourceUrl, rawUrl) {
  destroyHls();
  state.isSwitchingSource = true;
  videoPlayer.pause();
  videoPlayer.removeAttribute("src");
  videoPlayer.load();

  const canUseNativeHls = videoPlayer.canPlayType("application/vnd.apple.mpegurl");
  const isM3u8 = /\.m3u8($|\?)/i.test(rawUrl || "");

  setPlayerHint(isM3u8 ? "正在准备播放..." : "正在载入视频...");

  if (isM3u8) {
    if (canUseNativeHls) {
      videoPlayer.src = sourceUrl;
      state.isSwitchingSource = false;
      return;
    }

    const hlsReady = await ensureHlsLibrary();
    if (hlsReady && window.Hls?.isSupported()) {
      state.hls = new window.Hls({
        maxBufferLength: 30,
        enableWorker: true,
      });

      state.hls.loadSource(sourceUrl);
      state.hls.attachMedia(videoPlayer);
      state.hls.on(window.Hls.Events.MANIFEST_LOADING, () => {
        setPlayerHint("正在读取播放清单...");
      });
      state.hls.on(window.Hls.Events.LEVEL_LOADING, () => {
        setPlayerHint("正在连接视频分片...");
      });
      state.hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        state.isSwitchingSource = false;
        setPlayerHint("播放线路已连接，可以点击播放。");
      });
      state.hls.on(window.Hls.Events.ERROR, (_, data) => {
        if (data?.fatal) {
          if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
            setPlayerHint("线路网络异常，正在自动重试...");
            state.hls.startLoad();
          } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
            setPlayerHint("媒体解码异常，正在自动恢复...");
            state.hls.recoverMediaError();
          } else {
            state.isSwitchingSource = false;
            setPlayerHint(`播放失败：${data.details || "请切换其他线路或剧集"}`);
            destroyHls();
          }
        }
      });
      return;
    }

    state.isSwitchingSource = false;
    setPlayerHint("当前浏览器未能载入 HLS 播放内核，请换浏览器或稍后重试。");
    showToast("HLS 播放内核加载失败，已保留页面其它功能", "error");
    return;
  }

  videoPlayer.src = sourceUrl;
  state.isSwitchingSource = false;
}

async function renderPlayback() {
  syncQuery();
  renderSelectors();

  const line = getCurrentLine();
  const episode = getCurrentEpisode();
  if (!line || !episode) {
    setPlayerHint("该影片暂无可播放内容。");
    return;
  }

  playerTitle.textContent = `${state.detail.vod_name || "未命名影片"} · ${episode.name}`;
  playerMeta.textContent = `${line.name}${line.hasM3u8 ? " · 推荐线路" : ""}`;
  playerDescription.textContent = stripHtml(state.detail.vod_content || "暂无剧情简介");
  backDetailBtn.href = buildPageLink("detail.html", {
    source: state.source.id,
    id: state.vodId,
  });

  const playableUrl = buildPlayableUrl(episode.url, state.source.apiBase);
  upsertWatchHistory({
    sourceId: state.source.id,
    apiBase: state.source.apiBase,
    vodId: state.vodId,
    title: state.detail.vod_name || "未命名影片",
    poster: state.detail.vod_pic || "",
    remark: state.detail.vod_remarks || state.detail.type_name || "继续观看",
    episodeName: `${line.name} · ${episode.name}`,
    detailHref: buildPageLink("detail.html", { source: state.source.id, id: state.vodId }),
    playHref: buildPageLink("play.html", { source: state.source.id, id: state.vodId, line: state.lineIndex, ep: state.episodeIndex }),
  });
  await attachPlayer(playableUrl, episode.url);
}

async function loadPlayPage() {
  if (!state.vodId) {
    document.querySelector(".play-main").innerHTML = "";
    document.querySelector(".play-main").append(
      createEmptyState({
        title: "缺少播放参数",
        description: "请从首页或详情页进入播放页，系统才能知道要播放哪一部影片。",
        actionLabel: "回到首页",
        actionHref: buildPageLink("index.html", { source: state.source.id }),
      }),
    );
    return;
  }

  try {
    state.detail = await fetchDetail(state.source, state.vodId);
    state.lines = parsePlayLines(state.detail);
    state.lineIndex = Math.max(0, pickLineIndex(state.lines, state.lineIndex));
    state.episodeIndex = Math.max(0, clampEpisodeIndex(getCurrentLine(), state.episodeIndex));
    await renderPlayback();
  } catch (error) {
    document.querySelector(".play-main").innerHTML = "";
    document.querySelector(".play-main").append(
      createEmptyState({
        title: "播放页加载失败",
        description: error.message || "请返回详情页重新选择播放线路。",
        actionLabel: "返回详情页",
        actionHref: buildPageLink("detail.html", { source: state.source.id, id: state.vodId }),
      }),
    );
    showToast(error.message || "读取播放信息失败", "error");
  }
}

getQuery();

initShell({
  currentPage: "play",
  pageSourceId: state.source?.id,
  onSourceChange: async (source) => {
    window.location.href = buildPageLink("index.html", { source: source.id });
  },
});

playLineTabs.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-line-index]");
  if (!button) {
    return;
  }
  state.lineIndex = Number(button.dataset.lineIndex || 0);
  state.episodeIndex = 0;
  renderPlayback();
});

playEpisodeList.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-episode-index]");
  if (!button) {
    return;
  }
  state.episodeIndex = Number(button.dataset.episodeIndex || 0);
  renderPlayback();
});

prevEpisodeBtn.addEventListener("click", () => {
  const line = getCurrentLine();
  if (!line || state.episodeIndex <= 0) {
    return;
  }
  state.episodeIndex -= 1;
  renderPlayback();
});

nextEpisodeBtn.addEventListener("click", () => {
  const line = getCurrentLine();
  if (!line || state.episodeIndex >= line.episodes.length - 1) {
    return;
  }
  state.episodeIndex += 1;
  renderPlayback();
});

videoPlayer.addEventListener("loadedmetadata", () => {
  state.isSwitchingSource = false;
  setPlayerHint("媒体已加载完成，可以开始播放。");
});

videoPlayer.addEventListener("error", () => {
  if (state.isSwitchingSource && !videoPlayer.currentSrc) {
    return;
  }
  state.isSwitchingSource = false;
  const mediaError = videoPlayer.error;
  const errorCode = mediaError?.code ? `（code: ${mediaError.code}）` : "";
  setPlayerHint(`视频加载失败${errorCode}，请切换线路或剧集。`);
});

window.addEventListener("beforeunload", destroyHls);

loadPlayPage();
