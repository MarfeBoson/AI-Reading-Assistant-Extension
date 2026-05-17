let floatingWindow = null;
let conversationHistory = [];
let currentSelectedText = "";
let currentRange = null;
let knowledgeBase = {};
let currentSessionTokens = 0;

// 事件监听器清理列表，防止内存泄漏
let globalListeners = [];
function addGlobalListener(type, fn) {
  document.addEventListener(type, fn);
  globalListeners.push({ type, fn });
}

function trackEvent(eventName, eventData) {
  chrome.runtime.sendMessage({ action: "trackEvent", event: eventName, data: eventData || {} });
}

// 初始化
chrome.storage.local.get(["knowledgeBase"], (result) => {
  if (result.knowledgeBase) {
    knowledgeBase = result.knowledgeBase;
    setTimeout(restoreAnchors, 800);
  }
});

async function getApiKey() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["apiKey"], (result) => resolve(result.apiKey || ""));
  });
}

async function getTemplates() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["templates"], (result) => {
      resolve(result.templates || [
        "请简洁解释以下内容，如涉及专业术语请说明来源：",
        "请用简单的语言解释以下概念，并举一个例子：",
        "请分析以下内容的核心含义："
      ]);
    });
  });
}

function saveKnowledgeBase() {
  chrome.storage.local.set({ knowledgeBase });
}

// ============ 导出Markdown ============
function exportKnowledgeBase() {
  // 每次导出前强制从storage读取最新数据，不依赖内存变量
  chrome.storage.local.get(["knowledgeBase"], (result) => {
    // 同步更新内存变量
    knowledgeBase = result.knowledgeBase || {};
    const kb = knowledgeBase;
    const keys = Object.keys(kb);
    if (keys.length === 0) {
      alert("知识库为空，没有可导出的数据");
      return;
    }

    let md = "# AI 阅读知识库\n\n导出时间：" + new Date().toLocaleString() + "\n\n---\n\n";
    keys.forEach((key, i) => {
      const record = kb[key];
      md += `## ${i + 1}. ${key}\n\n`;
      md += `> 保存于：${record.savedAt || '未知时间'} | 消耗 Token：${record.tokenCost || 0}\n\n`;
      (record.history || []).forEach(msg => {
        if (msg.role === "user") md += `**问：** ${msg.content}\n\n`;
        else if (msg.role === "assistant") md += `**答：** ${msg.content}\n\n`;
      });
      md += "---\n\n";
    });

    const base64Content = btoa(unescape(encodeURIComponent(md)));
    const dataUrl = "data:text/markdown;charset=utf-8;base64," + base64Content;
    const filename = "AI知识库导出-" + new Date().toISOString().slice(0, 10) + ".md";
    chrome.runtime.sendMessage({ action: "download_md", url: dataUrl, filename });
    trackEvent("kb_export", { count: keys.length });
  });
}

// ============ 删除知识库记录 + 同步移除页面锚点 ============
function deleteKbRecord(key) {
  // 同步删除内存变量
  delete knowledgeBase[key];
  // 强制覆盖写入storage，确保彻底清除
  chrome.storage.local.set({ knowledgeBase }, () => {
    console.log("知识库已删除：", key, "剩余条数：", Object.keys(knowledgeBase).length);
  });
  // 移除页面上所有匹配的锚点
  document.querySelectorAll(".ai-reader-anchor").forEach(anchor => {
    if (anchor.dataset.key === key) {
      const parent = anchor.parentNode;
      while (anchor.firstChild) parent.insertBefore(anchor.firstChild, anchor);
      parent.removeChild(anchor);
    }
  });
}

function sendMessageToBackground(msg, callback, retries = 3) {
  chrome.runtime.sendMessage(msg, (response) => {
    if (chrome.runtime.lastError) {
      if (retries > 0) setTimeout(() => sendMessageToBackground(msg, callback, retries - 1), 500);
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
  const templates = await getTemplates();
  floatingWindow = document.createElement("div");
  floatingWindow.id = "ai-reader-float";

  const preview = selectedText.length > 60 ? selectedText.slice(0, 60) + "..." : selectedText;
  const templateOptions = templates.map((t, i) =>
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
        <textarea id="ai-custom-input" placeholder="输入你的问题..." rows="3"></textarea>
        <button id="ai-custom-send">发送</button>
      </div>
    </div>
    <div class="ai-resizer"></div>
  `;

  floatingWindow.style.cssText = "position:fixed;top:80px;right:20px;width:340px;min-height:100px;z-index:999999;";
  document.body.appendChild(floatingWindow);
  makeDraggable(floatingWindow);
  makeResizable(floatingWindow);
  bindModeSelectorEvents(selectedText, templates);
}

function bindModeSelectorEvents(selectedText, templates) {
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
      const template = templates[parseInt(opt.dataset.index)];
      switchToChat(selectedText);
      trackEvent("template_use", { text: template.slice(0, 30) });
      sendMessage(template + "\n\"" + selectedText + "\"", true);
    };
  });

  floatingWindow.querySelector("#ai-custom-send").onclick = () => {
    const input = floatingWindow.querySelector("#ai-custom-input");
    const text = input.value.trim();
    if (text) {
      switchToChat(selectedText);
      trackEvent("question_mode", { mode: "custom" });
      sendMessage(text + "\n\n参考内容：\"" + selectedText + "\"", false);
    }
  };

  floatingWindow.querySelector("#ai-custom-input").onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); floatingWindow.querySelector("#ai-custom-send").click(); }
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
      <textarea id="ai-input" placeholder="继续追问..." rows="2"></textarea>
      <button id="ai-send">发送</button>
    </div>
    <div class="ai-float-footer">
      <button class="ai-btn-clear-chat">清空对话</button>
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
  floatingWindow.querySelector("#ai-send").onclick = () => {
    const input = floatingWindow.querySelector("#ai-input");
    const text = input.value.trim();
    if (text) { sendMessage(text, false); input.value = ""; }
  };
  floatingWindow.querySelector("#ai-input").onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); floatingWindow.querySelector("#ai-send").click(); }
  };
  floatingWindow.querySelector(".ai-btn-clear-chat").onclick = () => {
    conversationHistory = [];
    currentSessionTokens = 0;
    document.getElementById("ai-messages").innerHTML = "";
    appendMessage("system", "对话已清空");
    trackEvent("chat_clear", {});
  };
  floatingWindow.querySelector(".ai-btn-save-kb").onclick = () => saveRecord(true, false);
  floatingWindow.querySelector(".ai-btn-add-anchor").onclick = () => saveRecord(false, true);
  floatingWindow.querySelector(".ai-btn-save-both").onclick = () => saveRecord(true, true);
}

// ============ 发送消息 ============
async function sendMessage(userMessage, isHidden) {
  const currentApiKey = await getApiKey();
  if (!currentApiKey) { appendMessage("system", "请先点击插件图标，填入DeepSeek API Key"); return; }

  conversationHistory.push({ role: "user", content: userMessage });
  if (!isHidden) appendMessage("user", userMessage);
  const loadingEl = appendMessage("assistant", "思考中...");

  const messages = [
    { role: "system", content: "你是一个帮助用户理解阅读内容的AI助手。解释要简洁清晰，专业术语需说明来源，回复控制在200字以内。" },
    ...conversationHistory
  ];

  sendMessageToBackground({ action: "callDeepSeek", messages, apiKey: currentApiKey }, (response) => {
    loadingEl.remove();
    if (response && response.success) {
      // 修复：background返回{content, tokens}对象，正确解构
      const replyText = response.data.content || response.data;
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
  msgEl.textContent = content;
  messagesEl.appendChild(msgEl);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return msgEl;
}

// ============ 保存逻辑 ============
function saveRecord(saveKb, addAnchor) {
  if (conversationHistory.length === 0) { appendMessage("system", "还没有对话内容"); return; }

  if (saveKb) trackEvent("kb_save", { type: addAnchor ? "both" : "kb_only" });
  if (addAnchor) trackEvent("anchor_add", { withKb: saveKb });

  if (saveKb) {
    knowledgeBase[currentSelectedText] = {
      history: conversationHistory.filter(m => m.role !== "system"),
      savedAt: new Date().toLocaleString(),
      tokenCost: currentSessionTokens
    };
    saveKnowledgeBase();
  }

  if (addAnchor) {
    if (!currentRange) {
      appendMessage("system", saveKb ? "已存知识库，但无法添加锚点（选区已失效）" : "无法添加锚点（选区已失效）");
      return;
    }
    const anchor = createAnchorEl(currentSelectedText, saveKb);
    try {
      currentRange.surroundContents(anchor);
      if (!saveKb) appendMessage("system", "✓ 已添加下划线");
      else removeFloatingWindow();
    } catch (e) {
      appendMessage("system", saveKb ? "已存知识库，但锚点添加失败（选区跨越多个元素）" : "锚点添加失败");
    }
    return;
  }

  if (saveKb) appendMessage("system", "✓ 已保存到知识库");
}

// ============ 创建锚点元素（统一工厂，避免重复代码）============
function createAnchorEl(key, hasKb) {
  const anchor = document.createElement("span");
  anchor.className = "ai-reader-anchor";
  anchor.dataset.key = key;
  anchor.dataset.hasKb = hasKb ? "1" : "0";
  anchor.title = hasKb ? "点击查看知识库" : "已标记";
  anchor.onclick = (e) => {
    e.stopPropagation();
    const saved = knowledgeBase[anchor.dataset.key];
    trackEvent("anchor_click", { hasKb: anchor.dataset.hasKb === "1", tokensSaved: saved ? (saved.tokenCost || 0) : 0 });
    if (anchor.dataset.hasKb === "1" && saved) {
      showFromKnowledge(anchor.dataset.key, saved);
    } else {
      currentSelectedText = anchor.dataset.key;
      showModeSelector(anchor.dataset.key);
    }
  };
  return anchor;
}

// ============ 知识库查看界面 ============
function showFromKnowledge(key, record) {
  removeFloatingWindow();
  const cost = record.tokenCost || 0;
  conversationHistory = [...record.history];
  currentSelectedText = key;
  currentSessionTokens = 0;

  floatingWindow = document.createElement("div");
  floatingWindow.id = "ai-reader-float";
  const preview = key.length > 60 ? key.slice(0, 60) + "..." : key;
  const historyHTML = record.history.map(m =>
    `<div class="ai-msg ai-msg-${m.role}">${m.content}</div>`
  ).join("");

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
    <div class="ai-float-meta">保存于 ${record.savedAt} · ${record.history.filter(m => m.role === "assistant").length} 条回复 · Token 消耗：${cost}</div>
    <div class="ai-float-messages" id="ai-messages">${historyHTML}</div>
    <div class="ai-float-input-area">
      <textarea id="ai-input" placeholder="继续追问..." rows="2"></textarea>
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
  floatingWindow.querySelector("#ai-send").onclick = () => {
    const input = floatingWindow.querySelector("#ai-input");
    const text = input.value.trim();
    if (text) { sendMessage(text, false); input.value = ""; }
  };
  floatingWindow.querySelector("#ai-input").onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); floatingWindow.querySelector("#ai-send").click(); }
  };
  floatingWindow.querySelector(".ai-btn-export-kb").onclick = exportKnowledgeBase;
  floatingWindow.querySelector(".ai-btn-update-kb").onclick = () => {
    knowledgeBase[key] = {
      history: conversationHistory.filter(m => m.role !== "system"),
      savedAt: new Date().toLocaleString(),
      tokenCost: cost + currentSessionTokens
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
    floatingWindow.querySelector("#ai-feedback-text").value = "";
    floatingWindow.querySelector("#ai-feedback-thanks").style.display = "block";
    setTimeout(removeFloatingWindow, 1500);
  };
}

function removeFloatingWindow() {
  if (floatingWindow) { floatingWindow.remove(); floatingWindow = null; }
}

// ============ 拖拽（修复：用局部变量，不污染document） ============
function makeDraggable(el) {
  const header = el.querySelector(".ai-float-header");
  let isDragging = false, startX, startY, startRight, startTop;

  const onMouseMove = (e) => {
    if (!isDragging) return;
    el.style.right = (startRight - (e.clientX - startX)) + "px";
    el.style.top = (startTop + (e.clientY - startY)) + "px";
  };
  const onMouseUp = () => { isDragging = false; };

  header.addEventListener("mousedown", (e) => {
    if (e.target.tagName === "BUTTON") return;
    isDragging = true;
    startX = e.clientX; startY = e.clientY;
    startRight = parseInt(el.style.right) || 20;
    startTop = parseInt(el.style.top) || 80;
    e.preventDefault();
  });

  addGlobalListener("mousemove", onMouseMove);
  addGlobalListener("mouseup", onMouseUp);
}

// ============ resize（同上修复） ============
function makeResizable(el) {
  const resizer = el.querySelector(".ai-resizer");
  if (!resizer) return;
  let isResizing = false, startX, startY, startW, startH;

  const onMouseMove = (e) => {
    if (!isResizing) return;
    const newW = Math.max(280, startW + (e.clientX - startX));
    const newH = Math.max(200, startH + (e.clientY - startY));
    el.style.width = newW + "px";
    el.style.height = newH + "px";
    const msgs = el.querySelector(".ai-float-messages");
    if (msgs) msgs.style.maxHeight = (newH - 200) + "px";
  };
  const onMouseUp = () => { isResizing = false; };

  resizer.addEventListener("mousedown", (e) => {
    isResizing = true;
    startX = e.clientX; startY = e.clientY;
    startW = el.offsetWidth; startH = el.offsetHeight;
    e.preventDefault(); e.stopPropagation();
  });

  addGlobalListener("mousemove", onMouseMove);
  addGlobalListener("mouseup", onMouseUp);
}

// ============ 下划线持久化恢复（修复：用DOM Range而非innerHTML） ============
function restoreAnchors() {
  const keys = Object.keys(knowledgeBase);
  if (keys.length === 0) return;

  keys.forEach(key => {
    // 跳过已经有锚点的key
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
      if (parent.closest("#ai-reader-float, .ai-reader-anchor, script, style, textarea, input")) {
        return NodeFilter.FILTER_REJECT;
      }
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
    const anchor = createAnchorEl(key, !!knowledgeBase[key]);
    range.surroundContents(anchor);
  } catch (e) {
    // 跨节点等异常情况静默忽略
  }
}
