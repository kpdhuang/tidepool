# 隐私规则（发布前必读）

> **每次 `git push`、打 tag、发 Release、打包分发之前，先读完本文件，并跑一遍
> `npm run privacy:check`。** 本机已安装 pre-push 钩子，会自动跑同一套检查并拦截。

这个仓库是公开的「白纸版」：它应当只包含代码、文档、假数据。
真实账号、真人姓名、真实聊天记录、密钥、本机环境，**一律不进来**。

## 一、什么算隐私（禁止进入仓库/发布包）

- 真实 QQ 号、群号、群名、QQ 昵称、真人姓名、手机号、邮箱
- 主人/管理员/任何群友的真实身份信息、头像、聊天原文、语音、截图
- 主机名、Tailscale 域名/账号、内网 IP、公网 IP、WiFi SSID、手机型号
- 绝对路径（`/home/<user>/...`）、本机用户名、设备序列号
- API key、token、密码、cookie、私钥、`.env`、`config/tidepool.json`
- `data/` 下的任何运行数据：记忆、事件、日志、聊天记录、二维码
- 带真实信息的截图、录屏、导出的记忆文件

## 二、写代码/测试时的硬性规则

1. **只用假数据**：QQ 号用 `1000000001` 这类区间，昵称用「群友」「阿明」，群号用 `1000000003`。
2. 文档示例不写真实昵称/群名；用 `<你的QQ号>`、`<你的主机名>` 占位。
3. 不把真实配置、日志、截图贴进 issue/PR/文档。
4. 新增测试 fixture 前，先问一句：这串名字/数字是编的吗？
5. 环境相关的内容放 `.env`、`config/tidepool.json`、`data/`，它们在 `.gitignore` 里。

## 三、每次上传前检查清单

- [ ] 已阅读本文件
- [ ] `npm run privacy:check` 通过（含本机黑名单 `.privacy-blacklist`）
- [ ] `npm test` 通过
- [ ] `git status` 没有把 `data/`、`.env`、`config/tidepool.json`、截图加进来
- [ ] 文档/测试里没有真实昵称、姓名、账号、主机、路径
- [ ] 打 tag 前跑 `bash scripts/package.sh`，并检查包内没有真实信息
- [ ] Release 说明里没有真实信息

### 命令

```bash
npm run privacy:check          # 扫跟踪文件 + 本机黑名单
npm test                       # 全量测试
git status --short             # 确认没有私人文件被 add
bash scripts/package.sh        # 本地打白纸包（含二次隐私校验）
```

## 四、本机黑名单（不提交）

把真实昵称、姓名、QQ 号等写进仓库根目录的 `.privacy-blacklist`（已被 `.gitignore` 忽略），
`privacy-check` 会自动读取。**不要**把这些词写进任何会被提交的文件，包括本文件。

CI 里通过仓库 Secret `PRIVACY_BLACKLIST` 注入同样的词（换行分隔），发布 workflow 会用它扫描。

## 五、发现泄露怎么办

1. 先停下发布，不要继续推新 tag。
2. 清理当前文件 → 重新测试 → 重新打包。
3. 已发布的包：修正后重新打 tag 覆盖资产（Release 资产可被新构建覆盖）。
4. 历史提交：删除/重建相关 ref；必要时重建仓库历史。
5. 评估残留：GitHub 对不可达旧提交可能仍能按 SHA 访问；彻底清除需要删库重建或联系 GitHub 支持。
6. 如果泄露的是密钥/token：立刻轮换，再清理历史。
7. 记录一次事件（时间、内容、处理、残留），避免重复。

## 六、AI 代理必须遵守

任何 AI 代理（包括 DSH、Claude、Codex 等）在本仓库执行上传/发布/打 tag 前：

1. 必须先读本文件。
2. 必须运行 `npm run privacy:check`，失败就停。
3. 不得把真实配置、日志、聊天记录、截图加进仓库或发布包。
4. 不得把本机黑名单写入被提交的文件。
5. 发布后确认 Release 资产扫描为 0 命中。
