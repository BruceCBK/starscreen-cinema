import {
  buildPageLink,
  createSourceId,
  ensureSources,
  escapeHtml,
  getActiveSourceId,
  getSourceById,
  getSources,
  normalizeApiBase,
  probeSource,
  removeSource,
  resolveSource,
  setActiveSourceId,
  upsertSource,
} from "./core.js";

function getPageLabel(pageKey) {
  if (pageKey === "detail") {
    return "详情页";
  }
  if (pageKey === "play") {
    return "播放页";
  }
  return "首页";
}

export function showToast(message, type = "default") {
  const root = document.getElementById("toast-root");
  if (!root) {
    return;
  }

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  root.append(toast);

  window.setTimeout(() => {
    toast.remove();
  }, 2800);
}

export function initShell({ currentPage = "home", pageSourceId = "", onSourceChange = () => {} } = {}) {
  ensureSources();
  resolveSource(pageSourceId);

  const shellRoot = document.getElementById("shell-root");
  shellRoot.innerHTML = `
    <header class="site-header">
      <div class="site-header-inner">
        <a id="brandHomeLink" class="brand-block" href="${escapeHtml(buildPageLink("index.html", { source: getActiveSourceId() }))}">
          <div class="brand-mark"><img src="/assets/icons/site-icon.svg" alt="星幕影院图标"></div>
          <div class="brand-copy">
            <h1 class="brand-title">星幕影院</h1>
            <span class="brand-subtitle">随手换片源，直接选片观看</span>
          </div>
        </a>

        <div class="header-center">
          <div class="page-pill"><span>你正在看</span><strong>${escapeHtml(getPageLabel(currentPage))}</strong></div>
        </div>

        <div class="header-actions">
          <div class="source-select-wrap">
            <label class="source-label" for="globalSourceSelect">当前片源</label>
            <select id="globalSourceSelect" class="source-select"></select>
          </div>
          <button id="openSourceDrawer" type="button" class="primary-btn">片源管理</button>
        </div>
      </div>
    </header>

    <div id="sourceBackdrop" class="source-backdrop"></div>
      <aside id="sourceDrawer" class="source-drawer" aria-hidden="true">
        <div class="drawer-head">
          <div>
            <p class="section-label">快速设置</p>
            <h2 class="drawer-title">片源管理</h2>
          </div>
          <button id="closeSourceDrawer" type="button" class="ghost-btn">关闭</button>
        </div>

        <div class="drawer-intro">
          <p class="helper-text">把常用片源地址直接填进来就能用，不需要改代码，也不用进文件里手动添加。</p>
        </div>

      <form id="sourceForm" class="drawer-form">
        <input type="hidden" name="id" id="sourceFormId">

        <div class="field-stack">
          <label class="field-label" for="sourceFormName">片源名称</label>
          <input id="sourceFormName" class="text-input" name="name" type="text" placeholder="例如：家庭片源 1" required>
        </div>

        <div class="field-stack">
          <label class="field-label" for="sourceFormApiBase">片源地址</label>
          <input id="sourceFormApiBase" class="text-input" name="apiBase" type="text" placeholder="例如：https://xxx.com/api.php/provide/vod/" required>
        </div>

        <div class="field-stack">
          <label class="field-label" for="sourceFormDescription">备注</label>
          <textarea id="sourceFormDescription" class="text-area" name="description" rows="3" placeholder="可选，比如：更新快、适合追剧、备用片源"></textarea>
        </div>

        <div class="drawer-actions">
          <button type="submit" class="primary-btn">保存并启用</button>
          <button type="button" id="testDraftSource" class="ghost-btn">测试片源</button>
          <button type="button" id="resetSourceForm" class="ghost-btn">清空表单</button>
        </div>
      </form>

      <div>
        <p class="section-label">已保存片源</p>
        <div id="sourceList" class="source-list"></div>
      </div>
    </aside>
  `;

  const sourceDrawer = document.getElementById("sourceDrawer");
  const sourceBackdrop = document.getElementById("sourceBackdrop");
  const sourceList = document.getElementById("sourceList");
  const sourceSelect = document.getElementById("globalSourceSelect");
  const sourceForm = document.getElementById("sourceForm");
  const brandHomeLink = document.getElementById("brandHomeLink");

  function openDrawer() {
    document.body.classList.add("drawer-open");
    sourceDrawer.classList.add("is-open");
    sourceBackdrop.classList.add("is-open");
    sourceDrawer.setAttribute("aria-hidden", "false");
  }

  function closeDrawer() {
    document.body.classList.remove("drawer-open");
    sourceDrawer.classList.remove("is-open");
    sourceBackdrop.classList.remove("is-open");
    sourceDrawer.setAttribute("aria-hidden", "true");
  }

  function fillForm(source = null) {
    sourceForm.reset();
    sourceForm.elements.id.value = source?.id || "";
    sourceForm.elements.name.value = source?.name || "";
    sourceForm.elements.apiBase.value = source?.apiBase || "";
    sourceForm.elements.description.value = source?.description || "";
  }

  function renderSourceSelect() {
    const activeSourceId = getActiveSourceId();
    const options = getSources()
      .map((source) => `
        <option value="${escapeHtml(source.id)}" ${source.id === activeSourceId ? "selected" : ""}>
          ${escapeHtml(source.name)}
        </option>
      `)
      .join("");

    sourceSelect.innerHTML = options;
  }

  function renderSourceCards() {
    const activeSourceId = getActiveSourceId();
    const sources = getSources();
    sourceList.innerHTML = sources
      .map((source) => `
        <article class="source-card ${source.id === activeSourceId ? "current" : ""}">
          <div class="source-card-head">
            <div>
              <h3 class="source-name">${escapeHtml(source.name)}</h3>
              <div class="source-summary">
                <span class="${source.id === activeSourceId ? "status-chip" : "mini-chip"}">
                  ${source.id === activeSourceId ? "当前使用中" : "已保存"}
                </span>
                ${source.description ? `<span class="mini-chip">${escapeHtml(source.description)}</span>` : ""}
              </div>
            </div>
          </div>

          <p class="source-url">${escapeHtml(source.apiBase)}</p>

          <div class="source-card-actions">
            <button type="button" class="primary-btn" data-action="use" data-source-id="${escapeHtml(source.id)}">启用</button>
            <button type="button" class="ghost-btn" data-action="edit" data-source-id="${escapeHtml(source.id)}">编辑</button>
            <button type="button" class="ghost-btn" data-action="test" data-source-id="${escapeHtml(source.id)}">测试</button>
            <button type="button" class="ghost-btn" data-action="delete" data-source-id="${escapeHtml(source.id)}">删除</button>
          </div>
        </article>
      `)
      .join("");
  }

  function rerender() {
    brandHomeLink.href = buildPageLink("index.html", { source: getActiveSourceId() });
    renderSourceSelect();
    renderSourceCards();
  }

  async function handleSourceSwitch(sourceId) {
    const nextSource = getSourceById(sourceId);
    if (!nextSource) {
      return;
    }
    setActiveSourceId(nextSource.id);
    rerender();
    await onSourceChange(nextSource);
  }

  document.getElementById("openSourceDrawer").addEventListener("click", openDrawer);
  document.getElementById("closeSourceDrawer").addEventListener("click", closeDrawer);
  sourceBackdrop.addEventListener("click", closeDrawer);
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeDrawer();
    }
  });

  sourceSelect.addEventListener("change", async (event) => {
    await handleSourceSwitch(event.target.value);
  });

  sourceList.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }

    const sourceId = button.dataset.sourceId;
    const source = getSourceById(sourceId);
    if (!source) {
      return;
    }

    const action = button.dataset.action;
    if (action === "use") {
      await handleSourceSwitch(source.id);
      showToast(`已切换到 ${source.name}`, "success");
      return;
    }

    if (action === "edit") {
      fillForm(source);
      openDrawer();
      return;
    }

    if (action === "delete") {
      const sources = getSources();
      if (sources.length <= 1) {
        showToast("至少保留一个数据源", "error");
        return;
      }
      removeSource(source.id);
      rerender();
      const activeSource = getSourceById(getActiveSourceId()) || getSources()[0];
      if (activeSource) {
        await onSourceChange(activeSource);
      }
      showToast(`已删除 ${source.name}`, "success");
      return;
    }

    if (action === "test") {
      button.classList.add("is-muted");
      try {
        const result = await probeSource(source);
        showToast(`${source.name} 可用：${result.classes} 个分类，约 ${result.total} 条数据`, "success");
      } catch (error) {
        showToast(`测试失败：${error.message}`, "error");
      } finally {
        button.classList.remove("is-muted");
      }
    }
  });

  sourceForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    try {
      const savedSource = upsertSource({
        id: sourceForm.elements.id.value || createSourceId(),
        name: sourceForm.elements.name.value,
        apiBase: sourceForm.elements.apiBase.value,
        description: sourceForm.elements.description.value,
      });
      rerender();
      fillForm();
      closeDrawer();
      await onSourceChange(savedSource);
      showToast(`已保存并启用 ${savedSource.name}`, "success");
    } catch (error) {
      showToast(error.message, "error");
    }
  });

  document.getElementById("resetSourceForm").addEventListener("click", () => {
    fillForm();
  });

  document.getElementById("testDraftSource").addEventListener("click", async () => {
    try {
      const draftSource = {
        id: sourceForm.elements.id.value || createSourceId(),
        name: sourceForm.elements.name.value || "临时数据源",
        apiBase: normalizeApiBase(sourceForm.elements.apiBase.value),
        description: sourceForm.elements.description.value,
      };
      const result = await probeSource(draftSource);
      showToast(`测试成功：${result.classes} 个分类，约 ${result.total} 条数据`, "success");
    } catch (error) {
      showToast(`测试失败：${error.message}`, "error");
    }
  });

  rerender();
  fillForm();

  return {
    closeDrawer,
    openDrawer,
    rerender,
  };
}
