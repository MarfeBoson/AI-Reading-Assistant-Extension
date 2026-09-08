// Tab切换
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

// 模型提供商预设
const PROVIDERS = {
  deepseek: { baseUrl: "https://api.deepseek.com", model: "deepseek-chat" },
  qwen: { baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-turbo" },
  moonshot: { baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
  custom: { baseUrl: "", model: "" }
};

let templates = [];

// 初始化设置
chrome.storage.local.get(["apiKey", "baseUrl", "model", "provider", "templates"], (result) => {
  if (result.apiKey) document.getElementById("apiKey").value = result.apiKey;
  if (result.templates) templates = result.templates;
  else templates = ["请简洁解释以下内容，如涉及专业术语请说明来源：", "请用简单的语言解释以下概念，并举一个例子：", "请分析以下内容的核心含义："];

  const provider = result.provider || "deepseek";
  document.getElementById("provider").value = provider;
  if (provider === "custom") {
    document.getElementById("custom-model-area").style.display = "block";
    if (result.baseUrl) document.getElementById("baseUrl").value = result.baseUrl;
    if (result.model) document.getElementById("modelName").value = result.model;
  }
  renderTemplates();
});

document.getElementById("provider").onchange = () => {
  const p = document.getElementById("provider").value;
  const customArea = document.getElementById("custom-model-area");
  customArea.style.display = p === "custom" ? "block" : "none";
};

document.getElementById("save").onclick = () => {
  const provider = document.getElementById("provider").value;
  const preset = PROVIDERS[provider];
  const baseUrl = provider === "custom" ? document.getElementById("baseUrl").value.trim() : preset.baseUrl;
  const model = provider === "custom" ? document.getElementById("modelName").value.trim() : preset.model;
  const apiKey = document.getElementById("apiKey").value.trim();

  if (!apiKey) return;
  chrome.storage.local.set({ apiKey, baseUrl, model, provider }, () => {
    const tip = document.getElementById("saved-tip");
    tip.style.display = "block";
    setTimeout(() => tip.style.display = "none", 2000);
  });
};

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
      <div class="kb-item">
        <div class="kb-item-key" title="${key}">${key}</div>
        <div class="kb-item-meta">${kb[key].savedAt || "未知时间"} · ${(kb[key].history||[]).filter(m=>m.role==="assistant").length} 条回复</div>
        <button class="kb-del" data-key="${key}">✕</button>
      </div>
    `).join("");
    list.querySelectorAll(".kb-del").forEach(btn => {
      btn.onclick = () => {
        const key = btn.dataset.key;
        if (!confirm("确定删除「" + key.slice(0,20) + "」？")) return;
        chrome.storage.local.get(["knowledgeBase", "anchorMap"], (r) => {
          const kb2 = r.knowledgeBase || {};
          const am = r.anchorMap || {};
          delete kb2[key];
          delete am[key];
          chrome.storage.local.set({ knowledgeBase: kb2, anchorMap: am }, () => renderKnowledge());
        });
      };
    });
  });
}

document.getElementById("export-md").onclick = () => {
  chrome.storage.local.get(["knowledgeBase"], (result) => {
    const kb = result.knowledgeBase || {};
    const keys = Object.keys(kb);
    if (keys.length === 0) {
      const btn = document.getElementById("export-md");
      btn.textContent = "知识库为空！";
      btn.style.color = "#e74c3c";
      setTimeout(() => { btn.textContent = "导出为 Markdown"; btn.style.color = ""; }, 2000);
      return;
    }
    let md = "# AI 阅读知识库\n\n导出时间：" + new Date().toLocaleString() + "\n\n---\n\n";
    keys.forEach((key, i) => {
      const record = kb[key];
      md += `## ${i + 1}. ${key}\n\n> 保存于：${record.savedAt||"未知"} | Token：${record.tokenCost||0}\n\n`;
      (record.history||[]).forEach(m => {
        if (m.role === "user") md += `**问：** ${m.content}\n\n`;
        else if (m.role === "assistant") md += `**答：** ${m.content}\n\n`;
      });
      md += "---\n\n";
    });
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "AI知识库-" + new Date().toISOString().slice(0,10) + ".md";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
};

document.getElementById("clear-kb").onclick = () => {
  if (!confirm("确定清空所有知识库？")) return;
  chrome.storage.local.set({ knowledgeBase: {}, anchorMap: {} }, () => renderKnowledge());
};

// ===== AI分析skill面板 =====
const SKILLS = {
  summary: "以下是我的学习知识库，请帮我提取其中的核心概念，用简洁的列表呈现，每个概念一行。",
  review: "以下是我的学习知识库，请帮我生成一份复习提纲，按主题归类，方便我复习。",
  gap: "以下是我的学习知识库，请分析哪些概念我查询了多次或追问了多轮，这些可能是我的知识盲区，请列出并简要说明。",
  report: "以下是我的学习知识库，请生成一份学习报告，包括：涉及的主要领域、学习深度分析、建议重点复习的内容。"
};

document.querySelectorAll(".skill-btn").forEach(btn => {
  btn.onclick = () => runSkill(SKILLS[btn.dataset.skill]);
});

document.getElementById("run-custom-skill").onclick = () => {
  const custom = document.getElementById("custom-skill").value.trim();
  if (!custom) return;
  runSkill(custom);
};

function runSkill(skillPrompt) {
  chrome.storage.local.get(["knowledgeBase", "apiKey", "baseUrl", "model"], (result) => {
    const kb = result.knowledgeBase || {};
    const keys = Object.keys(kb);
    const resultEl = document.getElementById("skill-result");

    if (keys.length === 0) {
      resultEl.style.display = "block";
      resultEl.textContent = "知识库为空，请先保存一些学习内容。";
      return;
    }
    if (!result.apiKey) {
      resultEl.style.display = "block";
      resultEl.textContent = "请先在设置中填入API Key。";
      return;
    }

    // 构建知识库摘要
    let kbSummary = "【知识库内容】\n\n";
    keys.forEach((key, i) => {
      const record = kb[key];
      kbSummary += `${i+1}. 词条：${key}\n`;
      (record.history||[]).forEach(m => {
        if (m.role === "assistant") kbSummary += `   解释：${m.content.slice(0, 200)}\n`;
      });
      kbSummary += "\n";
    });

    resultEl.style.display = "block";
    resultEl.className = "skill-loading";
    resultEl.textContent = "AI 分析中，请稍候...";

    const baseUrl = result.baseUrl || "https://api.deepseek.com";
    const model = result.model || "deepseek-chat";

    fetch(baseUrl + "/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${result.apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "你是一个学习分析助手，帮助用户整理和分析他们的学习记录。回复要简洁、有条理，使用换行分隔不同内容。" },
          { role: "user", content: skillPrompt + "\n\n" + kbSummary }
        ],
        max_tokens: 1000
      })
    })
    .then(r => r.json())
    .then(data => {
      resultEl.className = "";
      const analysisText = data.choices[0].message.content;
      resultEl.textContent = analysisText;

      // 加入保存和导出按钮
      const existingBtns = document.getElementById("skill-action-btns");
      if (existingBtns) existingBtns.remove();

      const btns = document.createElement("div");
      btns.id = "skill-action-btns";
      btns.style.cssText = "display:flex;gap:6px;margin-top:8px;";
      btns.innerHTML = `
        <button class="btn btn-green" id="save-analysis" style="margin-top:0;">保存分析</button>
        <button class="btn btn-outline" id="export-analysis" style="margin-top:0;">导出分析</button>
      `;
      resultEl.insertAdjacentElement("afterend", btns);

      document.getElementById("save-analysis").onclick = () => {
        chrome.storage.local.get(["aiAnalysis"], (r) => {
          const list = r.aiAnalysis || [];
          list.push({
            prompt: skillPrompt.slice(0, 50),
            content: analysisText,
            savedAt: new Date().toLocaleString()
          });
          chrome.storage.local.set({ aiAnalysis: list }, () => {
            document.getElementById("save-analysis").textContent = "✓ 已保存";
            setTimeout(() => document.getElementById("save-analysis").textContent = "保存分析", 1500);
          });
        });
      };

      document.getElementById("export-analysis").onclick = () => {
        chrome.storage.local.get(["aiAnalysis"], (r) => {
          const list = r.aiAnalysis || [];
          // 加入当前这条
          const current = { prompt: skillPrompt.slice(0, 50), content: analysisText, savedAt: new Date().toLocaleString() };
          const allItems = [...list];
          if (!allItems.find(i => i.content === analysisText)) allItems.push(current);

          let md = `# AI 学习分析报告\n\n导出时间：${new Date().toLocaleString()}\n\n---\n\n`;
          allItems.forEach((item, i) => {
            md += `## 分析 ${i+1}（${item.savedAt}）\n\n`;
            md += `**分析指令：** ${item.prompt}\n\n`;
            md += item.content + "\n\n---\n\n";
          });

          const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "AI分析报告-" + new Date().toISOString().slice(0,10) + ".md";
          document.body.appendChild(a); a.click(); document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
      };
    })
    .catch(err => {
      resultEl.className = "";
      resultEl.textContent = "分析失败：" + err.message;
    });
  });
}

// ===== 数据面板 =====
function renderStats() {
  chrome.storage.local.get(["analytics"], (result) => {
    const analytics = result.analytics || [];
    const stats = { word_select: 0, kb_save: 0, anchor_click: 0, anchor_add: 0, template_use: 0, feedback: 0 };
    const templateCount = {};
    let tokensSaved = 0, totalRounds = 0, apiCalls = 0;

    analytics.forEach(a => {
      if (stats[a.event] !== undefined) stats[a.event]++;
      if (a.event === "anchor_click" && a.data && a.data.tokensSaved) tokensSaved += a.data.tokensSaved;
      if (a.event === "template_use" && a.data && a.data.text) templateCount[a.data.text] = (templateCount[a.data.text]||0)+1;
      if (a.event === "api_call") { apiCalls++; totalRounds += (a.data.rounds||1); }
    });

    const topTemplate = Object.entries(templateCount).sort((a,b)=>b[1]-a[1])[0];
    const avgRounds = apiCalls > 0 ? (totalRounds/apiCalls).toFixed(1) : 0;
    const saveRate = stats.word_select > 0 ? ((stats.kb_save/stats.word_select)*100).toFixed(0) : 0;

    document.getElementById("stats-content").innerHTML = `
      <div class="stats-row"><span>总划词次数</span><span class="stats-val">${stats.word_select}</span></div>
      <div class="stats-row"><span>知识库保存次数</span><span class="stats-val">${stats.kb_save}</span></div>
      <div class="stats-row"><span>划词→保存转化率</span><span class="stats-val">${saveRate}%</span></div>
      <div class="stats-row"><span>锚点点击次数</span><span class="stats-val">${stats.anchor_click}</span></div>
      <div class="stats-row"><span>锚点节省Token</span><span class="stats-val">~${tokensSaved}</span></div>
      <div class="stats-row"><span>下划线添加次数</span><span class="stats-val">${stats.anchor_add}</span></div>
      <div class="stats-row"><span>平均追问轮数</span><span class="stats-val">${avgRounds}</span></div>
      <div class="stats-row"><span>最常用模板</span><span class="stats-val" style="font-size:10px;max-width:140px;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${topTemplate?topTemplate[0].slice(0,15)+"…":"—"}</span></div>
      <div class="stats-row"><span>收到反馈次数</span><span class="stats-val">${stats.feedback}</span></div>
      <div class="stats-row"><span>总埋点记录数</span><span class="stats-val">${analytics.length}</span></div>
    `;
  });
}

document.getElementById("export-stats").onclick = () => {
  chrome.storage.local.get(["analytics"], (result) => {
    if (!result.analytics || result.analytics.length === 0) { alert("暂无数据"); return; }
    const blob = new Blob([JSON.stringify(result.analytics, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "analytics-" + new Date().toISOString().slice(0,10) + ".json";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
};

// ===== AI分析历史 =====
document.getElementById("toggle-history").onclick = () => {
  const historyEl = document.getElementById("skill-history");
  const btn = document.getElementById("toggle-history");
  if (historyEl.style.display === "none") {
    historyEl.style.display = "block";
    btn.textContent = "收起历史";
    renderAnalysisHistory();
  } else {
    historyEl.style.display = "none";
    btn.textContent = "查看历史分析";
  }
};

function renderAnalysisHistory() {
  chrome.storage.local.get(["aiAnalysis"], (result) => {
    const list = result.aiAnalysis || [];
    const el = document.getElementById("skill-history-list");
    if (list.length === 0) {
      el.innerHTML = '<div style="font-size:11px;color:#aaa;text-align:center;padding:10px;">暂无历史分析</div>';
      return;
    }
    el.innerHTML = list.map((item, i) => `
      <div style="padding:6px 0;border-bottom:1px solid #f0f0f0;font-size:11px;">
        <div style="font-weight:600;color:#333;">${item.prompt}</div>
        <div style="color:#aaa;margin-top:2px;">${item.savedAt}</div>
      </div>
    `).join("");
  });
}

document.getElementById("export-all-analysis").onclick = () => {
  chrome.storage.local.get(["aiAnalysis"], (result) => {
    const list = result.aiAnalysis || [];
    if (list.length === 0) { alert("暂无历史分析"); return; }
    let md = "# AI 学习分析报告\n\n导出时间：" + new Date().toLocaleString() + "\n\n---\n\n";
    list.forEach((item, i) => {
      md += `## 分析 ${i+1}（${item.savedAt}）\n\n**分析指令：** ${item.prompt}\n\n${item.content}\n\n---\n\n`;
    });
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "AI分析报告-" + new Date().toISOString().slice(0,10) + ".md";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
};

document.getElementById("clear-analysis").onclick = () => {
  if (!confirm("确定清空所有历史分析？")) return;
  chrome.storage.local.set({ aiAnalysis: [] }, () => renderAnalysisHistory());
};
