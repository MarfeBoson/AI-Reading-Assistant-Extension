// Tab切换逻辑
document.querySelectorAll(".tab").forEach(tab => {
  tab.onclick = () => {
    document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
    document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById("tab-" + tab.dataset.tab).classList.add("active");
    if (tab.dataset.tab === "knowledge") renderKnowledge();
    if (tab.dataset.tab === "stats") renderStats();
  };
});

// ===== 设置面板 =====
const input = document.getElementById("apiKey");
const savedTip = document.getElementById("saved-tip");
let templates = [];

// 【优化】直接从本地存储读取 Key，更稳定，不再依赖后台消息
chrome.storage.local.get(["apiKey", "templates"], (result) => {
  if (result.apiKey) {
    input.value = result.apiKey;
  }
  templates = result.templates || [
    "请简洁解释以下内容，如涉及专业术语请说明来源：",
    "请用简单的语言解释以下概念，并举一个例子：",
    "请分析以下内容的核心含义："
  ];
  renderTemplates();
});

function renderTemplates() {
  const list = document.getElementById("template-list");
  list.innerHTML = templates.map((t, i) => `
    <div class="template-item">
      <span title="${t}">${t}</span>
      <button class="del-btn" data-index="${i}">✕</button>
    </div>
  `).join("");
  list.querySelectorAll(".del-btn").forEach(btn => {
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
  chrome.storage.local.set({ apiKey: key }, () => {
    savedTip.style.display = "block";
    setTimeout(() => savedTip.style.display = "none", 2000);
  });
};

document.getElementById("add-template").onclick = () => {
  const t = document.getElementById("new-template").value.trim();
  if (!t) return;
  templates.push(t);
  chrome.storage.local.set({ templates });
  renderTemplates();
  document.getElementById("new-template").value = "";
};

// ===== 知识库面板 =====
function renderKnowledge() {
  chrome.storage.local.get(["knowledgeBase"], (result) => {
    const kb = result.knowledgeBase || {};
    const keys = Object.keys(kb);
    const list = document.getElementById("kb-list");
    if (keys.length === 0) {
      list.innerHTML = `<div class="kb-empty">知识库为空<br>选中文字解释后保存即可积累</div>`;
      return;
    }
    list.innerHTML = keys.map(key => `
      <div class="kb-item" style="position:relative;">
        <div class="kb-item-key" title="${key}">${key}</div>
        <div class="kb-item-meta">${kb[key].savedAt || "未知时间"} · ${(kb[key].history||[]).filter(m=>m.role==="assistant").length} 条回复</div>
        <button class="kb-del-btn" data-key="${key}" title="删除此记录" style="position:absolute;top:6px;right:6px;background:none;border:none;color:#ccc;cursor:pointer;font-size:13px;padding:2px 4px;">✕</button>
      </div>
    `).join("");
    
    list.querySelectorAll(".kb-del-btn").forEach(btn => {
      btn.onmouseover = () => btn.style.color = "#e74c3c";
      btn.onmouseout = () => btn.style.color = "#ccc";
      btn.onclick = (e) => {
        e.stopPropagation();
        const key = btn.dataset.key;
        if (!confirm("确定删除「" + key.slice(0,20) + "」这条记录？")) return;
        chrome.storage.local.get(["knowledgeBase"], (r) => {
          const kb2 = r.knowledgeBase || {};
          delete kb2[key];
          chrome.storage.local.set({ knowledgeBase: kb2 }, () => renderKnowledge());
        });
      };
    });
  });
}

// 【修复】Markdown 导出逻辑，绕过 Chrome 拦截
document.getElementById("export-md").onclick = () => {
  chrome.storage.local.get(["knowledgeBase"], (result) => {
    const kb = result.knowledgeBase || {};
    const keys = Object.keys(kb);
    
    if (keys.length === 0) {
      const btn = document.getElementById("export-md");
      const originalText = btn.innerText;
      btn.innerText = "知识库为空，请先划词保存！";
      btn.style.color = "#e74c3c"; 
      setTimeout(() => {
        btn.innerText = originalText;
        btn.style.color = "";
      }, 2500);
      return;
    }

    let md = "# AI 阅读知识库\n\n";
    md += `导出时间：${new Date().toLocaleString()}\n\n---\n\n`;
    keys.forEach((key, i) => {
      const record = kb[key];
      md += `## ${i + 1}. ${key}\n\n`;
      md += `> 保存于：${record.savedAt} | 消耗 Token：${record.tokenCost || 0}\n\n`;
      record.history.forEach(m => {
        if (m.role === "user") md += `**问：** ${m.content}\n\n`;
        else if (m.role === "assistant") md += `**答：** ${m.content}\n\n`;
      });
      md += "---\n\n";
    });
    
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "AI知识库-" + new Date().toISOString().slice(0, 10) + ".md";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    
    const btn = document.getElementById("export-md");
    const orig = btn.innerText;
    btn.innerText = "✓ 导出成功";
    btn.style.color = "#27ae60";
    setTimeout(() => { btn.innerText = orig; btn.style.color = ""; }, 2000);
  });
};

document.getElementById("clear-kb").onclick = () => {
  if (!confirm("确定清空所有知识库记录？此操作不可恢复。")) return;
  chrome.storage.local.set({ knowledgeBase: {} }); 
  renderKnowledge();
};

// ===== 数据面板 =====
function renderStats() {
  chrome.storage.local.get(["analytics"], (result) => {
    const analytics = result.analytics || [];
    const stats = {
      word_select: 0, kb_save: 0, anchor_click: 0,
      anchor_add: 0, template_use: 0, feedback: 0
    };
    const templateCount = {};
    let tokensSaved = 0;
    let totalRounds = 0;
    let apiCalls = 0;

    analytics.forEach(a => {
      if (stats[a.event] !== undefined) stats[a.event]++;
      if (a.event === "anchor_click" && a.data && a.data.tokensSaved) tokensSaved += a.data.tokensSaved;
      if (a.event === "template_use" && a.data && a.data.text) {
        templateCount[a.data.text] = (templateCount[a.data.text] || 0) + 1;
      }
      if (a.event === "api_call") { 
        apiCalls++; 
        totalRounds += (a.data.rounds || 1); 
      }
    });

    const topTemplateArr = Object.entries(templateCount).sort((a,b) => b[1]-a[1])[0];
    const topTemplate = topTemplateArr ? topTemplateArr[0] : "—";
    const avgRounds = apiCalls > 0 ? (totalRounds / apiCalls).toFixed(1) : 0;
    const saveRate = stats.word_select > 0 ? ((stats.kb_save / stats.word_select) * 100).toFixed(0) : 0;

    document.getElementById("stats-content").innerHTML = `
      <div class="stats-row"><span>总划词次数</span><span class="stats-val">${stats.word_select}</span></div>
      <div class="stats-row"><span>知识库保存次数</span><span class="stats-val">${stats.kb_save}</span></div>
      <div class="stats-row"><span>划词→保存转化率</span><span class="stats-val">${saveRate}%</span></div>
      <div class="stats-row"><span>锚点点击次数</span><span class="stats-val">${stats.anchor_click}</span></div>
      <div class="stats-row"><span>锚点节省 Token 数</span><span class="stats-val">~${tokensSaved}</span></div>
      <div class="stats-row"><span>下划线添加次数</span><span class="stats-val">${stats.anchor_add}</span></div>
      <div class="stats-row"><span>平均追问轮数</span><span class="stats-val">${avgRounds}</span></div>
      <div class="stats-row"><span>最常用模板</span><span class="stats-val" style="font-size:10px;max-width:140px;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${topTemplate.length > 15 ? topTemplate.slice(0,15)+"…" : topTemplate}</span></div>
      <div class="stats-row"><span>收到反馈次数</span><span class="stats-val">${stats.feedback}</span></div>
      <div class="stats-row"><span>总埋点记录数</span><span class="stats-val">${analytics.length}</span></div>
    `;
  });
}

document.getElementById("export-stats").onclick = () => {
  chrome.storage.local.get(["analytics"], (result) => {
    if (!result.analytics || result.analytics.length === 0) {
      alert("目前没有收集到任何埋点数据！");
      return;
    }
    const data = JSON.stringify(result.analytics, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ai-plugin-analytics-" + new Date().toISOString().slice(0,10) + ".json";
    
    // 同样修复数据导出的被拦截问题
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });
};