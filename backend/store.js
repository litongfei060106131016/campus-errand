'use strict';
/**
 * 数据存储层：
 * 使用本地 JSON 文件持久化数据，零第三方依赖。
 * 所有读写都通过本模块，方便日后替换为数据库（MySQL / MongoDB 等）。
 */
const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DB_DIR, 'db.json');

// 初始化数据库（仅当文件不存在时写入种子数据）
function ensureDB() {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    const seed = {
      users: [
        { id: 'u_seed_1', username: 'demo', password: '8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92', role: 'both', campus: 'east', phone: '13800000000', nickname: '同学小明', createdAt: new Date().toISOString() },
      ],
      orders: [
        {
          id: 'o_seed_1', title: '帮忙取快递', description: '菜鸟驿站到了一个快递，帮忙取一下送到宿舍楼下',
          type: 'express', fromCampus: 'east', fromLocation: '东区菜鸟驿站', toCampus: 'east', toLocation: '东区 3 号楼下',
          reward: 5, status: 'pending', creatorId: 'u_seed_1', creatorName: '同学小明', runnerId: null, runnerName: null,
          createdAt: new Date().toISOString(), acceptedAt: null, completedAt: null,
        },
        {
          id: 'o_seed_2', title: '带一份外卖', description: '从西区南门带一份黄焖鸡到东区图书馆，到了电话联系',
          type: 'food', fromCampus: 'west', fromLocation: '西区南门', toCampus: 'east', toLocation: '东区图书馆门口',
          reward: 8, status: 'pending', creatorId: 'u_seed_1', creatorName: '同学小明', runnerId: null, runnerName: null,
          createdAt: new Date(Date.now() - 3600000).toISOString(), acceptedAt: null, completedAt: null,
        },
      ],
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(seed, null, 2), 'utf8');
  }
}

function readDB() {
  ensureDB();
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } catch (err) {
    return { users: [], orders: [] };
  }
}

function writeDB(data) {
  ensureDB();
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

module.exports = { readDB, writeDB, DB_PATH };
