# 制造交付包示例（参考产品）

这是 `node bin/wisheda.mjs package --product viewer --out dist/handoff-final` 生成的交付包中的人读文档摘录，用于在 GitHub 上直接查看，不包含 2.8 MB 的源工程快照和 Gerber 二进制。

包含：

- `README.md`：包结论、最短路径、阻断项；
- `CHECKLIST.md`：下单前检查；
- `JLC-ORDER.md`：嘉立创上传顺序与边界；
- `assembly-manual.md`：装配/上电/烧录/测试；
- `SUBMIT-INTENT.json`：人工确认后的提交意向（`autoSubmitted=false`）；
- `manifest.json` / `verification.json`：文件哈希与校验快照。

完整包在本地运行命令生成；`dist/` 与 `handoff/` 已在 `.gitignore` 中忽略，发布时作为 Release 资产单独打包。状态是 `ready-for-prototype-order`，`productionReady=false`，不是量产放行。
