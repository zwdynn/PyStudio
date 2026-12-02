#!/usr/bin/env node
/**
 * PyStudio 运营后台 —— 本地服务
 *
 * 作用：
 *   1. 托管 admin-web/public 下的后台页面（同源，无需处理跨域）
 *   2. 把 /api 的请求转发到云函数 HTTP 触发器，密码等敏感信息不落到浏览器持久化之外
 *
 * 用法：
 *   node admin-web/server.js                  # 连真实云函数，只允许本机访问
 *   node admin-web/server.js --mock           # 演示模式（假数据，不连云函数）
 *   node admin-web/server.js --lan            # 允许同一局域网的其他电脑访问
 *   PORT=9000 node admin-web/server.js        # 换端口
 *
 * 环境变量：
 *   PORT            监听端口，默认 8899
 *   HOST            监听地址，默认 127.0.0.1（--lan 等同于 0.0.0.0）
 *   CLOUD_ENDPOINT  云函数 HTTP 地址，默认下面写死的那个
 *   MOCK=1          等同于 --mock
 */

const http = require('http')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { URL } = require('url')

const PORT = Number(process.env.PORT) || 8899
const ARGS = process.argv.slice(2)
const MOCK = ARGS.includes('--mock') || process.env.MOCK === '1'
// 默认只监听回环地址：本机以外访问不到，避免把后台暴露到公共网络
const HOST = process.env.HOST || (ARGS.includes('--lan') ? '0.0.0.0' : '127.0.0.1')
const CLOUD_ENDPOINT =
  process.env.CLOUD_ENDPOINT ||
  // 控制台「路由管理」里这个环境唯一的默认域名（随机名 + 账号后缀，不等于环境 ID）
  'https://unfortunate-marlin-d5cri6f5f4af1-1545838520.ap-shanghai.app.tcloudbase.com/PyStudio'

// ======================= 直连通道（绕开 HTTP 路由） =======================
// 有些环境的「路由管理」里 /PyStudio 绑的是 dummy 版本，HTTP 访问永远调不到真代码。
// 这时改用微信官方 OpenAPI tcb/invokecloudfunction，等价于小程序里的 wx.cloud.callFunction，
// 直接命中函数最新代码，不经过 tcbgw 路由。
// 配置来源优先级：环境变量 > admin-web/wx.config.json
const WX_CONF_PATH = path.join(__dirname, 'wx.config.json')

const loadWxConfig = () => {
  let file = {}
  try {
    if (fs.existsSync(WX_CONF_PATH)) file = JSON.parse(fs.readFileSync(WX_CONF_PATH, 'utf8')) || {}
  } catch (e) {
    console.warn('  [warn] wx.config.json 解析失败，已忽略：', e.message)
  }
  return {
    appid: process.env.WX_APPID || file.appid || '',
    secret: process.env.WX_APPSECRET || file.secret || '',
    env: process.env.CLOUD_ENV || file.env || 'unfortunate-marlin-d5cri6f5f4af1',
    name: process.env.CLOUD_FUNCTION || file.functionName || 'PyStudio'
  }
}

const WX_CONF = loadWxConfig()
const USE_OPENAPI = Boolean(WX_CONF.appid && WX_CONF.secret)

let tokenCache = { token: '', expireAt: 0 }

// 用稳定版接口取 token：老接口 cgi-bin/token 每调用一次就会让上一次的 token 失效，
// 多个进程（小程序后台、配置脚本、本服务）同时取会互相顶掉，表现为 40001 invalid credential。
const fetchToken = async (forceRefresh) => {
  let resp
  try {
    resp = await fetch('https://api.weixin.qq.com/cgi-bin/stable_token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credential',
        appid: WX_CONF.appid,
        secret: WX_CONF.secret,
        force_refresh: Boolean(forceRefresh)
      }),
      signal: AbortSignal.timeout(15000)
    })
  } catch (err) {
    throw new Error(`获取 access_token 失败（网络）：${(err && err.message) || err}`)
  }
  const j = await resp.json().catch(() => ({}))
  if (!j.access_token) {
    const hint =
      j.errcode === 40125 || j.errcode === 40164
        ? '（AppSecret 不对，或调用 IP 不在白名单里：公众平台 → 开发管理 → 开发设置 → IP 白名单）'
        : ''
    throw new Error(`获取 access_token 失败：${j.errcode || '?'} ${j.errmsg || ''} ${hint}`.trim())
  }
  return { token: j.access_token, expiresIn: j.expires_in || 7200 }
}

const getAccessToken = async (forceRefresh) => {
  if (!forceRefresh && tokenCache.token && Date.now() < tokenCache.expireAt) return tokenCache.token
  const { token, expiresIn } = await fetchToken(forceRefresh)
  tokenCache = { token, expireAt: Date.now() + Math.max(60, expiresIn - 300) * 1000 }
  return token
}

const callCloudOpenApi = async (payload, retried) => {
  const token = await getAccessToken(retried === true)
  const url =
    'https://api.weixin.qq.com/tcb/invokecloudfunction' +
    `?access_token=${encodeURIComponent(token)}` +
    `&env=${encodeURIComponent(WX_CONF.env)}` +
    `&name=${encodeURIComponent(WX_CONF.name)}`
  let resp
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'admin', ...payload }),
      signal: AbortSignal.timeout(20000)
    })
  } catch (err) {
    return { code: -1, msg: `调用云函数失败（网络）：${(err && err.message) || err}` }
  }

  const text = await resp.text()
  let j
  try {
    j = JSON.parse(text)
  } catch (e) {
    return { code: -1, msg: `OpenAPI 返回的不是 JSON（HTTP ${resp.status}）：${text.slice(0, 200)}` }
  }

  // token 被别处顶掉：强制刷新后重试一次
  if (j.errcode === 40001 || j.errcode === 40014 || j.errcode === 42001) {
    if (!retried) {
      tokenCache = { token: '', expireAt: 0 }
      return callCloudOpenApi(payload, true)
    }
  }

  if (j.errcode) {
    const map = {
      '-501000': '环境不存在，或这个 AppID 下没有该云开发环境',
      '-604100': '云函数不存在，检查函数名是否叫 PyStudio',
      45009: '调用太频繁，稍等一会'
    }
    const extra = map[String(j.errcode)] ? `（${map[String(j.errcode)]}）` : ''
    return { code: -1, msg: `OpenAPI 报错 ${j.errcode}：${j.errmsg || ''}${extra}` }
  }

  const raw = j.resp_data !== undefined ? j.resp_data : j
  let data = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw)
    } catch (e) {
      return { code: -1, msg: `云函数返回的内容不是 JSON：${raw.slice(0, 200)}` }
    }
  }

  if (!data || data.code === undefined) {
    return {
      code: -1,
      msg: `云函数返回的数据不是后台需要的格式（可能云端还是旧版桩代码）：${JSON.stringify(data).slice(0, 200)}`
    }
  }
  return data
}

const PUBLIC_DIR = path.join(__dirname, 'public')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
}

const LEVELS = [
  { id: 'library', name: '图书馆', totalActs: 4 },
  { id: 'gym', name: '体育馆', totalActs: 4 },
  { id: 'canteen', name: '食堂', totalActs: 3 },
  { id: 'teaching', name: '食品学院', totalActs: 4 },
  { id: 'dormitory', name: '宿舍区', totalActs: 3 }
]

const sendJson = (res, obj, status = 200) => {
  const body = JSON.stringify(obj)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  })
  res.end(body)
}

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = ''
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 1024 * 1024) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      raw += chunk
    })
    req.on('end', () => resolve(raw))
    req.on('error', reject)
  })

// ======================= 演示模式：假数据 =======================

const mock = (() => {
  const NAMES = [
    ['林一鸣', 'library|gym|canteen|teaching|dormitory'],
    ['陈小满', 'library|gym|canteen'],
    ['苏格拉底没有底', 'library|gym'],
    ['阿七', 'library'],
    ['Milk', ''],
    ['吴桐', 'library|gym|canteen|teaching'],
    ['李知遥', 'library'],
    ['晚风', 'library|gym|canteen|teaching|dormitory'],
    ['土豆烧牛肉', ''],
    ['赵沐', 'library|gym|canteen|teaching'],
    ['静夜思', 'library|gym'],
    ['Kepler', 'library'],
    ['何同学', ''],
    ['张小雨', 'library|gym|canteen']
  ]

  const dayOffset = (n) => new Date(Date.now() - n * 86400000)

  const users = NAMES.map(([nickname, done], i) => {
    const doneIds = done ? done.split('|') : []
    const levels = LEVELS.map((def) => {
      const completed = doneIds.includes(def.id)
      const currentAct = completed ? def.totalActs : i % 3 === 0 ? Math.min(def.totalActs, 2) : 1
      return { id: def.id, name: def.name, unlocked: true, completed, currentAct, totalActs: def.totalActs }
    })
    const completedCount = levels.filter((l) => l.completed).length
    const actSum = levels.reduce((s, l) => s + (l.completed ? l.totalActs : l.currentAct) - 1, 0)
    return {
      openid: `o${String(i + 1).padStart(2, '0')}MockOpenid${(1000 + i * 37).toString(36)}`,
      nickname,
      avatar: '',
      score: completedCount * 100 + actSum * 10,
      completedCount,
      is_ban: i === 8 || i === 12,
      ban_reason: i === 8 ? '刷进度数据' : i === 12 ? '多发广告' : '',
      banTime: i === 8 ? dayOffset(1) : null,
      loginCount: 3 + ((i * 7) % 25),
      createTime: dayOffset(20 - i),
      lastLoginTime: dayOffset(i % 6),
      levels
    }
  })

  const feedbacks = [
    { _id: 'f1', nickname: '陈小满', openid: users[1].openid, contact: '', content: '体育馆第三幕的提示太隐晦了，卡了半小时才过。', status: 'pending', createTime: dayOffset(0) },
    { _id: 'f2', nickname: 'Milk', openid: users[4].openid, contact: 'milk@example.com', content: '希望加一个夜间模式，晚上在地图上太刺眼。', status: 'pending', createTime: dayOffset(1) },
    { _id: 'f3', nickname: '赵沐', openid: users[9].openid, contact: '', content: '食堂的题目有错别字，“蒸”写成了“争”。', status: 'done', createTime: dayOffset(4) }
  ]

  const page = (list, p, size) => {
    const total = list.length
    const pageSize = Math.max(1, Math.min(100, Number(size) || 20))
    const p0 = Math.max(1, Math.min(10000, Number(p) || 1))
    return { list: list.slice((p0 - 1) * pageSize, p0 * pageSize), total, page: p0, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) }
  }

  const handle = (payload) => {
    const op = payload.op || payload.action
    if (!payload.admin_password) return { code: 401, msg: '管理员密码错误' }

    switch (op) {
      case 'list': {
        let list = users.slice()
        const kw = String(payload.keyword || '').trim().toLowerCase()
        if (kw) list = list.filter((u) => u.nickname.toLowerCase().includes(kw) || u.openid.toLowerCase().includes(kw))
        if (payload.status === 'banned') list = list.filter((u) => u.is_ban)
        if (payload.status === 'normal') list = list.filter((u) => !u.is_ban)
        const r = page(list, payload.page, payload.pageSize)
        return { code: 0, msg: 'ok', data: r }
      }
      case 'user': {
        const u = users.find((x) => x.openid === (payload.target_openid || payload.openid))
        if (!u) return { code: 404, msg: '用户不存在' }
        return { code: 0, msg: 'ok', data: { user: u, levels: u.levels } }
      }
      case 'ban': {
        const u = users.find((x) => x.openid === (payload.target_openid || payload.openid))
        if (!u) return { code: 404, msg: '用户不存在' }
        u.is_ban = true
        u.ban_reason = String(payload.ban_reason || '违规操作').slice(0, 50)
        u.banTime = new Date()
        return { code: 0, msg: '已封禁' }
      }
      case 'unban': {
        const u = users.find((x) => x.openid === (payload.target_openid || payload.openid))
        if (!u) return { code: 404, msg: '用户不存在' }
        u.is_ban = false
        u.ban_reason = ''
        u.banTime = null
        return { code: 0, msg: '已解封' }
      }
      case 'resetProgress': {
        const u = users.find((x) => x.openid === (payload.target_openid || payload.openid))
        if (!u) return { code: 404, msg: '用户不存在' }
        u.levels = u.levels.map((l) => ({ ...l, completed: false, currentAct: 1 }))
        u.completedCount = 0
        u.score = 0
        return { code: 0, msg: '进度已重置' }
      }
      case 'stats': {
        const today = new Date()
        today.setHours(0, 0, 0, 0)
        return {
          code: 0,
          msg: 'ok',
          data: {
            totalUsers: users.length,
            bannedUsers: users.filter((u) => u.is_ban).length,
            pendingFeedback: feedbacks.filter((f) => f.status === 'pending').length,
            completedProgress: users.reduce((s, u) => s + u.completedCount, 0),
            todayNew: users.filter((u) => new Date(u.createTime) >= today).length,
            activeToday: users.filter((u) => new Date(u.lastLoginTime) >= today).length,
            totalLevels: LEVELS.length
          }
        }
      }
      case 'overview':
        return {
          code: 0,
          msg: 'ok',
          data: {
            totalUsers: users.length,
            levels: LEVELS.map((def) => ({
              id: def.id,
              name: def.name,
              totalActs: def.totalActs,
              started: users.filter((u) => {
                const l = u.levels.find((x) => x.id === def.id)
                return l && (l.completed || l.currentAct > 1)
              }).length,
              completed: users.filter((u) => u.levels.find((x) => x.id === def.id && x.completed)).length
            }))
          }
        }
      case 'feedbacks':
        return { code: 0, msg: 'ok', data: { list: feedbacks.slice() } }
      case 'resolveFeedback': {
        const f = feedbacks.find((x) => x._id === (payload.feedback_id || payload.id))
        if (!f) return { code: 404, msg: '反馈不存在' }
        f.status = 'done'
        return { code: 0, msg: '已标记为已处理' }
      }
      default:
        return { code: 400, msg: `演示模式不支持的操作：${op}` }
    }
  }

  return { handle }
})()

// ======================= 转发到云函数 =======================

// 只允许指向云开发/云托管的 https 地址，避免这个接口被当成任意请求转发器
const sanitizeEndpoint = (value) => {
  const s = String(value || '').trim()
  if (!s) return ''
  let u
  try {
    u = new URL(s)
  } catch (e) {
    return ''
  }
  if (u.protocol !== 'https:') return ''
  const host = u.hostname
  const okHost =
    /\.tcloudbase\.com$/.test(host) ||
    /\.tcloudbaseapp\.com$/.test(host) ||
    /\.tencentcloudbase\.com$/.test(host) ||
    /\.tencentscf\.com$/.test(host) ||
    host === '127.0.0.1' ||
    host === 'localhost'
  if (!okHost) return ''
  return u.href
}

const callCloud = async (payload, endpoint) => {
  const target = endpoint || CLOUD_ENDPOINT
  const body = JSON.stringify({ action: 'admin', ...payload })
  let resp
  try {
    resp = await fetch(target, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      signal: AbortSignal.timeout(20000)
    })
  } catch (err) {
    return { code: -1, msg: `连不上云函数（${target}）：${(err && err.message) || err}` }
  }

  const text = await resp.text()
  if (!text) {
    return {
      code: -1,
      msg: `云函数返回空响应（HTTP ${resp.status}）。地址 ${target} 上的路由可能没有正确绑定到云函数 PyStudio，或绑定的不是「云函数」类型。`
    }
  }

  let data
  try {
    data = JSON.parse(text)
  } catch (e) {
    return { code: -1, msg: `云函数返回的不是 JSON（HTTP ${resp.status}）：${text.slice(0, 200)}` }
  }

  // 兜底提示：线上还是「回显事件」的占位版本时，避免后台只看到一堆看不懂的字段
  if (data && data.code === undefined) {
    return {
      code: -1,
      msg: `地址 ${target} 返回的数据不是后台需要的格式（可能不是 PyStudio 函数，或还是旧版/占位版本）。请在路由管理里确认这个路径绑定的是「云函数 PyStudio」。`
    }
  }
  return data
}

// ======================= HTTP 服务 =======================

const serveStatic = (req, res, pathname) => {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '')
  const filePath = path.join(PUBLIC_DIR, rel)
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden')
    return
  }
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      // 单页应用：未知路径回落到 index.html
      fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, html) => {
        if (e2) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('404')
          return
        }
        res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' })
        res.end(html)
      })
      return
    }
    const ext = path.extname(filePath).toLowerCase()
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': 'no-store'
    })
    res.end(buf)
  })
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`)
  const pathname = parsed.pathname

  if (pathname === '/api/health') {
    sendJson(res, {
      ok: true,
      mock: MOCK,
      mode: MOCK ? 'mock' : USE_OPENAPI ? 'openapi' : 'http',
      endpoint: MOCK ? null : CLOUD_ENDPOINT,
      cloudEnv: USE_OPENAPI ? WX_CONF.env : null,
      cloudFunction: USE_OPENAPI ? WX_CONF.name : null,
      appid: USE_OPENAPI ? WX_CONF.appid : null
    })
    return
  }

  // 诊断：分别试「HTTP 路由」和「OpenAPI 直连」，把原始返回都给出来
  if (pathname === '/api/diag') {
    const result = { mode: MOCK ? 'mock' : USE_OPENAPI ? 'openapi' : 'http' }
    if (!MOCK) {
      result.http = await callCloud({ op: 'stats', admin_password: '__diag__' }).catch((e) => ({
        code: -1,
        msg: e.message
      }))
      if (USE_OPENAPI) {
        result.openapi = await callCloudOpenApi({ op: 'stats', admin_password: '__diag__' }).catch((e) => ({
          code: -1,
          msg: e.message
        }))
        result.openapiExplain =
          result.openapi && result.openapi.code === 401
            ? 'OpenAPI 通道打通了（401 = 密码校验失败，属正常，说明云函数已执行）'
            : result.openapi && result.openapi.code === 0
              ? 'OpenAPI 通道完全正常'
              : 'OpenAPI 通道仍有问题，看 msg'
      }
    }
    sendJson(res, result)
    return
  }

  if (pathname === '/api' && req.method === 'POST') {
    let payload
    try {
      const raw = await readBody(req)
      payload = raw ? JSON.parse(raw) : {}
    } catch (err) {
      sendJson(res, { code: -1, msg: `请求体解析失败：${err.message}` })
      return
    }
    // 页面可以按次指定接口地址（切换环境时不用改代码重启）
    const override = sanitizeEndpoint(payload.__endpoint)
    delete payload.__endpoint
    try {
      let result
      if (MOCK) {
        result = mock.handle(payload)
      } else if (USE_OPENAPI && !override) {
        result = await callCloudOpenApi(payload)
      } else {
        result = await callCloud(payload, override)
      }
      sendJson(res, result)
    } catch (err) {
      sendJson(res, { code: -1, msg: (err && err.message) || '服务器错误' })
    }
    return
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(req, res, pathname)
    return
  }

  sendJson(res, { code: -1, msg: 'Method Not Allowed' }, 405)
})

server.listen(PORT, HOST, () => {
  const line = '='.repeat(58)
  const lanIps = []
  if (HOST === '0.0.0.0') {
    // 过滤虚拟网卡（WSL / Hyper-V / VMware / VirtualBox）和自动私有地址，只留真实内网地址
    const skip = /vEthernet|虚拟|Virtual|VMware|VirtualBox|Loopback|Bluetooth|WSL|本地连接\s*\*/i
    const nets = os.networkInterfaces()
    for (const name of Object.keys(nets)) {
      if (skip.test(name)) continue
      for (const net of nets[name] || []) {
        if (net.family === 'IPv4' && !net.internal && !/^169\.254\./.test(net.address)) {
          lanIps.push(net.address)
        }
      }
    }
  }

  console.log(line)
  console.log('  PyStudio 运营后台已启动')
  console.log(`  本机：http://127.0.0.1:${PORT}`)
  if (lanIps.length) {
    lanIps.forEach((ip, i) => {
      const tag = i === 0 ? '   ← 发给合作者这个' : ''
      console.log(`  局域网：http://${ip}:${PORT}${tag}`)
    })
    console.log('  注意：局域网内任何能访问到此地址的人都会看到登录页，密码是唯一防线')
  } else if (HOST === '0.0.0.0') {
    console.log('  局域网：未检测到可用的内网地址（可能没连网）')
  } else {
    console.log('  仅本机可访问；要让合作者打开，加 --lan 启动')
  }
  if (MOCK) {
    console.log('  模式：演示模式（假数据，任意密码可登录）')
  } else if (USE_OPENAPI) {
    console.log(`  模式：OpenAPI 直连（${WX_CONF.env} / ${WX_CONF.name}，已绕开 HTTP 路由）`)
    console.log('  密码：云函数环境变量 ADMIN_PASSWORD（未设置时为 Admin@2026）')
  } else {
    console.log(`  模式：HTTP 路由 ${CLOUD_ENDPOINT}`)
    console.log('  密码：云函数环境变量 ADMIN_PASSWORD（未设置时为 Admin@2026）')
    console.log('  提示：若提示 dummy/空响应，说明路由绑坏了；可用 wx.config.json 启用 OpenAPI 直连')
  }
  console.log(line)
})
