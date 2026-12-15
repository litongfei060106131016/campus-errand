# 校园跑腿网站 — API 接口文档

## 基础信息

| 项目 | 说明 |
| --- | --- |
| 服务地址 | `http://localhost:3000` |
| API 前缀 | `/api` |
| 数据格式 | 请求 / 响应均为 JSON（`Content-Type: application/json; charset=utf-8`） |
| 认证方式 | 登录后返回 `token`，后续请求在请求头携带 `Authorization: Bearer <token>` |

### 统一响应结构

```json
{ "code": 0, "data": {}, "message": "ok" }
```

- `code = 0` 表示成功，非 0 表示失败
- `message` 为提示文字
- `data` 为业务数据（失败时为 `null`）

### 枚举说明

**校区 campus**：`east`（东校区）、`west`（西校区）

**订单类型 type**：`express`（取快递）、`food`（带外卖/代买）、`print`（打印资料）、`other`（其他）

**订单状态 status**：`pending`（待接单）、`accepted`（进行中）、`completed`（已完成）、`cancelled`（已取消）

> 校区、类型、状态的定义集中在 `api/router.js` 顶部，如需改名改那里即可，前端会自动同步。

---

## 接口列表

### 1. 获取元数据

`GET /api/meta`

返回校区、订单类型、订单状态字典。无需登录。

**响应 data**
```json
{
  "campuses": [{ "id": "east", "name": "东校区" }, { "id": "west", "name": "西校区" }],
  "types": [{ "id": "express", "name": "取快递" }, "..."],
  "statuses": { "pending": "待接单", "accepted": "进行中", "completed": "已完成", "cancelled": "已取消" }
}
```

---

### 2. 用户注册

`POST /api/users/register`

**请求体**
```json
{
  "username": "zhangsan",
  "password": "123456",
  "nickname": "张三",
  "role": "both",
  "campus": "east",
  "phone": "13800000000"
}
```
- `role`：`customer`（只发布）、`runner`（只跑腿）、`both`（都可以）

**响应 data**：`{ "user": {...}, "token": "xxx" }`（user 中不含密码）

---

### 3. 用户登录

`POST /api/users/login`

**请求体**：`{ "username": "demo", "password": "123456" }`

**响应 data**：`{ "user": {...}, "token": "xxx" }`

> 演示账号：`demo` / `123456`

---

### 4. 获取当前用户

`GET /api/users/me` 🔒

**响应 data**：当前用户信息（不含密码）

---

### 5. 查询订单列表

`GET /api/orders`

支持查询参数（可组合）：

| 参数 | 说明 |
| --- | --- |
| `status` | 按状态筛选 |
| `type` | 按类型筛选 |
| `campus` | 按校区筛选（起点或终点匹配） |
| `mine` | `created`=我发布的，`accepted`=我接的（需登录） |

**响应 data**：订单数组（按发布时间倒序）

---

### 6. 查询订单详情

`GET /api/orders/:id`

**响应 data**：单个订单对象

---

### 7. 发布订单

`POST /api/orders` 🔒

**请求体**
```json
{
  "title": "帮忙取快递",
  "description": "菜鸟驿站，取后送宿舍楼下",
  "type": "express",
  "fromCampus": "east",
  "fromLocation": "东区菜鸟驿站",
  "toCampus": "east",
  "toLocation": "3 号楼下",
  "reward": 5
}
```

**响应 data**：新建订单对象（状态为 `pending`）

---

### 8. 接单

`POST /api/orders/:id/accept` 🔒

- 仅 `pending` 状态可接
- 不能接自己发布的订单

**响应 data**：更新后的订单（状态 `accepted`，记录接单人）

---

### 9. 完成订单

`POST /api/orders/:id/complete` 🔒

- 仅 `accepted` 状态可完成

**响应 data**：更新后的订单（状态 `completed`）

---

### 10. 取消订单

`POST /api/orders/:id/cancel` 🔒

- 仅发布者可取消，且只能取消 `pending` 订单

**响应 data**：更新后的订单（状态 `cancelled`）

---

### 11. 删除订单

`DELETE /api/orders/:id` 🔒

- 仅发布者可删除

---

### 12. 统计数据

`GET /api/stats`

**响应 data**
```json
{
  "total": 10, "pending": 4, "accepted": 2, "completed": 4,
  "myPublished": 3, "myAccepted": 1
}
```

---

## 错误码参考

| HTTP 状态码 | 说明 |
| --- | --- |
| 400 | 参数不完整或格式错误 |
| 401 | 未登录 / 登录过期 / 密码错误 |
| 403 | 无权限（如非发布者操作订单） |
| 404 | 资源不存在 |
| 409 | 状态冲突（如订单已被接单） |
| 500 | 服务器内部错误 |
