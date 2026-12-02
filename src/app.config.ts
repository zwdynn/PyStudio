export default defineAppConfig({
  pages: [
    'pages/login/index',
    'pages/home/index',
    'pages/catalog/index',
    'pages/gym/index',
    'pages/library/index',
    'pages/canteen/index',
    'pages/teaching/index',
    'pages/dormitory/index',
    'pages/mine/index',
    'pages/campus-map/index'
  ],
  permission: {
    'scope.userLocation': {
      desc: '用于在地图上实时显示你的位置、记录校园移动轨迹'
    }
  },
  requiredPrivateInfos: [
    'getLocation',
    'startLocationUpdate',
    'onLocationChange',
    'startLocationUpdateBackground'
  ],
  subPackages: [
    {
      root: 'pkg-visit',
      pages: ['pages/visit/index']
    },
    {
      root: 'pkg-floor3',
      pages: ['pages/floor3/index']
    }
  ],
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#6366F1',
    navigationBarTitleText: '校园探索之旅',
    navigationBarTextStyle: 'white',
    backgroundColor: '#F5F7FA'
  }
})
