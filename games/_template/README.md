# games/_template

新微信小游戏自动化工具脚手架。复制本目录并改名为英文 id，例如：

```bat
xcopy /E /I games\_template games\zhaoyun
```

建议结构：

```
games/<id>/
├─ README.md      游戏名、AppID、引擎（Laya/Cocos…）、玩法摘要
├─ probe/         DevTools 探测脚本与笔记
├─ bot/           读状态 + 动作 + 编排
└─ docs/          规则建模、风险与操作说明
```

共用依赖：

- 代理：`..\..\packages\proxy\proxy.cmd` 或 `..\..\scripts\start-proxy.cmd`
- CDP：`node ..\..\packages\cdp\eval_cdp.js --file probe\xxx.js`
