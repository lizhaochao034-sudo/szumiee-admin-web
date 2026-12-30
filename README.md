# 卓工协会综合管理后台 Web

面向协会和训练营管理员。主要模块包括成员与组织、管理员账号、学习路线、课程库、学习进度、座位表、工程师认定、证书、徽章、消息通知和资料管理。账号编码管理已提供规则预览。Agent 仅有界面入口，模型和工具能力待接入。

**首次运行**可以直接启动 Web 查看登录页。真实登录、查询和写入需要同版管理 API、测试库和获授权的管理员账号。联调时将后端仓库放在同级的 `admin-backend/` 目录，接口以其中的 `API_REFERENCE.md` 和 `tests/openapi_baseline.json` 为准。

[快速开始](#快速开始) · [页面与操作流程](#页面与操作流程) · [待接入能力](#待接入能力) · [浏览器回归](#浏览器回归) · [提交前检查](#提交前检查)

## 快速开始

使用 Ubuntu 或 WSL 2 的 Linux 终端、Node.js 24 和 npm。依赖以 [package-lock.json](package-lock.json) 为准，脚本见 [package.json](package.json)。建议将两个仓库克隆到同一父目录，分别命名为 `admin-frontend`、`admin-backend`，便于运行跨仓测试。

以下命令在**新克隆的前端仓库根目录**执行。示例使用空闲的 5173 和独立测试 API 8001。原机 8001 已有联调服务时，先换成自己的测试 API 地址。

```bash
node --version
npm ci
export ADMIN_API_PROXY_TARGET=http://127.0.0.1:8001
npm run dev -- --port 5173
```

1. 打开 [登录页](http://127.0.0.1:5173/login)。Next.js 16 承载 React 19、TypeScript、Ant Design 6 和 React Router，开发服务绑定本机回环地址。
2. 在另一个终端执行下列只读检查。第一条确认 API 存活，第二条检查同源转发，第三条检查 API 的数据库等依赖。新环境未配置数据库时，最后一条可以返回 503。
3. 后端 `AUTH_ORIGINS` 应包含实际浏览器来源（示例为 `http://127.0.0.1:5173`）。同一会话统一主机名，不混用 localhost 和 127.0.0.1。使用测试管理员登录后检查 `/dashboard` 和 `GET /api/auth/me`。

```bash
curl -i http://127.0.0.1:8001/health
curl -i http://127.0.0.1:5173/health
curl -i http://127.0.0.1:5173/ready
```

### 预览优化构建

先停止本次开发进程，在同一终端保留目标 API 变量。构建会先执行 TypeScript 检查，再生成 `.next/`。开发与预览不要同时写同一份构建目录。

```bash
npm run build
npm run start -- --port 5173
```

[Next 代理配置](next.config.ts) 将 `/api/*`、`/health` 和 `/ready` 转发给管理 API。代理目标只填协议、主机和端口，末尾不加斜杠或 `/api`。未设置时默认指向 `http://127.0.0.1:8001`。**更换预览环境必须重新构建**，仅在启动时修改变量无法替换构建期写入的目标。

## 请求路径与模块分工

```text
浏览器 → Next.js 同源代理 → FastAPI → PostgreSQL
页面事件 → 业务模块的请求函数 → shared/http/client.ts → /api/auth/...
```

[Next 页面入口](src/app/%5B%5B...path%5D%5D/page.tsx) 将后台交给 [AdminClientApp](src/next/AdminClientApp.tsx) 在客户端加载。[App.tsx](src/App.tsx) 统一语言、主题和路由容器。[AppRoutes.tsx](src/app/AppRoutes.tsx) 装配会话保护、布局及业务页面。查菜单或面包屑时先看 [navigation.ts](src/app/navigation.ts)。

| 要定位的行为 | 从这里开始 | 重点核对 |
|---|---|---|
| 登录、权限或管理员操作 | [会话](src/features/auth/session.ts)、[账号请求](src/features/auth/accountRequests.ts) | 角色、写入能力、版本和会话失效 |
| 路线及课程切换 | [学习工作区](src/admin-pages/learning/SharedLearningWorkspace.tsx)、[共享课程请求](src/features/learning-data/sharedCourseRepository.ts) | URL 选中项、草稿与发布快照、请求取消 |
| 资料目录、搜索和移动 | [列表状态](src/features/engagement/library/useLibrary.tsx)、[目录与文件读写](src/features/engagement/library/data.ts) | 当前目录、跨目录搜索、选择范围和逐项回执 |
| 资料上传、替换和下载 | [上传表单](src/features/engagement/library/UploadDialog.tsx)、[详情与编辑](src/features/engagement/library/DocumentDialog.tsx)、[文件请求](src/features/engagement/libraryFiles.ts) | 文件大小、内容版本和保存结果 |
| 证书批量导出 | [证书归档](src/features/certifications/certificateArchive.ts) | 同步响应、文件完整性及下载权限 |
| 消息通知 | [请求封装](src/features/engagement/transport.ts)、[收件人选择](src/features/engagement/RecipientPicker.tsx) | 收件范围、确认、回执及去重 |

**异步能力边界**：后端已提供 `/api/auth/tasks` 下的任务接口，现有导出和通知按钮仍走原同步流程。仅部署 Redis 或 Worker 不会切换按钮行为。学校查询缓存由后端管理，前端无需连接 Redis。浏览器不得持有数据库、Redis 或签名密钥。

## 常见联调问题

| 现象 | 排查顺序 |
|---|---|
| 页面能打开，但登录请求失败 | 对比 API 和 Web 的 `/health`，再看 `/ready`、构建期代理和浏览器实际 Origin |
| 登录后马上回到登录页 | 查看 Cookie 是否保存、是否混用主机名、后端是否要求 HTTPS 或首次改密 |
| 可以查看，不能保存 | 查看 `/api/auth/me` 和 `/api/auth/learning/capabilities`、角色、业务映射、写开关及版本冲突。字段缺失按不可用处理 |
| 预览测试拒绝启动 | 预览测试要求专用空代理构建，见下方浏览器回归。不要复用指向联调库的构建 |

## 页面与操作流程

管理后台沿用公共布局计划 V2。学习工作区、成员管理、账号编码和资料管理的公共控件按通用组件规范 V1.8 维护，资料页面的专用控件遵循专项 V1.1，共用搜索、筛选、弹窗键盘操作和未保存修改提示。座位表管理与账号编码管理分别是一级菜单。页面入口和写入操作受当前会话、`write_capabilities` 及学习模块能力约束。

| 页面 | 登录后的路径 | 常用操作 |
| --- | --- | --- |
| 学习路线 V23 | `/learning/routes` | 搜索和切换路线、编排阶段与课程、维护适用成员、保存草稿、发布或归档 |
| 课程库 V23 | `/learning/routes?view=courses` | 筛选和批量启停、按组沿用已有课程、维护章节、任务、资料和大作业 |
| 学习情况 V17 | `/learning/progress` | 按路线和院校查看概况，筛选并行课程、助教和成员，预览集体与勾选名单 |
| 群体学习进度 | `/learning/progress?view=group` | 按阶段和课程核对当前版本应学名单、筛选分组、进入个人详情 |
| 个人学习情况 | `/learning/progress/students/:id` | 核查路线进度、任务、事件和历史版本，导出个人 CSV，按权限办理教师确认 |
| 成员管理 | `/people/members` | 搜索、组合筛选、逐项移除条件、编辑成员和批量导入。修改导入单元格时保留其他字段的错误提示 |
| 账号编码管理 V2 | `/people/codes` | 有业务管理权限的账号可查看学校、专业编码规则并预览十位账号 |
| 资料管理 V7 | `/documents` | 进入目录、跨目录搜索、上传、查看引用、编辑、替换、下载、批量移动和查看回收站入口 |

### 课程保存、路线发布和成员名单

1. **保存课程**。新课可以按组沿用已有课程，也可以通过单课 Excel 预检后追加或替换章节。保存时提交变更的课程内容并准备好可供路线引用的版本。管理员无需手动管理课程版本。遇到部分写入失败时，按页面提示核对已保存步骤再重试。
2. **保存路线草稿**。此时才更新当前路线的课程引用。编辑课程不会改写其他路线或自动发布。已发布路线需要管理员另行确认重新发布，已有报名继续遵循服务端的绑定规则。
3. **保存适用成员**。切换协会和训练营来源时保留待转入、待移出的成员。可以撤销变更。确认保存后名单单独生效，不触发路线发布。

课程与章节的资料可按权限上传 PDF。提交顺序、并发校验和回读规则见[学习模块字段映射与接口约定](docs/learning/字段映射与接口约定.md)。

### 资料管理

资料管理采用 V7 原型和专项规范 V1.1。页面按当前目录合并展示直接子文件夹和文件。跨目录搜索只匹配文件，范围包括资料标题、原文件名、资料说明和历史分类。点击「定位」可回到文件所在目录。

- **上传文件**。通用资料允许任意格式，单个文件须大于 0 B 且不超过 10 MiB。遇到同名项时可改标题或勾选「保留两份」。勾选后保留原输入，最终结果以服务端回执为准。
- **详情与编辑**。可查看内容版本、课程使用记录、其他业务引用及受支持的图片预览。保存标题、位置和说明与确认替换文件分别提交。替换同名文件时会提示核对内容，确认替换会生成新的文件内容版本。
- **批量移动**。选择范围限于当前页。发生冲突时可改名、使用建议名或只移动其余项目。结果条列出成功、失败及跳过项，支持进入目标目录。失败和跳过的项目保留勾选。

### 待接入能力

| 范围 | 当前行为 |
| --- | --- |
| [账号编码服务](src/features/account-codes/codeService.ts) | 学校与专业编码的读写、启停和关联人数待接入。十位账号由入学年份后两位、三位学校编码、两位专业编码和三位学生序号组成。预览不占号，示例不保存为真实配置。 |
| 学习路线与课程库 | 多前置、跨线独立复制及汇报要求仅供本地预演。保存前须撤销预演项。所属路线取已读引用。课程资料的 Word 上传、课程资料单项说明、章节资料整组说明，以及章节文件的自定义名称和说明仍待接入。其他支持的字段可正常提交。 |
| 学习情况 | 旧接口可用时按已发布版本核对。逐课汇报和结课六态、逐人开放原因、成套工作簿和管理员直接通过待授权接入。缺少数据时显示缺项或提示，评审样本只在测试中使用。 |
| 资料关联 | 缺少所属学习路线名称时显示「待接入」。已返回的课程和使用位置可正常查看。 |
| [回收站服务](src/features/engagement/library/recycle.ts) | 数量、清单、完整引用检查、移入回收站、还原、彻底删除和清空待接入。当前页面提示已知引用，未接入服务时禁用执行，不调用旧归档接口代替删除。 |

## 代码组织与验收

```text
next.config.ts                   Next.js 同源代理与服务设置
src/
├── App.tsx                      主题与根路由
├── app/
│   ├── layout.tsx               页面布局、Ant Design 注册与全局样式
│   ├── [[...path]]/page.tsx     Next.js 可选捕获路由
│   ├── AppRoutes.tsx            根路由、会话保护、后台壳层与业务页面装配
│   └── navigation.ts            路由路径、菜单与面包屑配置
├── next/AdminClientApp.tsx      动态加载浏览器应用，关闭该组件的 SSR
├── features/
│   ├── auth/                    登录、个人设置、成员与管理员账号、密码重置和账号导入
│   ├── account-codes/           学校与专业编码、规则和十位预览
│   │   ├── CodePage.tsx         列表、筛选、编辑和启停
│   │   └── codeService.ts       编码配置服务的预留边界
│   ├── learning-data/           共享学习数据读取与写入
│   │   ├── columnWidths.ts      课程库和学习名单的常用字宽估计
│   │   ├── LearningLabels.tsx   必做、选做、未知与汇报标识
│   │   ├── routeDraftRelations.ts 前置试排与写入边界
│   │   ├── sharedCourseRepository.ts 共享学习请求与仓库接口
│   │   ├── sharedCourseVersions.ts    课程保存、可用内容及历史快照读取
│   │   └── sharedLearningSnapshot.ts 路线与课程快照读取及草稿转换
│   ├── learning-routes/         路线编排、适用成员、归档和发布
│   │   ├── courseSelection.ts   选课来源和复制顺序预览
│   │   ├── RouteArrangement.tsx 阶段、课程与详情三栏
│   │   └── hooks/useRouteMembers.ts  按账号合并名单和转入移出变更
│   ├── course-library/          课程、章节、任务、资料与大作业
│   │   ├── CourseAffiliation.tsx 当前和已发布引用的展示
│   │   ├── SharedCourseCatalog.tsx 目录、引用与启停
│   │   ├── SharedCourseDetails.tsx 课程及单章编辑
│   │   ├── NewStandaloneCourse.tsx 新建和中断恢复
│   │   ├── courseSave.ts        正文提交、回读和可用状态确认
│   │   └── assignmentDrafts.ts  作业暂存、沿用与逐项提交
│   ├── learning-progress/       学习名单、详情与统计
│   │   ├── insights/              V17 主名单、群体和个人视图
│   │   │   ├── useInsights.ts     名单、路由筛选与选择恢复
│   │   │   ├── courseFacts.ts     逐人逐版本的状态与计数校验
│   │   │   ├── learningActions.ts 可选读取、导出和直接通过能力
│   │   │   └── learningWorkbook.ts 三类工作簿范围及数据检验
│   │   ├── ProgressReport.tsx      正式课程完成情况与报名明细
│   │   └── ReleasedCourseAudit.tsx 发布课程人数与名单核对
│   ├── organizations/           部门、训练营、助教任期及课程与教室分工
│   │   ├── index.ts             组织与助教任期的公开路由入口
│   │   └── member-directory/    通知选人和部门添加成员共用的名单读取与选择组件
│   ├── certifications/          工程师认定、证书、模板上传及徽章颁发
│   │   ├── index.ts             认定工作台与徽章的公开路由入口
│   │   ├── applicationDetail.ts   申请身份、审核快照、材料引用与终审资格核对
│   │   ├── applicationReview.ts   终审退回、批量提交、逐项回执及异常恢复
│   │   ├── ManualAward.tsx        非审核批量授级与逐人证书核验
│   │   ├── certificateArchive.ts  按批次校验证书 ZIP 目录、PDF 大小和正文完整性
│   │   └── badgeDefinition.ts     图标上传、徽章定义保存和固定版本核对
│   ├── engagement/              消息通知与资料管理
│   │   ├── index.ts             通知与资料的公开路由入口
│   │   ├── LibraryPage.tsx       资料列表、工具栏、选择范围与结果反馈
│   │   ├── library-page.css      资料页与配套弹窗样式
│   │   ├── libraryFiles.ts       上传、替换、预览与固定版本下载校验
│   │   └── library/
│   │       ├── useLibrary.tsx    当前路径、搜索、排序、分页和返回定位
│   │       ├── data.ts           目录与文件读取、同名检查和元数据写入
│   │       ├── FolderDialog.tsx  文件夹维护与保存位置目录树
│   │       ├── UploadDialog.tsx  选择文件、标题校验与同名确认
│   │       ├── DocumentDialog.tsx 详情、关联、编辑和内容替换
│   │       ├── MoveDialog.tsx    目标预检、批量移动与逐项结果
│   │       ├── DeleteDialog.tsx  引用保护和删除确认
│   │       ├── RecyclePage.tsx   回收站页面、还原和清空入口
│   │       └── recycle.ts        回收站服务契约及已知引用判断
│   ├── seating/                 年度排座和布局
│   └── agent/                   Agent 设置界面与未接入状态
├── layouts/admin/               登录后的公共外壳、标准与宽版正文容器及助手
├── admin-pages/
│   ├── dashboard/               协会概览
│   └── learning/
│       └── SharedLearningWorkspace.tsx 协调路线与课程视图、URL 选中状态和读取
└── shared/                      共享控件、分页、读取钩子与静态资源
    ├── AdminModal.tsx             弹窗布局、取消按钮与焦点恢复
    ├── AdminSearchInput.tsx       列表搜索输入与清除
    ├── usePageLeave.ts            编辑离开与保存中保护
    ├── useAdminModalKeyboard.ts   弹窗键盘导航
    ├── useAdminModalViewport.ts   可见视口及软键盘适配
    ├── AdminColumnFilter.tsx      列筛选与暂选条件
    ├── AdminEditableTable.tsx     行编辑、选择和排序
    ├── AdminResourceEditor.tsx    资料分组、上传和链接
    ├── adminViewSession.ts        当前账号的视图和返回位置
    ├── admin-tokens.css           试点范围内的样式变量
    ├── LearningPageHeader.tsx     学习页面共用的标题与操作区
    ├── Pagination.tsx             列表分页条
    ├── http/client.ts             同源请求前缀、Cookie 与错误体解析
    ├── http/fileContent.ts        二进制响应头、附件长度与浏览器下载
    ├── useTableSpace.ts           表格可用空间与内容间距
    ├── workbook.ts                成员与学习工作簿的单元格和表格
    ├── packageWorkbook.ts         工作簿文件打包
    ├── crc32.ts                   课程工作簿及证书归档共用的条目校验
    ├── useAbortableQuery.ts       按查询键取消过期响应的读取钩子
    └── useLatestRead.ts           事件及写后 GET 的取消与结果归属
public/                          不经打包处理的公共资源
tests/
├── e2e/                         Playwright 浏览器用例
└── live/                        独立真实联调脚本
scripts/
├── check-preview.mjs            预览测试前检查构建期代理
├── check-dependencies.test.mjs  依赖规则的临时夹具
├── check-code-style.mjs         只读源码规范审计
└── check-dependencies.mjs       只读检查源码导入方向与应用入口可达性
docs/
├── architecture.md              架构、异步化切点与权限边界
├── acceptance/                  验收记录与依赖项
├── learning/                    学习模块字段与接口约定
├── ui/                          页面与交互资料
└── 字段表/                      字段资料
```

[操作验收索引](<docs/acceptance/操作验收索引.md>)按接口编号定位页面操作和分工记录。

`npm run lint` 检查代码，`npm run format` 与 `npm run format:check` 按 .prettierrc.json 格式化或校验，`npm run build` 生成生产构建。使用 Next.js 服务承载页面和代理。不要将历史 `dist/` 当作当前部署目录。

## 分层与依赖规则

- `app/` 和 `layouts/` 装配页面与导航，`admin-pages/` 协调跨模块页面状态，`features/` 封装业务。跨域复用优先使用公开入口、组件、函数或类型。路由编排中的 `CourseDetail` 复用课程库的 `SharedCourseAssignments`，改动时同时验证两个入口。
- 学习工作区由 URL 表达选中的路线、课程和章节。优先用 `features/learning-data/` 处理学习数据，用 [HTTP 客户端](src/shared/http/client.ts) 的 `apiFetch` / `sameFetch` 统一处理同源请求、超时和错误。
- `shared/` 仅放可跨域复用的基础功能。通知选人和部门添加成员共用组织管理模块的 [useDirectory](src/features/organizations/member-directory/useDirectory.ts) 和 [MemberChoices](src/features/organizations/member-directory/MemberChoices.tsx)。前者通过 [requestData](src/features/organizations/data.ts) 分页读取并校验完整名单，后者负责搜索和勾选。
- 复杂页面优先沿用现有的状态钩子、展示组件、数据适配分工。维护徽章页面或路线编排时，避免继续把跨域请求、表单状态和下载校验堆到一个组件中。

参阅[架构说明](docs/architecture.md)和[协作约定](AGENTS.md)。历史设计与当前行为有差异时，以同版源码、接口契约和相应测试为准。

## 管理页面内部结构

路由仍从原页面组件进入。以下路径相对 `src/features/`。

| 入口 | 状态与展示职责 |
| --- | --- |
| learning-routes/RouteArrangement.tsx | hooks/useRouteArrangement 处理选择、编排与离开保护。arrangement 展示课程及章节内容，dialogs/SharedPicker 选择已有课程 |
| learning-routes/SharedRouteRecipientsDialog.tsx | 适用成员子页、批量转入移出、复核和保存 |
| course-library/SharedCourseDetails.tsx | 课程和章节表单、沿用、资料、Excel 与大作业，按层级应用更改 |
| account-codes/CodePage.tsx | 学校和专业分别维护查询、状态、页码及编辑弹窗 |
| learning-routes/SharedRouteManagement.tsx | hooks/useSharedRouteManagement 协调草稿、发布与路线切换，routeManagement/model 保存工作区类型 |
| certifications/CertificationPage.tsx | applications 放申请列表、筛选、材料、审核详情与公共选项 |
| engagement/LibraryPage.tsx | library/useLibrary 协调当前目录、搜索和选择。library/Rows 提供列表摘要与关联展示，操作弹窗按职责分开 |
| learning-progress/ProgressRoster.tsx | insights 放正式名单、路线统计、群体页、学员详情、导出预览和选择记忆。roster 保留样例数据视图 |

维护时从入口追踪到对应状态和子组件。共享课程作业由编排中的 CourseDetail 复用。

## 浏览器回归

使用独立测试副本，避免覆盖日常运行的 `.next/`。在 Node.js 24 下先执行 `npm ci`。下列命令使用前端隔离响应，构建时将代理指向本机不可用端口。

~~~bash
npx playwright install chromium
node --test scripts/check-dependencies.test.mjs
npm run test:e2e -- --list
npm run test:e2e -- member-workbook.spec.ts
ADMIN_API_PROXY_TARGET=http://127.0.0.1:1 npm run build
npm run test:e2e -- -c playwright.preview.config.ts \
  account-codes.spec.ts member-enrollment.spec.ts learning.spec.ts learning-members.spec.ts \
  course-workflow.spec.ts course-recovery.spec.ts engagement-listing.spec.ts library-download.spec.ts
~~~

开发测试默认使用 4178，预览测试默认使用 14880，可用 `PLAYWRIGHT_PORT` 覆盖。测试不复用已有服务。预览会检查构建产物中的代理目标，需在构建前设置 `ADMIN_API_PROXY_TARGET`。

### 当前测试范围

| 隔离测试 | 核对内容 |
| --- | --- |
| `account-codes`、`member-enrollment` | 菜单权限、预留提示、账号预览、录入校验和离开保护 |
| `learning-v17`、`learning-progress`、`learning-exports` | 学习情况真实读取与样例隔离、同课配对、名单筛选、群体页与个人学习详情 |
| `learning`、`learning-members` | 路线编排、归档、名单筛选、转入移出和并发检查 |
| `course-workflow`、`course-recovery` | 单次保存、路线采用、独立发布、失败回读及重试 |
| `engagement-listing`、`library-download` | 目录分页、搜索定位、引用保护、回收站禁用、预览与下载校验 |

完整预览回归使用 `npm run test:e2e -- -c playwright.preview.config.ts`。其中部分用例会启动真实测试后端，需要同级 `admin-backend/`、其 `.venv` 和 PostgreSQL 18 工具。可用 `ADMIN_API_DIR` 指定后端绝对路径。仅在独占测试环境中运行，勿载入日常数据库配置。

[Playwright 工作流](.github/workflows/playwright.yml) 在 push、pull request 或手动触发时执行。工作流只检出前端，未自动准备同级管理 API、Python 虚拟环境及完整数据库工具。单独上传前端后，若失败位置是 batch2、3、5、7 的 live 用例，先核查测试环境。依赖检查器自身的单元测试与下面的实际分层检查也应分别判读。

## 依赖检查

运行下列命令核对模块分层、运行时循环和导航例外。查看资料管理时以 `LibraryPage.tsx` 与 `library/` 为入口。旧的 `FilePanel.tsx`、`RouteArchiveDialog.tsx`、`UploadCoursePicker.tsx`、`uploadCourseBinding.ts`、`useLibraryPages.ts` 不在当前页面的运行路径上。

在 Web 仓库根目录使用 Node.js 24 和 Git。脚本从自身位置定位仓库，仅使用 Node.js 内置模块和本地 Git，无需安装 npm 依赖。

~~~bash
node --check scripts/check-dependencies.mjs
node scripts/check-dependencies.mjs
node scripts/check-dependencies.mjs --details
node scripts/check-code-style.mjs --check scripts/check-dependencies.mjs
~~~

- 检查当前工作树 `src/` 中 Git 已跟踪或未被忽略的 `.js/.jsx/.mjs/.cjs/.ts/.tsx/.mts/.cts` 文件（含声明文件）。其他 `src/` 文件仅作本地目标解析，`tests/`、`dist/`、`node_modules/` 和后端均在范围之外。
- 从 `src/app/layout.tsx`、`src/app/[[...path]]/page.tsx` 出发，跟踪静态导入、转导出和字符串字面量动态导入。扫描器识别相对路径、`/src/` 和 `@/`（按 src 解析），不负责给构建器配置别名。纯类型边参与分层检查，不参与运行时可达性和循环检查。
- `diagnostics` 列出逆向依赖、未解析的本地路径，以及扫描识别到的非字面量 `import()`、`import.meta.glob()` 或 `require()` 等不支持写法，有诊断时退出 `1`。`--details` 展开跨 feature 引用供人工核对公开入口。`noRuntimePath` 列出未从入口到达的非声明源码，仅供盘点，判定删除前还需检查测试与兼容用途。运行时循环附带 cycle 路径。

依赖检查脚本保留如下导航例外范围。当前成员列表不再直接引用 `navigation.ts`，实际调用以检查输出为准。

| 调用方（`src/features/` 下） | 已有用途 |
| --- | --- |
| `auth/AccountManagement.tsx`、`auth/MemberDetailDialog.tsx` | 使用 `learningStudentPath` 生成学习详情链接 |
| `learning-progress/LearningProgressPage.tsx`、`learning-progress/ProgressRoster.tsx` | 使用 `learningProgressPath` 生成学习进度跳转链接 |

## 源码规范审计

在 WSL 中使用 Linux 版 Node.js 和 npm。

~~~bash
node scripts/check-code-style.mjs --summary
node scripts/check-code-style.mjs --check scripts/check-code-style.mjs
~~~

扫描根目录及 `src/`、`tests/`、`scripts/` 中已跟踪或未被 Git 忽略的 `.js/.jsx/.mjs/.cjs/.ts/.tsx/.mts/.cts` 文件。逐物理行按 Unicode 码点计数，包含模板字符串与注释。默认输出路径、行号、规则和改法。`--summary` 仅输出统计和最长文件，`--check` 有命中时退出 1。提供仓库相对文件路径可以缩小范围。

## 提交前检查

在各自仓库根目录核对当前工作树和实际暂存内容。尤其留意新增文件、已删除的旧路径、锁文件及迁移或测试夹具。两个仓库分别记录对应的提交版本，便于同伴复现联调组合。

```bash
git status --short --untracked-files=all
git diff --stat
git diff --cached --stat
git diff --cached --check
```

- 提交源文件、测试夹具、静态资源和锁文件。排除 \`.next/\`、\`node_modules/\`、浏览器报告、测试输出及本机配置。
- 当前 [忽略规则](.gitignore) 覆盖 \`*.local\`，但普通 \`.env\`、\`.env.production\` 等文件不会被自动排除。使用进程环境变量或本地 \`.env.local\`，上传前核查实际文件列表。
- 公开仓库前另行确认原型、截图、字段表和工作簿样例的共享范围。原型中包含账号与明文密码字段，未经核实和脱敏不得公开发布。业务配置、数据库及服务凭据不随前端分发。

## 在原电脑运行 5175 联调版

<details>
<summary>仅供原机维护人员查看，其他开发者无需执行</summary>


Windows 负责启动，应用和 PostgreSQL 在 WSL 2 的 Ubuntu 内运行。工作区为 `~/projects/卓工平台/`。本机已有环境请优先用这一节，不用重新安装、迁移或初始化账号。

|组件|位置|访问关系|
|---|---|---|
|管理 Web|admin-frontend|浏览器 → 5175 → 8001|
|管理 API|admin-backend|8001 → 55437 业务库与认证库|
|现有学员端|szumiee-service-web、szumiee-service-api|5176 → 8002 → 55437 业务库|
|本地联调实例|admin-integration-database|业务库 zhuogong_5175_integration，认证库 admin5175_integration_auth|

在 **Windows PowerShell** 检查状态。脚本位于开发资料目录，依赖原机路径、已构建的前端、虚拟环境和专用本地配置。

```powershell
$control = 'E:\管理员后台开发\管理员后台前端开发\04_正式前端开发\完善\20_55437真实数据联调\02_运行维护\管理联调.ps1'
& $control -Action status
```

1. 若显示 `55437 ready` 和四个服务端口，直接打开[管理员登录页](http://127.0.0.1:5175/login)。使用已授权的管理员账号，学员账号不能通用。
2. 服务未启动时，先核实实例、端口和工作目录。确认后双击桌面「管理员后台 5175」，或执行 `& $control -Action start`。启动器会按需拉起两侧应用。配置校验失败时请先查明原因。
3. 关闭浏览器不会停服。确认无人共用后才可执行 `& $control -Action stop`，该操作影响四个应用。

不要在运行目录原地重装依赖或并行启动第二套进程。保留 5174 对照环境，不向 55435、55436、55437 或云端共享库试写。换机需另行交接工作树、配置和数据，仓库本身不含这套启动环境。

</details>
