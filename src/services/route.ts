import { LatLng } from './location'
import { callApi } from './cloud'

export interface WalkingRoute {
  /** 沿道路的步行路线坐标 */
  points: LatLng[]
  /** 路线总距离，单位：米 */
  distance: number
  /** 预计步行时间，单位：分钟 */
  duration: number
}

/**
 * 步行路线规划
 *
 * 通过云函数 PyStudio 代理腾讯位置服务，Key 保存在云函数环境变量里，前端不暴露；
 * 也无需在小程序后台配置 request 合法域名。
 */
export function fetchWalkingRoute(from: LatLng, to: LatLng): Promise<WalkingRoute> {
  return callApi<WalkingRoute>('walkingRoute', { from, to })
}
