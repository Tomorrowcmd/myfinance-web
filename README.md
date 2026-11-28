# MyFinance · 个人财务管理（前端）

一个属于自己的记账工具：记录每一笔收入与支出，管理账户、分类与预算，用图表看清每个月的钱花在了哪里。

前后端分离，前端采用 **Vue 3 + TypeScript + Vite + Element Plus + Pinia + Axios + Apache ECharts + Vue Router + Day.js + Sass**。
后端接口契约见 [docs/API.md](docs/API.md)（与 `初始化sql.sql` 的字段一一对应）。

## 界面预览

| 首页总览（浅色） | 首页总览（深色） |
| --- | --- |
| ![首页总览](docs/screenshots/dashboard-light.png) | ![深色模式](docs/screenshots/dashboard-dark.png) |

| 登录页 | 收支记账 |
| --- | --- |
| ![登录页](docs/screenshots/login.png) | ![收支记账](docs/screenshots/bills.png) |

移动端自适应：![移动端](docs/screenshots/mobile.png)

---

## 功能一览

| 模块 | 路由 | 能力 |
| --- | --- | --- |
| 首页总览 | `/dashboard` | 本月收入 / 支出 / 结余、今日收支、储蓄率、上月环比、每日趋势、月度对比、支出分类占比、最近 10 笔、消费排行、预算使用 |
| 收支记账 | `/bills` | 新增 / 编辑 / 删除 / 复制、分页、日期 / 类型 / 分类 / 账户 / 金额 / 关键词筛选、排序、批量删除、CSV 导入导出、快捷记账 |
| 分类管理 | `/categories` | 收入 / 支出分类、一级与二级分类、图标与颜色、排序、启用 / 禁用 |
| 账户管理 | `/accounts` | 账户 CRUD、初始与当前余额、资金分布、账户明细、账户间转账（不计入收支） |
| 预算管理 | `/budgets` | 总预算与分类预算、使用进度、超支提醒、复制上月、月度历史 |
| 财务统计 | `/reports` | 月度 / 年度 / 自定义区间统计、分类与账户维度、趋势与排行 |
| 定期账单 | `/recurring` | 每天 / 每周 / 每月 / 每年规则、暂停恢复、立即生成、历史记录 |
| 数据管理 | `/data` | CSV 导出（全部 / 按月）、CSV 导入、JSON 完整备份与恢复、后端备份记录 |
| 系统设置 | `/settings` | 个人资料、修改密码、默认货币 / 账户 / 分类 / 日期格式、深浅色主题、系统信息 |

另外提供：登录页、路由守卫、深色模式、移动端自适应、快捷记账悬浮入口。

---

## 快速开始

```bash
# 1. 安装依赖（Node.js >= 22.18）
npm install

# 2. 启动开发服务器（默认 http://localhost:9083）
npm run dev

# 3. 类型检查 + 生产构建
npm run build

# 4. 本地预览构建产物（http://localhost:9082）
npm run preview
```

### 演示账号（Mock 模式）

开发环境默认开启前端 Mock，无需后端即可体验全部页面：

| 账号 | 密码 |
| --- | --- |
| `admin` | `admin123` |

Mock 数据保存在浏览器 `localStorage` 的 `myfinance_mock_db_v1` 键中，删除该键并刷新即可重置演示数据。
数据包含近 8 个月的账单、5 个账户、收入 / 支出分类（含二级分类）、近两月预算与 4 条定期规则。

---

## 端口与环境变量

| 环境 | 前端监听 | 后端监听 | 说明 |
| --- | --- | --- | --- |
| 开发 | `9083` | `9081` | 前端 Vite 代理 `/api` → `http://127.0.0.1:9081`，避免占用后端端口 |
| 正式 | `9082` | `9082` | `dist` 由后端或 Nginx 在 9082 统一托管，`/api` 同源 |

> 同一端口无法同时被 Vite 开发服务器和 Spring Boot 占用，所以开发环境前端使用 9083。
> 如确实希望前端开发服务器也用 9081，请修改 `.env.development` 的 `VITE_DEV_PORT`，并把后端开发端口改为其他值。
> （`9080` 在部分品牌机上会被 Nahimic 音频服务占用并劫持 `127.0.0.1`，因此未采用。）

`.env.development`

```ini
VITE_DEV_PORT=9083
VITE_PREVIEW_PORT=9082
VITE_API_BASE_URL=/api
VITE_PROXY_TARGET=http://127.0.0.1:9081
VITE_USE_MOCK=true       # 接后端时改为 false
```

`.env.production`

```ini
VITE_PREVIEW_PORT=9082
VITE_API_BASE_URL=/api
VITE_USE_MOCK=false
```

---

## 目录结构

```
myfinance-web/
├── docs/API.md              # 后端接口契约
├── public/
├── src/
│   ├── api/                 # 接口封装（request.ts 统一拦截器 + 各业务模块）
│   ├── components/          # 公共组件（图表、统计卡、账单表单、分类图标…）
│   ├── layouts/MainLayout.vue
│   ├── mock/                # 前端 Mock（未接后端时使用）
│   ├── router/
│   ├── stores/              # Pinia：user / app / dict
│   ├── styles/              # 全局样式与 Element Plus 覆写
│   ├── types/               # 与数据库表一一对应的 TS 类型
│   ├── utils/               # 日期金额格式化、字典、CSV、图表工具
│   ├── views/               # 9 个业务页面 + 登录页
│   ├── App.vue
│   └── main.ts
├── .env.development
├── .env.production
├── index.html
├── package.json
└── vite.config.ts
```

---

## 数据设计

- 数据库字段 ↔ 后端实体字段 ↔ 前端 TypeScript 接口，三者同名（camelCase）。
- 普通 CRUD 不额外创建 DTO / VO，请求与响应复用同一实体结构。
- 仅统计、预算使用情况等聚合场景使用独立结构（`src/types/stat.ts`）。
- 金额统一为两位小数的 `number`；日期为 `yyyy-MM-dd` 字符串；时间为 `yyyy-MM-dd HH:mm:ss`。

核心类型：`src/types/entity.ts`（User / Account / Category / Budget / Bill / RecurringBill / Transfer / SystemConfig）。

---

## 与后端联调

1. 后端按 [docs/API.md](docs/API.md) 实现接口，开发环境端口 `9081`。
2. 将 `.env.development` 中 `VITE_USE_MOCK` 改为 `false`，重启 `npm run dev`。
3. 登录接口返回 `{ token, user }`，前端会把 token 存入 `localStorage` 并在后续请求头携带 `Authorization: Bearer <token>`。
4. 响应结构为 `{ code, message, data }`，`code = 200` 视为成功；401 会自动跳转登录页。

---

## 设计说明

- **视觉**：浅色 / 深色双主题，卡片化布局，主色 `#3b82f6`，收入 `#10b981`、支出 `#ef4444`。
- **图表**：ECharts 按需注册（Line / Bar / Pie），统一主题、金额提示框与自适应缩放。
- **状态**：Pinia 管理用户、全局偏好与账户 / 分类字典；记账成功后通过 `billVersion` 自动刷新相关页面。
- **请求**：Axios 实例统一处理 Token、错误提示、401 跳转与响应解包。
- **Mock**：Axios 自定义 adapter 实现完整业务逻辑（含统计、预算、定期生成、CSV 导入导出），便于后端完成前先行验收交互。

---

## 常见问题

**Q：启动后提示“网络异常，请检查后端服务是否启动”？**
A：确认 `.env.development` 中 `VITE_USE_MOCK=true`，或后端已在 9081 启动。

**Q：正式环境部署？**
A：`npm run build` 生成 `dist/`，交由后端静态资源目录或 Nginx 在 9082 托管，并将 `/api` 反向代理到后端。

**Q：如何重置演示数据？**
A：浏览器控制台执行 `localStorage.removeItem('myfinance_mock_db_v1')` 后刷新。
