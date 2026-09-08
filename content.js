let floatingWindow = null;
let conversationHistory = [];
let currentSelectedText = "";
let currentRange = null;
let knowledgeBase = {};
let anchorMap = {};
let currentSessionTokens = 0;

// marked.js通过manifest的content_scripts注入，无需在这里加载

function trackEvent(eventName, eventData) {
  chrome.runtime.sendMessage({ action: "trackEvent", event: eventName, data: eventData || {} });
}

// 初始化
chrome.storage.local.get(["knowledgeBase", "anchorMap"], (result) => {
  if (result.knowledgeBase) knowledgeBase = result.knowledgeBase;
  if (result.anchorMap) anchorMap = result.anchorMap;
  setTimeout(restoreAnchors, 1000);
});

async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["apiKey", "baseUrl", "model", "templates"], (result) => {
      resolve({
        apiKey: result.apiKey || "",
        baseUrl: result.baseUrl || "https://api.deepseek.com",
        model: result.model || "deepseek-chat",
        templates: result.templates || [
          "请简洁解释以下内容，如涉及专业术语请说明来源：",
          "请用简单的语言解释以下概念，并举一个例子：",
          "请分析以下内容的核心含义："
        ]
      });
    });
  });
}

function saveKnowledgeBase() { chrome.storage.local.set({ knowledgeBase }); }
function saveAnchorMap() { chrome.storage.local.set({ anchorMap }); }

// 渲染markdown，如果marked还没加载就降级用换行替换
function renderMarkdown(text) {
  try {
    if (window.marked) {
      return window.marked.parse(text);
    }
  } catch (e) {}
  return text.replace(/\n/g, "<br>").replace(/\*\*(.*?)\*\*/g, "<b>$1</b>");
}

// 导出知识库
function exportKnowledgeBase() {
  chrome.storage.local.get(["knowledgeBase"], (result) => {
    knowledgeBase = result.knowledgeBase || {};
    const keys = Object.keys(knowledgeBase);
    if (keys.length === 0) { alert("知识库为空"); return; }

    let md = "# AI 阅读知识库\n\n导出时间：" + new Date().toLocaleString() + "\n\n---\n\n";
    keys.forEach((key, i) => {
      const record = knowledgeBase[key];
      md += `## ${i + 1}. ${key}\n\n`;
      md += `> 保存于：${record.savedAt || "未知"} | Token：${record.tokenCost || 0}\n\n`;
      (record.history || []).forEach(m => {
        if (m.role === "user") md += `**问：** ${m.content}\n\n`;
        else if (m.role === "assistant") md += `**答：** ${m.content}\n\n`;
      });
      md += "---\n\n";
    });

    const base64 = btoa(unescape(encodeURIComponent(md)));
    const dataUrl = "data:text/markdown;charset=utf-8;base64," + base64;
    chrome.runtime.sendMessage({ action: "download_md", url: dataUrl, filename: "AI知识库-" + new Date().toISOString().slice(0, 10) + ".md" });
    trackEvent("kb_export", { count: keys.length });
  });
}

function deleteKbRecord(key) {
  delete knowledgeBase[key];
  delete anchorMap[key];
  chrome.storage.local.set({ knowledgeBase, anchorMap });
  document.querySelectorAll(".ai-reader-anchor").forEach(anchor => {
    if (anchor.dataset.key === key) {
      const parent = anchor.parentNode;
      while (anchor.firstChild) parent.insertBefore(anchor.firstChild, anchor);
      parent.removeChild(anchor);
    }
  });
}

function sendMsgToBackground(msg, callback, retries = 3) {
  chrome.runtime.sendMessage(msg, (response) => {
    if (chrome.runtime.lastError) {
      if (retries > 0) setTimeout(() => sendMsgToBackground(msg, callback, retries - 1), 500);
      else callback({ success: false, error: "插件后台无响应，请刷新页面后重试" });
      return;
    }
    callback(response);
  });
}

chrome.runtime.onMessage.addListener((request) => {
  if (request.action === "showFloatingWindow") {
    currentSelectedText = request.selectedText;
    saveSelectionRange();
    showModeSelector(currentSelectedText);
    trackEvent("word_select", { length: currentSelectedText.length });
  }
});

function saveSelectionRange() {
  const selection = window.getSelection();
  if (selection && selection.rangeCount > 0) currentRange = selection.getRangeAt(0).cloneRange();
}

// ============ 模式选择界面 ============
async function showModeSelector(selectedText) {
  removeFloatingWindow();
  const settings = await getSettings();
  floatingWindow = document.createElement("div");
  floatingWindow.id = "ai-reader-float";

  const preview = selectedText.length > 60 ? selectedText.slice(0, 60) + "..." : selectedText;
  const templateOptions = settings.templates.map((t, i) =>
    `<div class="ai-template-option" data-index="${i}">${t}</div>`
  ).join("");

  floatingWindow.innerHTML = `
    <div class="ai-float-header">
      <span class="ai-float-title">AI 解释</span>
      <div class="ai-float-actions">
        <button class="ai-btn-feedback">反馈</button>
        <button class="ai-btn-close">✕</button>
      </div>
    </div>
    <div class="ai-float-selected-text">"${preview}"</div>
    <div class="ai-mode-selector">
      <div class="ai-mode-label">选择提问方式</div>
      <div class="ai-mode-tabs">
        <button class="ai-mode-tab active" data-mode="template">模板提问</button>
        <button class="ai-mode-tab" data-mode="custom">自主提问</button>
      </div>
      <div id="ai-template-area">${templateOptions}</div>
      <div id="ai-custom-area" style="display:none;">
        <textarea id="ai-custom-input" placeholder="输入你的问题...&#10;Shift+Enter 换行，Enter 发送" rows="3"></textarea>
        <button id="ai-custom-send">发送</button>
      </div>
    </div>
    <div class="ai-resizer"></div>
  `;

  floatingWindow.style.cssText = "position:fixed;top:80px;right:20px;width:340px;min-height:100px;z-index:999999;";
  document.body.appendChild(floatingWindow);
  makeDraggable(floatingWindow);
  makeResizable(floatingWindow);
  bindModeSelectorEvents(selectedText, settings);
}

function bindModeSelectorEvents(selectedText, settings) {
  floatingWindow.querySelector(".ai-btn-close").onclick = removeFloatingWindow;
  floatingWindow.querySelector(".ai-btn-feedback").onclick = showFeedback;

  floatingWindow.querySelectorAll(".ai-mode-tab").forEach(tab => {
    tab.onclick = () => {
      floatingWindow.querySelectorAll(".ai-mode-tab").forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      const mode = tab.dataset.mode;
      floatingWindow.querySelector("#ai-template-area").style.display = mode === "template" ? "" : "none";
      floatingWindow.querySelector("#ai-custom-area").style.display = mode === "custom" ? "" : "none";
    };
  });

  floatingWindow.querySelectorAll(".ai-template-option").forEach(opt => {
    opt.onclick = () => {
      const template = settings.templates[parseInt(opt.dataset.index)];
      switchToChat(selectedText);
      trackEvent("template_use", { text: template.slice(0, 30) });
      sendMessage(template + "\n\"" + selectedText + "\"", true);
    };
  });

  const customInput = floatingWindow.querySelector("#ai-custom-input");
  floatingWindow.querySelector("#ai-custom-send").onclick = () => {
    const text = customInput.value.trim();
    if (text) {
      switchToChat(selectedText);
      trackEvent("question_mode", { mode: "custom" });
      sendMessage(text + "\n\n参考内容：\"" + selectedText + "\"", false);
    }
  };

  // 修复：Enter发送，Shift+Enter换行
  customInput.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      floatingWindow.querySelector("#ai-custom-send").click();
    }
  };
}

// ============ 聊天界面 ============
function switchToChat(selectedText) {
  conversationHistory = [];
  currentSessionTokens = 0;
  const preview = selectedText.length > 60 ? selectedText.slice(0, 60) + "..." : selectedText;
  const currentWidth = floatingWindow.style.width;
  const currentTop = floatingWindow.style.top;
  const currentRight = floatingWindow.style.right;

  floatingWindow.innerHTML = `
    <div class="ai-float-header">
      <span class="ai-float-title">AI 解释</span>
      <div class="ai-float-actions">
        <button class="ai-btn-feedback">反馈</button>
        <button class="ai-btn-minimize">─</button>
        <button class="ai-btn-close">✕</button>
      </div>
    </div>
    <div class="ai-float-selected-text">"${preview}"</div>
    <div class="ai-float-messages" id="ai-messages"></div>
    <div class="ai-float-input-area">
      <textarea id="ai-input" placeholder="继续追问...&#10;Shift+Enter 换行，Enter 发送" rows="2"></textarea>
      <button id="ai-send">发送</button>
    </div>
    <div class="ai-float-footer">
      <button class="ai-btn-clear-chat">清空</button>
      <button class="ai-btn-save-kb">存知识库</button>
      <button class="ai-btn-add-anchor">加下划线</button>
      <button class="ai-btn-save-both">两者都要</button>
    </div>
    <div class="ai-resizer"></div>
  `;

  floatingWindow.style.cssText = `position:fixed;top:${currentTop};right:${currentRight};width:${currentWidth};min-height:100px;z-index:999999;`;
  makeDraggable(floatingWindow);
  makeResizable(floatingWindow);
  bindChatEvents();
}

function bindChatEvents() {
  floatingWindow.querySelector(".ai-btn-close").onclick = removeFloatingWindow;
  floatingWindow.querySelector(".ai-btn-feedback").onclick = showFeedback;
  floatingWindow.querySelector(".ai-btn-minimize").onclick = () => {
    const els = floatingWindow.querySelectorAll(".ai-float-selected-text,.ai-float-messages,.ai-float-input-area,.ai-float-footer");
    els.forEach(el => { el.style.display = el.style.display === "none" ? "" : "none"; });
  };

  const aiInput = floatingWindow.querySelector("#ai-input");
  floatingWindow.querySelector("#ai-send").onclick = () => {
    const text = aiInput.value.trim();
    if (text) { sendMessage(text, false); aiInput.value = ""; }
  };
  // 修复：Enter发送，Shift+Enter换行
  aiInput.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      floatingWindow.querySelector("#ai-send").click();
    }
  };

  floatingWindow.querySelector(".ai-btn-clear-chat").onclick = () => {
    conversationHistory = [];
    currentSessionTokens = 0;
    document.getElementById("ai-messages").innerHTML = "";
    appendMessage("system", "对话已清空");
    trackEvent("chat_clear", {});
  };

  floatingWindow.querySelector(".ai-btn-save-kb").onclick = () => showSaveDialog(true, false);
  floatingWindow.querySelector(".ai-btn-add-anchor").onclick = () => saveRecord(false, true, conversationHistory);
  floatingWindow.querySelector(".ai-btn-save-both").onclick = () => showSaveDialog(true, true);
}

// ============ 选择性保存对话弹窗 ============
function showSaveDialog(saveKb, addAnchor) {
  if (conversationHistory.length === 0) { appendMessage("system", "还没有对话内容"); return; }

  const msgs = floatingWindow.querySelector("#ai-messages");
  const existing = floatingWindow.querySelector(".ai-save-dialog");
  if (existing) existing.remove();

  const dialog = document.createElement("div");
  dialog.className = "ai-save-dialog";
  dialog.innerHTML = `
    <div class="ai-save-dialog-title">选择要保存的内容</div>
    <div class="ai-save-dialog-tip">勾选需要保存的对话，不勾选的不会存入知识库</div>
    <div class="ai-save-msg-list">
      ${conversationHistory.filter(m => m.role !== "system").map((m, i) => `
        <label class="ai-save-msg-item">
          <input type="checkbox" data-index="${i}" checked>
          <span class="ai-save-msg-role">${m.role === "user" ? "问" : "答"}</span>
          <span class="ai-save-msg-content">${m.content.slice(0, 60)}${m.content.length > 60 ? "..." : ""}</span>
        </label>
      `).join("")}
    </div>
    <div class="ai-save-dialog-btns">
      <button class="ai-save-cancel">取消</button>
      <button class="ai-save-confirm">确认保存</button>
    </div>
  `;

  floatingWindow.querySelector(".ai-float-footer").insertAdjacentElement("beforebegin", dialog);

  dialog.querySelector(".ai-save-cancel").onclick = () => dialog.remove();
  dialog.querySelector(".ai-save-confirm").onclick = () => {
    const checked = [...dialog.querySelectorAll("input[type=checkbox]:checked")].map(cb => parseInt(cb.dataset.index));
    const filtered = conversationHistory.filter(m => m.role !== "system");
    const selectedHistory = checked.map(i => filtered[i]).filter(Boolean);
    if (selectedHistory.length === 0) { appendMessage("system", "请至少勾选一条内容"); return; }
    dialog.remove();
    saveRecord(saveKb, addAnchor, selectedHistory);
  };
}

// ============ 发送消息 ============
async function sendMessage(userMessage, isHidden) {
  const settings = await getSettings();
  if (!settings.apiKey) { appendMessage("system", "请先点击插件图标，填入API Key"); return; }

  conversationHistory.push({ role: "user", content: userMessage });
  if (!isHidden) appendMessage("user", userMessage);
  const loadingEl = appendMessage("assistant", "思考中...");

  // system prompt强制格式化输出
  const messages = [
    {
      role: "system",
      content: "你是一个帮助用户理解阅读内容的AI助手。回复要求：1. 简洁清晰，控制在200字以内 2. 分点时每点单独一行，用数字序号或短横线开头 3. 专业术语需说明来源 4. 禁止输出HTML标签"
    },
    ...conversationHistory
  ];

  sendMsgToBackground({
    action: "callDeepSeek",
    messages,
    apiKey: settings.apiKey,
    baseUrl: settings.baseUrl,
    model: settings.model
  }, (response) => {
    loadingEl.remove();
    if (response && response.success) {
      const replyText = typeof response.data === "string" ? response.data : response.data.content;
      const tokens = response.data.tokens || 0;
      currentSessionTokens += tokens;
      conversationHistory.push({ role: "assistant", content: replyText });
      appendMessage("assistant", replyText);
      trackEvent("api_call", { rounds: conversationHistory.filter(m => m.role === "user").length, tokens });
    } else {
      appendMessage("system", "请求失败：" + (response ? response.error : "未知错误"));
    }
  });
}

function appendMessage(role, content) {
  const messagesEl = document.getElementById("ai-messages");
  const msgEl = document.createElement("div");
  msgEl.className = "ai-msg ai-msg-" + role;
  if (role === "assistant") {
    msgEl.innerHTML = renderMarkdown(content);
  } else {
    msgEl.textContent = content;
  }
  messagesEl.appendChild(msgEl);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return msgEl;
}

// ============ 保存逻辑 ============
function saveRecord(saveKb, addAnchor, historyToSave) {
  if (saveKb) {
    knowledgeBase[currentSelectedText] = {
      history: historyToSave,
      savedAt: new Date().toLocaleString(),
      tokenCost: currentSessionTokens
    };
    saveKnowledgeBase();
    trackEvent("kb_save", { type: addAnchor ? "both" : "kb_only" });

    // 同步更新页面上已有锚点的hasKb状态
    document.querySelectorAll(".ai-reader-anchor").forEach(anchor => {
      if (anchor.dataset.key === currentSelectedText) {
        anchor.dataset.hasKb = "1";
        anchor.title = "点击查看知识库";
      }
    });
    // 同步更新anchorMap
    if (anchorMap[currentSelectedText]) {
      anchorMap[currentSelectedText].hasKb = true;
      saveAnchorMap();
    }
  }

  if (addAnchor) {
    if (!currentRange) {
      if (saveKb) appendMessage("system", "已存知识库，但无法添加锚点（选区已失效）");
      else appendMessage("system", "无法添加锚点（选区已失效）");
      return;
    }
    const anchor = createAnchorEl(currentSelectedText, saveKb);
    try {
      currentRange.surroundContents(anchor);
      anchorMap[currentSelectedText] = { hasKb: saveKb };
      saveAnchorMap();
      trackEvent("anchor_add", { withKb: saveKb });
      if (!saveKb) appendMessage("system", "✓ 已添加下划线");
      else removeFloatingWindow();
    } catch (e) {
      appendMessage("system", "锚点添加失败（选区跨越多个元素）");
    }
    return;
  }
  if (saveKb) appendMessage("system", "✓ 已保存到知识库");
}

function createAnchorEl(key, hasKb) {
  // 无论传入的hasKb是什么，都以知识库实际数据为准
  const actualHasKb = hasKb || !!knowledgeBase[key];
  const anchor = document.createElement("span");
  anchor.className = "ai-reader-anchor";
  anchor.dataset.key = key;
  anchor.dataset.hasKb = actualHasKb ? "1" : "0";
  anchor.title = actualHasKb ? "点击查看知识库" : "已标记";
  anchor.onclick = (e) => {
    e.stopPropagation();
    const saved = knowledgeBase[anchor.dataset.key];
    // 点击时重新检查知识库，不依赖data-hasKb缓存
    if (saved) {
      anchor.dataset.hasKb = "1";
      trackEvent("anchor_click", { hasKb: true, tokensSaved: saved.tokenCost || 0 });
      showFromKnowledge(anchor.dataset.key, saved);
    } else {
      trackEvent("anchor_click", { hasKb: false, tokensSaved: 0 });
      currentSelectedText = anchor.dataset.key;
      showModeSelector(anchor.dataset.key);
    }
  };
  return anchor;
}

// ============ 知识库查看 ============
function showFromKnowledge(key, record) {
  removeFloatingWindow();
  conversationHistory = [...record.history];
  currentSelectedText = key;
  currentSessionTokens = 0;

  floatingWindow = document.createElement("div");
  floatingWindow.id = "ai-reader-float";
  const preview = key.length > 60 ? key.slice(0, 60) + "..." : key;
  const historyHTML = record.history.map(m => {
    if (m.role === "assistant") return `<div class="ai-msg ai-msg-assistant">${renderMarkdown(m.content)}</div>`;
    return `<div class="ai-msg ai-msg-${m.role}">${m.content}</div>`;
  }).join("");

  floatingWindow.innerHTML = `
    <div class="ai-float-header">
      <span class="ai-float-title">📚 知识库</span>
      <div class="ai-float-actions">
        <button class="ai-btn-feedback">反馈</button>
        <button class="ai-btn-minimize">─</button>
        <button class="ai-btn-close">✕</button>
      </div>
    </div>
    <div class="ai-float-selected-text">"${preview}"</div>
    <div class="ai-float-meta">保存于 ${record.savedAt} · ${record.history.filter(m=>m.role==="assistant").length} 条回复 · Token：${record.tokenCost||0}</div>
    <div class="ai-float-messages" id="ai-messages">${historyHTML}</div>
    <div class="ai-float-input-area">
      <textarea id="ai-input" placeholder="继续追问...&#10;Shift+Enter 换行，Enter 发送" rows="2"></textarea>
      <button id="ai-send">发送</button>
    </div>
    <div class="ai-float-footer">
      <button class="ai-btn-export-kb">导出知识库</button>
      <button class="ai-btn-update-kb">更新记录</button>
      <button class="ai-btn-delete-knowledge">删除记录</button>
    </div>
    <div class="ai-resizer"></div>
  `;

  floatingWindow.style.cssText = "position:fixed;top:80px;right:20px;width:340px;min-height:100px;z-index:999999;";
  document.body.appendChild(floatingWindow);
  makeDraggable(floatingWindow);
  makeResizable(floatingWindow);

  setTimeout(() => {
    const msgs = document.getElementById("ai-messages");
    if (msgs) msgs.scrollTop = msgs.scrollHeight;
  }, 50);

  floatingWindow.querySelector(".ai-btn-close").onclick = removeFloatingWindow;
  floatingWindow.querySelector(".ai-btn-feedback").onclick = showFeedback;
  floatingWindow.querySelector(".ai-btn-minimize").onclick = () => {
    const els = floatingWindow.querySelectorAll(".ai-float-selected-text,.ai-float-meta,.ai-float-messages,.ai-float-input-area,.ai-float-footer");
    els.forEach(el => { el.style.display = el.style.display === "none" ? "" : "none"; });
  };

  const aiInput = floatingWindow.querySelector("#ai-input");
  floatingWindow.querySelector("#ai-send").onclick = () => {
    const text = aiInput.value.trim();
    if (text) { sendMessage(text, false); aiInput.value = ""; }
  };
  aiInput.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); floatingWindow.querySelector("#ai-send").click(); }
  };

  floatingWindow.querySelector(".ai-btn-export-kb").onclick = exportKnowledgeBase;
  floatingWindow.querySelector(".ai-btn-update-kb").onclick = () => {
    knowledgeBase[key] = {
      history: conversationHistory.filter(m => m.role !== "system"),
      savedAt: new Date().toLocaleString(),
      tokenCost: (record.tokenCost || 0) + currentSessionTokens
    };
    saveKnowledgeBase();
    trackEvent("kb_update", { key: key.slice(0, 30) });
    appendMessage("system", "✓ 知识库已更新");
  };
  floatingWindow.querySelector(".ai-btn-delete-knowledge").onclick = () => {
    deleteKbRecord(key);
    removeFloatingWindow();
  };
}

// ============ 反馈界面 ============
function showFeedback() {
  removeFloatingWindow();
  floatingWindow = document.createElement("div");
  floatingWindow.id = "ai-reader-float";
  floatingWindow.innerHTML = `
    <div class="ai-float-header">
      <span class="ai-float-title">反馈建议</span>
      <div class="ai-float-actions"><button class="ai-btn-close">✕</button></div>
    </div>
    <div class="ai-feedback-body">
      <div class="ai-feedback-tip">你的反馈对我很重要，帮助我把这个工具做得更好。</div>
      <div class="ai-feedback-item">
        <div class="ai-feedback-label">📱 加微信交流</div>
        <div class="ai-wechat">ChatGPT_R1</div>
        <div class="ai-feedback-sub">加好友时备注「AI插件反馈」</div>
      </div>
      <div class="ai-feedback-divider"></div>
      <div class="ai-feedback-item">
        <div class="ai-feedback-label">📝 快速留言</div>
        <textarea id="ai-feedback-text" placeholder="遇到了什么问题？有什么建议？" rows="4"></textarea>
        <button id="ai-feedback-send">提交反馈</button>
      </div>
      <div class="ai-feedback-thanks" id="ai-feedback-thanks" style="display:none;">✓ 感谢你的反馈！</div>
    </div>
    <div class="ai-resizer"></div>
  `;
  floatingWindow.style.cssText = "position:fixed;top:80px;right:20px;width:320px;z-index:999999;";
  document.body.appendChild(floatingWindow);
  makeDraggable(floatingWindow);
  makeResizable(floatingWindow);

  floatingWindow.querySelector(".ai-btn-close").onclick = removeFloatingWindow;
  floatingWindow.querySelector("#ai-feedback-send").onclick = () => {
    const text = floatingWindow.querySelector("#ai-feedback-text").value.trim();
    if (!text) return;
    trackEvent("feedback", { content: text.slice(0, 200) });
    floatingWindow.querySelector("#ai-feedback-thanks").style.display = "block";
    setTimeout(removeFloatingWindow, 1500);
  };
}

function removeFloatingWindow() {
  if (floatingWindow) { floatingWindow.remove(); floatingWindow = null; }
}

// ============ 拖拽 ============
function makeDraggable(el) {
  const header = el.querySelector(".ai-float-header");
  let isDragging = false, startX, startY, startRight, startTop;
  const onMove = (e) => {
    if (!isDragging) return;
    el.style.right = (startRight - (e.clientX - startX)) + "px";
    el.style.top = (startTop + (e.clientY - startY)) + "px";
  };
  const onUp = () => { isDragging = false; };
  header.addEventListener("mousedown", (e) => {
    if (e.target.tagName === "BUTTON") return;
    isDragging = true;
    startX = e.clientX; startY = e.clientY;
    startRight = parseInt(el.style.right) || 20;
    startTop = parseInt(el.style.top) || 80;
    e.preventDefault();
  });
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onUp);
}

// ============ 调整大小 ============
function makeResizable(el) {
  const resizer = el.querySelector(".ai-resizer");
  if (!resizer) return;
  let isResizing = false, startX, startY, startW, startH;
  const onMove = (e) => {
    if (!isResizing) return;
    el.style.width = Math.max(280, startW + (e.clientX - startX)) + "px";
    el.style.height = Math.max(200, startH + (e.clientY - startY)) + "px";
    const msgs = el.querySelector(".ai-float-messages");
    if (msgs) msgs.style.maxHeight = (Math.max(200, startH + (e.clientY - startY)) - 200) + "px";
  };
  const onUp = () => { isResizing = false; };
  resizer.addEventListener("mousedown", (e) => {
    isResizing = true;
    startX = e.clientX; startY = e.clientY;
    startW = el.offsetWidth; startH = el.offsetHeight;
    e.preventDefault(); e.stopPropagation();
  });
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onUp);
}

// ============ 下划线持久化 ============
function restoreAnchors() {
  const allKeys = [...new Set([...Object.keys(knowledgeBase), ...Object.keys(anchorMap)])];
  allKeys.forEach(key => {
    if (document.querySelector(`.ai-reader-anchor[data-key="${CSS.escape(key)}"]`)) return;
    highlightKey(key);
  });
}

function highlightKey(key) {
  if (!key || key.length < 2) return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest("#ai-reader-float, .ai-reader-anchor, script, style, textarea, input")) return NodeFilter.FILTER_REJECT;
      return node.textContent.includes(key) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });
  const node = walker.nextNode();
  if (!node) return;
  const idx = node.textContent.indexOf(key);
  if (idx === -1) return;
  try {
    const range = document.createRange();
    range.setStart(node, idx);
    range.setEnd(node, idx + key.length);
    const hasKb = !!knowledgeBase[key];
    const anchor = createAnchorEl(key, hasKb);
    range.surroundContents(anchor);
  } catch (e) {}
}
