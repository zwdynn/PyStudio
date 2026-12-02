# 协作开发指南

给新加入的开发者看。按顺序做完这五步，就能在本机跑起来、改代码、提交。

> 一句话前提：这是一个**共用一套云环境**的项目。代码在 Git 里，数据在云端。所以最容易出问题的不是代码本身，而是**权限**和**密钥**。

---

## 一、五分钟跑起来（Checklist）

| # | 做什么 | 谁来做 |
| --- | --- | --- |
| 1 | 把对方微信号加为小程序「开发者」 | 管理员（小程序管理员扫码） |
| 2 | 把对方微信号加为云开发「环境成员」 | 管理员 |
| 3 | `git clone` + `npm install` + `npm run build:weapp` | 开发者 |
| 4 | 微信开发者工具导入**项目根目录**，确认 AppID 与云环境 | 开发者 |
| 5 | 打开「我的 → 云连接自检」，五项全绿即成功 | 开发者 |

少任何一步的典型症状：

- 少第 1 步 → 开发者工具能打开，但**真机预览/上传按钮是灰的**，或提示「无权限」
- 少第 2 步 → 云开发面板能进，但调云函数报「无权限操作」/数据库读不到
- 少第 3 步 → 开发者工具里 `dist/` 是空的，控制台一堆「module not found」
- 少第 4 步 → 报 `env not exists`

---

## 二、权限（管理员操作一次即可）

### 2.1 小程序开发者权限

1. 打开 [mp.weixin.qq.com](https://mp.weixin.qq.com) → 登录
2. 左侧 **管理 → 成员管理 → 项目成员**
3. 「添加成员」→ 填对方**微信号**（不是昵称）→ 权限勾选 **开发者**
4. 对方用这个微信扫码登录微信开发者工具

> 只有「开发者」及以上才能真机调试和上传代码。「体验成员」只能扫码体验，不能改代码。

### 2.2 云开发环境权限

云开发环境是独立的一套权限，**加了小程序开发者不等于能操作云资源**。

1. 微信开发者工具 → 云开发面板 → 左上角确认环境是 `unfortunate-marlin-d5cri6f5f4af1`
2. 进入 [云开发控制台](https://cloud.weixin.qq.com) → 当前环境 → **设置 / 环境配置 → 成员与权限**
3. 添加对方微信号，角色给 **开发者**（需要管理数据库和云函数的给「管理员」）

### 2.3 AppID 不要改

`project.config.json` 里的 `appid` 是 `wx28acd355a06c5908`，**所有人共用，不要改成自己的**。改了就变成另一个小程序，云环境和数据全对不上。

每个人本地的个人设置（编译模式、上次打开页面等）在 `project.private.config.json`，这个文件已在 `.gitignore` 里，各人自己生成、不要提交。

---

## 三、构建：`dist/` 不在仓库里（最容易踩的一条）

> ⚠️ **重点强调：`dist/` 是构建产物，被 `.gitignore` 排除，仓库里没有它。**
> 所以 `git clone` 下来之后，微信开发者工具打开会看到空目录或一堆报错，这是**正常现象，不是你拉错了分支**。
> 必须先在自己机器上构建一次，`dist/` 才会生成。

`project.config.json` 的 `miniprogramRoot` 指向 `dist/`，而 `dist/` 是 Taro 的构建产物，**没有入库**。所以克隆下来直接用开发者工具打开是跑不起来的，必须先构建：

```bash
npm install
npm run build:weapp     # 一次性构建，产物输出到 dist/
npm run dev:weapp       # 开发时用，监听文件变化自动重建
```

构建完 `dist/` 才会出现，开发者工具里才能看到页面。

换句话说：

| 你拿到的东西 | 里面有 `dist/` 吗 | 能不能直接打开 |
| --- | --- | --- |
| `git clone` 下来的仓库 | ❌ 没有 | 不能，先 `npm install && npm run build:weapp` |
| GitHub 上的仓库页面 | ❌ 没有 | 同上 |
| 别人给你的 `.zip` 交接包 | ✅ 有 | 能，解压后用开发者工具打开根目录即可 |

如果你只想要「拉下来就能用」，可以自己构建一次后把 `dist/` 一起提交，但**不建议**：它约 6 MB，两人同时构建时 `dist/*.js` 几乎必然冲突，反而更麻烦。约定好「改完 `src` 谁 build 谁负责」比把产物塞进 Git 干净得多。

**两个必须知道的坑：**

- 构建脚本里 `build:weapp` 带了 `--no-check`。原因是 Taro 4.1.9 在依赖树里同时存在 ajv 6 / ajv 8 时，配置校验会死循环（进度条卡在 0%、CPU 空转）。手动执行时也要带上：`npx taro build --type weapp --no-check`
- `dist/` 里如果有旧的构建结果，改完 `src` 要重新构建才生效。开发者工具不会自动编译 Taro 源码

---

## 四、密钥：AppSecret 绝对不能进仓库

| 文件 | 内容 | 处理 |
| --- | --- | --- |
| `admin-web/wx.config.json` | AppID + **AppSecret** | 已在 `.gitignore`，**永远不要提交** |
| `project.private.config.json` | 个人 IDE 设置 | 已在 `.gitignore` |
| `admin-web/server.js` 等源码 | 只有默认管理密码 | 可提交 |

### 4.1 AppSecret 是什么级别的凭据

它能换取 `access_token`，等于**这个小程序的最高 API 权限**：可以读写云数据库、调用任何云函数、改用户资料。泄露等于把后台交出去。

所以：

- 不进 Git、不发群、不写进文档、不截图
- 只有小程序管理员能在 [mp.weixin.qq.com](https://mp.weixin.qq.com) → 开发管理 → 开发设置 → 开发者ID 里看到，**看不到就找管理员要，不要自己猜**
- 一旦怀疑泄露，立刻在该页面点「重置」，旧密钥立即失效

### 4.2 各人怎么配（两种方式，选一种）

**方式 A：本地生成配置（推荐给日常开发）**

```bash
node admin-web/configure.js --secret=你的AppSecret
```

脚本会写入 `admin-web/wx.config.json`（不入库）并立刻自测。删掉这个文件就等于清除配置，也可以用 `node admin-web/configure.js --clear`。

**方式 B：环境变量（推荐给部署到服务器/CI）**

```bash
WX_APPID=wx28acd355a06c5908
WX_APPSECRET=xxx
CLOUD_ENV=unfortunate-marlin-d5cri6f5f4af1
CLOUD_FUNCTION=PyStudio
```

环境变量优先级高于 `wx.config.json`。服务器上这样配，**密钥不进磁盘文件**，是更干净的做法。

### 4.3 只看界面不需要密钥

```bash
node admin-web/server.js --mock      # 演示模式，内置假数据，任意密码可进
```

改样式、调布局、试交互都用这个，不用碰真实数据，也不需要 AppSecret。

### 4.4 多人怎么分工用后台（推荐做法）

**推荐：由一个人统一运行后台，其他人只访问网页。** 这样 AppSecret 只有一份、只存在一台机器上，其他人完全不需要接触。

维护者这台机器：

```bash
node admin-web/server.js --lan
# 或双击 admin-web/start-admin-lan.cmd
```

启动后会打印局域网地址，例如 `http://10.48.22.169:8899`，把这个地址发给合作者，他浏览器打开、输入管理密码就能用。

| 角色 | 需要 AppSecret | 怎么用后台 |
| --- | --- | --- |
| 维护者（跑服务的那台机器） | 需要，只存在本地 | `--lan` 启动，自己开 `127.0.0.1` |
| 其他开发者 | **不需要** | 浏览器打开维护者给的局域网地址 |

前提和限制：

- 必须在**同一局域网**（同一 WiFi / 同一路由器）
- Windows 首次启动会弹防火墙提示，勾「专用网络」允许，否则别人连不上
- 维护者关机或退出服务，其他人就打不开
- 没有 HTTPS，只在可信内网用，**不要做端口映射暴露到公网**

如果确实需要各人独立跑后台，那就各自用 `configure.js --secret=...` 生成自己的 `wx.config.json`——但注意这等于把同一个密钥复制到多台机器，泄密面变大，不如上面那种方式可控。

细节见 [admin-web/README.md](./admin-web/README.md) 的「一·五、让合作者访问」。

### 4.5 管理密码

后台和小程序管理页共用云函数环境变量 `ADMIN_PASSWORD`，没设置时默认 `Admin@2026`。

既然要多人协作，**建议现在就设一个强密码**：云开发控制台 → 云函数 → `PyStudio` → 函数配置 → 环境变量 → 加 `ADMIN_PASSWORD`。生效不用重新部署。

---

## 五、云函数：谁改谁部署，别同时部署

`cloudfunctions/PyStudio` 是唯一的云函数，**函数名 `PyStudio` 大小写敏感**，和 `src/config/cloud.ts` 里的 `CLOUD_FUNCTION_NAME` 必须一致。

### 5.1 部署步骤

微信开发者工具 → 云开发面板确认环境 → 右键 `cloudfunctions/PyStudio` → **上传并部署：云端安装依赖**（不要选「仅上传文件」，那不更新函数）

### 5.2 三条实战经验

| 报错 | 原因 | 处理 |
| --- | --- | --- |
| `ResourceInUse.FunctionName` | 云端已有同名函数 | 去云端把旧的删掉/重命名，再部署 |
| `ResourceNotFound.Function` | 开发者工具缓存和云端不同步 | 完全退出工具重开，或先在云端建同名空函数再覆盖 |
| 部署成功但行为没变 | 部署到了别的环境 | 看云开发面板顶部环境 ID，必须是 `unfortunate-marlin-...` |

### 5.3 验证

部署后测一次，返回里有 `"version"` 字段才是新代码：

```bash
node admin-web/configure.js --test
```

### 5.4 协作纪律

- 云函数是**全局单例**，两个人同时部署会互相覆盖。改动前在群里说一句，改完立刻部署并通知
- 部署期间线上小程序会短暂报错（函数在更新），尽量避开使用高峰
- **不要**在正式环境里反复测试封禁/重置进度，会污染真实用户数据

---

## 六、数据库：一套数据，所有人共用

三个集合：`users`、`game_progress`、`feedbacks`。云函数首次调用会尝试自动创建，失败时按提示去控制台手建。

权限建议统一设为 **「仅管理端可读写」**：所有读写都走云函数（云端自带管理员身份），前端不直连数据库，这样规则最简单也最安全。

因为只有一套数据，请注意：

- 调试「封禁」功能前，先确认封的是测试账号，别封到真实用户
- 需要清数据时先在控制台导出 JSON 备份
- 别在正式环境跑批量脚本

---

## 七、Git 协作

```bash
git checkout -b feature/你的功能
# 改代码、本地验证
git add -p                 # 逐块确认，别 git add -A
git commit -m "feat: 说明"
git push -u origin feature/你的功能
```

然后在 GitHub 上开 PR 合到 `main`。

**提交前必查一遍**（三步，10 秒）：

```bash
git status                 # 有没有 wx.config.json、dist/、.uploads/
git diff --cached | grep -i "secret\|password"   # 有没有硬编码密钥
```

`main` 分支保持随时可构建。不熟 Git 的话，至少做到：**不直接往 `main` 推、不 `push -f`**。

冲突高发文件：

- `src/config/cloud.ts` — 环境 ID 只有一份，不要改成自己本地环境后提交
- `admin-web/public/index.html` — 单文件后台，两个人都改样式容易冲突，改之前说一声

---

## 八、环境有效期

当前云环境 `unfortunate-marlin-d5cri6f5f4af1` 是个人版套餐，**2026-12-31 到期**。到期不续费，小程序和网页后台会同时失效（云函数、数据库都停）。

多人协作期间建议指定一个人负责跟进续费，别等到当天才发现。

---

## 九、排障顺序

遇到「云端连不上」，按这个顺序查，别一上来就改代码：

1. 云开发面板顶部环境 ID 对不对（`unfortunate-marlin-...`）
2. 云函数列表里 `PyStudio` 在不在、更新时间是不是你刚部署的
3. 控制台「云端测试」跑 `{"action":"health"}` → 有 `version` 说明函数正常
4. 正常的话问题在前端：`src/config/cloud.ts` 的环境 ID、`dist/` 有没有重新构建
5. 后台相关：浏览器打开 `http://127.0.0.1:8899/api/diag`，会同时报告「HTTP 路由」和「OpenAPI 直连」两条通道的原始返回

更细的部署步骤见 [云开发部署说明.md](./云开发部署说明.md)，后台单独说明见 [admin-web/README.md](./admin-web/README.md)。
