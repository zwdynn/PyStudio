# PyStudio 运营后台（网页版）

给小程序配的一个网页后台，不用装环境、不用编译，`node server.js` 就能用。能看到「谁在用、玩到哪一关、哪关没玩」，也能直接封禁/解封账号。

```
admin-web/
├─ server.js           本地服务：托管页面 + 把 /api 转发到云函数 HTTP 触发器
├─ start-admin.cmd     Windows 双击启动
└─ public/index.html   后台页面（单文件，无需构建）
```

## 一、启动

```bash
# 1) 连真实云函数（推荐）
node admin-web/server.js

# 2) 演示模式：假数据、不连云函数，任意密码可登录，用来先看效果
node admin-web/server.js --mock
```

Windows 下也可以直接双击 `admin-web/start-admin.cmd`。

启动后浏览器打开 **http://127.0.0.1:8899**。

- 密码：云开发控制台 → 云函数 → `PyStudio` → 函数配置 → 环境变量里的 `ADMIN_PASSWORD`；没设过就是 `Admin@2026`。
- 换端口：`PORT=9000 node admin-web/server.js`（PowerShell：`$env:PORT=9000; node admin-web/server.js`）。
- 换云函数地址：`CLOUD_ENDPOINT=https://你的域名/你的路由 node admin-web/server.js`。

## 一·五、让合作者访问（同一局域网，不给他密钥）

后台默认只监听 `127.0.0.1`，也就是**只有本机能打开**，别人访问不到。要让同一 WiFi / 办公室网络的合作者用浏览器访问，用局域网模式启动：

```bash
node admin-web/server.js --lan
```

Windows 直接双击 `admin-web/start-admin-lan.cmd`。

启动后终端会打印出可供别人访问的地址，类似：

```
  本机：http://127.0.0.1:8899
  局域网：http://10.48.22.169:8899   ← 发给合作者这个
  注意：局域网内任何能访问到此地址的人都会看到登录页，密码是唯一防线
```

把这行 `局域网` 地址发给合作者，他用浏览器打开、输入管理密码即可使用，**不需要 AppID、不需要 AppSecret、不需要 `wx.config.json`**。请求由你这台机器转发到云函数，密钥始终留在你本地。

注意事项：

- 双方必须在**同一个局域网**（同一 WiFi、同一路由器）。跨网络访问需要公网 IP 或内网穿透，不推荐直接做
- 首次启动 Windows 可能弹出防火墙提示，勾选「专用网络」并允许，否则对方连不上
- 你的电脑关机 / 休眠 / 退出服务，对方就访问不了
- 换端口照样生效：`PORT=9000 node admin-web/server.js --lan`
- **这是密码保护的后台，没有 HTTPS**。只在可信的内网用，不要做路由器端口映射暴露到公网；确实要公网访问，前面加一层 Nginx + HTTPS + 额外鉴权

## 二、页面上有什么

| 区域 | 内容 |
| --- | --- |
| 顶部统计 | 用户总数、今日活跃、今日新增、通关人次、封禁中、待处理反馈 |
| 用户管理 | 昵称 / openid / 五个场景的通关进度标签（绿=已通关、黄=进行中、灰=未开始）/ 已通关数 / 积分 / 登录次数 / 最近活跃 / 状态 |
| 行内操作 | **封禁**（填原因）、**解封**、**详情** |
| 用户详情 | 完整信息 + 每个场景的进度条（第几幕 / 共几幕）+ 封禁、解封、重置进度 |
| 关卡概览 | 每个场景的开始人数、通关人数、通关率 |
| 意见反馈 | 用户提交的建议，可标记「已处理」 |

支持按昵称 / openid 搜索，按「全部 / 仅正常 / 仅已封禁」筛选，每页 20 / 50 / 100 条。

封禁后，小程序端 `login` 与 `saveProgress` 都会返回 403「账号已被封禁」，用户会看到封禁原因。

## 三、接口约定（云函数管理端）

页面所有请求都发到本地 `/api`，服务端再转发成：

```
POST <云函数 HTTP 触发器>
{ "action": "admin", "admin_password": "...", "op": "list", ... }
```

| op | 作用 | 关键参数 |
| --- | --- | --- |
| `list` | 用户列表（含各场景进度） | `page` `pageSize` `keyword` `status=all/normal/banned` |
| `user` | 单个用户详情 | `target_openid` |
| `ban` | 封禁 | `target_openid` `ban_reason` |
| `unban` | 解封 | `target_openid` |
| `resetProgress` | 清空该用户进度 | `target_openid` |
| `stats` | 顶部统计 | — |
| `overview` | 各关卡开始/通关人数 | — |
| `feedbacks` | 反馈列表 | `pageSize` |
| `resolveFeedback` | 反馈标记已处理 | `feedback_id` |

## 四、必须先重新部署云函数

后台依赖 `cloudfunctions/PyStudio/index.js` 里新增的管理端能力（列表带进度、概览、重置进度）。

**当前线上那版不是这份代码**——直接 POST 任何 JSON 给云函数地址，它会原样把请求体吐回来，说明线上跑的还是最早的占位版本。所以：

1. 打开微信开发者工具，确认云开发环境已选中；
2. 在文件树里右键 `cloudfunctions/PyStudio` → **上传并部署：云端安装依赖**；
3. 等部署完成，在后台点「刷新」，能正常出数据就通了。

如果后台提示「云函数返回的数据格式不对」，就是这一步还没做。

## 五、放到服务器上（可选）

页面本身是静态的，`/api` 由 Node 转发，所以把 `admin-web` 整个目录拷到有 Node 的服务器上：

```bash
PORT=9000 node server.js
```

然后浏览器访问 `http://服务器IP:9000`。注意两点：

- 对外暴露前建议加一层 Nginx Basic Auth 或限制来源 IP，管理密码虽然是云函数校验的，但页面不该随便给人看；
- 服务器要能访问 `*.tcloudbase.com`（默认即可）。

## 六、安全说明

- 管理密码只存在浏览器 `sessionStorage`，关掉标签页就没了；每次请求带给云函数，由云函数比对 `ADMIN_PASSWORD`。
- 页面本身不做任何权限判断，真正的拦截在云函数；就算绕过页面直接调接口，没有密码一样返回 401。
- 建议把云函数环境变量 `ADMIN_PASSWORD` 改成自己的强密码，别用默认的 `Admin@2026`。

## 七、HTTP 路由绑坏了怎么办（OpenAPI 直连）

现象：`https://<默认域名>/PyStudio?action=health` 返回空白，或者 POST 时把请求体原样吐回来（`{"action":"health"}` → `{"action":"health"}`），响应头里 `x-cloudbase-context` 解出来的 `serviceVersion` 是 `dummy-version`。

这说明「路由管理」里 `/PyStudio` 这条路由虽然在、类型也是云函数，但实际被一个占位版本接管了，改 `$DEFAULT` / `$LATEST` 也不生效。

后台支持改用微信官方 OpenAPI 直接调函数，**完全绕开路由**（等价于小程序里的 `wx.cloud.callFunction`，直接命中函数最新代码）：

```bash
node admin-web/configure.js --secret=你的AppSecret
```

- AppSecret 在 微信公众平台 `mp.weixin.qq.com` → 开发管理 → 开发设置 → 开发者ID
- AppID 会自动从 `project.config.json` 读取（当前是 `wx28acd355a06c5908`）
- 环境默认 `unfortunate-marlin-d5cri6f5f4af1`，函数名 `PyStudio`，可用 `--env=`、`--name=` 覆盖
- 脚本会立刻测试一次：先取 access_token，再调 `health`，把云函数的真实返回打印出来

配置写入 `admin-web/wx.config.json`，重启 `node admin-web/server.js` 后自动生效，登录页顶部会显示「已直连云函数」。

其他命令：

```bash
node admin-web/configure.js --test     # 只测试，不写入
node admin-web/configure.js --clear    # 删掉配置，回到 HTTP 路由模式
```

### 诊断页

不管用哪种通道，浏览器打开 `http://127.0.0.1:8899/api/diag`，会同时给出两条通道的原始返回：

```json
{
  "mode": "openapi",
  "http":   { "code": -1, "msg": "地址 ... 返回的数据不是后台需要的格式" },
  "openapi": { "code": 401, "msg": "管理员密码错误" },
  "openapiExplain": "OpenAPI 通道打通了（401 = 密码校验失败，属正常，说明云函数已执行）"
}
```

看到 `openapi.code === 401` 就说明函数真的被调到了，剩下只是密码对不对的问题。
