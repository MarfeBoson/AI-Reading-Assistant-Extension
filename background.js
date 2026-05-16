const DEEPSEEK_API_URL = "https://api.deepseek.com/chat/completions";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "ai-explain",
    title: "AI 解释选中内容",
    contexts: ["selection"]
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

  if (!response.ok) {
    throw new Error(`API请求失败: ${response.status}`);
  }

  const data = await response.json();
  return data.choices[0].message.content;
}
