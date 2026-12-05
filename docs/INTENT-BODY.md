# Intent Body：给鱼鱼一个身体（P0，实验性）

> ⚠️ **实验性方向**：目前只有模拟体和仿真网关，没接过真实机器人/ESP32；不占主线发布验收。

目标：让 Tidepool 能控制小车/舵机，但不把 ROS 中间件塞进主机。
核心是**契约式身体**：主机发动作，身体自己闭环，结果回传学习。

## 1. 契约（`src/core/body-contract.ts`）

身体连上先发 `hello`：

```json
{ "type":"hello","v":1,"kind":"rdk-x3","id":"rdk-01",
  "caps":["move","look","speak","express","light","perceive"],
  "limits":{"maxSpeed":0.4,"maxTurn":1.2,"maxDurationMs":5000,"telemetryHz":10},
  "sensors":["imu","ultrasonic","camera"] }
```

之后主机发 `move` / `stop` / `look` / `speak` / `express` / `light`，身体回 `ack`；
身体持续上报 `telemetry`、`percept`、`event`、`fault`。

任何躯体（ESP32、地瓜派网关、ROS2 桥、模拟体）只要实现这套帧，主机就认。

## 2. 治理（`src/app/body-governor.ts`）

仿 `send-governor`：先判断再下发，拒绝原因可解释。

- `stop` 永远放行（低电、静默、遥控中都停得下来）
- 主人手动操作不受静默时段限制
- agent 自主移动必须 `confirmed=true`
- 遥控租约期间拒绝 agent（谁在控制不打架）
- 时长/速度/转向按身体 `hello.limits` 与主机上限双重限幅
- 每小时/每日动作次数上限

## 3. 接入

环境变量给 dashboard 开身体：

```bash
TIDEPOOL_BODY=mock              # 模拟体（无硬件）
TIDEPOOL_BODY=mock:low-battery  # 演示“身体否决”
TIDEPOOL_BODY=ws://127.0.0.1:8765  # 网关（ESP32 / ROS 桥）
```

仪表盘右上角 🦿 打开身体面板：遥控、说一句、停止、遥测。

HTTP：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/body/state` | 握手信息/遥测/感知/审计 |
| POST | `/api/body/intent` | `{text:"前进 30 厘米"}` → 解析 + 治理 + 下发 |
| POST | `/api/body/teleop` | `{v,w,durationMs}`，拿 10 秒遥控租约 |
| POST | `/api/body/command` | `{type:"stop"}` |

## 4. QQ 指令（主机模拟可用）

主人私聊（或群里 @ 后）直接发：

```
!body                 # 身体状态：后端/电量/位置/障碍/本小时次数
!body 前进 30 厘米     # 一位意图
!body 左转 90 度
!body 停
!body why             # 最近动作审计
```

`!body` 走运维通道，不调用模型；身体在场摘要会以「身体：…」一行进入聊天上下文。

## 5. 仿真与测试（无硬件）

```bash
# 1) 启动一个 2D 仿真身体（WebSocket 网关，零依赖）
node dist/src/cli/body-sim.js --port 8765 --wall 1.5 --battery 100

# 2) 用联调工具直接连仿真体
node dist/src/cli/robot.js ws://127.0.0.1:8765 5

# 3) 让仪表盘连仿真体（而不是内置 mock）
#    在 dashboard 的 systemd 环境里设 TIDEPOOL_BODY=ws://127.0.0.1:8765

# 4) 场景测试：运动学精度 / 撞墙 / 低电 / 感知 / WS 往返
npm run body:test
```

仿真器包含：差速运动学、AABB 障碍碰撞、5 线 2D 感知、电量、bump 事件、10–20Hz 遥测；
仪表盘 /body 面板会把位置、轨迹和感知点画出来。

## 6. 联调

```bash
node dist/src/cli/robot.js mock 5          # 打印握手/遥测/事件，做一次动作
node dist/src/cli/robot.js mock:low-battery  # 看身体否决
node dist/src/cli/robot.js ws://127.0.0.1:8765
```

## 7. 路线

- **P0（本版）**：契约 + 模拟体 + 治理 + 仪表盘面板 + 测试
- **P1**：WebSocket 网关（ROS2 小车：`/cmd_vel`、`/odom`、`/scan`），主机零 ROS 依赖
- **P2**：ESP32 固件（本地 100Hz + 300ms 看门狗 + 硬件急停）
- **P3**：用 outcome/遥测做距离/角度自校准，动作进记忆与 `!body why`

## 8. 安全底线

反射层在身体上：避障、悬崖、倾斜、失联、急停，不依赖主机；
主机只做授权与审计。物理急停必须独立于软件。
