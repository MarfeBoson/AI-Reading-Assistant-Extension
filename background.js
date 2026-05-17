const DEEPSEEK_API_URL = "https://api.deepseek.com/chat/completions";
const TRACKING_URL = "https://script.google.com/macros/s/AKfycbwlsamDsCuPwyh14X8AWR9r9Ian1B4rHlI_Dtlgsamd6gWAU6otxf7_QZ1RQMXhdNGj/exec";

function generateId() {
  return Math.random().toString(36).substr(2, 9);
}

const currentSessionId = generateId();

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "ai-explain",
    title: "AI 解释选中内容",
    contexts: ["selection"]
  });
  
  chrome.storage.local.get(["userId"], (result) => {
    if (!result.userId) {
      chrome.storage.local.set({ userId: generateId() });
    }
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "ai-explain" && info.selectionText) {
    chrome.tabs.sendMessage(tab.id, {
      action: "showFloatingWindow",
      selectedText: info.selectionText
    });
  }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // 1. 独立下载通道：无视维基百科安全墙
  if (request.action === "download_md") {
    chrome.downloads.download({
      url: request.url,
      filename: request.filename,
      saveAs: true
    });
    return true;
  }

  // 2. 独立数据上报通道：本地+云端双端同步
  if (request.action === "trackEvent") {
    chrome.storage.local.get(["userId", "analytics"], (result) => {
      const payload = {
        ts: new Date().toISOString(),
        event: request.event,
        data: request.data || {},
        url: sender.tab ? sender.tab.url : "unknown",
        userId: result.userId || "unknown",
        sessionId: currentSessionId
      };

      const analyticsArray = result.analytics || [];
      analyticsArray.push(payload);
      chrome.storage.local.set({ analytics: analyticsArray });

      fetch(TRACKING_URL, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      }).catch(err => console.log("埋点上报失败:", err));
    });
    return true;
  }

  // 3. AI 提问通道（你原本好用的原生逻辑，原封不动保留）
  if (request.action === "callDeepSeek") {
    callDeepSeekAPI(request.messages, request.apiKey)
      .then(response => sendResponse({ success: true, data: response }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (request.action === "saveApiKey") {
    chrome.storage.local.set({ apiKey: request.apiKey })
      .then(() => sendResponse({ success: true }))
      .catch(() => sendResponse({ success: false }));
    return true;
  }

  if (request.action === "getApiKey") {
    chrome.storage.local.get(["apiKey"])
      .then(result => sendResponse({ apiKey: result.apiKey || "" }))
      .catch(() => sendResponse({ apiKey: "" }));
    return true;
  }
});

async function callDeepSeekAPI(messages, apiKey) {
  const response = await fetch(DEEPSEEK_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: "deepseek-chat",
      messages: messages,
      max_tokens: 800,
      stream: false
    })
  });

  if (!response.ok) throw new Error(`API请求失败: ${response.status}`);

  const data = await response.json();
  return {
    content: data.choices[0].message.content,
    tokens: data.usage ? data.usage.total_tokens : 0
  };
}