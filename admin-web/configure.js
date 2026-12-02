#!/usr/bin/env node
/**
 * 配置 OpenAPI 直连通道（绕开 HTTP 路由）
 *
 * 用法：
 *   node admin-web/configure.js --appid=wx1234567890abcdef --secret=你的AppSecret
 *   node admin-web/configure.js --appid=... --secret=... --env=unfortunate-marlin-d5cri6f5f4af1 --name=PyStudio
 *   node admin-web/configure.js --test          # 只测试当前配置，不写入
 *   node admin-web/configure.js --clear         # 删除配置，回到 HTTP 路由模式
 *
 * 配置写到 admin-web/wx.config.json，server.js 启动时自动读取。
 */

const fs = require('fs')
const path = require('path')

const CONF_PATH = path.join(__dirname, 'wx.config.json')

// AppID 可以从项目配置里读，不用手填
const readProjectAppId = () => {
  for (const p of [path.join(__dirname, '..', 'project.config.json'), path.join(__dirname, '..', 'project.private.config.json')]) {
    try {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'))
      if (j.appid) return j.appid
    } catch (e) {
      /* 忽略 */
    }
  }
  return ''
}

const args = {}
for (const a of process.argv.slice(2)) {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a)
  if (m) args[m[1]] = m[2] === undefined ? true : m[2]
}

const readConf = () => {
  try {
    return JSON.parse(fs.readFileSync(CONF_PATH, 'utf8'))
  } catch (e) {
    return {}
  }
}

const print = (s) => process.stdout.write(s + '\n')

async function main() {
  if (args.clear) {
    if (fs.existsSync(CONF_PATH)) fs.unlinkSync(CONF_PATH)
    print('已删除 wx.config.json，后台将回到 HTTP 路由模式。')
    return
  }

  if (args.test) {
    const conf = readConf()
    const appid = process.env.WX_APPID || conf.appid
    const secret = process.env.WX_APPSECRET || conf.secret
    const env = process.env.CLOUD_ENV || conf.env || 'unfortunate-marlin-d5cri6f5f4af1'
    const name = process.env.CLOUD_FUNCTION || conf.functionName || 'PyStudio'
    if (!appid || !secret) {
      print('还没有配置 appid / secret，先运行：')
      print('  node admin-web/configure.js --appid=wx... --secret=...')
      return
    }
    await test(appid, secret, env, name)
    return
  }

  const appid = args.appid || process.env.WX_APPID || readConf().appid || readProjectAppId()
  const secret = args.secret || process.env.WX_APPSECRET || readConf().secret
  if (!secret) {
    print('缺少 AppSecret。用法：')
    print('  node admin-web/configure.js --secret=你的AppSecret')
    print('')
    print('AppSecret 在：微信公众平台 mp.weixin.qq.com → 开发管理 → 开发设置 → 开发者ID')
    if (appid) print(`AppID 已自动识别：${appid}`)
    process.exit(1)
  }

  const conf = {
    appid: String(appid),
    secret: String(secret),
    env: String(args.env || (readConf().env) || 'unfortunate-marlin-d5cri6f5f4af1'),
    functionName: String(args.name || (readConf().functionName) || 'PyStudio')
  }
  fs.writeFileSync(CONF_PATH, JSON.stringify(conf, null, 2) + '\n', 'utf8')
  print(`已写入 ${CONF_PATH}`)
  print(`  环境：${conf.env}   函数：${conf.functionName}`)
  print('')
  await test(conf.appid, conf.secret, conf.env, conf.functionName)
}

async function test(appid, secret, env, name) {
  print('测试 access_token …')
  let token
  try {
    const r = await fetch('https://api.weixin.qq.com/cgi-bin/stable_token', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credential',
        appid,
        secret,
        force_refresh: true
      }),
      signal: AbortSignal.timeout(15000)
    })
    const j = await r.json()
    if (!j.access_token) {
      const hint =
        j.errcode === 40125 || j.errcode === 40164
          ? '  → AppSecret 不对，或本机公网 IP 不在白名单（公众平台 → 开发管理 → 开发设置 → IP 白名单）'
          : ''
      print(`  失败：${j.errcode} ${j.errmsg}${hint}`)
      return
    }
    token = j.access_token
    print(`  成功（有效期 ${j.expires_in}s）`)
  } catch (e) {
    print(`  失败：${e.message}`)
    return
  }

  print('测试调用云函数 health …')
  try {
    const url =
      'https://api.weixin.qq.com/tcb/invokecloudfunction' +
      `?access_token=${encodeURIComponent(token)}&env=${encodeURIComponent(env)}&name=${encodeURIComponent(name)}`
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'health' }),
      signal: AbortSignal.timeout(20000)
    })
    const j = await r.json()
    if (j.errcode) {
      print(`  失败：${j.errcode} ${j.errmsg}`)
      if (String(j.errcode) === '-501000') print('  → 环境 ID 不对，或该 AppID 下没有这个云开发环境')
      if (String(j.errcode) === '-604100') print('  → 云函数名不对，或该环境里没有这个函数')
      return
    }
    let data = j.resp_data
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data)
      } catch (e) {
        /* 保持原样 */
      }
    }
    const preview = JSON.stringify(data).slice(0, 260)
    print(`  返回：${preview}`)
    if (data && data.code === 0 && data.data && data.data.levels) {
      print('')
      print('通道打通了。重启后台即可：node admin-web/server.js')
      if (!data.data.version) {
        print('注意：返回里没有 version 字段，云端代码可能是旧版，记得重新「上传并部署」一次。')
      }
    } else if (data && data.code === 0) {
      print('')
      print('通道打通了（但不是当前版本代码，缺少 levels 字段）。重启后台即可。')
    } else {
      print('')
      print('通道能通，但函数返回的不是预期结构，检查云函数代码是否已部署最新版。')
    }
  } catch (e) {
    print(`  失败：${e.message}`)
  }
}

main().catch((e) => {
  print('出错了：' + e.message)
  process.exit(1)
})
