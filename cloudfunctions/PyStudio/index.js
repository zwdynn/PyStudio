/**
 * PyStudio 云函数 —— 微信云开发统一后端网关
 *
 * 调用方式（小程序端）：
 *   wx.cloud.callFunction({ name: 'PyStudio', data: { action: 'login', nickname: '张三' } })
 *
 * 身份识别：
 *   一律使用 cloud.getWXContext().OPENID（微信在小程序调用时注入，客户端无法伪造），
 *   客户端不需要、也不允许传 openid。
 *
 * 统一返回结构：
 *   { code: 0, msg: '...', data: {...} }        业务成功
 *   { code: 非0, msg: '错误说明', data?: {...} }  业务失败
 *
 * 支持的 action：
 *   health            健康检查（不需要登录）
 *   login             登录 / 自动注册，返回用户信息 + 全部关卡进度
 *   getUserInfo       获取当前用户信息与进度
 *   saveProgress      保存单个关卡进度
 *   saveAllProgress   批量保存进度（本地进度一次性上云）
 *   resetProgress     重置当前用户全部进度
 *   submitFeedback    提交意见反馈
 *   getRanking        探索排行榜
 *   管理端（请求带 admin_password 时自动进入，子动作用 op 指定）：
 *     list / ban / unban / user / stats / feedbacks / resolveFeedback
 */

const cloud = require('wx-server-sdk')
const https = require('https')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const _ = db.command

// ======================= 配置 =======================

const C_USERS = 'users'
const C_PROGRESS = 'game_progress'
const C_FEEDBACKS = 'feedbacks'

// 必须在云开发控制台手动创建的集合，缺失时返回明确提示而不是 -502005
const REQUIRED_COLLECTIONS = [C_USERS, C_PROGRESS, C_FEEDBACKS]

// 管理员密码：推荐在「云开发控制台 → 云函数 → PyStudio → 函数配置 → 环境变量」设置
// 变量名 ADMIN_PASSWORD；未设置时使用下面的默认值（请务必修改）
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@2026'

// 腾讯位置服务 Key：在「云开发控制台 → 云函数 → PyStudio → 函数配置 → 环境变量」设置
// 变量名 TENCENT_MAP_KEY，Key 需在 lbs.qq.com 控制台启用 WebServiceAPI 的路线规划能力
const TENCENT_MAP_KEY = process.env.TENCENT_MAP_KEY || ''

// 关卡定义（与服务端一致，服务端是唯一权威，客户端只做展示）
const LEVELS = [
  { id: 'library', name: '图书馆', totalActs: 4 },
  { id: 'gym', name: '体育馆', totalActs: 4 },
  { id: 'canteen', name: '食堂', totalActs: 3 },
  { id: 'teaching', name: '食品学院', totalActs: 4 },
  { id: 'dormitory', name: '宿舍区', totalActs: 3 }
]

// ======================= 工具函数 =======================

const ok = (data = null, msg = 'ok') => ({ code: 0, msg, data })
const fail = (code, msg, data) => (data === undefined ? { code, msg } : { code, msg, data })

const clampInt = (value, min, max, fallback) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

const sanitizeText = (value, max = 20) =>
  String(value === undefined || value === null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max)

const sanitizeAvatar = (value) => {
  const s = sanitizeText(value, 512)
  if (!s) return ''
  // 只接受 https/http 图片地址，或云存储 fileID（cloud://）
  if (!/^(https?:\/\/|cloud:\/\/)/i.test(s)) return ''
  return s
}

const isMissingCollection = (err) => {
  const msg = String((err && (err.errMsg || err.message)) || '')
  return msg.indexOf('collection not exists') >= 0 || msg.indexOf('-502005') >= 0
}

let collectionsReady = false

// 集合不存在时先尝试自动创建，失败再给人话提示（避免只看到 -502005）
const ensureCollections = async () => {
  if (collectionsReady) return
  for (const name of REQUIRED_COLLECTIONS) {
    try {
      await db.collection(name).limit(1).get()
    } catch (err) {
      if (!isMissingCollection(err)) continue
      try {
        await db.createCollection(name)
        console.log(`[PyStudio] 集合 ${name} 不存在，已自动创建`)
      } catch (createErr) {
        const reason = (createErr && (createErr.errMsg || createErr.message)) || '未知原因'
        const e = new Error(
          `云数据库集合 "${name}" 不存在，自动创建失败（${reason}），请手动在「云开发控制台 → 数据库」创建`
        )
        e.collection = name
        throw e
      }
    }
  }
  collectionsReady = true
}

// ======================= 数据读取 =======================

const levelDef = (id) => LEVELS.find((l) => l.id === id) || null

const buildLevels = (docs) => {
  const list = docs || []
  return LEVELS.map((def) => {
    const doc = list.find((d) => d && d.levelId === def.id)
    const completed = !!(doc && doc.completed)
    return {
      id: def.id,
      name: def.name,
      unlocked: true,
      completed,
      currentAct: completed ? def.totalActs : clampInt(doc && doc.currentAct, 1, def.totalActs, 1),
      totalActs: def.totalActs
    }
  })
}

const computeStats = (levels) => {
  const completedCount = levels.filter((l) => l.completed).length
  const actSum = levels.reduce((sum, l) => sum + (l.completed ? l.totalActs : l.currentAct) - 1, 0)
  return {
    completedCount,
    totalLevels: levels.length,
    score: completedCount * 100 + actSum * 10
  }
}

const findUser = async (openid) => {
  const { data } = await db.collection(C_USERS).where({ _id: openid }).limit(1).get()
  return (data && data[0]) || null
}

const getProgressDocs = async (openid) => {
  const { data } = await db.collection(C_PROGRESS).where({ openid }).limit(100).get()
  return data || []
}

// 重新统计用户总分并同步到 users 表
const refreshStats = async (openid) => {
  const docs = await getProgressDocs(openid)
  const levels = buildLevels(docs)
  const stats = computeStats(levels)
  await db.collection(C_USERS).doc(openid).update({
    data: {
      score: stats.score,
      completedCount: stats.completedCount,
      updateTime: db.serverDate()
    }
  })
  return { levels, stats }
}

/**
 * 写入单个关卡进度
 * _id 用 openid__levelId，天然幂等，不会产生重复记录。
 * 注意：云函数里 add() 不会自动写入 _openid，所以这里统一使用自定义 openid 字段。
 */
const upsertProgress = async (openid, payload) => {
  const def = levelDef(payload.levelId)
  if (!def) return false

  const docId = `${openid}__${def.id}`
  const incomingCompleted = !!payload.completed
  const incomingAct = incomingCompleted ? def.totalActs : clampInt(payload.currentAct, 1, def.totalActs, 1)

  const { data: existing } = await db.collection(C_PROGRESS).where({ _id: docId }).limit(1).get()

  if (existing && existing.length) {
    const prev = existing[0]
    // 进度只进不退，避免网络乱序把已完成的关卡打回未完成
    const nextCompleted = !!(prev.completed || incomingCompleted)
    const nextAct = nextCompleted
      ? def.totalActs
      : Math.max(clampInt(prev.currentAct, 1, def.totalActs, 1), incomingAct)

    await db.collection(C_PROGRESS).doc(docId).update({
      data: {
        levelName: def.name,
        completed: nextCompleted,
        currentAct: nextAct,
        totalActs: def.totalActs,
        updateTime: db.serverDate()
      }
    })
  } else {
    await db.collection(C_PROGRESS).doc(docId).set({
      data: {
        openid,
        levelId: def.id,
        levelName: def.name,
        completed: incomingCompleted,
        currentAct: incomingAct,
        totalActs: def.totalActs,
        createTime: db.serverDate(),
        updateTime: db.serverDate()
      }
    })
  }
  return true
}

// ======================= 业务处理 =======================

const handleLogin = async (event, openid) => {
  const user = await findUser(openid)

  if (user && user.is_ban === true) {
    return fail(403, '账号已被封禁', { ban_reason: user.ban_reason || '' })
  }

  const nickname =
    sanitizeText(event.nickname, 20) || (user && user.nickname) || `探索者_${openid.slice(-6)}`
  const avatar = sanitizeAvatar(event.avatar) || (user && user.avatar) || ''

  let isNew = false

  if (!user) {
    isNew = true
    await db.collection(C_USERS).doc(openid).set({
      data: {
        openid,
        nickname,
        avatar,
        score: 0,
        completedCount: 0,
        is_ban: false,
        ban_reason: '',
        loginCount: 1,
        createTime: db.serverDate(),
        updateTime: db.serverDate(),
        lastLoginTime: db.serverDate()
      }
    })
  } else {
    const upd = {
      nickname,
      updateTime: db.serverDate(),
      lastLoginTime: db.serverDate(),
      loginCount: _.inc(1)
    }
    if (avatar) upd.avatar = avatar
    await db.collection(C_USERS).doc(openid).update({ data: upd })
  }

  const docs = await getProgressDocs(openid)
  const levels = buildLevels(docs)
  const stats = computeStats(levels)

  return ok({ openid, nickname, avatar, levels, stats, isNew }, isNew ? '注册并登录成功' : '登录成功')
}

const handleGetUserInfo = async (event, openid) => {
  const user = await findUser(openid)
  if (!user) return fail(404, '用户不存在，请先登录')
  if (user.is_ban === true) {
    return fail(403, '账号已被封禁', { ban_reason: user.ban_reason || '' })
  }

  const docs = await getProgressDocs(openid)
  const levels = buildLevels(docs)

  return ok({
    openid,
    nickname: user.nickname || '',
    avatar: user.avatar || '',
    levels,
    stats: computeStats(levels),
    isNew: false
  })
}

const handleSaveProgress = async (event, openid) => {
  const user = await findUser(openid)
  if (!user) return fail(404, '用户不存在，请重新登录')
  if (user.is_ban === true) return fail(403, '账号已被封禁')

  if (!levelDef(event.levelId)) return fail(400, '未知关卡 levelId')

  await upsertProgress(openid, event)
  const { levels, stats } = await refreshStats(openid)
  return ok({ levels, stats }, '保存成功')
}

const handleSaveAllProgress = async (event, openid) => {
  const user = await findUser(openid)
  if (!user) return fail(404, '用户不存在，请重新登录')
  if (user.is_ban === true) return fail(403, '账号已被封禁')

  const incoming = Array.isArray(event.levels) ? event.levels.slice(0, 20) : []
  if (!incoming.length) return fail(400, '缺少 levels 数组')

  for (const item of incoming) {
    if (item && levelDef(item.levelId)) {
      await upsertProgress(openid, item)
    }
  }

  const { levels, stats } = await refreshStats(openid)
  return ok({ levels, stats }, '进度已同步')
}

const handleResetProgress = async (openid) => {
  const user = await findUser(openid)
  if (!user) return fail(404, '用户不存在，请重新登录')
  if (user.is_ban === true) return fail(403, '账号已被封禁')

  await db.collection(C_PROGRESS).where({ openid }).update({
    data: {
      completed: false,
      currentAct: 1,
      updateTime: db.serverDate()
    }
  })

  const { levels, stats } = await refreshStats(openid)
  return ok({ levels, stats }, '进度已重置')
}

const handleSubmitFeedback = async (event, openid) => {
  const content = sanitizeText(event.content, 500)
  if (!content) return fail(400, '反馈内容不能为空')

  const user = await findUser(openid)
  if (user && user.is_ban === true) return fail(403, '账号已被封禁')

  await db.collection(C_FEEDBACKS).add({
    data: {
      openid,
      nickname: (user && user.nickname) || '',
      contact: sanitizeText(event.contact, 50),
      content,
      status: 'pending',
      createTime: db.serverDate()
    }
  })

  return ok({ ok: true }, '反馈已提交，感谢你的建议')
}

const handleGetRanking = async (event, openid) => {
  const limit = clampInt(event.limit, 1, 50, 20)
  const { data } = await db
    .collection(C_USERS)
    .orderBy('score', 'desc')
    .orderBy('updateTime', 'asc')
    .limit(limit)
    .get()

  const list = (data || []).map((u, index) => ({
    rank: index + 1,
    nickname: u.nickname || '匿名探索者',
    avatar: u.avatar || '',
    score: u.score || 0,
    completedCount: u.completedCount || 0,
    isSelf: !!openid && u.openid === openid
  }))

  return ok({ list })
}

// ======================= 管理端 =======================

const BJ_OFFSET = 8 * 3600 * 1000

// 北京时间「今天 00:00」对应的绝对时刻（库里存的是 UTC 时刻，直接按时刻比较）
const startOfToday = () => {
  const shifted = Date.now() + BJ_OFFSET
  return new Date(Math.floor(shifted / 86400000) * 86400000 - BJ_OFFSET)
}

// in 查询分批上限，避免一页 100 个 openid 撑爆单次查询
const PROGRESS_IN_BATCH = 20

// 批量取进度：按 openid 分组，供用户列表直接展示「玩了哪些 / 没玩哪些」
const getProgressMap = async (openids) => {
  const map = {}
  const ids = (openids || []).filter(Boolean)
  for (let i = 0; i < ids.length; i += PROGRESS_IN_BATCH) {
    const chunk = ids.slice(i, i + PROGRESS_IN_BATCH)
    try {
      const { data } = await db
        .collection(C_PROGRESS)
        .where({ openid: _.in(chunk) })
        .limit(1000)
        .get()
      ;(data || []).forEach((d) => {
        if (!d || !d.openid) return
        if (!map[d.openid]) map[d.openid] = []
        map[d.openid].push(d)
      })
    } catch (err) {
      // 单批失败不整页报错，缺失的进度按「未开始」渲染
      console.warn('[PyStudio] 批量读取进度失败', (err && err.message) || err)
    }
  }
  return map
}

const userBaseView = (u) => ({
  openid: u.openid || u._id,
  nickname: u.nickname || '',
  avatar: u.avatar || '',
  score: u.score || 0,
  completedCount: u.completedCount || 0,
  is_ban: u.is_ban === true,
  ban_reason: u.ban_reason || '',
  banTime: u.banTime || null,
  loginCount: u.loginCount || 0,
  createTime: u.createTime || null,
  updateTime: u.updateTime || null,
  lastLoginTime: u.lastLoginTime || null
})

const handleAdmin = async (event) => {
  const sub = event.op || event.action

  if (!event.admin_password || String(event.admin_password) !== ADMIN_PASSWORD) {
    return fail(401, '管理员密码错误')
  }

  switch (sub) {
    case 'list': {
      const page = clampInt(event.page, 1, 10000, 1)
      const pageSize = clampInt(event.pageSize, 1, 100, 20)
      const keyword = sanitizeText(event.keyword, 30)
      const status = String(event.status || 'all')
      // 默认带进度，列表里就能看出每个用户玩了哪些关卡
      const withProgress = event.withProgress !== false

      const conds = []
      if (keyword) {
        const safe = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const reg = db.RegExp({ regexp: safe, options: 'i' })
        conds.push(_.or([{ nickname: reg }, { openid: reg }]))
      }
      if (status === 'banned') conds.push({ is_ban: true })
      if (status === 'normal') conds.push({ is_ban: _.neq(true) })

      let query = db.collection(C_USERS)
      if (conds.length === 1) query = query.where(conds[0])
      else if (conds.length > 1) query = query.where(_.and(conds))

      const { total } = await query.count()
      const { data } = await query
        .orderBy('createTime', 'desc')
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .get()

      const rows = data || []
      const progressMap = withProgress ? await getProgressMap(rows.map((u) => u._id)) : {}

      return ok({
        list: rows.map((u) => {
          const base = userBaseView(u)
          if (!withProgress) return base
          const levels = buildLevels(progressMap[u._id] || [])
          return { ...base, levels, stats: computeStats(levels) }
        }),
        total,
        page,
        pageSize,
        pageCount: Math.max(1, Math.ceil(total / pageSize))
      })
    }

    case 'ban': {
      const target = event.target_openid || event.openid || event.user_openid
      if (!target) return fail(400, '缺少 openid')

      const user = await findUser(target)
      if (!user) return fail(404, '用户不存在')

      const reason = sanitizeText(event.ban_reason || event.reason, 50) || '违规操作'

      await db.collection(C_USERS).doc(target).update({
        data: {
          is_ban: true,
          ban_reason: reason,
          banTime: db.serverDate(),
          updateTime: db.serverDate()
        }
      })
      return ok({ openid: target, ban_reason: reason }, '已封禁')
    }

    case 'unban': {
      const target = event.target_openid || event.openid || event.user_openid
      if (!target) return fail(400, '缺少 openid')

      const user = await findUser(target)
      if (!user) return fail(404, '用户不存在')

      await db.collection(C_USERS).doc(target).update({
        data: { is_ban: false, ban_reason: '', banTime: null, updateTime: db.serverDate() }
      })
      return ok({ openid: target }, '已解封')
    }

    case 'user': {
      const target = event.target_openid || event.openid || event.user_openid
      if (!target) return fail(400, '缺少 openid')

      const user = await findUser(target)
      if (!user) return fail(404, '用户不存在')

      const docs = await getProgressDocs(target)
      const levels = buildLevels(docs)
      const stats = computeStats(levels)

      return ok({
        user: { ...userBaseView(user), levels, stats },
        levels,
        stats
      })
    }

    // 管理员替用户重置进度（对应「重新玩一遍」这类申诉）
    case 'resetProgress': {
      const target = event.target_openid || event.openid || event.user_openid
      if (!target) return fail(400, '缺少 openid')

      const user = await findUser(target)
      if (!user) return fail(404, '用户不存在')

      await db.collection(C_PROGRESS).where({ openid: target }).update({
        data: { completed: false, currentAct: 1, updateTime: db.serverDate() }
      })

      const { levels, stats } = await refreshStats(target)
      return ok({ openid: target, levels, stats }, '进度已重置')
    }

    case 'stats': {
      const today = startOfToday()
      const [
        totalUsers,
        bannedUsers,
        pendingFeedback,
        completedProgress,
        todayNew,
        activeToday
      ] = await Promise.all([
        db.collection(C_USERS).count(),
        db.collection(C_USERS).where({ is_ban: true }).count(),
        db.collection(C_FEEDBACKS).where({ status: 'pending' }).count(),
        db.collection(C_PROGRESS).where({ completed: true }).count(),
        db.collection(C_USERS).where({ createTime: _.gte(today) }).count(),
        db.collection(C_USERS).where({ lastLoginTime: _.gte(today) }).count()
      ])

      return ok({
        totalUsers: totalUsers.total,
        bannedUsers: bannedUsers.total,
        pendingFeedback: pendingFeedback.total,
        completedProgress: completedProgress.total,
        todayNew: todayNew.total,
        activeToday: activeToday.total,
        totalLevels: LEVELS.length
      })
    }

    // 关卡概览：每个关卡有多少人开始、多少人通关
    case 'overview': {
      const [totalUsers, ...pairs] = await Promise.all([
        db.collection(C_USERS).count(),
        ...LEVELS.map((def) =>
          Promise.all([
            db.collection(C_PROGRESS).where({ levelId: def.id }).count(),
            db.collection(C_PROGRESS).where({ levelId: def.id, completed: true }).count()
          ])
        )
      ])

      return ok({
        totalUsers: totalUsers.total,
        levels: LEVELS.map((def, i) => ({
          id: def.id,
          name: def.name,
          totalActs: def.totalActs,
          started: pairs[i][0].total,
          completed: pairs[i][1].total
        }))
      })
    }

    case 'feedbacks': {
      const { data } = await db
        .collection(C_FEEDBACKS)
        .orderBy('createTime', 'desc')
        .limit(clampInt(event.pageSize, 1, 100, 30))
        .get()

      return ok({
        list: (data || []).map((f) => ({
          _id: f._id,
          openid: f.openid || '',
          nickname: f.nickname || '',
          contact: f.contact || '',
          content: f.content || '',
          status: f.status || 'pending',
          createTime: f.createTime || null
        }))
      })
    }

    case 'resolveFeedback': {
      const id = event.feedback_id || event.id
      if (!id) return fail(400, '缺少 feedback_id')

      await db.collection(C_FEEDBACKS).doc(id).update({
        data: { status: 'done', updateTime: db.serverDate() }
      })
      return ok({ _id: id }, '已标记为已处理')
    }

    default:
      return fail(400, `未知管理端操作：${sub || '(空)'}`)
  }
}

// ======================= 入口 =======================

const normalizeEvent = (event) => {
  let payload = event || {}
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload)
    } catch (e) {
      payload = {}
    }
  }
  // HTTP 触发器常见包装：{ body: '{"action":"list"}' }
  if (payload && typeof payload.body === 'string') {
    try {
      payload = JSON.parse(payload.body)
    } catch (e) {
      /* 保持原样 */
    }
  }
  // GET 方式调用时参数在 queryStringParameters，作为默认值合并进来
  const qs = (event && event.queryStringParameters) || null
  if (qs && typeof qs === 'object') {
    payload = { ...qs, ...(payload || {}) }
  }
  return payload && typeof payload === 'object' ? payload : {}
}

// ======================= 步行路线规划 =======================

// 腾讯 polyline 为前向差分压缩数组，首点为原始坐标，后续点除以 1e6 后叠加到前一个点
// 兼容三种形态：数字数组 / "lat,lng;lat,lng" 字符串 / { coors: [...] }
const normalizeCoors = (polyline) => {
  if (Array.isArray(polyline)) {
    return polyline.map((n) => Number(n)).filter((n) => Number.isFinite(n))
  }
  if (typeof polyline === 'string') {
    return polyline
      .split(/[;,|\s]+/)
      .map((s) => Number(s))
      .filter((n) => Number.isFinite(n))
  }
  if (polyline && Array.isArray(polyline.coors)) return normalizeCoors(polyline.coors)
  return []
}

const decompressPolyline = (polyline) => {
  const coors = normalizeCoors(polyline)
  for (let i = 2; i < coors.length; i++) {
    coors[i] = coors[i - 2] + coors[i] / 1000000
  }
  const points = []
  // 差分累加会带出浮点误差，统一保留 6 位小数
  for (let i = 0; i + 1 < coors.length; i += 2) {
    points.push({
      latitude: Math.round(coors[i] * 1e6) / 1e6,
      longitude: Math.round(coors[i + 1] * 1e6) / 1e6,
    })
  }
  return points
}

// 按「绝对坐标对」直读（不做差分还原），并支持经纬度顺序对调
const asAbsolutePairs = (polyline, swap) => {
  const coors = normalizeCoors(polyline)
  const points = []
  for (let i = 0; i + 1 < coors.length; i += 2) {
    const a = coors[i]
    const b = coors[i + 1]
    points.push(swap ? { latitude: b, longitude: a } : { latitude: a, longitude: b })
  }
  return points
}

const isChinaPoint = (p) =>
  !!p &&
  Number.isFinite(p.latitude) &&
  Number.isFinite(p.longitude) &&
  p.latitude >= 3 &&
  p.latitude <= 54 &&
  p.longitude >= 73 &&
  p.longitude <= 136

// 真实接口可能是差分压缩数组、也可能是绝对坐标对，且经纬度顺序不固定；
// 三种解法的结果里挑一个「大部分点都落在国内范围」的，挑不出来就返回空数组交给上层报错
const parsePolyline = (polyline) => {
  const candidates = [
    decompressPolyline(polyline),
    asAbsolutePairs(polyline, false),
    asAbsolutePairs(polyline, true),
  ]
  let best = []
  let bestScore = 0
  candidates.forEach((points) => {
    const score = points.filter(isChinaPoint).length
    if (score > bestScore) {
      bestScore = score
      best = points
    }
  })
  return bestScore >= 2 ? best.filter(isChinaPoint) : []
}

// 优先取路线级 polyline，缺失时逐个 step 解压后拼接（step 的首点也是绝对坐标，不能直接拼原始数组）
const extractPoints = (route) => {
  if (!route) return []
  if (route.polyline) return parsePolyline(route.polyline)
  if (Array.isArray(route.steps)) {
    const points = []
    route.steps.forEach((step) => {
      if (step && step.polyline) points.push(...parsePolyline(step.polyline))
    })
    return points
  }
  return []
}

const requestJson = (url) =>
  new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      let raw = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => {
        raw += chunk
      })
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw))
        } catch (e) {
          reject(new Error('腾讯地图返回格式异常'))
        }
      })
    })
    req.setTimeout(8000, () => req.destroy(new Error('请求腾讯地图超时')))
    req.on('error', reject)
  })

const handleWalkingRoute = async (payload) => {
  if (!TENCENT_MAP_KEY) {
    return fail(503, '未配置腾讯地图 Key，请在云函数环境变量中设置 TENCENT_MAP_KEY')
  }
  const from = (payload && payload.from) || {}
  const to = (payload && payload.to) || {}
  const fromLat = Number(from.latitude)
  const fromLng = Number(from.longitude)
  const toLat = Number(to.latitude)
  const toLng = Number(to.longitude)
  if (![fromLat, fromLng, toLat, toLng].every(Number.isFinite)) {
    return fail(400, '起终点坐标不合法')
  }

  const url =
    'https://apis.map.qq.com/ws/direction/v1/walking/' +
    `?from=${fromLat},${fromLng}&to=${toLat},${toLng}` +
    `&key=${encodeURIComponent(TENCENT_MAP_KEY)}`

  const data = await requestJson(url)
  if (!data || data.status !== 0) {
    const status = data && data.status
    const detail = (data && data.message) || '腾讯地图路线规划失败'
    // 120：Key 每日调用量已达上限；111/112/199：Key 无效或未开启 WebService
    if (status === 120) {
      return fail(429, '今日步行路线额度已用完（腾讯地图 Key 每日调用上限），先按直线示意')
    }
    if (status === 111 || status === 112 || status === 199) {
      return fail(503, `腾讯地图 Key 不可用（status ${status}）：${detail}`)
    }
    return fail(502, `腾讯地图路线规划失败（status ${status || '未知'}）：${detail}`)
  }
  const route = data.result && data.result.routes && data.result.routes[0]
  if (!route) {
    return fail(502, '未找到步行路线')
  }

  const points = extractPoints(route)
  if (points.length < 2) {
    // 把原始形态带回去，手机上能直接看到是哪一环出的问题
    const raw = route.polyline
    const shape = raw
      ? `${Array.isArray(raw) ? 'array' : typeof raw}(${normalizeCoors(raw).length})`
      : route.steps
        ? `steps(${route.steps.length})`
        : '缺失'
    return fail(
      502,
      `路线坐标解析失败：polyline 为 ${shape}，解析后 ${points.length} 个点；route 字段 ${Object.keys(route).join('/')}；首个值 ${JSON.stringify(
        raw ? (Array.isArray(raw) ? raw.slice(0, 4) : String(raw).slice(0, 60)) : null
      )}`
    )
  }

  return ok({
    distance: route.distance || 0,
    duration: route.duration || 0,
    points,
  })
}

exports.main = async (event) => {
  const payload = normalizeEvent(event)
  const action = payload.action || 'health'
  const wxContext = cloud.getWXContext() || {}
  const openid = wxContext.OPENID

  try {
    if (action === 'health') {
      return ok({
        openid: openid || null,
        appid: wxContext.APPID || null,
        collections: REQUIRED_COLLECTIONS,
        levels: LEVELS,
        // 部署后用来确认「线上跑的是不是这份代码」
        version: '2.1.0',
        time: Date.now()
      })
    }

    if (action === 'walkingRoute') {
      return await handleWalkingRoute(payload)
    }

    await ensureCollections()

    // 带管理密码的请求走管理端（HTTP 触发器没有 OPENID，靠密码鉴权）
    if (payload.admin_password || action === 'admin') {
      return await handleAdmin(payload)
    }

    if (!openid) {
      return fail(
        401,
        '未获取到 openid：请在小程序内通过 wx.cloud.callFunction 调用（HTTP 直接调用不支持登录类操作）'
      )
    }

    switch (action) {
      case 'login':
        return await handleLogin(payload, openid)
      case 'getUserInfo':
        return await handleGetUserInfo(payload, openid)
      case 'saveProgress':
        return await handleSaveProgress(payload, openid)
      case 'saveAllProgress':
        return await handleSaveAllProgress(payload, openid)
      case 'resetProgress':
        return await handleResetProgress(openid)
      case 'submitFeedback':
        return await handleSubmitFeedback(payload, openid)
      case 'getRanking':
        return await handleGetRanking(payload, openid)
      default:
        return fail(400, `未知 action：${action}`)
    }
  } catch (err) {
    console.error('[PyStudio]', action, err)
    if (err && err.collection) {
      return fail(500, err.message)
    }
    return fail(500, '服务器错误', { error: (err && err.message) || String(err) })
  }
}
