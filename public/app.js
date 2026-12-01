// DeepSeek 2D Game Coding Agent Studio — Hardware-Optimized Frontend Controller

const state = {
  config: null,
  projects: [],
  currentProject: null,
  activeFile: "game.js",
  dirtyFiles: new Set(),
  isAgentRunning: false,
  abortController: null,
  lastDetectedError: null,
  consoleLogs: [],
  lastLineCount: 0
};

// DOM References
const el = {
  projectSelect: document.getElementById("projectSelect"),
  newProjectBtn: document.getElementById("newProjectBtn"),
  exportHtmlBtn: document.getElementById("exportHtmlBtn"),
  apiDot: document.getElementById("apiDot"),
  apiKeyLabel: document.getElementById("apiKeyLabel"),
  modelSelect: document.getElementById("modelSelect"),
  agentModeSelect: document.getElementById("agentModeSelect"),
  agentStatePill: document.getElementById("agentStatePill"),
  clearChatBtn: document.getElementById("clearChatBtn"),
  agentFeed: document.getElementById("agentFeed"),
  agentPromptInput: document.getElementById("agentPromptInput"),
  runAgentBtn: document.getElementById("runAgentBtn"),
  stopAgentBtn: document.getElementById("stopAgentBtn"),
  tabBtnCode: document.getElementById("tabBtnCode"),
  tabBtnArch: document.getElementById("tabBtnArch"),
  syntaxStatusPill: document.getElementById("syntaxStatusPill"),
  addFileBtn: document.getElementById("addFileBtn"),
  saveFileBtn: document.getElementById("saveFileBtn"),
  fileTabsBar: document.getElementById("fileTabsBar"),
  codeEditorView: document.getElementById("codeEditorView"),
  lineNumbers: document.getElementById("lineNumbers"),
  codeTextarea: document.getElementById("codeTextarea"),
  archView: document.getElementById("archView"),
  fpsBadge: document.getElementById("fpsBadge"),
  reloadPreviewBtn: document.getElementById("reloadPreviewBtn"),
  fullscreenPreviewBtn: document.getElementById("fullscreenPreviewBtn"),
  errorBanner: document.getElementById("errorBanner"),
  errorBannerMsg: document.getElementById("errorBannerMsg"),
  autoFixErrorBtn: document.getElementById("autoFixErrorBtn"),
  previewStage: document.getElementById("previewStage"),
  gamePreviewIframe: document.getElementById("gamePreviewIframe"),
  teleBtnControls: document.getElementById("teleBtnControls"),
  teleBtnConsole: document.getElementById("teleBtnConsole"),
  consoleCount: document.getElementById("consoleCount"),
  clearConsoleBtn: document.getElementById("clearConsoleBtn"),
  teleControlsPanel: document.getElementById("teleControlsPanel"),
  teleConsolePanel: document.getElementById("teleConsolePanel"),
  newProjectModal: document.getElementById("newProjectModal"),
  closeModalBtn: document.getElementById("closeModalBtn"),
  newProjNameInput: document.getElementById("newProjNameInput"),
  newProjGenreInput: document.getElementById("newProjGenreInput"),
  newProjPromptInput: document.getElementById("newProjPromptInput"),
  createBlankOnlyBtn: document.getElementById("createBlankOnlyBtn"),
  createAndBuildBtn: document.getElementById("createAndBuildBtn")
};

async function initStudio() {
  await loadConfig();
  await loadProjectsList();
  if (state.projects.length > 0) {
    await selectProject(state.projects[0].id);
  }
  bindEvents();
}

async function loadConfig() {
  try {
    const res = await fetch("/api/config");
    const cfg = await res.json();
    state.config = cfg;

    if (cfg.connected) {
      el.apiDot.classList.add("connected");
      el.apiKeyLabel.textContent = `DeepSeek .env (${cfg.maskedApiKey})`;
    } else {
      el.apiDot.classList.remove("connected");
      el.apiKeyLabel.textContent = "Missing .env Key";
    }

    el.modelSelect.innerHTML = "";
    for (const m of cfg.models || []) {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.name && m.name !== m.id ? `${m.id} (${m.name})` : m.id;
      if (m.id === cfg.defaultModel) opt.selected = true;
      el.modelSelect.appendChild(opt);
    }
  } catch (err) {
    el.apiKeyLabel.textContent = "Config Error";
  }
}

async function loadProjectsList() {
  const res = await fetch("/api/projects");
  const data = await res.json();
  state.projects = data.projects || [];

  el.projectSelect.innerHTML = "";
  for (const p of state.projects) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = `${p.name} (${p.genre})`;
    if (state.currentProject && state.currentProject.id === p.id) {
      opt.selected = true;
    }
    el.projectSelect.appendChild(opt);
  }
}

async function selectProject(projectId) {
  const res = await fetch(`/api/projects/${projectId}`);
  if (!res.ok) return;
  const data = await res.json();
  state.currentProject = data.project;
  state.dirtyFiles.clear();
  el.projectSelect.value = state.currentProject.id;

  const files = Object.keys(state.currentProject.files || {});
  state.activeFile = files.includes("game.js") ? "game.js" : files[0] || "index.html";

  renderFileTabs();
  renderCodeEditor();
  renderArchitectureView();
  renderControlsPanel();
  updateValidationBadge(data.validation);
  hideErrorBanner();
  clearConsoleLogs();
  reloadPreview();
}

function renderFileTabs(highlightFile = null) {
  if (!state.currentProject || !state.currentProject.files) return;
  const files = Object.keys(state.currentProject.files);
  el.fileTabsBar.innerHTML = "";

  for (const filePath of files) {
    const btn = document.createElement("button");
    btn.className = "file-tab" + (filePath === state.activeFile ? " active" : "");
    if (highlightFile === filePath) btn.classList.add("just-updated");
    const dirtyMark = state.dirtyFiles.has(filePath) ? " •" : "";
    btn.textContent = `${filePath}${dirtyMark}`;
    btn.addEventListener("click", () => {
      saveCurrentTextareaToMemory();
      state.activeFile = filePath;
      renderFileTabs();
      renderCodeEditor();
    });
    el.fileTabsBar.appendChild(btn);
  }
}

function saveCurrentTextareaToMemory() {
  if (!state.currentProject || !state.activeFile) return;
  if (state.activeFile in state.currentProject.files) {
    state.currentProject.files[state.activeFile] = el.codeTextarea.value;
  }
}

function renderCodeEditor() {
  if (!state.currentProject || !state.currentProject.files) return;
  const content = state.currentProject.files[state.activeFile] ?? "";
  el.codeTextarea.value = content;
  updateLineNumbers(true);
}

function updateLineNumbers(force = false) {
  const val = el.codeTextarea.value;
  let linesCount = 1;
  for (let i = 0; i < val.length; i++) {
    if (val.charCodeAt(i) === 10) linesCount++;
  }
  if (!force && linesCount === state.lastLineCount) return;
  state.lastLineCount = linesCount;

  const arr = new Array(linesCount);
  for (let i = 0; i < linesCount; i++) {
    arr[i] = i + 1;
  }
  el.lineNumbers.textContent = arr.join("\n");
}

function renderArchitectureView() {
  if (!state.currentProject) return;
  const arch = state.currentProject.architecture || {};
  const controls = (arch.controls || []).map((c) => `<li>🎮 ${escapeHtml(c)}</li>`).join("");
  const entities = (arch.entities || [])
    .map((e) => `<span class="t-badge">${escapeHtml(e)}</span>`)
    .join("");
  const filesPlan = (arch.files_plan || [])
    .map(
      (f) =>
        `<li><code>${escapeHtml(f.path)}</code> — <span style="color:var(--text-muted)">${escapeHtml(
          f.responsibility
        )}</span></li>`
    )
    .join("");

  el.archView.innerHTML = `
    <div class="arch-card">
      <h4>${escapeHtml(arch.title || state.currentProject.name)}</h4>
      <p style="font-size:12.5px;color:var(--text-muted);margin-bottom:8px;">
        Genre: <strong style="color:var(--text-main)">${escapeHtml(arch.genre || state.currentProject.genre)}</strong>
        &nbsp;•&nbsp; Resolution: <code>${escapeHtml(arch.resolution || "900x540")}</code>
      </p>
      <p style="font-size:12.5px;line-height:1.5;">${escapeHtml(arch.core_loop || "")}</p>
    </div>

    <div class="arch-card">
      <h4>Player Controls</h4>
      <ul class="arch-list">${controls || "<li>WASD / Arrow Keys + Space / Mouse</li>"}</ul>
    </div>

    <div class="arch-card">
      <h4>2D Entities &amp; Systems</h4>
      <div class="arch-tags">${entities || '<span class="t-badge">GameLoop</span>'}</div>
    </div>

    <div class="arch-card">
      <h4>Modular File Architecture</h4>
      <ul class="arch-list">${filesPlan || "<li>index.html, style.css, game.js</li>"}</ul>
    </div>
  `;
}

function renderControlsPanel() {
  if (!state.currentProject) return;
  const arch = state.currentProject.architecture || {};
  const controls = arch.controls || ["WASD / Arrow Keys: Move", "Space / Click: Action", "R: Restart Game"];
  el.teleControlsPanel.innerHTML = `
    <div class="controls-grid">
      ${controls.map((c) => `<div class="ctrl-item">🕹️ ${escapeHtml(c)}</div>`).join("")}
    </div>
  `;
}

function updateValidationBadge(validation) {
  if (!validation) return;
  if (validation.valid) {
    el.syntaxStatusPill.className = "syntax-pill ok";
    el.syntaxStatusPill.textContent = "✓ JS Syntax Valid";
  } else {
    el.syntaxStatusPill.className = "syntax-pill err";
    const firstIssue = validation.issues[0];
    el.syntaxStatusPill.textContent = `⚠ Error in ${firstIssue.file}`;
    showErrorBanner(`${firstIssue.file}: ${firstIssue.message}`, firstIssue);
  }
}

function showErrorBanner(msg, detailObj) {
  state.lastDetectedError = detailObj || { message: msg };
  el.errorBannerMsg.textContent = msg;
  el.errorBanner.classList.remove("hidden");
}

function hideErrorBanner() {
  state.lastDetectedError = null;
  el.errorBanner.classList.add("hidden");
}

function reloadPreview() {
  if (!state.currentProject) return;
  hideErrorBanner();
  el.gamePreviewIframe.src = `/api/preview/${state.currentProject.id}/index.html?t=${Date.now()}`;
}

async function saveManualEdits() {
  if (!state.currentProject) return;
  saveCurrentTextareaToMemory();
  const res = await fetch(`/api/projects/${state.currentProject.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files: state.currentProject.files })
  });
  if (res.ok) {
    const data = await res.json();
    state.dirtyFiles.clear();
    renderFileTabs();
    updateValidationBadge(data.validation);
    reloadPreview();
  }
}

// Run DeepSeek Coding Agent with rAF-Batched SSE Streaming
async function runCodingAgent(promptText, overrideMode = null) {
  if (state.isAgentRunning || !state.currentProject) return;
  const prompt = String(promptText || el.agentPromptInput.value).trim();
  if (!prompt) return;

  el.agentPromptInput.value = "";
  state.isAgentRunning = true;
  el.runAgentBtn.classList.add("hidden");
  el.stopAgentBtn.classList.remove("hidden");
  el.agentStatePill.textContent = "Coding Live...";
  el.agentStatePill.classList.add("working");

  const userMsg = document.createElement("div");
  userMsg.className = "msg-user";
  userMsg.textContent = prompt;
  el.agentFeed.appendChild(userMsg);
  scrollFeed();

  const abortController = new AbortController();
  state.abortController = abortController;

  const mode = overrideMode || el.agentModeSelect.value;
  const model = el.modelSelect.value;

  let activePhaseCard = null;
  let activeReasoningEl = null;
  let activeOutputEl = null;
  let activeStepBadge = null;
  const toolCards = new Map();

  // Batched DOM streaming buffers to prevent per-token synchronous layout reflows
  let pendingReasoning = "";
  let pendingContent = "";
  let flushScheduled = false;
  let filesModifiedDuringRun = false;

  function flushStreamBuffers() {
    flushScheduled = false;
    if (!activePhaseCard) return;

    let didMutate = false;
    if (pendingReasoning && activeReasoningEl) {
      const box = activePhaseCard.querySelector(".reasoning-box");
      box.classList.remove("hidden");
      activeReasoningEl.textContent += pendingReasoning;
      pendingReasoning = "";
      activeReasoningEl.scrollTop = activeReasoningEl.scrollHeight;
      didMutate = true;
    }
    if (pendingContent && activeOutputEl) {
      activeOutputEl.textContent += pendingContent;
      pendingContent = "";
      didMutate = true;
    }
    if (didMutate) {
      scrollFeed();
    }
  }

  function scheduleFlush() {
    if (!flushScheduled) {
      flushScheduled = true;
      requestAnimationFrame(flushStreamBuffers);
    }
  }

  function ensurePhaseCard(agentName) {
    flushStreamBuffers();
    const card = document.createElement("div");
    card.className = "agent-phase-card";
    card.innerHTML = `
      <div class="phase-header">
        <span>🤖 ${escapeHtml(agentName || "DeepSeek Coding Agent")}</span>
        <span class="phase-step-badge">Initializing...</span>
      </div>
      <details class="reasoning-box hidden">
        <summary class="reasoning-summary">🧠 DeepSeek Thinking / Chain-of-Thought (click to expand)</summary>
        <div class="reasoning-text"></div>
      </details>
      <div class="phase-tools"></div>
      <div class="agent-output-text"></div>
    `;
    el.agentFeed.appendChild(card);
    activePhaseCard = card;
    activeStepBadge = card.querySelector(".phase-step-badge");
    activeReasoningEl = card.querySelector(".reasoning-text");
    activeOutputEl = card.querySelector(".agent-output-text");
    scrollFeed();
    return card;
  }

  try {
    const response = await fetch("/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId: state.currentProject.id,
        prompt,
        mode,
        model
      }),
      signal: abortController.signal
    });

    if (!response.ok) {
      throw new Error(`Server returned ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() || "";

      for (const chunk of chunks) {
        let eventName = "message";
        let dataStr = "";
        for (const line of chunk.split("\n")) {
          if (line.startsWith("event:")) eventName = line.slice(6).trim();
          else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
        }
        if (!dataStr) continue;
        let payload;
        try {
          payload = JSON.parse(dataStr);
        } catch {
          continue;
        }
        handleAgentSseEvent(eventName, payload);
      }
    }
  } catch (err) {
    if (err.name !== "AbortError") {
      const errCard = document.createElement("div");
      errCard.className = "tool-card";
      errCard.innerHTML = `<div class="tool-name" style="color:var(--red)">⚠ Agent Error: ${escapeHtml(
        err.message
      )}</div>`;
      el.agentFeed.appendChild(errCard);
    }
  } finally {
    flushStreamBuffers();
    state.isAgentRunning = false;
    state.abortController = null;
    el.runAgentBtn.classList.remove("hidden");
    el.stopAgentBtn.classList.add("hidden");
    el.agentStatePill.textContent = "Ready";
    el.agentStatePill.classList.remove("working");
    if (filesModifiedDuringRun) {
      reloadPreview();
    }
    scrollFeed();
  }

  function handleAgentSseEvent(event, data) {
    switch (event) {
      case "agent_phase_start": {
        ensurePhaseCard(data.agentName);
        break;
      }

      case "agent_step": {
        if (!activePhaseCard) ensurePhaseCard(data.agentName);
        if (activeStepBadge) {
          activeStepBadge.textContent = `Step ${data.step}`;
        }
        break;
      }

      case "reasoning_delta": {
        if (!activePhaseCard) ensurePhaseCard(data.agentName);
        pendingReasoning += data.delta;
        scheduleFlush();
        break;
      }

      case "content_delta": {
        if (!activePhaseCard) ensurePhaseCard(data.agentName);
        pendingContent += data.delta;
        scheduleFlush();
        break;
      }

      case "tool_call_start": {
        flushStreamBuffers();
        if (!activePhaseCard) ensurePhaseCard(data.agentName);
        const toolsContainer = activePhaseCard.querySelector(".phase-tools");
        const tc = document.createElement("div");
        tc.className = "tool-card";
        tc.innerHTML = `
          <div class="tool-card-top">
            <span class="tool-name">⚙ ${escapeHtml(data.toolName)}()</span>
            <span class="tool-status">Streaming code...</span>
          </div>
          <div class="tool-detail">Preparing arguments...</div>
        `;
        toolsContainer.appendChild(tc);
        toolCards.set(data.toolCallId, tc);
        scrollFeed();
        break;
      }

      case "tool_call_progress": {
        const tc = toolCards.get(data.toolCallId);
        if (tc) {
          const detail = tc.querySelector(".tool-detail");
          detail.textContent = `Generating code payload... (${data.charsStreamed} chars streamed)`;
        }
        break;
      }

      case "tool_execution_done": {
        flushStreamBuffers();
        let tc = toolCards.get(data.toolCallId);
        if (!tc && activePhaseCard) {
          tc = document.createElement("div");
          tc.className = "tool-card";
          activePhaseCard.querySelector(".phase-tools").appendChild(tc);
        }
        if (tc) {
          const res = data.result || {};
          const isErr = res.status && String(res.status).includes("error");
          const badgeClass = isErr ? "tool-status err" : "tool-status done";
          const badgeText = isErr ? "⚠ Needs Fix" : "✓ Executed";
          const fileBtn = res.path
            ? `<button class="btn-icon open-file-link" data-path="${escapeHtml(res.path)}">Open ${escapeHtml(
                res.path
              )} →</button>`
            : "";

          tc.innerHTML = `
            <div class="tool-card-top">
              <span class="tool-name">⚙ ${escapeHtml(data.toolName)}${
            res.path ? `("${escapeHtml(res.path)}")` : "()"
          }</span>
              <span class="${badgeClass}">${badgeText}</span>
            </div>
            <div class="tool-detail">
              <span>${escapeHtml(res.message || (res.valid !== undefined ? `Valid: ${res.valid}` : "Completed"))}</span>
              ${fileBtn}
            </div>
          `;
          const openBtn = tc.querySelector(".open-file-link");
          if (openBtn) {
            openBtn.addEventListener("click", () => {
              state.activeFile = openBtn.getAttribute("data-path");
              renderFileTabs();
              renderCodeEditor();
            });
          }
        }
        scrollFeed();
        break;
      }

      case "file_updated": {
        // Update editor in-memory without thrashing/reloading the preview iframe mid-stream
        if (state.currentProject && state.currentProject.files) {
          state.currentProject.files[data.path] = data.content;
          state.activeFile = data.path;
          filesModifiedDuringRun = true;
          renderFileTabs(data.path);
          renderCodeEditor();
        }
        break;
      }

      case "architecture_updated": {
        if (state.currentProject) {
          state.currentProject.architecture = data.architecture;
          if (data.projectName) state.currentProject.name = data.projectName;
          renderArchitectureView();
          renderControlsPanel();
          loadProjectsList();
        }
        break;
      }

      case "validation_report": {
        updateValidationBadge(data);
        break;
      }

      case "agent_phase_done": {
        flushStreamBuffers();
        if (activeStepBadge) {
          activeStepBadge.textContent = `✓ Done (${data.totalTokens || 0} tokens)`;
        }
        break;
      }

      case "run_completed": {
        flushStreamBuffers();
        if (data.project) {
          state.currentProject = data.project;
          renderFileTabs();
          renderCodeEditor();
          renderArchitectureView();
          renderControlsPanel();
          loadProjectsList();
        }
        if (data.validation) {
          updateValidationBadge(data.validation);
        }
        filesModifiedDuringRun = false;
        reloadPreview();
        break;
      }

      case "run_error": {
        flushStreamBuffers();
        const errDiv = document.createElement("div");
        errDiv.className = "tool-card";
        errDiv.innerHTML = `<div class="tool-name" style="color:var(--red)">⚠ ${escapeHtml(data.message)}</div>`;
        el.agentFeed.appendChild(errDiv);
        break;
      }
    }
  }
}

function scrollFeed() {
  el.agentFeed.scrollTop = el.agentFeed.scrollHeight;
}

function exportStandaloneHtml() {
  if (!state.currentProject || !state.currentProject.files) return;
  saveCurrentTextareaToMemory();
  const files = state.currentProject.files;
  let html = files["index.html"] || "";

  html = html.replace(/<link[^>]+href=["']([^"']+\.css)["'][^>]*>/gi, (match, href) => {
    const clean = href.replace(/^\.\//, "");
    if (files[clean]) {
      return `<style>\n${files[clean]}\n</style>`;
    }
    return match;
  });

  html = html.replace(/<script[^>]+src=["']([^"']+\.js)["'][^>]*><\/script>/gi, (match, src) => {
    const clean = src.replace(/^\.\//, "");
    if (files[clean]) {
      return `<script>\n// --- ${clean} ---\n${files[clean]}\n</script>`;
    }
    return match;
  });

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.currentProject.id || "2d-game"}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

function clearConsoleLogs() {
  state.consoleLogs = [];
  el.consoleCount.textContent = "0";
  el.teleConsolePanel.innerHTML = "";
}

function addConsoleLine(level, text) {
  if (state.consoleLogs.length > 80) {
    state.consoleLogs.shift();
    if (el.teleConsolePanel.firstChild) {
      el.teleConsolePanel.removeChild(el.teleConsolePanel.firstChild);
    }
  }
  state.consoleLogs.push({ level, text });
  el.consoleCount.textContent = String(state.consoleLogs.length);
  const line = document.createElement("div");
  line.className = `console-line ${level}`;
  line.textContent = `[${level.toUpperCase()}] ${text}`;
  el.teleConsolePanel.appendChild(line);
  el.teleConsolePanel.scrollTop = el.teleConsolePanel.scrollHeight;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function bindEvents() {
  el.projectSelect.addEventListener("change", () => {
    selectProject(el.projectSelect.value);
  });

  el.exportHtmlBtn.addEventListener("click", exportStandaloneHtml);

  el.codeTextarea.addEventListener("input", () => {
    updateLineNumbers(false);
    if (state.currentProject && state.activeFile) {
      state.currentProject.files[state.activeFile] = el.codeTextarea.value;
      if (!state.dirtyFiles.has(state.activeFile)) {
        state.dirtyFiles.add(state.activeFile);
        renderFileTabs();
      }
    }
  });

  el.codeTextarea.addEventListener("scroll", () => {
    el.lineNumbers.scrollTop = el.codeTextarea.scrollTop;
  });

  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveManualEdits();
    }
  });

  el.saveFileBtn.addEventListener("click", saveManualEdits);

  el.addFileBtn.addEventListener("click", () => {
    if (!state.currentProject) return;
    const name = prompt("Enter new file name (e.g. levels.js or boss.js):");
    if (!name) return;
    const clean = name.trim().replace(/^\/+/, "");
    if (!clean) return;
    state.currentProject.files[clean] = `// ${clean}\n`;
    state.activeFile = clean;
    state.dirtyFiles.add(clean);
    renderFileTabs();
    renderCodeEditor();
  });

  el.tabBtnCode.addEventListener("click", () => {
    el.tabBtnCode.classList.add("active");
    el.tabBtnArch.classList.remove("active");
    el.codeEditorView.classList.remove("hidden");
    el.fileTabsBar.classList.remove("hidden");
    el.archView.classList.add("hidden");
  });

  el.tabBtnArch.addEventListener("click", () => {
    el.tabBtnArch.classList.add("active");
    el.tabBtnCode.classList.remove("active");
    el.archView.classList.remove("hidden");
    el.codeEditorView.classList.add("hidden");
    el.fileTabsBar.classList.add("hidden");
  });

  el.teleBtnControls.addEventListener("click", () => {
    el.teleBtnControls.classList.add("active");
    el.teleBtnConsole.classList.remove("active");
    el.teleControlsPanel.classList.remove("hidden");
    el.teleConsolePanel.classList.add("hidden");
  });

  el.teleBtnConsole.addEventListener("click", () => {
    el.teleBtnConsole.classList.add("active");
    el.teleBtnControls.classList.remove("active");
    el.teleConsolePanel.classList.remove("hidden");
    el.teleControlsPanel.classList.add("hidden");
  });

  el.clearConsoleBtn.addEventListener("click", clearConsoleLogs);
  el.reloadPreviewBtn.addEventListener("click", reloadPreview);

  el.fullscreenPreviewBtn.addEventListener("click", () => {
    if (el.previewStage.requestFullscreen) {
      el.previewStage.requestFullscreen();
    }
  });

  el.runAgentBtn.addEventListener("click", () => runCodingAgent());
  el.agentPromptInput.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      runCodingAgent();
    }
  });

  el.stopAgentBtn.addEventListener("click", () => {
    if (state.abortController) {
      state.abortController.abort();
    }
  });

  el.clearChatBtn.addEventListener("click", () => {
    el.agentFeed.innerHTML = "";
  });

  document.querySelectorAll(".tpl-chip").forEach((chip) => {
    chip.addEventListener("click", async () => {
      if (state.isAgentRunning) return;
      const isNew = chip.getAttribute("data-new") === "true";
      const promptText = chip.getAttribute("data-prompt");
      if (isNew) {
        const title = chip.getAttribute("data-title") || "New 2D Game";
        const genre = chip.getAttribute("data-genre") || "2D Arcade";
        const res = await fetch("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: title, genre })
        });
        if (res.ok) {
          const data = await res.json();
          await loadProjectsList();
          await selectProject(data.project.id);
          runCodingAgent(promptText);
        }
      } else {
        runCodingAgent(promptText);
      }
    });
  });

  el.newProjectBtn.addEventListener("click", () => {
    el.newProjectModal.classList.remove("hidden");
  });

  el.closeModalBtn.addEventListener("click", () => {
    el.newProjectModal.classList.add("hidden");
  });

  el.createBlankOnlyBtn.addEventListener("click", async () => {
    const name = el.newProjNameInput.value.trim() || "New 2D Game";
    const genre = el.newProjGenreInput.value;
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, genre })
    });
    if (res.ok) {
      const data = await res.json();
      el.newProjectModal.classList.add("hidden");
      await loadProjectsList();
      await selectProject(data.project.id);
    }
  });

  el.createAndBuildBtn.addEventListener("click", async () => {
    const name = el.newProjNameInput.value.trim() || "New 2D Game";
    const genre = el.newProjGenreInput.value;
    const promptText = el.newProjPromptInput.value.trim();
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, genre })
    });
    if (res.ok) {
      const data = await res.json();
      el.newProjectModal.classList.add("hidden");
      await loadProjectsList();
      await selectProject(data.project.id);
      if (promptText) {
        runCodingAgent(promptText);
      }
    }
  });

  el.autoFixErrorBtn.addEventListener("click", () => {
    if (!state.lastDetectedError || state.isAgentRunning) return;
    const err = state.lastDetectedError;
    const fixPrompt = `Fix this error in the 2D game project:\nFile: ${err.filename || err.file || "game.js"}${
      err.lineno ? ` (Line ${err.lineno})` : ""
    }\nError: ${err.message}\n${
      err.stack || err.detail ? `Details:\n${err.stack || err.detail}\n` : ""
    }Inspect the file with read_file, fix the bug using edit_file or write_file, and verify with validate_project.`;
    hideErrorBanner();
    runCodingAgent(fixPrompt, "fixer");
  });

  window.addEventListener("message", (e) => {
    const msg = e.data;
    if (!msg || msg.source !== "deepseek-2d-preview") return;
    if (!state.currentProject || msg.projectId !== state.currentProject.id) return;

    if (msg.type === "fps" && msg.payload) {
      el.fpsBadge.textContent = `${msg.payload.fps} FPS`;
    } else if (msg.type === "console" && msg.payload) {
      addConsoleLine(msg.payload.level || "log", msg.payload.text || "");
    } else if (msg.type === "runtime_error" && msg.payload) {
      const p = msg.payload;
      const errText = `${p.filename || "game.js"}:${p.lineno || "?"} — ${p.message}`;
      addConsoleLine("error", errText);
      showErrorBanner(errText, p);
    }
  });
}

initStudio();
