const input = document.getElementById("apiKey");
const savedTip = document.getElementById("saved-tip");
const errorTip = document.getElementById("error-tip");
const templateList = document.getElementById("template-list");
const newTemplateInput = document.getElementById("new-template");

let templates = [];

// 加载已保存数据
chrome.runtime.sendMessage({ action: "getApiKey" }, (response) => {
  if (response && response.apiKey) input.value = response.apiKey;
});

chrome.storage.local.get(["templates"], (result) => {
  templates = result.templates || [
    "请简洁解释以下内容，如涉及专业术语请说明来源：",
    "请用简单的语言解释以下概念，并举一个例子：",
    "请分析以下内容的核心含义："
  ];
  renderTemplates();
});

function renderTemplates() {
  templateList.innerHTML = templates.map((t, i) => `
    <div class="template-item">
      <span>${t}</span>
      <button data-index="${i}" class="del-btn">✕</button>
    </div>
  `).join("");
  templateList.querySelectorAll(".del-btn").forEach(btn => {
    btn.onclick = () => {
      templates.splice(parseInt(btn.dataset.index), 1);
      chrome.storage.local.set({ templates });
      renderTemplates();
    };
  });
}

document.getElementById("save").onclick = () => {
  const key = input.value.trim();
  if (!key) return;
  chrome.runtime.sendMessage({ action: "saveApiKey", apiKey: key }, (response) => {
    if (response && response.success) {
      savedTip.style.display = "block";
      errorTip.style.display = "none";
      setTimeout(() => savedTip.style.display = "none", 2000);
    } else {
      errorTip.style.display = "block";
    }
  });
};

document.getElementById("add-template").onclick = () => {
  const t = newTemplateInput.value.trim();
  if (!t) return;
  templates.push(t);
  chrome.storage.local.set({ templates });
  renderTemplates();
  newTemplateInput.value = "";
};
