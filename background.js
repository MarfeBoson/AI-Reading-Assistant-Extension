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
    if (!result.userId) chrome.storage.local.set({ userId: generateId() });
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
  if (request.action === "download_md") {
    chrome.downloads.download({ url: request.url, filename: request.filename, saveAs: true });
    return true;
  }

  if (request.action === "trackEvent") {
    chrome.storage.local.get(["userId", "analytics"], (result) => {
      const payload = {
        ts: new Date().toISOString(),
        event: request.event,
        data: request.data || {},
        url: sender.tab ? new URL(sender.tab.url).hostname : "unknown",
        userId: result.userId || "unknown",
        sessionId: currentSessionId
      };
      const analytics = result.analytics || [];
      analytics.push(payload);
      if (analytics.length > 1000) analytics.splice(0, analytics.length - 1000);
      chrome.storage.local.set({ analytics });
      fetch(TRACKING_URL, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      }).catch(err => console.log("埋点上报失败:", err));
    });
    return true;
  }

  if (request.action === "callDeepSeek") {
    callModelAPI(request.messages, request.apiKey, request.baseUrl, request.model)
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

async function callModelAPI(messages, apiKey, baseUrl, model) {
  const url = (baseUrl || "https://api.deepseek.com") + "/chat/completions";
  const modelName = model || "deepseek-chat";

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: modelName,
      messages,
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
