/**
 * 上传文件到「文叔叔」(wenshushu.cn) —— 零依赖 Node 脚本
 *
 * 用法： node tools/wss-upload.js <本地文件路径>
 *
 * 协议来自社区逆向（https://github.com/Aruelius/wenshushu），要点：
 *   1. POST /ap/login/anonymous 拿匿名 token（放进 X-TOKEN 头）
 *   2. GET  /ag/time 拿服务器时间，用来生成 A-code
 *   3. A-code = base64( DES-CBC( base58( md5(json) ) ) )，key=iv= 由时间戳推导
 *   4. /ap/task/addsend 建任务 → /ap/uploadv2/getupid 拿 upId
 *   5. /ap/uploadv2/fast 试秒传 → /ap/uploadv2/psurl 拿直传 URL → PUT
 *   6. /ap/uploadv2/complete 完成 → /ap/task/copysend 拿分享链接
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BASE = 'https://www.wenshushu.cn';
const CHUNK = 2 * 1024 * 1024;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:82.0) Gecko/20100101 Firefox/82.0';
// 注意：Accept-Language 是必须的，缺了服务端会直接回 -1 / -2

let TOKEN = '';

// ---------- 小工具 ----------
const md5 = buf => crypto.createHash('md5').update(buf).digest('hex');
const sha1 = buf => crypto.createHash('sha1').update(buf).digest('hex');

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(buf) {
  let n = 0n;
  for (const b of buf) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n = n / 58n; }
  for (const b of buf) { if (b === 0) out = '1' + out; else break; }
  return out;
}

async function api(p, body, extraHeaders) {
  const res = await fetch(BASE + p, {
    method: 'POST',
    headers: Object.assign({
      'Content-Type': 'application/json',
      'User-Agent': UA,
      'Accept-Language': 'en-US, en;q=0.9',
      'X-TOKEN': TOKEN,
      'Prod': 'com.wenshushu.web.pc',
      'Referer': 'https://www.wenshushu.cn/',
      'Origin': 'https://www.wenshushu.cn',
    }, extraHeaders || {}),
    body: JSON.stringify(body),
  });
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) {
    throw new Error('非 JSON 响应 ' + p + ' → ' + text.slice(0, 200));
  }
}

async function get(p) {
  const res = await fetch(BASE + p, {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'en-US, en;q=0.9',
      'X-TOKEN': TOKEN,
      'Referer': 'https://www.wenshushu.cn/',
    },
  });
  return res.json();
}

// ---------- A-code ----------
function makeAcode(epochtime, data) {
  const json = JSON.stringify(data);            // 必须与请求体完全一致
  const digest = md5(json + TOKEN);             // hex 字符串
  const b58 = base58(Buffer.from(digest, 'ascii'));

  const rev = [...epochtime].reverse().slice(0, 5);
  const keyStr = rev.map(ch => epochtime[Number(ch)]).join('') + '000';
  const key = Buffer.from(keyStr, 'ascii');

  const cipher = crypto.createCipheriv('des-cbc', key, key);
  const enc = Buffer.concat([cipher.update(Buffer.from(b58, 'ascii')), cipher.final()]);
  return enc.toString('base64');
}

// ---------- 主流程 ----------
(async () => {
  const filePath = process.argv[2];
  if (!filePath || !fs.existsSync(filePath)) {
    console.error('用法: node tools/wss-upload.js <文件>');
    process.exit(1);
  }
  const fileName = path.basename(filePath);
  const buf = fs.readFileSync(filePath);
  const size = buf.length;
  const isPart = size > CHUNK;

  console.log('文件:', fileName, '(' + (size / 1024).toFixed(1) + ' KB)');

  // 1. 匿名登录
  const login = await api('/ap/login/anonymous', { dev_info: '{}' });
  TOKEN = login.data.token;
  console.log('登录 ok, token =', TOKEN);

  // 2. 服务器时间
  const t = await get('/ag/time');
  const epoch = String(t.data.time);
  console.log('服务器时间 =', epoch);

  // 3. 建发送任务
  const reqData = {
    sender: '',
    remark: '',
    isextension: false,
    notSaveTo: false,
    notDownload: false,
    notPreview: false,
    downPreCountLimit: 0,
    trafficStatus: 0,
    pwd: '',
    expire: String(process.env.WSS_EXPIRE || '1'),
    recvs: ['social', 'public'],
    file_size: size,
    file_count: 1,
  };
  const acode = makeAcode(epoch, reqData);
  const add = await api('/ap/task/addsend', reqData, { 'A-code': acode, 'Req-Time': epoch });
  if (add.code === 1021) { console.error('频率限制:', add.message); process.exit(2); }
  if (!add.data) { console.error('建任务失败（可能要求验证码）:', JSON.stringify(add).slice(0, 300)); process.exit(2); }
  const { bid, ufileid, tid } = add.data;
  console.log('任务 ok: bid/tid =', bid, tid);

  // 4. upId
  const up = await api('/ap/uploadv2/getupid', {
    preid: ufileid, boxid: bid, linkid: tid, utype: 'sendcopy',
    originUpid: '', length: size, count: 1,
  });
  const upId = up.data.upId;
  console.log('upId =', upId);

  // 5. 试秒传
  const cm1 = md5(buf);
  const cs1 = sha1(buf);
  let fastDone = false;
  const fastPayload = {
    hash: { cm1, cs1 },
    uf: { name: fileName, boxid: bid, preid: ufileid },
    upId,
  };
  if (!isPart) fastPayload.hash.cm = sha1(Buffer.from(cm1, 'ascii'));

  for (let i = 0; i < 2; i++) {
    const f = await api('/ap/uploadv2/fast', fastPayload);
    if (f.data && f.data.status && f.data.ufile) {
      console.log('命中秒传，无需上传本体');
      fastDone = true;
      break;
    }
    if (f.data && f.data.status && !f.data.ufile) {
      // 服务端要求分块 md5 串
      fastPayload.hash.cm = sha1(Buffer.from(cm1, 'ascii'));
    }
  }

  // 6. 上传
  if (!fastDone) {
    if (isPart) {
      const parts = Math.ceil(size / CHUNK);
      for (let i = 0; i < parts; i++) {
        const slice = buf.subarray(i * CHUNK, Math.min(size, (i + 1) * CHUNK));
        const ps = await api('/ap/uploadv2/psurl', {
          ispart: true, fname: fileName, fsize: slice.length, upId, partnu: i + 1,
        });
        const putRes = await fetch(ps.data.url, { method: 'PUT', body: slice });
        if (!putRes.ok) throw new Error('分块上传失败 part ' + (i + 1) + ' → ' + putRes.status);
        console.log('分块', (i + 1) + '/' + parts, 'ok');
      }
    } else {
      const ps = await api('/ap/uploadv2/psurl', { ispart: false, fname: fileName, fsize: size, upId });
      const putRes = await fetch(ps.data.url, { method: 'PUT', body: buf });
      if (!putRes.ok) throw new Error('上传失败 → ' + putRes.status);
      console.log('整块上传 ok');
    }

    // 7. 完成
    await api('/ap/uploadv2/complete', {
      ispart: isPart, fname: fileName, upId,
      location: { boxid: bid, preid: ufileid },
    });
    console.log('complete ok');
  }

  // 8. 等待处理 + 拿链接
  for (let i = 0; i < 30; i++) {
    const pr = await api('/ap/ufile/getprocess', { processId: upId });
    if (pr.data && pr.data.rst === 'success') break;
    await new Promise(r => setTimeout(r, 800));
  }
  const copy = await api('/ap/task/copysend', { bid, tid, ufileid });
  const d = copy.data || {};
  console.log('\n===== 结果 =====');
  console.log('公共链接（直接下载）:', d.public_url || '(无)');
  console.log('管理链接（可销毁/续期）:', d.mgr_url || '(无)');
  if (d.code) console.log('取件码:', d.code);
  console.log('JSON:', JSON.stringify(d));
})().catch(e => {
  console.error('失败:', e.message);
  process.exit(3);
});
