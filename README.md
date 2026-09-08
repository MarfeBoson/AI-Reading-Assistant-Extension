[README.md](https://github.com/user-attachments/files/27898584/README.md)
# AI 阅读增强插件 · AI Reading Assistant Extension

> 让每一次 AI 解释都沉淀为可复用的个人知识资产  
> Turn every AI explanation into reusable personal knowledge

---

## 简介 · Introduction

**中文**

在使用豆包、Gemini、知乎等平台学习时，遇到看不懂的内容需要追问，往往会打断阅读节奏、产生大量碎片对话，有价值的解释也随之消失。

本插件解决这个问题：选中文字 → 右键弹出 AI 解释悬浮窗 → 不离开当前页面 → 解释内容存入本地知识库 → 下次遇到同一内容点击下划线直接查看，不重复消耗 Token。

**English**

When learning on platforms like Kimi, Gemini, or Zhihu, asking follow-up questions about confusing content often disrupts your reading flow and leaves valuable explanations scattered across chats.

This extension fixes that: select text → right-click for an AI explanation in a floating window → stay on the current page → save to your local knowledge base → next time, click the underline to review without spending tokens again.

---

## 功能特性 · Features

| 功能 | Feature |
|---|---|
| 划词右键触发，不误触 | Right-click trigger, no accidental popups |
| 悬浮窗解释，全程不离开当前页面 | Floating window, never leaves the current page |
| 模板提问 / 自主提问，模板可自定义 | Template or custom questions, templates editable |
| 知识库存档（保存完整对话历史） | Knowledge base with full conversation history |
| 下划线锚点，刷新后自动恢复 | Underline anchors, auto-restored after page refresh |
| 点击锚点直接读本地知识库，不消耗 Token | Clicking anchors reads local KB, zero token cost |
| 删除记录时页面下划线同步移除 | Deleting a record removes its underline instantly |
| 知识库导出为 Markdown | Export knowledge base as Markdown |
| 内置埋点 + 数据统计面板 | Built-in analytics + stats panel |
| 用户反馈入口（微信 + 留言） | Feedback channel (WeChat + message) |
| 兼容 Chrome 和 Edge | Compatible with Chrome and Edge |
| 实测支持豆包、Gemini、知乎、维基百科等 | Tested on Kimi, Gemini, Zhihu, Wikipedia, etc. |

---

## 安装方法 · Installation

**中文**

1. 点击右上角绿色 `Code` 按钮 → `Download ZIP`，解压到本地文件夹
2. 打开 Chrome 或 Edge，地址栏输入 `chrome://extensions`
3. 右上角打开**开发者模式**
4. 点击**加载已解压的扩展程序**，选择解压后的文件夹
5. 点击浏览器工具栏中的插件图标，在设置面板填入你的 DeepSeek API Key

**English**

1. Click the green `Code` button → `Download ZIP`, extract to a local folder
2. Open Chrome or Edge, go to `chrome://extensions`
3. Enable **Developer mode** in the top right
4. Click **Load unpacked**, select the extracted folder
5. Click the extension icon in your toolbar, enter your DeepSeek API Key in Settings

---

## 获取 API Key · Getting an API Key

1. 前往 [platform.deepseek.com](https://platform.deepseek.com) 注册账号  
   Visit [platform.deepseek.com](https://platform.deepseek.com) and sign up
2. 进入「API Keys」页面，创建一个新的 Key  
   Go to "API Keys", create a new key
3. 充值少量余额（10 元约可使用数百次）  
   Add a small balance (¥10 is good for hundreds of queries)
4. 将 Key 填入插件设置面板并保存  
   Paste the key into the extension settings and save

---

## 使用方法 · How to Use

详细图文说明请查看仓库内的 **使用方法.docx** 或 **使用说明.txt**。

For detailed instructions with screenshots, see **使用方法.docx** or **使用说明.txt** in this repository.

**快速上手 · Quick Start**

1. 在任意网页选中一段不理解的文字  
   Select any text you don't understand on any webpage
2. 右键菜单选择「AI 解释选中内容」  
   Right-click and choose "AI 解释选中内容"
3. 在弹出的悬浮窗中选择提问方式，点击模板或输入自定义问题  
   Choose a question mode in the floating window
4. 解释完成后可选择「存知识库」「加下划线」或「两者都要」  
   After the explanation, choose to save to KB, add underline, or both
5. 下次遇到同一内容，直接点击蓝色下划线查看，无需重新提问  
   Next time you see that text, click the blue underline to review instantly

---

## 隐私说明 · Privacy

**中文**

- 本插件会收集匿名使用行为数据（划词次数、功能使用频率等）用于产品改进
- **不收集**你的查询内容、对话记录或浏览历史
- 知识库数据仅存储在你本地浏览器中，不上传至任何服务器
- 如需关闭数据收集，请联系开发者

**English**

- This extension collects anonymous usage data (word selection count, feature usage frequency, etc.) for product improvement
- Your **query content, conversation history, and browsing history are never collected**
- Knowledge base data is stored locally in your browser only, never uploaded
- To opt out of data collection, contact the developer

---

## 兼容性 · Compatibility

| 平台 / Platform | 状态 / Status |
|---|---|
| Chrome | ✅ 完全支持 / Full support |
| Edge | ✅ 完全支持 / Full support |
| 豆包 (Kimi) | ✅ 实测可用 / Tested |
| Gemini | ✅ 实测可用 / Tested |
| 知乎 / Zhihu | ✅ 实测可用 / Tested |
| 维基百科 / Wikipedia | ✅ 实测可用 / Tested |
| Claude.ai | ❌ CSP 限制 / CSP blocked |
| ChatGPT | ❌ CSP 限制 / CSP blocked |
| Firefox | ❌ 暂不支持 / Not supported |

---

## 反馈与交流 · Feedback

如果你在使用中遇到问题，或有功能建议，欢迎通过以下方式联系：

If you encounter any issues or have feature suggestions, feel free to reach out:

- 微信 / WeChat：**ChatGPT_R1**（备注「AI插件反馈」/ Note: "AI Extension Feedback"）
- GitHub Issues：[提交 Issue](https://github.com/MarfeBoson/AI-Reading-Assistant-Extension/issues)
- 插件内反馈：点击任意界面右上角的「反馈」按钮  
  In-extension feedback: click the "反馈" button in the top right of any window

---

## 版本记录 · Changelog

| 版本 | 更新内容 |
|---|---|
| v3.0 | 自定义 API Base URL 与模型；Markdown 渲染；选择性保存对话；AI 学习分析（总结、复习提纲、知识盲区、学习报告）及历史导出；锚点数据同步优化；Enter 发送、Shift+Enter 换行 |
| v2.0 | 下划线持久化；埋点上报；反馈入口；Markdown 导出；popup 知识库和数据面板 |
| v1.8 | 修复 resize 手柄；豆包、Gemini 兼容验证 |
| v1.5–1.7 | 保存交互重设计；完整对话历史存档；删除同步移除锚点 |
| v1.0–1.4 | 基础功能；API 接入；知识库；自定义模板；窗口调整 |

---

## License

MIT
