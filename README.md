# 卓工协会综合管理后台

使用 React、TypeScript、Vite、Ant Design 和 React Router。中文注释规范见 [AGENTS.md](./AGENTS.md)。

## 本地预览

在 WSL 中安装依赖并启动前端。

```bash
npm ci
npm run dev -- --port 5173 --strictPort
```

打开 [本地登录页](http://localhost:5173/login)。Vite 将同源认证请求转发到本地管理员 API 的 8001 端口。请先按管理员 API 仓库的说明启动后端和本地 PostgreSQL。登录后进入 `/dashboard`。

## 学习管理

登录后打开「学习管理 → 学习路线」。路线和课程通过同源 API 读取共享 PostgreSQL。拥有写入权限的超级管理员可以新建课程、新建路线并保存路线草稿。写入开关及业务创建人映射见[管理端 API 说明](https://github.com/lizhaochao034-sudo/szumiee-admin-api#共享学习数据)。

适用学员、正式发布和课程版本留待后续。接口细节见[学习模块字段映射与接口约定](./docs/learning/字段映射与接口约定.md)。

## 代码组织

- `src/app` 管理路由和导航配置。
- `src/features/auth` 管理登录、认证请求、会话及路由守卫。
- `src/layouts/admin` 管理侧栏、顶部栏和后台布局。
- `src/pages` 存放首页与各栏目的页面组件。
- `src/shared` 存放跨模块复用的资源。

`npm run lint` 检查代码，`npm run build` 生成生产构建。使用生产服务器运行时，将页面路径回退到 SPA 入口，并将 `/api` 转发到后端。
