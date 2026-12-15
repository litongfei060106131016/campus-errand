'use strict';
/**
 * API 路由层
 * 所有 /api/* 请求在此分发处理。
 * 返回统一结构：{ code: 0, data, message }，code=0 表示成功。
 */
const crypto = require('crypto');
const { readDB, writeDB } = require('../backend/store');

// 两个校区（如需改名，只改这里即可，前端会自动同步）
const CAMPUSES = [
  { id: 'east', name: '东校区' },
  { id: 'west', name: '西校区' },
];

// 订单类型
const ORDER_TYPES = [
  { id: 'express', name: '取快递' },
  { id: 'food', name: '带外卖/代买' },
  { id: 'print', name: '打印资料' },
  { id: 'other', name: '其他' },
];

// 订单状态
const ORDER_STATUS = {
  pending: '待接单',
  accepted: '进行中',
  completed: '已完成',
  cancelled: '已取消',
};

// 内存中的登录令牌（服务重启后失效，演示用途）
const tokens = new Map();

function newId(prefix) {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function hashPwd(pwd) {
  return crypto.createHash('sha256').update(String(pwd)).digest('hex');
}

function publicUser(user) {
  if (!user) return null;
  const { password, ...rest } = user;
  return rest;
}

function sendJSON(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function ok(res, data, message) {
  sendJSON(res, 200, { code: 0, data: data ?? null, message: message || 'ok' });
}

function fail(res, status, message) {
  sendJSON(res, status, { code: 1, data: null, message });
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (_) { resolve({}); }
    });
  });
}

function getAuthUser(req, db) {
  const header = req.headers['authorization'] || '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  const userId = tokens.get(token);
  return userId ? db.users.find((u) => u.id === userId) : null;
}

/**
 * 处理所有 API 请求
 * @returns {Promise<boolean>} 是否已处理
 */
async function handleApiRequest(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method.toUpperCase();
  const db = readDB();

  // ---------- 公共元数据 ----------
  if (method === 'GET' && pathname === '/api/meta') {
    return ok(res, { campuses: CAMPUSES, types: ORDER_TYPES, statuses: ORDER_STATUS });
  }

  // ---------- 用户：注册 ----------
  if (method === 'POST' && pathname === '/api/users/register') {
    const body = await readBody(req);
    if (!body.username || !body.password) return fail(res, 400, '用户名和密码不能为空');
    if (db.users.find((u) => u.username === body.username)) return fail(res, 409, '用户名已存在');
    const user = {
      id: newId('u'),
      username: body.username,
      password: hashPwd(body.password),
      role: body.role === 'runner' ? 'runner' : body.role === 'customer' ? 'customer' : 'both',
      campus: CAMPUSES.some((c) => c.id === body.campus) ? body.campus : 'east',
      phone: body.phone || '',
      nickname: body.nickname || body.username,
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    writeDB(db);
    const token = crypto.randomBytes(16).toString('hex');
    tokens.set(token, user.id);
    return ok(res, { user: publicUser(user), token }, '注册成功');
  }

  // ---------- 用户：登录 ----------
  if (method === 'POST' && pathname === '/api/users/login') {
    const body = await readBody(req);
    const user = db.users.find((u) => u.username === body.username);
    if (!user || user.password !== hashPwd(body.password || '')) return fail(res, 401, '用户名或密码错误');
    const token = crypto.randomBytes(16).toString('hex');
    tokens.set(token, user.id);
    return ok(res, { user: publicUser(user), token }, '登录成功');
  }

  // ---------- 用户：当前登录信息 ----------
  if (method === 'GET' && pathname === '/api/users/me') {
    const user = getAuthUser(req, db);
    if (!user) return fail(res, 401, '未登录或登录已过期');
    return ok(res, publicUser(user));
  }

  // ---------- 订单：列表（支持筛选）----------
  if (method === 'GET' && pathname === '/api/orders') {
    let list = [...db.orders];
    const status = searchParams.get('status');
    const type = searchParams.get('type');
    const campus = searchParams.get('campus');
    const mine = searchParams.get('mine'); // 'created' | 'accepted'
    const user = getAuthUser(req, db);

    if (status) list = list.filter((o) => o.status === status);
    if (type) list = list.filter((o) => o.type === type);
    if (campus) list = list.filter((o) => o.fromCampus === campus || o.toCampus === campus);
    if (mine === 'created' && user) list = list.filter((o) => o.creatorId === user.id);
    if (mine === 'accepted' && user) list = list.filter((o) => o.runnerId === user.id);
    list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return ok(res, list);
  }

  // ---------- 订单：详情 ----------
  const orderMatch = pathname.match(/^\/api\/orders\/([^/]+)$/);
  if (method === 'GET' && orderMatch) {
    const order = db.orders.find((o) => o.id === orderMatch[1]);
    if (!order) return fail(res, 404, '订单不存在');
    return ok(res, order);
  }

  // ---------- 订单：发布 ----------
  if (method === 'POST' && pathname === '/api/orders') {
    const user = getAuthUser(req, db);
    if (!user) return fail(res, 401, '请先登录');
    const body = await readBody(req);
    if (!body.title || !body.fromLocation || !body.toLocation) return fail(res, 400, '请填写标题与取送地点');
    const order = {
      id: newId('o'),
      title: body.title,
      description: body.description || '',
      type: ORDER_TYPES.some((t) => t.id === body.type) ? body.type : 'other',
      fromCampus: body.fromCampus === 'west' ? 'west' : 'east',
      fromLocation: body.fromLocation,
      toCampus: body.toCampus === 'west' ? 'west' : 'east',
      toLocation: body.toLocation,
      reward: Number(body.reward) || 0,
      status: 'pending',
      creatorId: user.id,
      creatorName: user.nickname || user.username,
      runnerId: null,
      runnerName: null,
      createdAt: new Date().toISOString(),
      acceptedAt: null,
      completedAt: null,
    };
    db.orders.push(order);
    writeDB(db);
    return ok(res, order, '发布成功');
  }

  // ---------- 订单：接单 ----------
  const acceptMatch = pathname.match(/^\/api\/orders\/([^/]+)\/accept$/);
  if (method === 'POST' && acceptMatch) {
    const user = getAuthUser(req, db);
    if (!user) return fail(res, 401, '请先登录');
    const order = db.orders.find((o) => o.id === acceptMatch[1]);
    if (!order) return fail(res, 404, '订单不存在');
    if (order.status !== 'pending') return fail(res, 409, '该订单已被接单或不可接');
    if (order.creatorId === user.id) return fail(res, 409, '不能接自己发布的订单');
    order.status = 'accepted';
    order.runnerId = user.id;
    order.runnerName = user.nickname || user.username;
    order.acceptedAt = new Date().toISOString();
    writeDB(db);
    return ok(res, order, '接单成功');
  }

  // ---------- 订单：完成 ----------
  const completeMatch = pathname.match(/^\/api\/orders\/([^/]+)\/complete$/);
  if (method === 'POST' && completeMatch) {
    const user = getAuthUser(req, db);
    if (!user) return fail(res, 401, '请先登录');
    const order = db.orders.find((o) => o.id === completeMatch[1]);
    if (!order) return fail(res, 404, '订单不存在');
    if (order.status !== 'accepted') return fail(res, 409, '只有进行中的订单可以完成');
    order.status = 'completed';
    order.completedAt = new Date().toISOString();
    writeDB(db);
    return ok(res, order, '订单已完成');
  }

  // ---------- 订单：取消 ----------
  const cancelMatch = pathname.match(/^\/api\/orders\/([^/]+)\/cancel$/);
  if (method === 'POST' && cancelMatch) {
    const user = getAuthUser(req, db);
    if (!user) return fail(res, 401, '请先登录');
    const order = db.orders.find((o) => o.id === cancelMatch[1]);
    if (!order) return fail(res, 404, '订单不存在');
    if (order.creatorId !== user.id) return fail(res, 403, '只有发布者可以取消订单');
    if (order.status !== 'pending') return fail(res, 409, '进行中的订单不可取消');
    order.status = 'cancelled';
    writeDB(db);
    return ok(res, order, '订单已取消');
  }

  // ---------- 订单：删除 ----------
  if (method === 'DELETE' && orderMatch) {
    const user = getAuthUser(req, db);
    if (!user) return fail(res, 401, '请先登录');
    const idx = db.orders.findIndex((o) => o.id === orderMatch[1]);
    if (idx === -1) return fail(res, 404, '订单不存在');
    if (db.orders[idx].creatorId !== user.id) return fail(res, 403, '只有发布者可以删除订单');
    db.orders.splice(idx, 1);
    writeDB(db);
    return ok(res, null, '订单已删除');
  }

  // ---------- 统计 ----------
  if (method === 'GET' && pathname === '/api/stats') {
    const user = getAuthUser(req, db);
    const stats = {
      total: db.orders.length,
      pending: db.orders.filter((o) => o.status === 'pending').length,
      accepted: db.orders.filter((o) => o.status === 'accepted').length,
      completed: db.orders.filter((o) => o.status === 'completed').length,
      myPublished: user ? db.orders.filter((o) => o.creatorId === user.id).length : 0,
      myAccepted: user ? db.orders.filter((o) => o.runnerId === user.id).length : 0,
    };
    return ok(res, stats);
  }

  return false; // 非 API 路由，交给上层处理
}

module.exports = { handleApiRequest, CAMPUSES, ORDER_TYPES, ORDER_STATUS };
