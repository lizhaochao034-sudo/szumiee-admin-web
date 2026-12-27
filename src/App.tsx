/**
 * @fileoverview 装配管理后台的 Ant Design 全局配置与浏览器路由。
 *
 * 语言包、主题 token 和 router 在此一处确定，页面组件不必各自包裹 ConfigProvider。
 * 路由表来自 app/AppRoutes.tsx，会话校验和后台框架同样由该文件组织。
 */

import { App as AntApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { RouterProvider } from 'react-router';
import { router } from './app/AppRoutes';
import { useAdminModalKeyboard } from './shared/useAdminModalKeyboard';
import { useAdminModalViewport } from './shared/useAdminModalViewport';

/**
 * 渲染带全局组件配置的路由入口。
 *
 * ConfigProvider 固定简体中文，日期、分页与空状态文案随之统一；theme token 把品牌
 * 主色 #68498f 和 9px 圆角下发给所有 Ant Design 组件，登录按钮、侧栏与表格无需各自
 * 重复声明。本组件不读取会话，需要登录的地址由 app/AppRoutes.tsx 的 RequireAdmin 判断。
 */
export default function App() {
    useAdminModalKeyboard();
    useAdminModalViewport();
    return (
        <ConfigProvider
            locale={zhCN}
            button={{ autoInsertSpace: false }}
            theme={{
                token: { colorPrimary: '#68498f', borderRadius: 9 },
                components: {
                    Button: {
                        defaultColor: '#262626',
                        defaultBorderColor: '#d9d9d9',
                        defaultHoverBorderColor: '#7952b3',
                        defaultHoverColor: '#7952b3',
                    },
                    Select: {
                        optionHeight: 36,
                        optionSelectedFontWeight: 600,
                        optionSelectedColor: '#573a92',
                        optionSelectedBg: '#ede8fc',
                        optionActiveBg: '#f4f2fb',
                        hoverBorderColor: '#9573c7',
                        activeBorderColor: '#7952b3',
                        activeOutlineColor: '#7952b315',
                    },
                },
            }}
        >
            <AntApp component={false}>
                <RouterProvider router={router} />
            </AntApp>
        </ConfigProvider>
    );
}
