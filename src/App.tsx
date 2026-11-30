import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { RouterProvider } from 'react-router'
import { router } from './app/AppRoutes'

/** 加载管理后台的中文界面、品牌主题和路由。 */
export default function App() {
  return (
    <ConfigProvider locale={zhCN} theme={{ token: { colorPrimary: '#68498f', borderRadius: 9 } }}>
      <RouterProvider router={router} />
    </ConfigProvider>
  )
}
