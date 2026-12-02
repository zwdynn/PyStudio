import Taro from '@tarojs/taro'

export interface LatLng {
  latitude: number
  longitude: number
}

export type TrackingMode = 'background' | 'foreground'

/** 轨迹点本地缓存 key */
const TRACK_KEY = 'campus-track-v1'
/** 最多保留的轨迹点数，避免存储超限 */
export const MAX_TRACK_POINTS = 500
/** 相邻两点距离小于该值（米）视为定位抖动，不记录 */
const MIN_STEP_METERS = 2

let activeLocationHandler: ((res: any) => void) | null = null
let activeErrorHandler: ((res: any) => void) | null = null

/** 两点球面距离，单位米 */
export function haversine(a: LatLng, b: LatLng): number {
  const R = 6371000
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.latitude - a.latitude)
  const dLng = toRad(b.longitude - a.longitude)
  const lat1 = toRad(a.latitude)
  const lat2 = toRad(b.latitude)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return '--'
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(2)} km`
}

/** 累计轨迹总长度（米） */
export function trackLength(points: LatLng[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) total += haversine(points[i - 1], points[i])
  return total
}

/** 提取微信 API 错误信息 */
export function describeLocationError(e: any): string {
  const msg = e?.errMsg || e?.message || String(e || '')
  if (/privacy/i.test(msg)) {
    return '未同意隐私协议（位置信息），请在小程序隐私保护指引中补充位置用途后重试'
  }
  if (/auth|deny|denied|permission/i.test(msg)) {
    return '定位权限未开启，请点击右上角「···」-「设置」允许位置信息'
  }
  if (/timeout/i.test(msg)) {
    return '定位超时，请检查手机定位开关或到室外重试'
  }
  return msg || '未知定位错误'
}

/** 申请定位权限，返回是否已授权 */
export async function ensureLocationPermission(): Promise<boolean> {
  try {
    const setting = await Taro.getSetting()
    const state = setting.authSetting['scope.userLocation']
    if (state === true) return true
    if (state === false) {
      const res = await Taro.openSetting()
      return !!res.authSetting['scope.userLocation']
    }
    await Taro.authorize({ scope: 'scope.userLocation' })
    return true
  } catch (e) {
    // 隐私协议未同意时，先触发隐私授权弹窗，再重试授权
    if (/privacy/i.test(describeLocationError(e)) && typeof (Taro as any).requirePrivacyAuthorize === 'function') {
      try {
        await (Taro as any).requirePrivacyAuthorize({})
        await Taro.authorize({ scope: 'scope.userLocation' })
        return true
      } catch (e2) {
        return false
      }
    }
    return false
  }
}

/** 获取一次当前位置（gcj02，可直接用于微信地图） */
export async function getCurrentLocation(): Promise<LatLng & { accuracy: number }> {
  const res = await Taro.getLocation({ type: 'gcj02' })
  return {
    latitude: res.latitude,
    longitude: res.longitude,
    accuracy: res.accuracy ?? 0,
  }
}

/**
 * 开始持续定位。
 * 优先尝试后台定位，若公众平台未开通后台定位能力则自动降级为前台定位。
 */
export async function startTracking(
  onChange: (point: LatLng, accuracy: number) => void,
  onError?: (message: string) => void
): Promise<TrackingMode> {
  let mode: TrackingMode = 'background'
  try {
    await Taro.startLocationUpdateBackground()
  } catch (e) {
    mode = 'foreground'
    await Taro.startLocationUpdate()
  }

  activeLocationHandler = (res: any) => {
    if (typeof res?.latitude !== 'number' || typeof res?.longitude !== 'number') return
    onChange({ latitude: res.latitude, longitude: res.longitude }, res.accuracy ?? 0)
  }
  Taro.onLocationChange(activeLocationHandler)

  if (onError) {
    activeErrorHandler = () => onError('定位信号中断，请检查手机定位是否开启')
    Taro.onLocationChangeError(activeErrorHandler)
  }

  return mode
}

/** 停止持续定位并移除监听 */
export function stopTracking(): void {
  if (activeLocationHandler) {
    Taro.offLocationChange(activeLocationHandler)
    activeLocationHandler = null
  }
  if (activeErrorHandler) {
    Taro.offLocationChangeError(activeErrorHandler)
    activeErrorHandler = null
  }
  try {
    Taro.stopLocationUpdate()
  } catch (e) {
    // 未开启定位时忽略
  }
}

/** 读取本地缓存的轨迹 */
export function loadTrack(): LatLng[] {
  try {
    const stored = Taro.getStorageSync(TRACK_KEY)
    if (Array.isArray(stored)) {
      return stored.filter(
        (p) => typeof p?.latitude === 'number' && typeof p?.longitude === 'number'
      )
    }
  } catch (e) {
    // ignore
  }
  return []
}

export function saveTrack(points: LatLng[]): void {
  try {
    Taro.setStorageSync(TRACK_KEY, points)
  } catch (e) {
    // ignore
  }
}

/**
 * 追加轨迹点：距离上一点过近则忽略。
 * 无需追加时返回原数组（引用不变），便于调用方跳过保存。
 */
export function appendTrackPoint(points: LatLng[], next: LatLng): LatLng[] {
  const last = points[points.length - 1]
  if (last && haversine(last, next) < MIN_STEP_METERS) return points
  const merged = [...points, next]
  return merged.length > MAX_TRACK_POINTS ? merged.slice(merged.length - MAX_TRACK_POINTS) : merged
}
