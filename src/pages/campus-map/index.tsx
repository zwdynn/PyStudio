import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, Map, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { CAMPUS_CENTER, CAMPUS_POINTS, CampusPoint } from '@/data/campusPoints'
import {
  LatLng,
  TrackingMode,
  appendTrackPoint,
  describeLocationError,
  ensureLocationPermission,
  formatDistance,
  getCurrentLocation,
  haversine,
  loadTrack,
  saveTrack,
  startTracking,
  stopTracking,
  trackLength,
} from '@/services/location'
import styles from './index.module.scss'
import { WalkingRoute, fetchWalkingRoute } from '@/services/route'

type Status = 'locating' | 'tracking' | 'paused' | 'denied' | 'error'

const MARKER_ICONS: Record<CampusPoint['kind'], string> = {
  default: '/assets/gps-marker.png',
  food: '/assets/gps-marker-food.png',
  dorm: '/assets/gps-marker-dorm.png',
}

const STATUS_TEXT: Record<Status, string> = {
  locating: '正在获取定位…',
  tracking: '实时定位中',
  paused: '定位已暂停',
  denied: '未获得定位权限',
  error: '定位失败',
}

export default function CampusMapPage() {
  const [mapCenter, setMapCenter] = useState<LatLng>(CAMPUS_CENTER)
  const [current, setCurrent] = useState<LatLng | null>(null)
  const [accuracy, setAccuracy] = useState(0)
  const [track, setTrack] = useState<LatLng[]>(() => loadTrack())
  const [status, setStatus] = useState<Status>('locating')
  const [mode, setMode] = useState<TrackingMode | null>(null)
  const [message, setMessage] = useState('')
  // 首次拿到定位后自动把地图移到用户位置
  const hasFixRef = useRef(false)

  const applyPoint = useCallback((point: LatLng, acc: number) => {
    setCurrent(point)
    setAccuracy(acc)
    if (!hasFixRef.current) {
      hasFixRef.current = true
      setMapCenter(point)
    }
    setTrack((prev) => {
      const next = appendTrackPoint(prev, point)
      if (next !== prev) saveTrack(next)
      return next
    })
  }, [])

  const start = useCallback(async () => {
    stopTracking()
    const granted = await ensureLocationPermission()
    if (!granted) {
      setStatus('denied')
      setMessage('未获得定位权限，请在右上角「···」-「设置」中开启位置权限，再点击「开始定位」')
      return
    }
    try {
      const m = await startTracking(applyPoint, setMessage)
      setMode(m)
      setStatus('tracking')
      setMessage((prev) => {
        if (prev.startsWith('首次定位失败')) return prev
        return m === 'foreground' ? '当前为前台定位，切到后台后将暂停更新' : ''
      })
    } catch (e) {
      setStatus('error')
      setMessage(`定位启动失败：${describeLocationError(e)}`)
    }
  }, [applyPoint])

  const bootstrap = useCallback(async () => {
    setStatus('locating')
    const granted = await ensureLocationPermission()
    if (!granted) {
      setStatus('denied')
      setMessage('未获得定位权限，请在右上角「···」-「设置」中开启位置权限')
      return
    }
    let gotFix = false
    try {
      const first = await getCurrentLocation()
      applyPoint(first, first.accuracy)
      gotFix = true
    } catch (e) {
      setMessage(`首次定位失败：${describeLocationError(e)}`)
    }
    await start()
    // 持续定位启动后再补取一次，兼容部分机型首次定位为空的情况
    if (!gotFix) {
      try {
        const retry = await getCurrentLocation()
        applyPoint(retry, retry.accuracy)
      } catch (e) {
        // 仍失败则保留上面的错误提示
      }
    }
  }, [applyPoint, start])

  useEffect(() => {
    bootstrap()
    return () => stopTracking()
  }, [bootstrap])

  const [targetId, setTargetId] = useState<string | null>(null)
  const [route, setRoute] = useState<WalkingRoute | null>(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError, setRouteError] = useState('')
  const routeReqRef = useRef(0)
  // 同一点位短期内重复点击直接复用结果，减少腾讯地图调用次数
  const routeCacheRef = useRef<Map<string, { route: WalkingRoute; from: LatLng }>>(new Map())
  // 当日额度用完后就别再请求了，一直用直线示意
  const routeQuotaRef = useRef(false)
  const targetPoint = useMemo(
    () => CAMPUS_POINTS.find((p) => p.id === targetId) ?? null,
    [targetId]
  )

  const markers = useMemo(
    () =>
      CAMPUS_POINTS.map((p, index) => ({
        id: index,
        latitude: p.latitude,
        longitude: p.longitude,
        iconPath: MARKER_ICONS[p.kind],
        width: p.id === targetId ? 40 : 28,
        height: p.id === targetId ? 40 : 28,
        zIndex: p.id === targetId ? 10 : 1,
        anchor: { x: 0.5, y: 1 },
        callout: {
          content: p.name,
          color: '#111827',
          fontSize: 12,
          anchorX: 0,
          anchorY: 0,
          borderRadius: 8,
          borderWidth: 0,
          borderColor: '#ffffff',
          bgColor: '#ffffff',
          padding: 6,
          display: 'ALWAYS' as const,
          textAlign: 'center' as const,
        },
      })),
    [targetId]
  )

  const circles = useMemo(() => {
    if (!current) return []
    return [
      {
        latitude: current.latitude,
        longitude: current.longitude,
        radius: Math.max(accuracy, 12),
        color: '#3B82F6',
        fillColor: 'rgba(59, 130, 246, 0.15)',
        strokeWidth: 1,
      },
      {
        latitude: current.latitude,
        longitude: current.longitude,
        radius: 8,
        color: '#FFFFFF',
        fillColor: '#3B82F6',
        strokeWidth: 2,
      },
    ]
  }, [current, accuracy])

  const polyline = useMemo(() => {
    const lines: any[] = []
    if (track.length > 1) {
      lines.push({
        points: track,
        color: '#6366F1',
        width: 6,
        arrowLine: true,
        borderColor: '#C7D2FE',
        borderWidth: 2,
      })
    }
    // 到目标点位的步行路线；未拿到规划结果时先用直线示意
    if (current && targetPoint) {
      const target = { latitude: targetPoint.latitude, longitude: targetPoint.longitude }
      const hasRoute = !!route && route.points.length > 1
      lines.push({
        points: hasRoute ? route!.points : [current, target],
        color: hasRoute ? '#F97316' : '#9CA3AF',
        width: 6,
        dottedLine: !hasRoute,
        arrowLine: true,
        borderColor: hasRoute ? '#FFEDD5' : '#E5E7EB',
        borderWidth: 1,
      })
    }
    return lines
  }, [track, current, targetPoint, route])

  const totalDistance = useMemo(() => trackLength(track), [track])

  const routeInfo = useMemo(() => {
    if (!current || !targetPoint) return null
    if (route && route.points.length > 1) {
      return { distance: route.distance, minutes: route.duration, planned: true }
    }
    const distance = haversine(current, targetPoint)
    return { distance, minutes: Math.max(1, Math.round(distance / 72)), planned: false }
  }, [current, targetPoint, route])

  const nearby = useMemo(
    () =>
      CAMPUS_POINTS.map((p) => ({
        id: p.id,
        name: p.name,
        kind: p.kind,
        distance: current ? haversine(current, p) : null,
      })).sort(
        (a, b) => (a.distance ?? Number.MAX_SAFE_INTEGER) - (b.distance ?? Number.MAX_SAFE_INTEGER)
      ),
    [current]
  )

  const handleRecenter = () => {
    if (!current) {
      Taro.showToast({ title: '还未获取到位置', icon: 'none' })
      return
    }
    setMapCenter(current)
    Taro.createMapContext('campusMap')
      .moveToLocation({ latitude: current.latitude, longitude: current.longitude })
      .catch(() => {})
  }

  const handlePause = () => {
    stopTracking()
    setStatus('paused')
    setMode(null)
    setMessage('定位已暂停，点击「开始定位」可继续')
  }

  const handleClear = () => {
    setTrack([])
    saveTrack([])
    Taro.showToast({ title: '已清空轨迹', icon: 'none' })
  }

  const focusPoints = (points: { latitude: number; longitude: number }[]) => {
    try {
      const ctx: any = Taro.createMapContext('campusMap')
      const res: any = ctx.includePoints({ points, padding: [70, 60, 70, 60] })
      if (res && typeof res.catch === 'function') res.catch(() => {})
    } catch (e) {
      // includePoints 在部分低版本基础库不可用，忽略即可
    }
  }

  const handleNavigate = (id: string) => {
    const point = CAMPUS_POINTS.find((p) => p.id === id)
    if (!point) return
    // 正在给这个点位规划、或已经在显示它的路线，就不重复请求（省额度）
    if (targetId === id && (routeLoading || !!route)) return
    setTargetId(id)
    setRoute(null)
    setRouteError('')
    if (!current) {
      Taro.showToast({ title: '正在获取定位，定位成功后自动绘制路线', icon: 'none' })
      return
    }
    focusPoints([current, { latitude: point.latitude, longitude: point.longitude }])

    // 命中缓存：同一目标点且没走远（100m 内）直接用上次的路线
    const cached = routeCacheRef.current.get(id)
    if (cached && haversine(cached.from, current) < 100) {
      routeReqRef.current++
      setRouteLoading(false)
      setRoute(cached.route)
      focusPoints(cached.route.points)
      return
    }

    if (routeQuotaRef.current) {
      setRouteError('今日步行路线额度已用完，先按直线示意')
      return
    }

    const reqId = ++routeReqRef.current
    setRouteLoading(true)
    fetchWalkingRoute(current, point)
      .then((r) => {
        if (routeReqRef.current !== reqId) return
        if (r.points.length > 1) {
          setRoute(r)
          routeCacheRef.current.set(id, { route: r, from: current })
          focusPoints(r.points)
        } else {
          setRoute(null)
          setRouteError('腾讯地图未返回路线坐标，已用直线示意')
        }
      })
      .catch((e) => {
        if (routeReqRef.current !== reqId) return
        if (e?.code === 429) routeQuotaRef.current = true
        setRouteError(e?.message || '路线规划失败')
      })
      .finally(() => {
        if (routeReqRef.current === reqId) setRouteLoading(false)
      })
  }

  const handleClearRoute = () => {
    routeReqRef.current++
    setTargetId(null)
    setRoute(null)
    setRouteLoading(false)
    setRouteError('')
  }

  const handleMarkerTap = (e: any) => {
    const index = Number(e?.detail?.markerId)
    const point = CAMPUS_POINTS[index]
    if (point) handleNavigate(point.id)
  }

  const isTracking = status === 'tracking'

  return (
    <View className={styles.page}>
      <View className={styles.mapWrap}>
        <Map
          id='campusMap'
          className={styles.map}
          latitude={mapCenter.latitude}
          longitude={mapCenter.longitude}
          scale={17}
          showLocation
          markers={markers as any}
          circles={circles as any}
          polyline={polyline as any}
          onMarkerTap={handleMarkerTap}
          onCalloutTap={handleMarkerTap}
        />
      </View>

      {/* 顶部状态卡片 */}
      <View className={styles.statusCard}>
        <View className={styles.statusHead}>
          <View className={`${styles.statusDot} ${isTracking ? styles.statusDotActive : ''}`} />
          <Text className={styles.statusTitle}>{STATUS_TEXT[status]}</Text>
          <Text className={styles.statusMode}>
            {mode === 'background' ? '后台' : mode === 'foreground' ? '前台' : ''}
          </Text>
        </View>
        <View className={styles.coordRow}>
          <Text className={styles.coordText}>
            {current ? `${current.latitude.toFixed(6)}, ${current.longitude.toFixed(6)}` : '--, --'}
          </Text>
          <Text className={styles.accuracyText}>
            {current ? `精度 ±${Math.round(accuracy)}m` : '等待定位'}
          </Text>
        </View>
        <View className={styles.metricsRow}>
          <View className={styles.metric}>
            <Text className={styles.metricValue}>{formatDistance(totalDistance)}</Text>
            <Text className={styles.metricLabel}>累计里程</Text>
          </View>
          <View className={styles.metricDivider} />
          <View className={styles.metric}>
            <Text className={styles.metricValue}>{track.length}</Text>
            <Text className={styles.metricLabel}>轨迹点</Text>
          </View>
        </View>
        {!!message && (
          <View className={styles.tipBar}>
            <Text className={styles.tipText}>{message}</Text>
          </View>
        )}
      </View>

      {/* 底部面板 */}
      <View className={styles.panel}>
        <View className={styles.panelHeader}>
          <Text className={styles.panelTitle}>校园点位距离</Text>
          <View className={styles.panelActions}>
            <View className={`${styles.actionBtn} ${styles.actionBtnGhost}`} onClick={handleRecenter}>
              <Text className={styles.actionBtnText}>我的位置</Text>
            </View>
            <View
              className={`${styles.actionBtn} ${isTracking ? styles.actionBtnGhost : styles.actionBtnPrimary}`}
              onClick={isTracking ? handlePause : start}
            >
              <Text className={styles.actionBtnText}>{isTracking ? '暂停定位' : '开始定位'}</Text>
            </View>
            <View className={`${styles.actionBtn} ${styles.actionBtnGhost}`} onClick={handleClear}>
              <Text className={styles.actionBtnText}>清空轨迹</Text>
            </View>
          </View>
        </View>

        {targetPoint && (
          <View className={styles.routeBar}>
            <View className={styles.routeInfo}>
              <Text className={styles.routeTitle}>前往 {targetPoint.name}</Text>
              <Text className={styles.routeMeta}>
                {routeLoading
                  ? '正在规划步行路线…'
                  : routeInfo
                    ? `${routeInfo.planned ? '步行' : '直线'} ${formatDistance(routeInfo.distance)} · 约 ${routeInfo.minutes} 分钟${routeInfo.planned ? '' : '（直线示意）'}`
                    : '等待定位后绘制路线'}
              </Text>
              {!!routeError && <Text className={styles.routeError}>{routeError}</Text>}
            </View>
            <View className={styles.routeClear} onClick={handleClearRoute}>
              <Text className={styles.routeClearText}>取消</Text>
            </View>
          </View>
        )}

        <ScrollView className={styles.list} scrollY enableFlex>
          {nearby.map((item) => (
            <View
              className={`${styles.pointRow} ${item.id === targetId ? styles.pointRowActive : ''}`}
              key={item.id}
              onClick={() => handleNavigate(item.id)}
            >
              <View className={`${styles.pointBadge} ${styles[`badge_${item.kind}`]}`}>
                <Text className={styles.pointBadgeText}>{item.name.slice(0, 1)}</Text>
              </View>
              <Text className={styles.pointName}>{item.name}</Text>
              <Text className={styles.pointDistance}>
                {item.distance == null ? '--' : formatDistance(item.distance)}
              </Text>
              <Text className={styles.pointChevron}>›</Text>
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  )
}
