# 账号冷却后的恢复清单

> 适用：`data/login-paused` 存在、NapCat 已停、QQ 相关定时器被 disable 的状态。

## 1. 恢复前确认

```bash
cd ~/tidepool
ls data/login-paused            # 存在 = 还在暂停
docker ps --format '{{.Names}}' # 应该没有 napcat
systemctl is-active tidepool    # 可能是 active（kiosk 依赖），但 NapCat 是停的
```

## 2. 恢复服务（不登录）

```bash
sudo bash scripts/resume-qq.sh
```

这会：

- 删掉 `data/login-paused`
- 按 `data/paused-timers.txt` 把暂停时关掉的定时器恢复
- 把 napcat 的 restart 策略改回 `always` 并启动容器
- 启动 `tidepool`

**注意**：这一步之后 NapCat 会开始尝试登录。

## 3. 扫码登录

打开 NapCat WebUI（局域网）：

```
http://<树莓派IP>:6099/webui?token=<见 ~/qq/napcat/config/webui.json>
```

- 优先**扫码**，不要反复用密码回退（密码登录失败会转验证码，更容易被风控）
- 登录成功后仪表盘 `/api/device/status` 的 `online` 会变 true

## 4. 观察 10 分钟

```bash
# 应该没有新的掉线
journalctl -u tidepool --since "10 min ago" | grep -c "onebot] closed"
# 发送不应被暂停
cat data/qq-flapping 2>/dev/null && echo "还在暂停" || echo "无暂停标记"
```

确认稳定后，手动清一次（如果标记还在）：

```bash
rm -f data/qq-flapping data/qq-risk-controlled
```

## 5. 验证一轮对话

- 私聊发一句，确认有回复
- 看事件里是否出现 `send-gated` / `risk-paused` / `missed`
- 看 `data/events.jsonl` 里 `turn` 的 `tier` 和 `costCny`

## 6. 如果又掉登录

- **不要重启 NapCat 或 reboot 机器**
- 等 6 小时以上再试，或换手机网络验证账号是否正常
- 连续两次失败就回到暂停状态，继续冷却
