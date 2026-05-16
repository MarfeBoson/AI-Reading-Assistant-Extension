let floatingWindow = null;
let conversationHistory = [];
let currentSelectedText = "";
let currentRange = null;
let knowledgeBase = {};

chrome.storage.local.get(["knowledgeBase"], (result) => {
  if (result.knowledgeBase) knowledgeBase = result.knowledgeBase;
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

// 导出知识库到本地JSON文件
function exportKnowledgeBase() {
  const data = JSON.stringify(knowledgeBase, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ai-knowledge-base-" + new Date().toISOString().slice(0,10) + ".json";
  a.click();
  URL.revokeObjectURL(url);
}

// 删除知识库某条记录，同时移除页面上对应的下划线锚点
function deleteKbRecord(key) {
  delete knowledgeBase[key];
  saveKnowledgeBase();
  // 找到页面上所有对应的锚点并还原为普通文本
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
  }
});

function saveSelectionRange() {
  const selection = window.getSelection();
  if (selection && selection.rangeCount > 0) currentRange = selection.getRangeAt(0).cloneRange();
}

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
      <div class="ai-float-actions"><button class="ai-btn-close">✕</button></div>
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
      sendMessage(template + "\n\"" + selectedText + "\"", true);
    };
  });

  floatingWindow.querySelector("#ai-custom-send").onclick = () => {
    const input = floatingWindow.querySelector("#ai-custom-input");
    const text = input.value.trim();
    if (text) { switchToChat(selectedText); sendMessage(text + "\n\n参考内容：\"" + selectedText + "\"", false); }
  };

  floatingWindow.querySelector("#ai-custom-input").onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); floatingWindow.querySelector("#ai-custom-send").click(); }
  };
}

function switchToChat(selectedText) {
  conversationHistory = [];
  const preview = selectedText.length > 60 ? selectedText.slice(0, 60) + "..." : selectedText;
  const currentWidth = floatingWindow.style.width;
  const currentTop = floatingWindow.style.top;
  const currentRight = floatingWindow.style.right;

  floatingWindow.innerHTML = `
    <div class="ai-float-header">
      <span class="ai-float-title">AI 解释</span>
      <div class="ai-float-actions">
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
    document.getElementById("ai-messages").innerHTML = "";
    appendMessage("system", "对话已清空");
  };
  floatingWindow.querySelector(".ai-btn-save-kb").onclick = () => saveRecord(true, false);
  floatingWindow.querySelector(".ai-btn-add-anchor").onclick = () => saveRecord(false, true);
  floatingWindow.querySelector(".ai-btn-save-both").onclick = () => saveRecord(true, true);
}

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
      conversationHistory.push({ role: "assistant", content: response.data });
      appendMessage("assistant", response.data);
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

function saveRecord(saveKb, addAnchor) {
  if (conversationHistory.length === 0) { appendMessage("system", "还没有对话内容"); return; }

  if (saveKb) {
    knowledgeBase[currentSelectedText] = {
      history: conversationHistory.filter(m => m.role !== "system"),
      savedAt: new Date().toLocaleString()
    };
    saveKnowledgeBase();
  }

  if (addAnchor) {
    if (!currentRange) {
      appendMessage("system", saveKb ? "已存知识库，但无法添加锚点（选区已失效）" : "无法添加锚点（选区已失效）");
      return;
    }
    const anchor = document.createElement("span");
    anchor.className = "ai-reader-anchor";
    anchor.title = saveKb ? "点击查看知识库" : "已标记";
    anchor.dataset.key = currentSelectedText;
    anchor.dataset.hasKb = saveKb ? "1" : "0";
    anchor.onclick = () => {
      if (anchor.dataset.hasKb === "1") {
        const saved = knowledgeBase[anchor.dataset.key];
        if (saved) showFromKnowledge(anchor.dataset.key, saved);
      } else {
        currentSelectedText = anchor.dataset.key;
        showModeSelector(anchor.dataset.key);
      }
    };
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

function showFromKnowledge(key, record) {
  removeFloatingWindow();
  conversationHistory = [...record.history];
  currentSelectedText = key;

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
        <button class="ai-btn-minimize">─</button>
        <button class="ai-btn-close">✕</button>
      </div>
    </div>
    <div class="ai-float-selected-text">"${preview}"</div>
    <div class="ai-float-meta">保存于 ${record.savedAt} · ${record.history.filter(m=>m.role==="assistant").length} 条回复</div>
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
      savedAt: new Date().toLocaleString()
    };
    saveKnowledgeBase();
    appendMessage("system", "✓ 知识库已更新");
  };
  floatingWindow.querySelector(".ai-btn-delete-knowledge").onclick = () => {
    deleteKbRecord(key);
    removeFloatingWindow();
  };
}

function removeFloatingWindow() {
  if (floatingWindow) { floatingWindow.remove(); floatingWindow = null; }
}

function makeDraggable(el) {
  const header = el.querySelector(".ai-float-header");
  let isDragging = false, startX, startY, startRight, startTop;
  header.addEventListener("mousedown", (e) => {
    if (e.target.tagName === "BUTTON") return;
    isDragging = true;
    startX = e.clientX; startY = e.clientY;
    startRight = parseInt(el.style.right) || 20;
    startTop = parseInt(el.style.top) || 80;
    e.preventDefault();
  });
  document.addEventListener("mousemove", (e) => {
    if (!isDragging) return;
    el.style.right = (startRight - (e.clientX - startX)) + "px";
    el.style.top = (startTop + (e.clientY - startY)) + "px";
  });
  document.addEventListener("mouseup", () => { isDragging = false; });
}

function makeResizable(el) {
  const resizer = el.querySelector(".ai-resizer");
  if (!resizer) return;
  let isResizing = false, startX, startY, startW, startH;
  resizer.addEventListener("mousedown", (e) => {
    isResizing = true;
    startX = e.clientX; startY = e.clientY;
    startW = el.offsetWidth; startH = el.offsetHeight;
    e.preventDefault(); e.stopPropagation();
  });
  document.addEventListener("mousemove", (e) => {
    if (!isResizing) return;
    const newW = Math.max(280, startW + (e.clientX - startX));
    const newH = Math.max(200, startH + (e.clientY - startY));
    el.style.width = newW + "px";
    el.style.height = newH + "px";
    const msgs = el.querySelector(".ai-float-messages");
    if (msgs) msgs.style.maxHeight = (newH - 200) + "px";
  });
  document.addEventListener("mouseup", () => { isResizing = false; });
}
