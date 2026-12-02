import Taro from '@tarojs/taro';

const STORAGE_KEY = 'campus-visit-done';

/** 读取已完成的实地探索学院 id 列表 */
export function getVisited(): string[] {
  const value = Taro.getStorageSync(STORAGE_KEY);
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/** 标记某学院的实地探索为已完成（去重写入本地缓存） */
export function markVisitDone(id: string): void {
  const visited = getVisited();
  if (visited.indexOf(id) >= 0) return;
  visited.push(id);
  Taro.setStorageSync(STORAGE_KEY, visited);
}
