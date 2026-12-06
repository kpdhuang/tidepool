# QQ 协议端抽象

Dashboard 不直接绑 NapCat。换协议端 = 换一个适配器，Agent / 仪表盘 / 登录流程不用重写。

## 接口

`src/dashboard/qq-backend.ts`：

```ts
interface QqBackend {
  name: 'napcat' | 'snowluma' | ...;
  syncQr(root): Promise<boolean>;   // 同步最新二维码到 data/qq-qr.png
  qr(root): Promise<Buffer | undefined>;
  qrMtime(root): Promise<number | undefined>;
  restart(): Promise<void>;
  version(): Promise<string | undefined>;
}
```

已实现：

- `NapCatBackend`：`docker cp` 拉容器里的 `qrcode.png`，`docker restart napcat`
- `SnowLumaBackend`：占位；`restart()` 会明确报「还没实现」

## 切换

```bash
TIDEPOOL_QQ_BACKEND=napcat     # 默认
TIDEPOOL_QQ_BACKEND=snowluma   # 需要先补 SnowLuma 适配器
```

面板接口：

- `GET /api/qq/backend` → `{ name, version }`
- `GET /api/qq/qr.meta` → 带 `backend` 字段
- `GET /api/qq/webui` → 只有 NapCat 支持

## 加一个协议端

1. 实现 `QqBackend`（二维码来源、重启命令、版本）
2. 在 `createQqBackend()` 加分支
3. 如果它不叫 napcat，检查 `/api/qq/webui` 的降级提示
4. 补单测（参考 `tests/qq-backend.test.ts`）

## 为什么这么抽

SnowLuma / LLOneBot / NapCat 都输出 OneBot v11，差异主要在：

- 二维码怎么拿
- 进程怎么重启
- WebUI / 登录状态怎么读

把这些收进适配器后，Tidepool 的 Agent、决策层、面板都不需要知道背后是谁。

> 注意：SnowLuma 是源码可见、非商业许可，只能作为外部依赖/自托管使用，不要把它的代码或镜像打进本项目的 MIT 发布包。
