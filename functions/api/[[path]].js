'use strict';
/**
 * 校园跑腿 — Cloudflare Worker 后端
 * 与 api/router.js 的 API 契约完全一致，但数据存 D1、密码用 Web Crypto 哈希、session 持久化到 D1。
 * 环境变量（在 wrangler.toml 绑定）：env.campus_errand_db
 */

const CAMPUSES = [
  { id: 'east', name: '东校区' },
  { id: 'west', name: '西校区' },
];
const TYPES = [
  { id: 'express', name: '取快递' },
  { id: 'food', name: '带外卖/代买' },
  { id: 'print', name: '打印资料' },
  { id: 'other', name: '其他' },
];
const STATUS = { pending: '待接单', accepted: '进行中', completed: '已完成', cancelled: '已取消' };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}
const ok = (data, message) => json({ code: 0, data: data ?? null, message: message || 'ok' });
const fail = (status, message) => json({ code: 1, data: null, message }, status);

function newId(prefix) {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

async function sha256(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function pubUser(u) {
  if (!u) return null;
  const { password, ...rest } = u;
  return rest;
}

// 数据库行 -> API 对象（snake_case -> camelCase）
function orderFromRow(r) {
  if (!r) return null;
  return {
    id: r.id, title: r.title, description: r.description, type: r.type,
    fromCampus: r.from_campus, fromLocation: r.from_location,
    toCampus: r.to_campus, toLocation: r.to_location,
    reward: r.reward, status: r.status,
    creatorId: r.creator_id, creatorName: r.creator_name,
    runnerId: r.runner_id, runnerName: r.runner_name,
    createdAt: r.created_at, acceptedAt: r.accepted_at, completedAt: r.completed_at,
  };
}
function userFromRow(r) {
  if (!r) return null;
  return {
    id: r.id, username: r.username, password: r.password, role: r.role,
    campus: r.campus, phone: r.phone, nickname: r.nickname, createdAt: r.created_at,
  };
}

async function authUser(req, db) {
  const header = req.headers.get('Authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const { results } = await db.prepare('SELECT user_id FROM sessions WHERE token = ?').bind(token).all();
  if (!results.length) return null;
  const { results: users } = await db.prepare('SELECT * FROM users WHERE id = ?').bind(results[0].user_id).all();
  return users.length ? userFromRow(users[0]) : null;
}

async function handleRequest(request, env) {
    const db = env.campus_errand_db;
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();
    // 支持 /api/xxx 与 /xxx 两种前缀
    const path = pathname.startsWith('/api') ? pathname.slice(4) || '/' : pathname;
    const q = url.searchParams;
    let body = {};
    if (method === 'POST' || method === 'PUT') {
      try { body = await request.json(); } catch (_) { body = {}; }
    }

    try {
      // 元数据
      if (method === 'GET' && path === '/meta') {
        return ok({ campuses: CAMPUSES, types: TYPES, statuses: STATUS });
      }

      // 注册
      if (method === 'POST' && path === '/users/register') {
        if (!body.username || !body.password) return fail(400, '用户名和密码不能为空');
        const { results: exist } = await db.prepare('SELECT id FROM users WHERE username = ?').bind(body.username).all();
        if (exist.length) return fail(409, '用户名已存在');
        const user = {
          id: newId('u'), username: body.username, password: await sha256(body.password),
          role: body.role === 'runner' ? 'runner' : body.role === 'customer' ? 'customer' : 'both',
          campus: CAMPUSES.some(c => c.id === body.campus) ? body.campus : 'east',
          phone: body.phone || '', nickname: body.nickname || body.nick || body.username,
          createdAt: new Date().toISOString(),
        };
        await db.prepare(`INSERT INTO users (id,username,password,role,campus,phone,nickname,created_at)
          VALUES (?,?,?,?,?,?,?,?)`).bind(user.id, user.username, user.password, user.role, user.campus, user.phone, user.nickname, user.createdAt).run();
        const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
        await db.prepare('INSERT INTO sessions (token,user_id,created_at) VALUES (?,?,?)').bind(token, user.id, user.createdAt).run();
        return ok({ user: pubUser(user), token }, '注册成功');
      }

      // 登录
      if (method === 'POST' && path === '/users/login') {
        const { results } = await db.prepare('SELECT * FROM users WHERE username = ?').bind(body.username || '').all();
        const row = results[0];
        if (!row || row.password !== await sha256(body.password || '')) return fail(401, '用户名或密码错误');
        const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
        await db.prepare('INSERT INTO sessions (token,user_id,created_at) VALUES (?,?,?)').bind(token, row.id, new Date().toISOString()).run();
        return ok({ user: pubUser(userFromRow(row)), token }, '登录成功');
      }

      // 当前用户
      if (method === 'GET' && path === '/users/me') {
        const user = await authUser(request, db);
        if (!user) return fail(401, '未登录或登录已过期');
        return ok(pubUser(user));
      }

      // 订单列表
      if (method === 'GET' && path === '/orders') {
        let sql = 'SELECT * FROM orders WHERE 1=1';
        const binds = [];
        if (q.get('status')) { sql += ' AND status = ?'; binds.push(q.get('status')); }
        if (q.get('type')) { sql += ' AND type = ?'; binds.push(q.get('type')); }
        if (q.get('campus')) { sql += ' AND (from_campus = ? OR to_campus = ?)'; binds.push(q.get('campus'), q.get('campus')); }
        const mine = q.get('mine');
        if ((mine === 'created' || mine === 'accepted')) {
          const user = await authUser(request, db);
          if (!user) return fail(401, '请先登录');
          sql += mine === 'created' ? ' AND creator_id = ?' : ' AND runner_id = ?';
          binds.push(user.id);
        }
        sql += ' ORDER BY created_at DESC';
        const { results } = await db.prepare(sql).bind(...binds).all();
        return ok(results.map(orderFromRow));
      }

      // 订单详情
      let m = path.match(/^\/orders\/([^/]+)$/);
      if (method === 'GET' && m) {
        const { results } = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(m[1]).all();
        if (!results.length) return fail(404, '订单不存在');
        return ok(orderFromRow(results[0]));
      }

      // 发布
      if (method === 'POST' && path === '/orders') {
        const user = await authUser(request, db);
        if (!user) return fail(401, '请先登录');
        if (!body.title || !body.fromLocation || !body.toLocation) return fail(400, '请填写标题与取送地点');
        const o = {
          id: newId('o'), title: body.title, description: body.description || '',
          type: TYPES.some(t => t.id === body.type) ? body.type : 'other',
          fromCampus: body.fromCampus === 'west' ? 'west' : 'east', fromLocation: body.fromLocation,
          toCampus: body.toCampus === 'west' ? 'west' : 'east', toLocation: body.toLocation,
          reward: Number(body.reward) || 0, status: 'pending',
          creatorId: user.id, creatorName: user.nickname || user.username,
          createdAt: new Date().toISOString(),
        };
        await db.prepare(`INSERT INTO orders (id,title,description,type,from_campus,from_location,to_campus,to_location,reward,status,creator_id,creator_name,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(o.id, o.title, o.description, o.type, o.fromCampus, o.fromLocation, o.toCampus, o.toLocation, o.reward, o.status, o.creatorId, o.creatorName, o.createdAt).run();
        return ok(o, '发布成功');
      }

      // 接单
      m = path.match(/^\/orders\/([^/]+)\/accept$/);
      if (method === 'POST' && m) {
        const user = await authUser(request, db);
        if (!user) return fail(401, '请先登录');
        const { results } = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(m[1]).all();
        const o = results[0];
        if (!o) return fail(404, '订单不存在');
        if (o.status !== 'pending') return fail(409, '该订单已被接单或不可接');
        if (o.creator_id === user.id) return fail(409, '不能接自己发布的订单');
        const now = new Date().toISOString();
        await db.prepare('UPDATE orders SET status=?, runner_id=?, runner_name=?, accepted_at=? WHERE id=?')
          .bind('accepted', user.id, user.nickname || user.username, now, m[1]).run();
        const { results: after } = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(m[1]).all();
        return ok(orderFromRow(after[0]), '接单成功');
      }

      // 完成
      m = path.match(/^\/orders\/([^/]+)\/complete$/);
      if (method === 'POST' && m) {
        const user = await authUser(request, db);
        if (!user) return fail(401, '请先登录');
        const { results } = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(m[1]).all();
        const o = results[0];
        if (!o || o.status !== 'accepted') return fail(409, '只有进行中的订单可以完成');
        await db.prepare('UPDATE orders SET status=?, completed_at=? WHERE id=?').bind('completed', new Date().toISOString(), m[1]).run();
        const { results: after } = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(m[1]).all();
        return ok(orderFromRow(after[0]), '订单已完成');
      }

      // 取消
      m = path.match(/^\/orders\/([^/]+)\/cancel$/);
      if (method === 'POST' && m) {
        const user = await authUser(request, db);
        if (!user) return fail(401, '请先登录');
        const { results } = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(m[1]).all();
        const o = results[0];
        if (!o || o.creator_id !== user.id) return fail(403, '只有发布者可取消');
        if (o.status !== 'pending') return fail(409, '进行中的订单不可取消');
        await db.prepare('UPDATE orders SET status=? WHERE id=?').bind('cancelled', m[1]).run();
        const { results: after } = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(m[1]).all();
        return ok(orderFromRow(after[0]), '订单已取消');
      }

      // 删除
      m = path.match(/^\/orders\/([^/]+)$/);
      if (method === 'DELETE' && m) {
        const user = await authUser(request, db);
        if (!user) return fail(401, '请先登录');
        const { results } = await db.prepare('SELECT creator_id FROM orders WHERE id = ?').bind(m[1]).all();
        if (!results.length) return fail(404, '订单不存在');
        if (results[0].creator_id !== user.id) return fail(403, '只有发布者可删除');
        await db.prepare('DELETE FROM orders WHERE id = ?').bind(m[1]).run();
        return ok(null, '订单已删除');
      }

      // 统计
      if (method === 'GET' && path === '/stats') {
        const user = await authUser(request, db);
        const { results } = await db.prepare(`SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN status='accepted' THEN 1 ELSE 0 END) AS accepted,
          SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed
          FROM orders`).all();
        const s = results[0];
        let myPublished = 0, myAccepted = 0;
        if (user) {
          const a = await db.prepare('SELECT COUNT(*) AS c FROM orders WHERE creator_id=?').bind(user.id).all();
          const b = await db.prepare('SELECT COUNT(*) AS c FROM orders WHERE runner_id=?').bind(user.id).all();
          myPublished = a.results[0].c; myAccepted = b.results[0].c;
        }
        return ok({ total: s.total, pending: s.pending || 0, accepted: s.accepted || 0, completed: s.completed || 0, myPublished, myAccepted });
      }

      return fail(404, '接口不存在');
    } catch (err) {
      return fail(500, '服务器内部错误: ' + (err.message || err));
    }
}

export async function onRequest(context) {
  return handleRequest(context.request, context.env);
}
