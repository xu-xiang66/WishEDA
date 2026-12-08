# WishEDA v0.3.1 发布前复盘

日期：2026-12-09
范围：`main` 当前提交 `0a5b6a3` 之后的版本更新；不改产品能力边界。

## 1. 结论

**可以产出 `v0.3.1`，但只能定位为“鲁棒性修复 + 发布工程化”补丁版，不是“任意产品生成”或“量产就绪”版本。**

允许发布的前提是：版本号、Release 链接、源码包、视频附件、测试与证据链全部同步；任何一项门禁失败，就不打 tag、不发 Release。

## 2. 这轮已经拿到的证据

| 项 | 结果 |
|---|---|
| 自动化测试 | `npm test` 49/49；新增 TC-05c、TC-04b、CAD-11、CAD-12 |
| CI | GitHub Actions Node 20 / 22 均 success |
| 真机连接 | 嘉立创EDA专业版 4.1.126，`doctor` connected true，endpoint `JLCEDAProd96dc040` |
| 真实 DRC | 产品板 `PCB4`：`passed` / 0 条 |
| 证据链 | `eda-verify` EDA-V01–V15 全 PASS |
| 交付核对 | `handoff`：Gerber 1 / BOM 2 / 坐标 1，齐套 |
| 3D 查看器 | `3d --out` 新目录自动补 `index.html` / `vendor`，首页实测 200 |
| Release 视频 | `WishEDA_Demo_v0.3.0.mp4` 已补传，链接 HTTP 200 |

## 3. 复盘：这轮暴露的真实问题

1. **把“没有明确失败”当成“成功”**
   `doctor` 原来用 `connected !== false`，CLI 不存在时也会给出 `connected:true`。这是典型的空值/缺省值误判。

2. **错误路径没有测试，异常直接冒到用户面前**
   `spawn ENOENT` 没有被 MCP 客户端接住，`mcp-tools` / `ask` 直接抛栈。测试只覆盖了“命令存在”的正常路径。

3. **静默 noop 比报错更危险**
   不支持的许愿返回 `ok:true` 但没有 `warnings`，用户会以为已经改了。现在必须 `noop + warning`。

4. **输出物依赖没有随 `--out` 一起搬走**
   `3d` 只写 `scene.json`，新目录没有 `index.html` / `vendor`，查看器首页 404。这是“数据正确、交付不可用”的典型断点。

5. **发布资产与代码不同步**
   `v0.3.0` 的源码包仍是旧包，视频附件一度缺失。代码修好不等于交付修好。

## 4. 仍然没有闭环的部分

- `productionReady=false`，没有打样、没有实物测试，不能对外说“可量产”。
- 只有一个真实产品板和一个固定产品模板；不能据此宣称“任意产品都能做”。
- 只实测了一个本地模型 `qwen4-35b-a3b-ud-iq3_xxs`；多模型/多任务通用性没有证据。
- 真实 EDA 链路仍靠人工真机记录，不等于自动化回归覆盖；DRC/ECO/MCP/Agent 测试里仍有假 CLI/假 MCP/假 LLM。
- `3d --out` 自动补查看器资源只有手工验证，没有新增自动化测试。
- staging 副本内部索引名仍是 `WishEDA Smoke 20261208`，板名是 `WishEDA Product V1`；这是源名/板名差异，不是第二个产品。

## 5. v0.3.1 发布门禁

1. `package.json` / `package-lock.json` 版本改为 `0.3.1`。
2. README 与视频发布说明的 Release 链接改为 `v0.3.1`；历史 `v0.3.0` 记录保留，不改写历史。
3. `npm test` 49/49；`node bin/wisheda.mjs doctor`、`drc`、`eda-verify`、`handoff` 复跑通过。
4. 用 `git archive` 从当前提交生成源码包，排除 `.env`、`node_modules`、`.git`；记录 SHA256。
5. 当前树敏感信息扫描：无 `sk-`、无临时端点、`.env` 未入库。
6. 打 annotated tag `v0.3.1`，推送 `main` 与 tag。
7. 创建 GitHub Release，上传源码包和演示视频；发布后复核下载链接与资产大小。

## 6. 发布定位

- 可以说：修复了连接误报、MCP 崩溃、noop 静默、3D 新目录查看器缺失；49/49 测试与真机证据链通过。
- 不能说：任意硬件产品自动生成、量产就绪、多模型通用、替代硬件工程师。
- 赛事提交口径：这是嘉立创EDA垂直场景的工程体检/受控改版/交付核对 Agent，不是通用硬件 Agent。
