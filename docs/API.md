# MyFinance 后端接口契约（前端已实现，后端按此实现即可联调）

> 版本：v1.0 ｜ 对应前端：`myfinance-web` ｜ 数据库：`my_finance`（PostgreSQL 16+）

## 1. 约定

| 项目 | 约定 |
| --- | --- |
| 开发环境地址 | `http://127.0.0.1:9081` |
| 正式环境地址 | `http://127.0.0.1:9082` |
| 接口前缀 | `/api` |
| 认证方式 | 请求头 `Authorization: Bearer <token>` |
| 请求/响应格式 | `application/json; charset=utf-8` |
| 日期 | `yyyy-MM-dd`（字符串） |
| 时间 | `yyyy-MM-dd HH:mm:ss`（字符串） |
| 金额 | `number`，两位小数（数据库 `NUMERIC(12,2)`） |
| 分页参数 | `page`（从 1 开始）、`size` |
| 字段命名 | 与数据库列名一一对应的 camelCase，如 `bill_date` → `billDate` |

### 1.1 统一响应结构

```json
{
  "code": 200,
  "message": "ok",
  "data": {}
}
```

- `code = 200` 表示成功（前端同时兼容 `0`）。
- 业务失败返回 HTTP 200 + `code != 200`，前端自动弹出 `message`。
- 未登录 / Token 失效返回 HTTP **401**，前端清空 Token 并跳转登录页。
- 分页数据放在 `data` 中：

```json
{ "records": [], "total": 0, "page": 1, "size": 20 }
```

### 1.2 枚举

| 枚举 | 取值 |
| --- | --- |
| `BillType` 账单类型 | `1` 收入，`2` 支出 |
| `CategoryType` 分类类型 | `1` 收入，`2` 支出 |
| `AccountType` 账户类型 | `1` 现金，`2` 银行卡，`3` 第三方支付，`4` 其他 |
| `CycleType` 定期周期 | `1` 每天，`2` 每周，`3` 每月，`4` 每年 |

> 分类 / 账单 / 定期规则的 `type` 必须一致；`category.parent_id = 0` 表示一级分类；`budget.category_id = 0` 表示总预算。

---

## 2. 实体（与 `my_finance` 表一一对应）

前端 TypeScript 定义见 `src/types/entity.ts`。

### 2.1 `User`（sys_user，不返回 password_hash）

```ts
{
  id: number
  username: string
  nickname: string | null
  avatar: string | null
  status: boolean
  createTime: string
  updateTime: string
}
```

### 2.2 `Account`（account）

```ts
{
  id: number
  userId: number
  name: string
  type: 1 | 2 | 3 | 4
  initialBalance: number
  currentBalance: number   // 由业务逻辑维护：初始余额 + 收入 - 支出 + 转入 - 转出
  currency: string          // 默认 CNY
  icon: string | null
  color: string | null
  remark: string | null
  status: boolean
  createTime: string
  updateTime: string
}
```

### 2.3 `Category`（category）

```ts
{
  id: number
  userId: number
  name: string
  type: 1 | 2
  parentId: number          // 0 表示一级分类
  icon: string | null       // Element Plus 图标组件名，如 Dish、Van
  color: string | null      // #RRGGBB
  sort: number
  status: boolean
  createTime: string
  updateTime: string
}
```

### 2.4 `Budget`（budget）

```ts
{ id, userId, categoryId, year, month, amount, createTime, updateTime }
```

### 2.5 `Bill`（bill）

```ts
{
  id: number
  userId: number
  type: 1 | 2
  amount: number
  categoryId: number
  accountId: number
  billDate: string
  remark: string | null
  recurringBillId: number | null
  recurringDate: string | null
  createTime: string
  updateTime: string

  // 建议列表接口联表返回，方便前端直接展示（可选，前端有兜底）
  categoryName?: string | null
  categoryIcon?: string | null
  categoryColor?: string | null
  accountName?: string | null
}
```

### 2.6 `RecurringBill`（recurring_bill）

```ts
{
  id, userId, name, type, amount, categoryId, accountId,
  cycleType: 1 | 2 | 3 | 4,
  startDate: string, endDate: string | null, nextDate: string | null,
  status: boolean, remark: string | null, createTime, updateTime,
  categoryName?: string | null, accountName?: string | null
}
```

### 2.7 `Transfer`（transfer）

```ts
{
  id, userId, fromAccountId, toAccountId, amount,
  transferDate: string, remark: string | null, createTime, updateTime,
  fromAccountName?: string | null, toAccountName?: string | null
}
```

### 2.8 `SystemConfig`（system_config）

```ts
{ id, userId, configKey, configValue: string | null, createTime, updateTime }
```

---

## 3. 接口清单

### 3.1 认证 `/auth`

| 方法 | 路径 | 说明 | 请求 | 响应 |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/login` | 登录 | `{ username, password }` | `{ token, user: User }` |
| POST | `/api/auth/register` | 注册 | `{ username, password, nickname? }` | `{ token, user }` |
| POST | `/api/auth/logout` | 退出 | - | `null` |
| GET | `/api/auth/profile` | 当前用户 | - | `User` |
| PUT | `/api/auth/profile` | 修改资料 | `{ nickname, avatar }` | `User` |
| PUT | `/api/auth/password` | 修改密码 | `{ oldPassword, newPassword }` | `null` |

### 3.2 账户 `/accounts`、`/transfers`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/accounts?status=true&type=2` | 账户列表（含实时 `currentBalance`） |
| GET | `/api/accounts/{id}` | 账户详情 |
| POST | `/api/accounts` | 新增账户（`AccountForm`） |
| PUT | `/api/accounts/{id}` | 编辑账户 |
| DELETE | `/api/accounts/{id}` | 删除账户（存在账单/转账时应拒绝，提示改为停用） |
| GET | `/api/accounts/distribution` | 账户资金分布 → `AccountStatItem[]`（`amount` = 当前余额） |
| GET | `/api/accounts/{id}/summary?startDate&endDate` | 账户收支明细 → `{ account, income, expense, billCount, bills }` |
| GET | `/api/transfers?page&size&accountId` | 转账分页 |
| POST | `/api/transfers` | 新增转账（转出、转入账户不能相同；余额不足应拒绝） |
| DELETE | `/api/transfers/{id}` | 删除转账 |

`AccountForm`：

```ts
{
  name: string
  type: 1 | 2 | 3 | 4
  initialBalance: number
  currency: string
  icon: string | null
  color: string | null
  remark: string | null
  status: boolean
}
```

### 3.3 分类 `/categories`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/categories?type=2&status=true` | 分类列表（**平铺**，前端自行组树） |
| POST | `/api/categories` | 新增 |
| PUT | `/api/categories/{id}` | 编辑 |
| DELETE | `/api/categories/{id}` | 删除（存在子分类 / 被账单、预算、定期规则引用时拒绝） |
| PUT | `/api/categories/sort` | 批量排序，请求体 `[{ id, sort }]` |

`CategoryForm`：`{ name, type, parentId, icon, color, sort, status }`

### 3.4 账单 `/bills`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/bills` | 分页查询，参数见下 |
| GET | `/api/bills/summary` | 当前筛选条件合计 → `{ income, expense, balance, count }` |
| GET | `/api/bills/{id}` | 详情 |
| POST | `/api/bills` | 新增 |
| PUT | `/api/bills/{id}` | 编辑 |
| DELETE | `/api/bills/{id}` | 删除 |
| POST | `/api/bills/batch-delete` | 批量删除，`{ ids: number[] }` |
| POST | `/api/bills/import` | 批量导入，`{ records: BillForm[] }` → `{ success, failed }` |

查询参数：

```ts
{
  page?: number
  size?: number
  startDate?: string
  endDate?: string
  type?: 1 | 2
  categoryId?: number      // 传一级分类时应包含其子分类
  accountId?: number
  minAmount?: number
  maxAmount?: number
  keyword?: string         // 匹配备注 / 分类名 / 账户名 / 金额
  sortBy?: 'billDate' | 'amount' | 'createTime'
  sortOrder?: 'asc' | 'desc'
}
```

`BillForm`：`{ type, amount, categoryId, accountId, billDate, remark, recurringBillId, recurringDate }`

> 校验：金额 > 0；分类与账户必须存在；`category.type` 必须等于 `bill.type`。

### 3.5 预算 `/budgets`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/budgets?year=2026&month=11` | 预算及使用情况 → `BudgetUsageItem[]` |
| POST | `/api/budgets` | 新增预算（`year + month + categoryId` 唯一） |
| PUT | `/api/budgets/{id}` | 修改金额 |
| DELETE | `/api/budgets/{id}` | 删除 |
| POST | `/api/budgets/copy` | 复制上月预算，`{ year, month }` → `{ success }` |
| GET | `/api/budgets/history?year&month` | 近 12 个月 → `BudgetHistoryItem[]` |

`BudgetUsageItem`：

```ts
{
  id: number | null
  categoryId: number        // 0 = 总预算
  categoryName: string
  icon: string | null
  color: string | null
  year: number
  month: number
  amount: number
  used: number
  remaining: number
  percent: number           // 0 ~ 1，可大于 1
  over: boolean
}
```

`BudgetHistoryItem`：`{ year, month, amount, used, percent }`

### 3.6 定期账单 `/recurring-bills`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/recurring-bills?status=&keyword=` | 规则列表 |
| POST | `/api/recurring-bills` | 新增规则（`nextDate = startDate`） |
| PUT | `/api/recurring-bills/{id}` | 编辑 |
| DELETE | `/api/recurring-bills/{id}` | 删除 |
| PUT | `/api/recurring-bills/{id}/status` | 暂停/恢复，`{ status }` |
| GET | `/api/recurring-bills/{id}/records?page&size` | 已生成的账单分页 |
| POST | `/api/recurring-bills/{id}/run` | 手动生成一次 |

`RecurringBillForm`：

```ts
{
  name, type, amount, categoryId, accountId, cycleType,
  startDate, endDate, status, remark
}
```

> 定时任务（建议每小时或每日执行）：`next_date <= 当前日期` 且 `status = true` 且未超过 `end_date` 时生成 bill，
> `bill.recurringBillId = 规则 id`、`bill.recurringDate = 本次生成日期`（与规则 id 联合唯一，保证幂等），
> 然后按 `cycle_type` 推进 `next_date`。

### 3.7 统计 `/statistics`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/statistics/dashboard?year&month` | 首页聚合 → `DashboardData` |
| GET | `/api/statistics/month?year&month` | 月度报表 → `MonthReport` |
| GET | `/api/statistics/year?year` | 年度报表 → `YearReport` |
| GET | `/api/statistics/custom?startDate&endDate` | 自定义区间 → `CustomReport` |

结构详见 `src/types/stat.ts`，核心字段：

```ts
// DashboardData
{
  overview: {
    year, month, income, expense, balance,
    savingRate,            // 0 ~ 1
    todayIncome, todayExpense,
    lastMonthIncome, lastMonthExpense, lastMonthBalance,
    incomeChange, expenseChange,   // 环比百分比，12.5 表示 +12.5%
    billCount
  },
  dailyTrend: [{ date, label, income, expense }],
  monthlyTrend: [{ month, label, income, expense, balance }],
  expenseCategories: CategoryStatItem[],
  incomeCategories: CategoryStatItem[],
  recentBills: Bill[],
  expenseRanking: CategoryStatItem[],
  budgetUsage: BudgetUsageItem[]
}

// CategoryStatItem
{ categoryId, categoryName, icon, color, amount, count, percent }

// MonthReport = 月度 overview 字段 + dailyTrend + expenseCategories + incomeCategories
//               + weekdayExpense: [{ label: '周一', amount }]
// YearReport = { year, income, expense, balance, savingRate, billCount,
//                months: MonthlyTrendItem[], expenseCategories, incomeCategories,
//                expenseRanking }
// CustomReport = { startDate, endDate, income, expense, balance, billCount,
//                  byCategory: CategoryStatItem[], byAccount: AccountStatItem[],
//                  dailyTrend }
// AccountStatItem = { accountId, accountName, color, income, expense, amount, count, percent }
```

> 统计口径：收入 / 支出按 `bill.type` 区分；**转账不计入收支**；分类统计按一级分类归并；
> 预算 `used` = 该分类（含子分类）当月支出合计，总预算 = 当月全部支出。

### 3.8 数据管理 `/data`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/data/overview` | `{ counts, lastBackupTime, backups, dbSize? }` |
| POST | `/api/data/backup` | 创建备份 `{ remark? }` → `BackupRecord` |
| DELETE | `/api/data/backup/{id}` | 删除备份 |
| POST | `/api/data/restore/{id}` | 从备份恢复 |
| GET | `/api/data/snapshot` | 全量 JSON 快照（账户/分类/账单/预算/定期/转账/配置） |
| POST | `/api/data/snapshot` | 用快照覆盖当前数据（高风险，需二次确认） |

`DataCounts`：`{ bills, categories, accounts, budgets, recurringBills, transfers }`

`BackupRecord`：`{ id, fileName, size, createTime, remark? }`

### 3.9 设置 `/settings`、`/system`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/settings` | 当前用户配置 → `SystemConfig[]` |
| PUT | `/api/settings` | 批量保存，请求体 `[{ configKey, configValue }]` |
| GET | `/api/system/info` | 系统信息 `{ appName, version, backend, database, javaVersion, serverPort, time }` |

前端使用的配置键：

| configKey | 含义 | 默认值 |
| --- | --- | --- |
| `theme` | 主题 | `light` |
| `currency` | 默认货币 | `CNY` |
| `dateFormat` | 日期格式 | `YYYY-MM-DD` |
| `defaultAccountId` | 默认记账账户 | 第一个启用账户 |
| `defaultCategoryId` | 默认账单分类 | 第一个支出分类 |
| `budgetAlert` | 预算超支提醒 | `true` |

---

## 4. 联调说明

1. 前端开发环境默认启用 Mock（`.env.development` 中 `VITE_USE_MOCK=true`）。
2. 后端接口完成后，把 `VITE_USE_MOCK` 改为 `false`，Vite 会把 `/api` 代理到 `VITE_PROXY_TARGET`（默认 `http://127.0.0.1:9081`）。
3. CORS：开发环境通过 Vite 代理，无需跨域；若前端直接跨域访问，请在后端放行 `http://localhost:9083`。
4. 正式环境：`npm run build` 后由后端（9082）或 Nginx（9082）托管 `dist`，并把 `/api` 反向代理到后端。
5. Mock 数据保存在浏览器 `localStorage`（键名 `myfinance_mock_db_v1`），清除该键即可重置演示数据。

---

## 5. 建议的建表映射与索引

建表 SQL 见 `初始化sql.sql`，前端字段与表列对应关系：

| 表 | 前端类型 | 备注 |
| --- | --- | --- |
| `sys_user` | `User` | 不返回 `password_hash` |
| `account` | `Account` | `current_balance` 由账单/转账聚合维护 |
| `category` | `Category` | `parent_id = 0` 为一级分类 |
| `budget` | `Budget` / `BudgetUsageItem` | `category_id = 0` 为总预算 |
| `recurring_bill` | `RecurringBill` | `next_date` 由定时任务推进 |
| `bill` | `Bill` | `recurring_bill_id + recurring_date` 唯一，保证幂等 |
| `transfer` | `Transfer` | 不计入收支统计 |
| `system_config` | `SystemConfig` | `user_id + config_key` 唯一 |
