export interface CampusPoint {
  id: string
  name: string
  latitude: number
  longitude: number
  /** 图标类型：普通点位 / 食品学院 / 宿舍区 */
  kind: 'default' | 'food' | 'dorm'
}

/** 天津科技大学滨海校区中心坐标（用于地图初始中心与无定位时兜底） */
export const CAMPUS_CENTER = {
  latitude: 39.087771,
  longitude: 117.709112,
}

/**
 * 学院 / 建筑点位。
 * 坐标按天津科技大学滨海校区（天津经济技术开发区第十三大街 9 号）大致位置布置，
 * 统一放在这里，方便后续按真实测绘结果校准。
 */
export const CAMPUS_POINTS: CampusPoint[] = [
  { id: 'gate', name: '南门', latitude: 39.0859, longitude: 117.7091, kind: 'default' },
  { id: 'library', name: '图书馆', latitude: 39.0873, longitude: 117.708, kind: 'default' },
  { id: 'teaching', name: '教学楼', latitude: 39.0879, longitude: 117.7072, kind: 'default' },
  { id: 'food', name: '食品学院', latitude: 39.089, longitude: 117.7095, kind: 'food' },
  { id: 'canteen', name: '食堂', latitude: 39.0882, longitude: 117.7106, kind: 'default' },
  { id: 'gym', name: '体育馆', latitude: 39.0866, longitude: 117.711, kind: 'default' },
  { id: 'dormitory', name: '宿舍区', latitude: 39.0897, longitude: 117.7115, kind: 'dorm' },
]
