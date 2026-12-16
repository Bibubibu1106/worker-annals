// 《打工人本纪》核心应用引擎
(function () {
  const STORAGE_KEY = 'worker_annals_state_v1';
  const SYNC_CONFIG_KEY = 'worker_annals_sync_v1';
  const GIST_FILENAME = 'worker_annals_sync_v1.json';
  const FOLDER_FILE_NAME = '打工人本纪_云同步数据.json';

  const ATTENDANCE_OPTIONS = [
    '正常全勤', '上午半天', '下午半天', '年假', '病假', '事假', '调休', '周末加班', '法定节假日'
  ];

  const MOOD_OPTIONS = [
    '精神焕发', '心如止水', '困顿续命', '微微烦躁', '心态崩了', '灵魂出窍'
  ];

  const DEFAULT_MODULES = [
    { id: 'drishti', name: 'Drishti', color: '#eab338' },
    { id: 'meeting', name: '会议', color: '#22d3ee' },
    { id: 'tag', name: 'Tag', color: '#a855f7' },
    { id: 'other', name: '其他正事', color: '#34d399' }
  ];

  const DEFAULT_SALARY_FIELDS = [
    { id: 'base', name: '基本工资', sign: 1 },
    { id: 'perf', name: '绩效/奖金', sign: 1 },
    { id: 'allowance', name: '餐补/交通等津贴', sign: 1 },
    { id: 'overtime', name: '加班费/其他补贴', sign: 1 },
    { id: 'deduct', name: '五险一金/个税/扣款', sign: -1 }
  ];

  // Utility Helpers
  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function nowTimeStr() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function parseMinutes(hhmm) {
    if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm)) return null;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }

  function computeTotHours(rec) {
    if (rec.totOverride !== null && rec.totOverride !== undefined && rec.totOverride !== '' && !Number.isNaN(Number(rec.totOverride))) {
      return Math.max(0, Number(rec.totOverride));
    }
    if (['年假', '病假', '事假', '调休', '法定节假日'].includes(rec.attendance)) {
      return 0;
    }
    const mIn = parseMinutes(rec.morningIn);
    const lOut = parseMinutes(rec.lunchOut);
    const aIn = parseMinutes(rec.afternoonIn);
    const eOut = parseMinutes(rec.eveningOut);

    let totalMin = 0;
    if (rec.attendance === '上午半天') {
      if (mIn != null && lOut != null && lOut > mIn) totalMin += (lOut - mIn);
      else if (mIn != null && eOut != null && eOut > mIn) totalMin += (eOut - mIn);
    } else if (rec.attendance === '下午半天') {
      if (aIn != null && eOut != null && eOut > aIn) totalMin += (eOut - aIn);
      else if (mIn != null && eOut != null && eOut > mIn) totalMin += (eOut - mIn);
    } else {
      if (mIn != null && lOut != null && lOut > mIn) totalMin += (lOut - mIn);
      if (aIn != null && eOut != null && eOut > aIn) totalMin += (eOut - aIn);
      if (totalMin === 0 && mIn != null && eOut != null && eOut > mIn) {
        totalMin = eOut - mIn;
      }
    }
    return Number((totalMin / 60).toFixed(2));
  }

  function getWeekdayCN(dateStr) {
    const d = new Date(dateStr + 'T12:00:00');
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()] || '';
  }

  function getISOWeekInfo(dateStr) {
    const d = new Date(dateStr + 'T12:00:00');
    const dayNum = (d.getDay() + 6) % 7; // Mon=0..Sun=6
    const target = new Date(d);
    target.setDate(d.getDate() - dayNum + 3); // Nearest Thursday
    const firstThursday = new Date(target.getFullYear(), 0, 4);
    const ftDay = (firstThursday.getDay() + 6) % 7;
    firstThursday.setDate(firstThursday.getDate() - ftDay + 3);
    const weekNo = 1 + Math.round((target - firstThursday) / (7 * 86400000));
    const isoYear = target.getFullYear();

    const mon = new Date(d);
    mon.setDate(d.getDate() - dayNum);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    const fmt = (x) => `${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    return {
      weekKey: `${isoYear}-W${String(weekNo).padStart(2, '0')}`,
      range: `${fmt(mon)} ~ ${fmt(sun)}`
    };
  }

  function addDays(dateStr, delta) {
    const d = new Date(dateStr + 'T12:00:00');
    d.setDate(d.getDate() + delta);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Create initial demo data anchored around current date
  function buildDemoState() {
    const today = todayStr();
    const dObj = new Date(today + 'T12:00:00');
    const year = dObj.getFullYear();
    const dynId = 'dyn_1';

    const state = {
      schemaVersion: 1,
      isDemo: true,
      updatedAt: Date.now(),
      activeDynastyId: dynId,
      themeMode: 'auto',
      dynasties: [
        {
          id: dynId,
          title: '第一朝 · 当前东家',
          company: '现任职公司',
          role: '核心打工人',
          startDate: `${year}-01-01`,
          endDate: '',
          workModules: JSON.parse(JSON.stringify(DEFAULT_MODULES)),
          salaryFields: JSON.parse(JSON.stringify(DEFAULT_SALARY_FIELDS)),
          updatedAt: Date.now()
        }
      ],
      records: {},
      payrolls: {},
      annualHighlights: {}
    };

    const sampleMoods = ['心如止水', '精神焕发', '困顿续命', '心如止水', '微微烦躁', '心如止水', '灵魂出窍'];
    const sampleAnecdotes = [
      '早会原本说15分钟同步，结果PM和研发激情辩论了一小时，太史公叹曰：会议乃工时黑洞之首。',
      'Drishti 跑通一轮大数据集，终于在晚饭前准时下班，今日精神大悦！',
      '产品需求第4次推翻重来，但好在提前留了聊天记录截屏，史官秉笔直书以防甩锅。',
      '下午全员靠冰美式续命，Tag 标注任务像切菜一样清完，顺便在茶水间吃到大瓜。',
      '上午请半天假去体检，下午回来刚好赶上需求评审，摸鱼与输出巧妙平衡。',
      '今日无事发生，准点退朝，夜色真好。'
    ];

    // Populate recent 45 workdays in current year
    for (let offset = 45; offset >= 0; offset--) {
      const dt = addDays(today, -offset);
      const dd = new Date(dt + 'T12:00:00');
      const wd = dd.getDay();
      if (wd === 0 || wd === 6) continue;
      if (dd.getFullYear() !== year) continue;

      let attendance = '正常全勤';
      let morningIn = '09:28';
      let lunchOut = '12:03';
      let afternoonIn = '13:30';
      let eveningOut = offset % 5 === 0 ? '20:10' : '18:42';
      let meetings = [{ title: '每日站会', hours: 0.5 }];

      if (offset === 12) {
        attendance = '年假';
        morningIn = ''; lunchOut = ''; afternoonIn = ''; eveningOut = '';
        meetings = [];
      } else if (offset === 6) {
        attendance = '上午半天';
        afternoonIn = ''; eveningOut = '';
        meetings = [{ title: '周会同步', hours: 1.0 }];
      } else if (offset % 3 === 0) {
        meetings.push({ title: '需求评审会', hours: 1.5 });
      }

      const rec = {
        id: `${dynId}::${dt}`,
        dynastyId: dynId,
        date: dt,
        attendance,
        morningIn,
        lunchOut,
        afternoonIn,
        eveningOut,
        totOverride: null,
        meetings,
        moduleHours: {},
        mood: attendance === '年假' ? '精神焕发' : sampleMoods[offset % sampleMoods.length],
        anecdote: attendance === '年假' ? '带薪年假，在家睡到自然醒！' : sampleAnecdotes[offset % sampleAnecdotes.length],
        updatedAt: Date.now() - offset * 1000
      };
      rec.totHours = computeTotHours(rec);

      const mHours = meetings.reduce((s, x) => s + (Number(x.hours) || 0), 0);
      if (rec.totHours > 0) {
        const drishtiH = Number(Math.max(0.5, rec.totHours * 0.42).toFixed(2));
        const tagH = Number(Math.max(0.3, rec.totHours * 0.22).toFixed(2));
        const otherH = Number(Math.max(0, rec.totHours * 0.08).toFixed(2));
        rec.moduleHours = {
          drishti: drishtiH,
          meeting: Number(mHours.toFixed(2)),
          tag: tagH,
          other: otherH
        };
      }
      state.records[rec.id] = rec;
    }

    // Populate recent 4 months payrolls
    for (let mOff = 0; mOff < 4; mOff++) {
      const mDate = new Date(dObj.getFullYear(), dObj.getMonth() - mOff, 1);
      if (mDate.getFullYear() !== year && mOff > 0) continue;
      const mKey = `${mDate.getFullYear()}-${String(mDate.getMonth() + 1).padStart(2, '0')}`;
      state.payrolls[`${dynId}::${mKey}`] = {
        id: `${dynId}::${mKey}`,
        dynastyId: dynId,
        month: mKey,
        amounts: {
          base: 18000,
          perf: mOff === 0 ? 3500 : 3000,
          allowance: 800,
          overtime: mOff === 1 ? 600 : 0,
          deduct: 3250
        },
        note: mOff === 0 ? '本月示范俸禄（可在奏折阁自行修改）' : '常规月度发薪',
        updatedAt: Date.now()
      };
    }

    state.annualHighlights[`${dynId}::${year}`] = [
      { id: 'hl_demo_1', date: today, title: '立《打工人本纪》开卷大吉', comment: '告别流水账，从此启用私人史官数据中心！' },
      { id: 'hl_demo_2', date: addDays(today, -15), title: '成功躲过一次需求大改', comment: '提前留好会议纪要与飞书截屏，史官留痕立大功。' }
    ];

    return state;
  }

  function buildEmptyState() {
    const today = todayStr();
    const year = today.slice(0, 4);
    const dynId = 'dyn_1';
    return {
      schemaVersion: 1,
      isDemo: false,
      updatedAt: Date.now(),
      activeDynastyId: dynId,
      themeMode: 'auto',
      dynasties: [
        {
          id: dynId,
          title: '第一朝 · 当前东家',
          company: '现任职公司',
          role: '岗位名称',
          startDate: `${year}-01-01`,
          endDate: '',
          workModules: JSON.parse(JSON.stringify(DEFAULT_MODULES)),
          salaryFields: JSON.parse(JSON.stringify(DEFAULT_SALARY_FIELDS)),
          updatedAt: Date.now()
        }
      ],
      records: {},
      payrolls: {},
      annualHighlights: {}
    };
  }

  let appState = loadState();
  let syncConfig = loadSyncConfig();
  let currentEditDate = todayStr();
  let currentDraftMeetings = [];
  let localDirHandle = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.dynasties) && parsed.dynasties.length > 0) {
          return parsed;
        }
      }
    } catch (e) {}
    return buildDemoState();
  }

  function loadSyncConfig() {
    try {
      const raw = localStorage.getItem(SYNC_CONFIG_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return {
      gistProvider: 'gitee',
      gistToken: '',
      gistId: '',
      syncPassword: '',
      webdavUrl: '',
      webdavProxy: '',
      webdavUser: '',
      webdavPass: '',
      lastSyncAt: 0
    };
  }

  // End-to-End AES-256-GCM Encryption using Web Crypto API
  function bytesToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveAesKey(password, saltBytes) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptPayload(plainObj, password) {
    const pwd = (password || '').trim();
    if (!pwd) return JSON.stringify(plainObj);
    if (!crypto?.subtle) throw new Error('当前环境不支持 WebCrypto 加密');

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(pwd, salt);
    const plainBytes = new TextEncoder().encode(JSON.stringify(plainObj));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);

    return JSON.stringify({
      workerAnnalsEncrypted: true,
      v: 1,
      alg: 'PBKDF2-AES-256-GCM',
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuf)),
      updatedAt: plainObj.updatedAt || Date.now()
    });
  }

  async function decryptPayload(rawText, password) {
    const parsed = JSON.parse(rawText);
    if (!parsed || !parsed.workerAnnalsEncrypted) return parsed;
    const pwd = (password || '').trim();
    if (!pwd) throw new Error('云端史料已上锁，请先输入「端到端加密密码」');
    if (!crypto?.subtle) throw new Error('当前环境不支持 WebCrypto 解密');

    try {
      const salt = base64ToBytes(parsed.salt);
      const iv = base64ToBytes(parsed.iv);
      const ct = base64ToBytes(parsed.ct);
      const key = await deriveAesKey(pwd, salt);
      const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
      return JSON.parse(new TextDecoder().decode(plainBuf));
    } catch (e) {
      throw new Error('加密密码不正确，无法解密云端史料');
    }
  }

  window.WorkerAnnalsCrypto = { encryptPayload, decryptPayload };

  function saveSyncConfig() {
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(syncConfig));
  }

  function saveState(triggerAutoWrite = true) {
    appState.updatedAt = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    if (triggerAutoWrite && localDirHandle) {
      writeLocalSyncFolder(true).catch(() => {});
    }
    if (triggerAutoWrite && syncConfig.gistToken && syncConfig.gistId) {
      clearTimeout(saveState._syncTimer);
      saveState._syncTimer = setTimeout(() => {
        syncGist(false).catch(() => {});
      }, 2500);
    }
  }

  function getActiveDynasty() {
    return appState.dynasties.find(d => d.id === appState.activeDynastyId) || appState.dynasties[0];
  }

  function getDynastyRecords(dynId) {
    return Object.values(appState.records)
      .filter(r => r.dynastyId === dynId)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function calcRecordFlexHours(rec, modules) {
    const modSum = modules.reduce((s, m) => s + (Number(rec.moduleHours?.[m.id]) || 0), 0);
    return Math.max(0, Number(((rec.totHours || 0) - modSum).toFixed(2)));
  }

  function calcPayrollTotals(payroll, salaryFields) {
    let gross = 0;
    let deduct = 0;
    const amounts = payroll?.amounts || {};
    salaryFields.forEach(f => {
      const v = Number(amounts[f.id]) || 0;
      if (f.sign < 0) deduct += v;
      else gross += v;
    });
    return {
      gross: Number(gross.toFixed(2)),
      deduct: Number(deduct.toFixed(2)),
      net: Number((gross - deduct).toFixed(2))
    };
  }

  // Aggregation builders
  function buildWeeklyRows(dynId) {
    const dyn = appState.dynasties.find(d => d.id === dynId) || getActiveDynasty();
    const mods = dyn.workModules || [];
    const recs = getDynastyRecords(dynId);
    const map = {};

    recs.forEach(r => {
      const info = getISOWeekInfo(r.date);
      if (!map[info.weekKey]) {
        map[info.weekKey] = {
          weekKey: info.weekKey,
          range: info.range,
          effectiveDays: 0,
          fullDays: 0,
          halfDays: 0,
          leaveDays: 0,
          totHours: 0,
          moduleHours: Object.fromEntries(mods.map(m => [m.id, 0])),
          flexHours: 0,
          moods: {},
          meetings: [],
          anecdotesArr: []
        };
      }
      const w = map[info.weekKey];
      if (r.attendance === '正常全勤' || r.attendance === '周末加班') {
        w.effectiveDays += 1; w.fullDays += 1;
      } else if (r.attendance === '上午半天' || r.attendance === '下午半天') {
        w.effectiveDays += 0.5; w.halfDays += 1;
      } else {
        w.leaveDays += 1;
      }
      w.totHours += Number(r.totHours) || 0;
      mods.forEach(m => {
        w.moduleHours[m.id] += Number(r.moduleHours?.[m.id]) || 0;
      });
      w.flexHours += calcRecordFlexHours(r, mods);
      if (r.mood) w.moods[r.mood] = (w.moods[r.mood] || 0) + 1;
      if (Array.isArray(r.meetings)) {
        r.meetings.forEach(mt => {
          if (mt.title) w.meetings.push(`${r.date.slice(5)} ${mt.title}(${mt.hours || 0}h)`);
        });
      }
      if (r.anecdote && r.anecdote.trim()) {
        w.anecdotesArr.push(`[${r.date.slice(5)}] ${r.anecdote.trim()}`);
      }
    });

    return Object.values(map).sort((a, b) => b.weekKey.localeCompare(a.weekKey)).map(w => {
      const topMoodEntry = Object.entries(w.moods).sort((a, b) => b[1] - a[1])[0];
      return {
        ...w,
        totHours: Number(w.totHours.toFixed(2)),
        flexHours: Number(w.flexHours.toFixed(2)),
        avgHours: w.effectiveDays > 0 ? Number((w.totHours / w.effectiveDays).toFixed(2)) : 0,
        topMood: topMoodEntry ? `${topMoodEntry[0]}(${topMoodEntry[1]}天)` : '-',
        anecdotes: w.anecdotesArr.join('；')
      };
    });
  }

  function buildMonthlyRows(dynId, yearFilter = null) {
    const dyn = appState.dynasties.find(d => d.id === dynId) || getActiveDynasty();
    const mods = dyn.workModules || [];
    const sFields = dyn.salaryFields || [];
    const recs = getDynastyRecords(dynId);
    const map = {};

    const ensureMonth = (mKey) => {
      if (!map[mKey]) {
        map[mKey] = {
          monthKey: mKey,
          effectiveDays: 0,
          fullDays: 0,
          halfDays: 0,
          leaveDays: 0,
          totHours: 0,
          moduleHours: Object.fromEntries(mods.map(m => [m.id, 0])),
          flexHours: 0,
          moods: {},
          salaryAmounts: Object.fromEntries(sFields.map(f => [f.id, 0])),
          grossPay: 0,
          deductPay: 0,
          netPay: 0,
          hourlyWage: 0,
          note: ''
        };
      }
      return map[mKey];
    };

    recs.forEach(r => {
      const mKey = r.date.slice(0, 7);
      if (yearFilter && !mKey.startsWith(String(yearFilter))) return;
      const m = ensureMonth(mKey);
      if (r.attendance === '正常全勤' || r.attendance === '周末加班') {
        m.effectiveDays += 1; m.fullDays += 1;
      } else if (r.attendance === '上午半天' || r.attendance === '下午半天') {
        m.effectiveDays += 0.5; m.halfDays += 1;
      } else {
        m.leaveDays += 1;
      }
      m.totHours += Number(r.totHours) || 0;
      mods.forEach(mod => {
        m.moduleHours[mod.id] += Number(r.moduleHours?.[mod.id]) || 0;
      });
      m.flexHours += calcRecordFlexHours(r, mods);
      if (r.mood) m.moods[r.mood] = (m.moods[r.mood] || 0) + 1;
    });

    Object.values(appState.payrolls).forEach(p => {
      if (p.dynastyId !== dynId) return;
      if (yearFilter && !p.month.startsWith(String(yearFilter))) return;
      const m = ensureMonth(p.month);
      sFields.forEach(f => {
        m.salaryAmounts[f.id] = Number(p.amounts?.[f.id]) || 0;
      });
      const totals = calcPayrollTotals(p, sFields);
      m.grossPay = totals.gross;
      m.deductPay = totals.deduct;
      m.netPay = totals.net;
      m.note = p.note || '';
    });

    return Object.values(map)
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
      .map(m => ({
        ...m,
        totHours: Number(m.totHours.toFixed(2)),
        flexHours: Number(m.flexHours.toFixed(2)),
        avgHours: m.effectiveDays > 0 ? Number((m.totHours / m.effectiveDays).toFixed(2)) : 0,
        hourlyWage: m.totHours > 0 ? Number((m.netPay / m.totHours).toFixed(2)) : 0
      }));
  }

  function buildAnnualSummary(dynId, year) {
    const dyn = appState.dynasties.find(d => d.id === dynId) || getActiveDynasty();
    const mods = dyn.workModules || [];
    const monthly = buildMonthlyRows(dynId, year);
    const recs = getDynastyRecords(dynId).filter(r => r.date.startsWith(String(year)));

    const res = {
      year,
      effectiveDays: 0,
      fullDays: 0,
      halfDays: 0,
      leaveDays: 0,
      totHours: 0,
      moduleHours: Object.fromEntries(mods.map(m => [m.id, 0])),
      flexHours: 0,
      grossPay: 0,
      deductPay: 0,
      netPay: 0,
      moods: {}
    };

    recs.forEach(r => {
      if (r.attendance === '正常全勤' || r.attendance === '周末加班') {
        res.effectiveDays += 1; res.fullDays += 1;
      } else if (r.attendance === '上午半天' || r.attendance === '下午半天') {
        res.effectiveDays += 0.5; res.halfDays += 1;
      } else {
        res.leaveDays += 1;
      }
      res.totHours += Number(r.totHours) || 0;
      mods.forEach(mod => {
        res.moduleHours[mod.id] += Number(r.moduleHours?.[mod.id]) || 0;
      });
      res.flexHours += calcRecordFlexHours(r, mods);
      if (r.mood) res.moods[r.mood] = (res.moods[r.mood] || 0) + 1;
    });

    monthly.forEach(m => {
      res.grossPay += m.grossPay;
      res.deductPay += m.deductPay;
      res.netPay += m.netPay;
    });

    res.totHours = Number(res.totHours.toFixed(2));
    res.flexHours = Number(res.flexHours.toFixed(2));
    res.avgDailyHours = res.effectiveDays > 0 ? Number((res.totHours / res.effectiveDays).toFixed(2)) : 0;
    res.avgHourlyWage = res.totHours > 0 ? Number((res.netPay / res.totHours).toFixed(2)) : 0;

    const moodArr = Object.entries(res.moods).sort((a, b) => b[1] - a[1]);
    res.topMood = moodArr[0] ? `${moodArr[0][0]} (${moodArr[0][1]}天)` : '暂无记录';
    res.moodBreakdownText = moodArr.map(([k, v]) => `${k}:${v}天`).join(' / ') || '无';
    return res;
  }

  function buildAllDynastiesComparison() {
    return appState.dynasties.map(d => {
      const recs = getDynastyRecords(d.id);
      const totHours = recs.reduce((s, r) => s + (Number(r.totHours) || 0), 0);
      let netPay = 0;
      Object.values(appState.payrolls).forEach(p => {
        if (p.dynastyId === d.id) netPay += calcPayrollTotals(p, d.salaryFields || []).net;
      });
      return {
        id: d.id,
        title: d.title,
        company: d.company,
        role: d.role,
        startDate: d.startDate,
        endDate: d.endDate,
        daysCount: recs.length,
        totHours: Number(totHours.toFixed(2)),
        netPay: Number(netPay.toFixed(2)),
        hourlyWage: totHours > 0 ? Number((netPay / totHours).toFixed(2)) : 0
      };
    });
  }

  // Theme management: Day (06-18) = imperial, Night (18-06) = cyber
  function applyTheme() {
    const mode = appState.themeMode || 'auto';
    const hr = new Date().getHours();
    const isDay = hr >= 6 && hr < 18;
    const effective = mode === 'auto' ? (isDay ? 'imperial' : 'cyber') : mode;
    document.body.setAttribute('data-theme', effective);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.content = effective === 'imperial' ? '#0d0b09' : '#030816';

    const icon = document.getElementById('themeIcon');
    const lbl = document.getElementById('themeLabel');
    const sub = document.getElementById('headerSubtitle');
    if (mode === 'auto') {
      icon.textContent = effective === 'imperial' ? '🌞' : '🌙';
      lbl.textContent = `自动 · ${effective === 'imperial' ? '玄墨鎏金' : '赛博深蓝'}`;
    } else if (mode === 'imperial') {
      icon.textContent = '🏮';
      lbl.textContent = '玄墨鎏金 (锁定)';
    } else {
      icon.textContent = '💠';
      lbl.textContent = '赛博深蓝 (锁定)';
    }
    if (sub) {
      sub.textContent = effective === 'imperial' ? '玄墨鎏金史官大屏 · 秉笔直书' : '赛博深蓝指挥中心 · 全时遥测';
    }
  }

  function updateClock() {
    const d = new Date();
    const str = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${getWeekdayCN(todayStr())} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    const el = document.getElementById('liveClockLine');
    if (el) el.textContent = `天时遥测 · ${str}`;
  }

  // Navigation
  function switchView(viewName) {
    document.querySelectorAll('.view-section').forEach(s => s.classList.remove('active'));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add('active');

    document.querySelectorAll('#desktopTabs .nav-tab, #mobileTabs button').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
    });

    if (viewName === 'dashboard') renderDashboard();
    if (viewName === 'daily') renderDailyView();
    if (viewName === 'reports') renderReportsView();
    if (viewName === 'dynasty') renderDynastyView();
    if (viewName === 'vault') renderVaultView();
  }

  function renderHeaderControls() {
    const sel = document.getElementById('dynastySelect');
    sel.innerHTML = appState.dynasties.map(d =>
      `<option value="${d.id}" ${d.id === appState.activeDynastyId ? 'selected' : ''}>👑 ${escapeHtml(d.title)}</option>`
    ).join('');

    const dyn = getActiveDynasty();
    const meta = document.getElementById('activeDynastyMeta');
    if (meta) {
      meta.textContent = `${dyn.company || '未填公司'} · ${dyn.role || '打工人'} · 始于 ${dyn.startDate || '-'}`;
    }

    const demoBanner = document.getElementById('demoBanner');
    if (demoBanner) {
      demoBanner.style.display = appState.isDemo ? 'flex' : 'none';
    }
  }

  // Dashboard View
  function renderDashboard() {
    const dyn = getActiveDynasty();
    const mods = dyn.workModules || [];
    const recs = getDynastyRecords(dyn.id);
    const today = todayStr();
    const curMonth = today.slice(0, 7);

    // Today telemetry
    document.getElementById('todayDateBadge').textContent = `${today} ${getWeekdayCN(today)}`;
    const todayRec = appState.records[`${dyn.id}::${today}`];
    const pM = document.getElementById('dashPunchMorning');
    const pL = document.getElementById('dashPunchLunchOut');
    const pA = document.getElementById('dashPunchAfternoonIn');
    const pE = document.getElementById('dashPunchEveningOut');

    pM.textContent = todayRec?.morningIn || '--:--';
    pL.textContent = todayRec?.lunchOut || '--:--';
    pA.textContent = todayRec?.afternoonIn || '--:--';
    pE.textContent = todayRec?.eveningOut || '--:--';

    document.querySelectorAll('.punch-btn').forEach(btn => {
      const k = btn.getAttribute('data-punch');
      btn.classList.toggle('punched', !!(todayRec && todayRec[k]));
    });

    const todayTot = todayRec ? Number(todayRec.totHours || 0) : 0;
    document.getElementById('todayShiftClock').textContent = `${todayTot.toFixed(2)}h`;
    document.getElementById('todayAttBadge').textContent = todayRec?.attendance || '尚未打卡';
    document.getElementById('todayMoodBadge').textContent = `精神：${todayRec?.mood || '待记录'}`;

    const miniBar = document.getElementById('todayMiniBar');
    if (todayRec && todayTot > 0) {
      const segs = mods.map(m => ({
        name: m.name,
        color: m.color,
        val: Number(todayRec.moduleHours?.[m.id]) || 0
      }));
      const flex = calcRecordFlexHours(todayRec, mods);
      if (flex > 0) segs.push({ name: '机动', color: '#64748b', val: flex });
      miniBar.innerHTML = segs.filter(s => s.val > 0).map(s =>
        `<div class="comp-seg" style="width:${((s.val / todayTot) * 100).toFixed(1)}%;background:${s.color};" title="${s.name} ${s.val.toFixed(2)}h"></div>`
      ).join('');
      document.getElementById('todayCompText').textContent = segs.filter(s => s.val > 0).map(s => `${s.name} ${s.val.toFixed(1)}h`).join(' · ');
    } else {
      miniBar.innerHTML = '';
      document.getElementById('todayCompText').textContent = '今日尚无已拆解工时';
    }

    // Current month KPI
    const mRows = buildMonthlyRows(dyn.id);
    const curMRow = mRows.find(m => m.monthKey === curMonth) || {
      monthKey: curMonth, effectiveDays: 0, fullDays: 0, halfDays: 0, leaveDays: 0,
      totHours: 0, avgHours: 0, moduleHours: {}, flexHours: 0, netPay: 0, hourlyWage: 0, moods: {}
    };

    document.getElementById('kpiMonthHours').textContent = `${curMRow.totHours.toFixed(2)}h`;
    document.getElementById('kpiMonthAvg').textContent = `折算 ${curMRow.effectiveDays} 天 · 日均 ${curMRow.avgHours.toFixed(2)}h`;

    let wageDisplay = curMRow.hourlyWage;
    let wageNet = curMRow.netPay;
    let wageLabel = `本月实发 ¥${wageNet.toFixed(0)}`;
    if (wageNet === 0) {
      const latestPaid = [...mRows].reverse().find(m => m.netPay > 0);
      if (latestPaid) {
        wageDisplay = latestPaid.hourlyWage;
        wageLabel = `参考 ${latestPaid.monthKey} 实发 ¥${latestPaid.netPay.toFixed(0)}`;
      }
    }
    document.getElementById('kpiHourlyWage').textContent = `¥${wageDisplay.toFixed(2)}`;
    document.getElementById('kpiWageSub').textContent = wageLabel;

    // Top module
    const modTotals = curMRow.moduleHours || {};
    const topMod = mods.map(m => ({ name: m.name, val: modTotals[m.id] || 0 })).sort((a, b) => b.val - a.val)[0];
    if (topMod && topMod.val > 0 && curMRow.totHours > 0) {
      document.getElementById('kpiTopModule').textContent = `${topMod.name} (${((topMod.val / curMRow.totHours) * 100).toFixed(0)}%)`;
      document.getElementById('kpiTopModuleSub').textContent = `累计 ${topMod.val.toFixed(1)}h · 机动 ${curMRow.flexHours.toFixed(1)}h`;
    } else {
      document.getElementById('kpiTopModule').textContent = '--';
      document.getElementById('kpiTopModuleSub').textContent = '暂无本月模块分布';
    }

    const topMoodEntry = Object.entries(curMRow.moods || {}).sort((a, b) => b[1] - a[1])[0];
    document.getElementById('kpiTopMood').textContent = topMoodEntry ? topMoodEntry[0] : '待观星';
    document.getElementById('kpiMoodSub').textContent = `全勤 ${curMRow.fullDays} · 半天 ${curMRow.halfDays} · 请假 ${curMRow.leaveDays}`;

    // Year selector for Heatmap
    const yearsSet = new Set([Number(today.slice(0, 4))]);
    recs.forEach(r => yearsSet.add(Number(r.date.slice(0, 4))));
    const years = Array.from(yearsSet).sort((a, b) => b - a);
    const ySel = document.getElementById('dashYearSelect');
    const prevY = Number(ySel.value) || years[0];
    const activeYear = years.includes(prevY) ? prevY : years[0];
    ySel.innerHTML = years.map(y => `<option value="${y}" ${y === activeYear ? 'selected' : ''}>${y} 年</option>`).join('');

    const recsByDate = {};
    recs.forEach(r => { recsByDate[r.date] = r; });

    window.WorkerAnnalsCharts.renderYearHeatmap(
      document.getElementById('yearHeatmapWrap'),
      activeYear,
      recsByDate,
      (clickedDate) => {
        currentEditDate = clickedDate;
        switchView('daily');
      }
    );

    // Recent 16 records for Stacked Bar
    const recent16 = recs.slice(-16);
    window.WorkerAnnalsCharts.renderDailyStackedBar(
      document.getElementById('dailyStackedCanvas'),
      recent16,
      mods
    );

    // Current month Donut
    document.getElementById('donutMonthLabel').textContent = curMonth;
    window.WorkerAnnalsCharts.renderModuleDonut(
      document.getElementById('moduleDonutCanvas'),
      curMRow.moduleHours,
      curMRow.flexHours,
      mods
    );

    // Salary & Wage Trend (activeYear)
    const yearMonths = buildMonthlyRows(dyn.id, activeYear);
    window.WorkerAnnalsCharts.renderSalaryTrend(
      document.getElementById('salaryTrendCanvas'),
      yearMonths
    );

    // Mood distribution & latest anecdotes
    const allMoods = {};
    recs.forEach(r => { if (r.mood) allMoods[r.mood] = (allMoods[r.mood] || 0) + 1; });
    window.WorkerAnnalsCharts.renderMoodBars(document.getElementById('dashMoodBars'), allMoods);

    const latestAnecdotes = [...recs].reverse().filter(r => r.anecdote && r.anecdote.trim()).slice(0, 3);
    const anecWrap = document.getElementById('dashLatestAnecdotes');
    if (!latestAnecdotes.length) {
      anecWrap.innerHTML = `<div class="muted small">史官尚未录得奇闻逸事，去起居录写一条吧~</div>`;
    } else {
      anecWrap.innerHTML = latestAnecdotes.map(r => `
        <div class="anecdote-item" data-jump-date="${r.date}">
          <div class="flex-between small mb-12" style="margin-bottom:4px;">
            <span class="mono" style="color:var(--accent);">${r.date} · ${r.attendance}</span>
            <span class="tag-badge">${escapeHtml(r.mood || '')}</span>
          </div>
          <div class="small">${escapeHtml(r.anecdote)}</div>
        </div>
      `).join('');
      anecWrap.querySelectorAll('[data-jump-date]').forEach(el => {
        el.addEventListener('click', () => {
          currentEditDate = el.getAttribute('data-jump-date');
          switchView('daily');
        });
      });
    }
  }

  function quickPunch(field) {
    const dyn = getActiveDynasty();
    const today = todayStr();
    const id = `${dyn.id}::${today}`;
    let rec = appState.records[id];
    if (!rec) {
      rec = {
        id,
        dynastyId: dyn.id,
        date: today,
        attendance: '正常全勤',
        morningIn: '',
        lunchOut: '',
        afternoonIn: '',
        eveningOut: '',
        totOverride: null,
        meetings: [],
        moduleHours: {},
        mood: '心如止水',
        anecdote: '',
        updatedAt: Date.now()
      };
    }
    rec[field] = nowTimeStr();
    rec.totHours = computeTotHours(rec);
    rec.updatedAt = Date.now();
    appState.records[id] = rec;
    saveState();
    renderDashboard();
    const labels = { morningIn: '早入朝', lunchOut: '午膳休朝', afternoonIn: '午后复朝', eveningOut: '退朝归隐' };
    showToast(`⏱️ 已打卡「${labels[field]}」${rec[field]}`);
  }

  // Daily View
  function renderDailyView() {
    const dyn = getActiveDynasty();
    const mods = dyn.workModules || [];
    const dateInput = document.getElementById('logDateInput');
    dateInput.value = currentEditDate;

    const existing = appState.records[`${dyn.id}::${currentEditDate}`];
    const attendance = existing?.attendance || '正常全勤';
    const mood = existing?.mood || '心如止水';

    // Attendance chips
    const attBox = document.getElementById('attendanceChips');
    attBox.innerHTML = ATTENDANCE_OPTIONS.map(opt =>
      `<button type="button" class="chip-btn ${opt === attendance ? 'active' : ''}" data-att="${opt}">${opt}</button>`
    ).join('');
    attBox.querySelectorAll('.chip-btn').forEach(b => {
      b.addEventListener('click', () => {
        attBox.querySelectorAll('.chip-btn').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        refreshDailyCalcPreview();
      });
    });

    // Mood chips
    const moodBox = document.getElementById('moodChips');
    moodBox.innerHTML = MOOD_OPTIONS.map(opt =>
      `<button type="button" class="chip-btn ${opt === mood ? 'active' : ''}" data-mood="${opt}">${opt}</button>`
    ).join('');
    moodBox.querySelectorAll('.chip-btn').forEach(b => {
      b.addEventListener('click', () => {
        moodBox.querySelectorAll('.chip-btn').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
      });
    });

    document.getElementById('inMorning').value = existing?.morningIn || '';
    document.getElementById('inLunchOut').value = existing?.lunchOut || '';
    document.getElementById('inAfternoonIn').value = existing?.afternoonIn || '';
    document.getElementById('inEveningOut').value = existing?.eveningOut || '';
    document.getElementById('inTotOverride').value = existing?.totOverride != null ? existing.totOverride : '';
    document.getElementById('inAnecdote').value = existing?.anecdote || '';

    currentDraftMeetings = existing?.meetings ? JSON.parse(JSON.stringify(existing.meetings)) : [];
    renderDraftMeetings();

    // Dynamic work module inputs
    const modRow = document.getElementById('moduleInputsRow');
    modRow.innerHTML = mods.map(m => {
      const val = existing?.moduleHours?.[m.id] ?? '';
      return `
        <div class="field">
          <label><span style="color:${m.color}">● ${escapeHtml(m.name)} (h)</span></label>
          <input type="number" step="0.1" min="0" max="24" class="input mono mod-hour-input" data-mod-id="${m.id}" value="${val}" placeholder="0.0" />
        </div>`;
    }).join('');
    modRow.querySelectorAll('.mod-hour-input').forEach(inp => {
      inp.addEventListener('input', refreshDailyCalcPreview);
    });

    refreshDailyCalcPreview();
    renderHistoryFiltersAndList();
  }

  function renderDraftMeetings() {
    const wrap = document.getElementById('meetingsContainer');
    if (!currentDraftMeetings.length) {
      wrap.innerHTML = `<div class="small muted">暂无会议记录，点击右上角「+ 添加一场会」</div>`;
    } else {
      wrap.innerHTML = currentDraftMeetings.map((mt, idx) => `
        <div class="meeting-row">
          <input type="text" class="input mt-title" data-idx="${idx}" value="${escapeHtml(mt.title)}" placeholder="会议名称（如：需求评审）" />
          <input type="number" step="0.1" min="0" max="24" class="input mono mt-hours" data-idx="${idx}" value="${mt.hours ?? ''}" placeholder="小时" />
          <button type="button" class="btn btn-danger btn-sm mt-del" data-idx="${idx}">✕</button>
        </div>
      `).join('');

      wrap.querySelectorAll('.mt-title').forEach(el => {
        el.addEventListener('input', () => {
          currentDraftMeetings[Number(el.dataset.idx)].title = el.value;
        });
      });
      wrap.querySelectorAll('.mt-hours').forEach(el => {
        el.addEventListener('input', () => {
          currentDraftMeetings[Number(el.dataset.idx)].hours = Number(el.value) || 0;
          syncMeetingHoursToModule();
        });
      });
      wrap.querySelectorAll('.mt-del').forEach(el => {
        el.addEventListener('click', () => {
          currentDraftMeetings.splice(Number(el.dataset.idx), 1);
          renderDraftMeetings();
          syncMeetingHoursToModule();
        });
      });
    }
  }

  function syncMeetingHoursToModule() {
    const sum = currentDraftMeetings.reduce((s, m) => s + (Number(m.hours) || 0), 0);
    const meetingInput = document.querySelector('.mod-hour-input[data-mod-id="meeting"]');
    if (meetingInput) {
      meetingInput.value = sum > 0 ? sum.toFixed(2) : '';
    }
    refreshDailyCalcPreview();
  }

  function getSelectedChip(containerId, attr) {
    const active = document.querySelector(`#${containerId} .chip-btn.active`);
    return active ? active.getAttribute(attr) : '';
  }

  function refreshDailyCalcPreview() {
    const dyn = getActiveDynasty();
    const mods = dyn.workModules || [];
    const tempRec = {
      attendance: getSelectedChip('attendanceChips', 'data-att') || '正常全勤',
      morningIn: document.getElementById('inMorning').value,
      lunchOut: document.getElementById('inLunchOut').value,
      afternoonIn: document.getElementById('inAfternoonIn').value,
      eveningOut: document.getElementById('inEveningOut').value,
      totOverride: document.getElementById('inTotOverride').value
    };
    const tot = computeTotHours(tempRec);
    document.getElementById('calcTotDisplay').textContent = `${tot.toFixed(2)} 小时`;

    let used = 0;
    const segs = [];
    mods.forEach(m => {
      const inp = document.querySelector(`.mod-hour-input[data-mod-id="${m.id}"]`);
      const v = inp ? (Number(inp.value) || 0) : 0;
      used += v;
      if (v > 0) segs.push({ name: m.name, color: m.color, val: v });
    });

    const remain = Number((tot - used).toFixed(2));
    const remEl = document.getElementById('compRemainLabel');
    if (remain < -0.01) {
      remEl.style.color = 'var(--accent-2)';
      remEl.textContent = `⚠️ 模块之和超出 Tot ${Math.abs(remain).toFixed(2)}h`;
    } else {
      remEl.style.color = 'var(--accent-3)';
      remEl.textContent = `剩余机动/摸鱼：${remain.toFixed(2)}h`;
      if (remain > 0) segs.push({ name: '机动', color: '#64748b', val: remain });
    }

    const bar = document.getElementById('dailyFormCompBar');
    const baseTotal = Math.max(tot, used, 0.01);
    bar.innerHTML = segs.map(s =>
      `<div class="comp-seg" style="width:${((s.val / baseTotal) * 100).toFixed(1)}%;background:${s.color};" title="${s.name} ${s.val.toFixed(2)}h"></div>`
    ).join('');
  }

  function saveCurrentDayRecord() {
    const dyn = getActiveDynasty();
    const mods = dyn.workModules || [];
    const dt = document.getElementById('logDateInput').value || todayStr();
    currentEditDate = dt;

    const moduleHours = {};
    mods.forEach(m => {
      const inp = document.querySelector(`.mod-hour-input[data-mod-id="${m.id}"]`);
      moduleHours[m.id] = Number((Number(inp?.value) || 0).toFixed(2));
    });

    const ovRaw = document.getElementById('inTotOverride').value;
    const rec = {
      id: `${dyn.id}::${dt}`,
      dynastyId: dyn.id,
      date: dt,
      attendance: getSelectedChip('attendanceChips', 'data-att') || '正常全勤',
      morningIn: document.getElementById('inMorning').value,
      lunchOut: document.getElementById('inLunchOut').value,
      afternoonIn: document.getElementById('inAfternoonIn').value,
      eveningOut: document.getElementById('inEveningOut').value,
      totOverride: ovRaw === '' ? null : Number(ovRaw),
      meetings: currentDraftMeetings.filter(m => (m.title && m.title.trim()) || (Number(m.hours) > 0)),
      moduleHours,
      mood: getSelectedChip('moodChips', 'data-mood') || '心如止水',
      anecdote: document.getElementById('inAnecdote').value.trim(),
      updatedAt: Date.now()
    };
    rec.totHours = computeTotHours(rec);
    appState.records[rec.id] = rec;
    saveState();
    renderHistoryFiltersAndList();
    showToast(`💾 已载入本纪：${dt}（Tot ${rec.totHours.toFixed(2)}h）`);
  }

  function renderHistoryFiltersAndList() {
    const dyn = getActiveDynasty();
    const attSel = document.getElementById('filterAttSelect');
    const moodSel = document.getElementById('filterMoodSelect');
    if (attSel.options.length <= 1) {
      ATTENDANCE_OPTIONS.forEach(o => attSel.add(new Option(o, o)));
    }
    if (moodSel.options.length <= 1) {
      MOOD_OPTIONS.forEach(o => moodSel.add(new Option(o, o)));
    }

    const q = (document.getElementById('searchAnecdoteInput').value || '').trim().toLowerCase();
    const fAtt = attSel.value;
    const fMood = moodSel.value;

    const list = getDynastyRecords(dyn.id).reverse().filter(r => {
      if (fAtt && r.attendance !== fAtt) return false;
      if (fMood && r.mood !== fMood) return false;
      if (q) {
        const hay = `${r.date} ${r.anecdote || ''} ${(r.meetings || []).map(m => m.title).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    document.getElementById('historyCountLabel').textContent = `共 ${list.length} 条`;
    const wrap = document.getElementById('historyRecordList');
    if (!list.length) {
      wrap.innerHTML = `<div class="muted small">没有符合条件的起居记录</div>`;
      return;
    }

    wrap.innerHTML = list.map(r => {
      const mText = (r.meetings || []).map(m => `${m.title}(${m.hours}h)`).join('、');
      return `
        <div class="anecdote-item" data-pick-date="${r.date}">
          <div class="flex-between small" style="margin-bottom:4px;">
            <span><strong class="mono" style="color:var(--accent);">${r.date}</strong> ${getWeekdayCN(r.date)} · ${r.attendance}</span>
            <span class="mono">${(r.totHours || 0).toFixed(2)}h · <span class="tag-badge">${escapeHtml(r.mood || '-')}</span></span>
          </div>
          ${mText ? `<div class="small muted">🗣️ 会议：${escapeHtml(mText)}</div>` : ''}
          ${r.anecdote ? `<div class="small mt-8">${escapeHtml(r.anecdote)}</div>` : ''}
        </div>`;
    }).join('');

    wrap.querySelectorAll('[data-pick-date]').forEach(el => {
      el.addEventListener('click', () => {
        currentEditDate = el.getAttribute('data-pick-date');
        renderDailyView();
      });
    });
  }

  // Reports View (Weekly / Monthly+Salary / Annual)
  let currentReportTab = 'weekly';
  function renderReportsView() {
    document.querySelectorAll('#reportSubtabs .chip-btn').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-rtab') === currentReportTab);
    });
    document.querySelectorAll('.rtab-panel').forEach(p => { p.style.display = 'none'; });
    const panel = document.getElementById(`rtab-${currentReportTab}`);
    if (panel) panel.style.display = 'block';

    if (currentReportTab === 'weekly') renderWeeklyReport();
    if (currentReportTab === 'monthly') renderMonthlyAndSalary();
    if (currentReportTab === 'annual') renderAnnualReport();
  }

  function renderWeeklyReport() {
    const dyn = getActiveDynasty();
    const mods = dyn.workModules || [];
    const weeks = buildWeeklyRows(dyn.id);
    const sel = document.getElementById('weeklySelect');

    if (!weeks.length) {
      sel.innerHTML = `<option value="">暂无周数据</option>`;
      document.getElementById('weeklyReportBody').innerHTML = `<div class="muted small">请先在「起居录」录入每日数据</div>`;
      return;
    }

    const prev = sel.value;
    sel.innerHTML = weeks.map(w => `<option value="${w.weekKey}">${w.weekKey} (${w.range})</option>`).join('');
    if (weeks.some(w => w.weekKey === prev)) sel.value = prev;

    const w = weeks.find(x => x.weekKey === sel.value) || weeks[0];
    const modRowsHtml = mods.map(m => {
      const h = w.moduleHours[m.id] || 0;
      const pct = w.totHours > 0 ? ((h / w.totHours) * 100).toFixed(1) : '0.0';
      return `<div class="flex-between small" style="padding:5px 0;border-bottom:1px solid var(--border);">
        <span><span style="color:${m.color}">●</span> ${escapeHtml(m.name)}</span>
        <span class="mono">${h.toFixed(2)}h (${pct}%)</span>
      </div>`;
    }).join('');

    const flexPct = w.totHours > 0 ? ((w.flexHours / w.totHours) * 100).toFixed(1) : '0.0';

    document.getElementById('weeklyReportBody').innerHTML = `
      <div class="kpi-grid">
        <div class="hud-card kpi-card"><div class="kpi-label"><span>折算考勤</span></div><div class="kpi-val accent">${w.effectiveDays} 天</div><div class="kpi-foot">全勤 ${w.fullDays} · 半天 ${w.halfDays} · 请假 ${w.leaveDays}</div></div>
        <div class="hud-card kpi-card"><div class="kpi-label"><span>本周 Tot 总工时</span></div><div class="kpi-val">${w.totHours.toFixed(2)}h</div><div class="kpi-foot">日均 ${w.avgHours.toFixed(2)} 小时</div></div>
        <div class="hud-card kpi-card"><div class="kpi-label"><span>本周开会与机动</span></div><div class="kpi-val">${(w.moduleHours.meeting || 0).toFixed(1)}h</div><div class="kpi-foot">机动缓冲 ${w.flexHours.toFixed(1)}h (${flexPct}%)</div></div>
        <div class="hud-card kpi-card"><div class="kpi-label"><span>高频精神状态</span></div><div class="kpi-val" style="font-size:19px;">${escapeHtml(w.topMood)}</div><div class="kpi-foot">统计周期 ${w.range}</div></div>
      </div>
      <div class="dash-grid-equal">
        <div class="hud-card" style="background:var(--bg-card-2);">
          <div class="card-title mb-12">🧩 本周工时组成明细</div>
          ${modRowsHtml}
          <div class="flex-between small" style="padding:5px 0;">
            <span class="muted">● 未归类/机动时长</span>
            <span class="mono muted">${w.flexHours.toFixed(2)}h (${flexPct}%)</span>
          </div>
        </div>
        <div class="hud-card" style="background:var(--bg-card-2);">
          <div class="card-title mb-12">🗣️ 本周会议与奇闻摘要</div>
          <div class="small mb-12"><strong>会议足迹：</strong>${w.meetings.length ? escapeHtml(w.meetings.join('；')) : '无'}</div>
          <div class="small"><strong>太史公奇闻录：</strong>${w.anecdotes ? escapeHtml(w.anecdotes) : '本周平静无波'}</div>
        </div>
      </div>
    `;
  }

  function renderMonthlyAndSalary() {
    const dyn = getActiveDynasty();
    const mods = dyn.workModules || [];
    const sFields = dyn.salaryFields || [];
    const picker = document.getElementById('monthlyPicker');
    if (!picker.value) picker.value = todayStr().slice(0, 7);
    const monthKey = picker.value;

    const allMonths = buildMonthlyRows(dyn.id);
    const m = allMonths.find(x => x.monthKey === monthKey) || {
      monthKey, effectiveDays: 0, fullDays: 0, halfDays: 0, leaveDays: 0,
      totHours: 0, avgHours: 0, moduleHours: {}, flexHours: 0,
      salaryAmounts: {}, grossPay: 0, deductPay: 0, netPay: 0, hourlyWage: 0, note: ''
    };

    const modLines = mods.map(mod => {
      const val = m.moduleHours[mod.id] || 0;
      const pct = m.totHours > 0 ? ((val / m.totHours) * 100).toFixed(1) : '0.0';
      return `<div class="flex-between small" style="padding:6px 0;border-bottom:1px solid var(--border);">
        <span><span style="color:${mod.color}">●</span> ${escapeHtml(mod.name)}</span>
        <span class="mono">${val.toFixed(2)}h (${pct}%)</span>
      </div>`;
    }).join('');

    document.getElementById('monthlyWorkSummary').innerHTML = `
      <div class="field-row">
        <div class="hud-card" style="padding:10px 12px;background:var(--bg-card-2);">
          <div class="small muted">出勤折算</div>
          <div class="mono" style="font-size:18px;font-weight:700;color:var(--accent);">${m.effectiveDays} 天</div>
          <div class="small muted">全勤 ${m.fullDays} / 半天 ${m.halfDays} / 假 ${m.leaveDays}</div>
        </div>
        <div class="hud-card" style="padding:10px 12px;background:var(--bg-card-2);">
          <div class="small muted">本月 Tot 总工时</div>
          <div class="mono" style="font-size:18px;font-weight:700;">${m.totHours.toFixed(2)}h</div>
          <div class="small muted">日均 ${m.avgHours.toFixed(2)}h</div>
        </div>
      </div>
      <div class="card-title mb-12" style="font-size:13px;">工时组成统计</div>
      ${modLines}
      <div class="flex-between small" style="padding:6px 0;">
        <span class="muted">● 未归类/机动时长</span>
        <span class="mono muted">${m.flexHours.toFixed(2)}h</span>
      </div>
    `;

    // Salary Form
    const savedPayroll = appState.payrolls[`${dyn.id}::${monthKey}`];
    const sfWrap = document.getElementById('salaryFormFields');
    sfWrap.innerHTML = sFields.map(f => {
      const val = savedPayroll?.amounts?.[f.id] ?? '';
      return `
        <div class="field">
          <label>${escapeHtml(f.name)} (${f.sign < 0 ? '扣除项' : '收入项'})</label>
          <input type="number" step="0.01" class="input mono salary-field-input" data-sf-id="${f.id}" value="${val}" placeholder="0.00" />
        </div>`;
    }).join('');
    document.getElementById('salaryNoteInput').value = savedPayroll?.note || '';

    const refreshPayrollPreview = () => {
      const amounts = {};
      sFields.forEach(f => {
        const inp = document.querySelector(`.salary-field-input[data-sf-id="${f.id}"]`);
        amounts[f.id] = Number(inp?.value) || 0;
      });
      const totals = calcPayrollTotals({ amounts }, sFields);
      const hWage = m.totHours > 0 ? totals.net / m.totHours : 0;
      document.getElementById('salaryCalcBox').innerHTML = `
        <div class="flex-between small"><span>税前应发合计：</span><strong class="mono">¥${totals.gross.toFixed(2)}</strong></div>
        <div class="flex-between small"><span>扣款合计：</span><strong class="mono" style="color:var(--accent-2);">-¥${totals.deduct.toFixed(2)}</strong></div>
        <div class="flex-between mt-8"><span>实发到手工资：</span><strong class="mono" style="font-size:18px;color:var(--accent-3);">¥${totals.net.toFixed(2)}</strong></div>
        <div class="flex-between mt-8"><span>本月真实时薪 (${m.totHours.toFixed(1)}h)：</span><strong class="mono" style="font-size:18px;color:var(--accent);">¥${hWage.toFixed(2)}/h</strong></div>
      `;
    };
    sfWrap.querySelectorAll('.salary-field-input').forEach(inp => inp.addEventListener('input', refreshPayrollPreview));
    refreshPayrollPreview();

    // Year table
    const years = Array.from(new Set([Number(monthKey.slice(0, 4)), ...allMonths.map(x => Number(x.monthKey.slice(0, 4)))])).sort((a, b) => b - a);
    const ySel = document.getElementById('monthlyYearTableSelect');
    const curY = Number(ySel.value) || Number(monthKey.slice(0, 4));
    ySel.innerHTML = years.map(y => `<option value="${y}" ${y === curY ? 'selected' : ''}>${y} 年</option>`).join('');
    const yRows = buildMonthlyRows(dyn.id, Number(ySel.value));

    const tWrap = document.getElementById('monthlyOverviewTableWrap');
    if (!yRows.length) {
      tWrap.innerHTML = `<div class="muted small">该年份暂无月度记录</div>`;
    } else {
      tWrap.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th>月份</th><th>折算天</th><th>Tot工时</th><th>日均</th>
              ${mods.map(mod => `<th>${escapeHtml(mod.name)}</th>`).join('')}
              <th>税前应发</th><th>扣款</th><th>实发到手</th><th>真实时薪</th>
            </tr>
          </thead>
          <tbody>
            ${yRows.map(r => `
              <tr>
                <td class="mono">${r.monthKey}</td>
                <td class="mono">${r.effectiveDays}</td>
                <td class="mono" style="color:var(--accent);">${r.totHours.toFixed(2)}h</td>
                <td class="mono">${r.avgHours.toFixed(2)}h</td>
                ${mods.map(mod => `<td class="mono">${(r.moduleHours[mod.id] || 0).toFixed(1)}h</td>`).join('')}
                <td class="mono">¥${r.grossPay.toFixed(0)}</td>
                <td class="mono">¥${r.deductPay.toFixed(0)}</td>
                <td class="mono" style="color:var(--accent-3);font-weight:700;">¥${r.netPay.toFixed(2)}</td>
                <td class="mono" style="color:var(--accent);font-weight:700;">¥${r.hourlyWage.toFixed(2)}/h</td>
              </tr>`).join('')}
          </tbody>
        </table>`;
    }
  }

  function renderAnnualReport() {
    const dyn = getActiveDynasty();
    const mods = dyn.workModules || [];
    const recs = getDynastyRecords(dyn.id);
    const years = Array.from(new Set([Number(todayStr().slice(0, 4)), ...recs.map(r => Number(r.date.slice(0, 4)))])).sort((a, b) => b - a);
    const ySel = document.getElementById('annualYearSelect');
    const year = Number(ySel.value) || years[0];
    ySel.innerHTML = years.map(y => `<option value="${y}" ${y === year ? 'selected' : ''}>${y} 年</option>`).join('');

    const sum = buildAnnualSummary(dyn.id, year);
    document.getElementById('annualSummaryGrid').innerHTML = `
      <div class="kpi-grid">
        <div class="hud-card kpi-card"><div class="kpi-label"><span>全年累计出勤</span></div><div class="kpi-val accent">${sum.effectiveDays} 天</div><div class="kpi-foot">全勤 ${sum.fullDays} · 半天 ${sum.halfDays} · 请假 ${sum.leaveDays}</div></div>
        <div class="hud-card kpi-card"><div class="kpi-label"><span>全年 Tot 总工时</span></div><div class="kpi-val">${sum.totHours.toFixed(1)}h</div><div class="kpi-foot">出勤日均 ${sum.avgDailyHours.toFixed(2)}h</div></div>
        <div class="hud-card kpi-card"><div class="kpi-label"><span>全年实发总俸禄</span></div><div class="kpi-val good">¥${sum.netPay.toFixed(2)}</div><div class="kpi-foot">税前 ¥${sum.grossPay.toFixed(0)} · 扣款 ¥${sum.deductPay.toFixed(0)}</div></div>
        <div class="hud-card kpi-card"><div class="kpi-label"><span>全年平均真实时薪</span></div><div class="kpi-val accent">¥${sum.avgHourlyWage.toFixed(2)}/h</div><div class="kpi-foot">主旋律：${escapeHtml(sum.topMood)}</div></div>
      </div>
      <div class="small muted">工时构成：${mods.map(m => `${escapeHtml(m.name)} ${(sum.moduleHours[m.id] || 0).toFixed(1)}h`).join(' · ')} · 机动 ${sum.flexHours.toFixed(1)}h</div>
    `;

    // Highlights
    const hlKey = `${dyn.id}::${year}`;
    const list = appState.annualHighlights[hlKey] || [];
    const hlWrap = document.getElementById('annualHighlightsList');
    if (!list.length) {
      hlWrap.innerHTML = `<div class="muted small">暂无年度大事记，可在起居录里点击「⭐ 收入年度大事记」或点右上角手动新增。</div>`;
    } else {
      hlWrap.innerHTML = list.map((h, i) => `
        <div class="anecdote-item">
          <div class="flex-between small" style="margin-bottom:4px;">
            <strong style="color:var(--accent);">NO.${i + 1} · ${escapeHtml(h.title)}</strong>
            <div class="flex-gap">
              <span class="mono muted">${escapeHtml(h.date)}</span>
              <button class="btn btn-danger btn-sm del-hl-btn" data-hl-id="${h.id}">✕</button>
            </div>
          </div>
          <div class="small">${escapeHtml(h.comment)}</div>
        </div>
      `).join('');
      hlWrap.querySelectorAll('.del-hl-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          appState.annualHighlights[hlKey] = (appState.annualHighlights[hlKey] || []).filter(x => x.id !== btn.dataset.hlId);
          saveState();
          renderAnnualReport();
        });
      });
    }

    // Cross dynasty comparison
    const comp = buildAllDynastiesComparison();
    document.getElementById('crossDynastyTableWrap').innerHTML = `
      <table class="data-table">
        <thead><tr><th>朝代</th><th>公司 / 岗位</th><th>记录天</th><th>总工时</th><th>实发总计</th><th>真实时薪</th></tr></thead>
        <tbody>
          ${comp.map(d => `
            <tr>
              <td><strong>${escapeHtml(d.title)}</strong></td>
              <td class="small">${escapeHtml(d.company)} · ${escapeHtml(d.role)}</td>
              <td class="mono">${d.daysCount}</td>
              <td class="mono">${d.totHours.toFixed(1)}h</td>
              <td class="mono">¥${d.netPay.toFixed(0)}</td>
              <td class="mono" style="color:var(--accent);font-weight:700;">¥${d.hourlyWage.toFixed(2)}/h</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  // Dynasty Customization View
  let draftModules = [];
  let draftSalaryFields = [];

  function renderDynastyView() {
    const dyn = getActiveDynasty();
    document.getElementById('dynTitleInput').value = dyn.title || '';
    document.getElementById('dynCompanyInput').value = dyn.company || '';
    document.getElementById('dynRoleInput').value = dyn.role || '';
    document.getElementById('dynStartInput').value = dyn.startDate || '';
    document.getElementById('dynEndInput').value = dyn.endDate || '';

    draftModules = JSON.parse(JSON.stringify(dyn.workModules || []));
    draftSalaryFields = JSON.parse(JSON.stringify(dyn.salaryFields || []));
    renderDynastySubEditors();

    const comp = buildAllDynastiesComparison();
    const listWrap = document.getElementById('dynastyCardsList');
    listWrap.innerHTML = comp.map(d => `
      <div class="anecdote-item" data-switch-dyn="${d.id}" style="${d.id === dyn.id ? 'border-color:var(--accent);box-shadow:var(--glow);' : ''}">
        <div class="flex-between">
          <strong>${d.id === dyn.id ? '👑 ' : ''}${escapeHtml(d.title)}</strong>
          <span class="tag-badge">${d.id === dyn.id ? '当前在朝' : '点击切换'}</span>
        </div>
        <div class="small muted mt-8">${escapeHtml(d.company)} · ${escapeHtml(d.role)} · ${d.startDate || '?'} ~ ${d.endDate || '至今'}</div>
        <div class="small mono mt-8">已记 ${d.daysCount} 天 · ${d.totHours.toFixed(1)}h · 真实时薪 ¥${d.hourlyWage.toFixed(2)}/h</div>
      </div>`).join('');

    listWrap.querySelectorAll('[data-switch-dyn]').forEach(el => {
      el.addEventListener('click', () => {
        appState.activeDynastyId = el.getAttribute('data-switch-dyn');
        saveState();
        renderHeaderControls();
        renderDynastyView();
        showToast(`👑 已切换至「${getActiveDynasty().title}」`);
      });
    });
  }

  function renderDynastySubEditors() {
    const mWrap = document.getElementById('workModulesEditor');
    mWrap.innerHTML = draftModules.map((m, idx) => `
      <div class="meeting-row" style="grid-template-columns:1fr 64px 36px;margin-bottom:6px;">
        <input type="text" class="input dm-name" data-idx="${idx}" value="${escapeHtml(m.name)}" placeholder="模块名" />
        <input type="color" class="input dm-color" data-idx="${idx}" value="${m.color || '#eab338'}" style="padding:2px;height:36px;" />
        <button type="button" class="btn btn-danger btn-sm dm-del" data-idx="${idx}">✕</button>
      </div>`).join('');
    mWrap.querySelectorAll('.dm-name').forEach(el => el.addEventListener('input', () => { draftModules[el.dataset.idx].name = el.value; }));
    mWrap.querySelectorAll('.dm-color').forEach(el => el.addEventListener('input', () => { draftModules[el.dataset.idx].color = el.value; }));
    mWrap.querySelectorAll('.dm-del').forEach(el => el.addEventListener('click', () => {
      if (draftModules.length <= 1) { showToast('至少保留 1 个工时模块'); return; }
      draftModules.splice(Number(el.dataset.idx), 1);
      renderDynastySubEditors();
    }));

    const sWrap = document.getElementById('salaryFieldsEditor');
    sWrap.innerHTML = draftSalaryFields.map((f, idx) => `
      <div class="meeting-row" style="grid-template-columns:1fr 90px 36px;margin-bottom:6px;">
        <input type="text" class="input sf-name" data-idx="${idx}" value="${escapeHtml(f.name)}" placeholder="薪资项名称" />
        <select class="input sf-sign" data-idx="${idx}">
          <option value="1" ${f.sign >= 0 ? 'selected' : ''}>+ 收入</option>
          <option value="-1" ${f.sign < 0 ? 'selected' : ''}>- 扣款</option>
        </select>
        <button type="button" class="btn btn-danger btn-sm sf-del" data-idx="${idx}">✕</button>
      </div>`).join('');
    sWrap.querySelectorAll('.sf-name').forEach(el => el.addEventListener('input', () => { draftSalaryFields[el.dataset.idx].name = el.value; }));
    sWrap.querySelectorAll('.sf-sign').forEach(el => el.addEventListener('change', () => { draftSalaryFields[el.dataset.idx].sign = Number(el.value); }));
    sWrap.querySelectorAll('.sf-del').forEach(el => el.addEventListener('click', () => {
      if (draftSalaryFields.length <= 1) { showToast('至少保留 1 个薪资项'); return; }
      draftSalaryFields.splice(Number(el.dataset.idx), 1);
      renderDynastySubEditors();
    }));
  }

  // Vault View & Sync Engines
  function renderVaultView() {
    document.getElementById('gistProviderSelect').value = syncConfig.gistProvider || 'gitee';
    document.getElementById('gistTokenInput').value = syncConfig.gistToken || '';
    document.getElementById('gistIdInput').value = syncConfig.gistId || '';
    document.getElementById('syncPasswordInput').value = syncConfig.syncPassword || '';
    document.getElementById('webdavUrlInput').value = syncConfig.webdavUrl || '';
    document.getElementById('webdavProxyInput').value = syncConfig.webdavProxy || '';
    document.getElementById('webdavUserInput').value = syncConfig.webdavUser || '';
    document.getElementById('webdavPassInput').value = syncConfig.webdavPass || '';
    updateCryptoBadge();
    refreshLocalFolderStatusText();
  }

  function updateCryptoBadge() {
    const badge = document.getElementById('cryptoStatusBadge');
    if (!badge) return;
    const hasPwd = !!((document.getElementById('syncPasswordInput')?.value ?? syncConfig.syncPassword ?? '').trim());
    badge.textContent = hasPwd ? '🔒 AES-256 加密锁已开启' : '🔓 未设加密密码（建议设置）';
  }

  function refreshLocalFolderStatusText() {
    const el = document.getElementById('localFolderStatus');
    if (!el) return;
    if (localDirHandle) {
      el.textContent = `✅ 已绑定同步文件夹：「${localDirHandle.name}」/ ${FOLDER_FILE_NAME}（保存记录时自动直写）`;
      el.style.color = 'var(--accent-3)';
    } else if (!('showDirectoryPicker' in window)) {
      el.textContent = '当前浏览器不支持文件夹直写 API，请使用一键导出 Excel / JSON 或下方 Gist 跨端同步';
    } else {
      el.textContent = '未绑定本地同步文件夹（点击上方按钮选择你的阿里云盘 / 坚果云同步目录）';
    }
  }

  // IndexedDB persistence for FileSystemDirectoryHandle
  function openHandleDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('worker_annals_handles', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('handles');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveDirHandle(handle) {
    try {
      const db = await openHandleDB();
      const tx = db.transaction('handles', 'readwrite');
      tx.objectStore('handles').put(handle, 'syncDir');
    } catch (e) {}
  }

  async function restoreDirHandle() {
    if (!('showDirectoryPicker' in window)) return;
    try {
      const db = await openHandleDB();
      const tx = db.transaction('handles', 'readonly');
      const req = tx.objectStore('handles').get('syncDir');
      req.onsuccess = async () => {
        if (req.result) {
          const perm = await req.result.queryPermission({ mode: 'readwrite' });
          if (perm === 'granted') {
            localDirHandle = req.result;
            refreshLocalFolderStatusText();
            updateSyncBadge('同步盘已连', true);
          }
        }
      };
    } catch (e) {}
  }

  async function bindLocalSyncFolder() {
    if (!('showDirectoryPicker' in window)) {
      showToast('当前浏览器不支持文件夹直写，请用电脑 Chrome / Edge');
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      localDirHandle = handle;
      await saveDirHandle(handle);
      refreshLocalFolderStatusText();
      await writeLocalSyncFolder(false);
      updateSyncBadge('同步盘已连', true);
    } catch (e) {
      if (e.name !== 'AbortError') showToast('绑定取消或失败：' + e.message);
    }
  }

  async function writeLocalSyncFolder(silent) {
    if (!localDirHandle) {
      if (!silent) showToast('请先绑定同步文件夹');
      return;
    }
    const perm = await localDirHandle.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') throw new Error('无写入权限');
    const fileHandle = await localDirHandle.getFileHandle(FOLDER_FILE_NAME, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(appState, null, 2));
    await writable.close();
    if (!silent) showToast(`✅ 已写入同步盘：${FOLDER_FILE_NAME}`);
  }

  async function readLocalSyncFolder() {
    if (!localDirHandle) { showToast('请先绑定同步文件夹'); return; }
    const perm = await localDirHandle.requestPermission({ mode: 'read' });
    if (perm !== 'granted') throw new Error('无读取权限');
    const fileHandle = await localDirHandle.getFileHandle(FOLDER_FILE_NAME);
    const file = await fileHandle.getFile();
    const remote = JSON.parse(await file.text());
    mergeRemoteState(remote);
    saveState(false);
    renderAll();
    showToast('✅ 已从同步盘合并最新史料');
  }

  // Smart Last-Write-Wins Merge
  function mergeRemoteState(remote) {
    if (!remote || !Array.isArray(remote.dynasties)) throw new Error('数据格式无效');
    if (appState.isDemo && !remote.isDemo) {
      appState = remote;
      return;
    }
    if (!appState.isDemo && remote.isDemo) return;

    // Merge dynasties
    const dynMap = Object.fromEntries(appState.dynasties.map(d => [d.id, d]));
    remote.dynasties.forEach(rd => {
      if (!dynMap[rd.id] || (rd.updatedAt || 0) > (dynMap[rd.id].updatedAt || 0)) {
        dynMap[rd.id] = rd;
      }
    });
    appState.dynasties = Object.values(dynMap);

    // Merge records
    Object.entries(remote.records || {}).forEach(([k, rr]) => {
      const lr = appState.records[k];
      if (!lr || (rr.updatedAt || 0) > (lr.updatedAt || 0)) {
        appState.records[k] = rr;
      }
    });

    // Merge payrolls
    Object.entries(remote.payrolls || {}).forEach(([k, rp]) => {
      const lp = appState.payrolls[k];
      if (!lp || (rp.updatedAt || 0) > (lp.updatedAt || 0)) {
        appState.payrolls[k] = rp;
      }
    });

    // Merge highlights
    Object.entries(remote.annualHighlights || {}).forEach(([k, list]) => {
      const cur = appState.annualHighlights[k] || [];
      const hMap = Object.fromEntries(cur.map(x => [x.id, x]));
      (list || []).forEach(x => { if (!hMap[x.id]) hMap[x.id] = x; });
      appState.annualHighlights[k] = Object.values(hMap);
    });
  }

  function updateSyncBadge(text, ok) {
    const lbl = document.getElementById('syncLabel');
    const dot = document.getElementById('syncDot');
    if (lbl) lbl.textContent = text;
    if (dot) dot.style.background = ok ? 'var(--accent-3)' : 'var(--badge-live)';
  }

  // Gist Sync (with End-to-End AES-256 Encryption)
  async function createPrivateGist() {
    syncConfig.gistProvider = document.getElementById('gistProviderSelect').value;
    syncConfig.gistToken = document.getElementById('gistTokenInput').value.trim();
    syncConfig.syncPassword = document.getElementById('syncPasswordInput').value.trim();
    saveSyncConfig();
    updateCryptoBadge();
    if (!syncConfig.gistToken) { showToast('请先输入私人令牌 (Token)'); return; }

    const encryptedStr = await encryptPayload(appState, syncConfig.syncPassword);
    const isGitee = syncConfig.gistProvider === 'gitee';
    const url = isGitee ? 'https://gitee.com/api/v5/gists' : 'https://api.github.com/gists';
    const headers = { 'Content-Type': 'application/json' };
    if (!isGitee) headers.Authorization = `Bearer ${syncConfig.gistToken}`;
    const body = {
      description: '《打工人本纪》个人数据中心私有同步库',
      public: false,
      files: { [GIST_FILENAME]: { content: encryptedStr } }
    };
    if (isGitee) body.access_token = syncConfig.gistToken;

    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    syncConfig.gistId = data.id;
    document.getElementById('gistIdInput').value = data.id;
    saveSyncConfig();
    updateSyncBadge(syncConfig.syncPassword ? '🔒 Gist 已加密连通' : 'Gist 已连通', true);
    showToast(syncConfig.syncPassword ? '🔒 加密私有 Gist 创建并同步成功！' : '✨ 私有 Gist 创建并同步成功！');
  }

  async function syncGist(showFeedback) {
    syncConfig.gistProvider = document.getElementById('gistProviderSelect')?.value || syncConfig.gistProvider;
    syncConfig.gistToken = (document.getElementById('gistTokenInput')?.value ?? syncConfig.gistToken).trim();
    syncConfig.gistId = (document.getElementById('gistIdInput')?.value ?? syncConfig.gistId).trim();
    syncConfig.syncPassword = (document.getElementById('syncPasswordInput')?.value ?? syncConfig.syncPassword ?? '').trim();
    saveSyncConfig();
    updateCryptoBadge();

    if (!syncConfig.gistToken || !syncConfig.gistId) {
      if (showFeedback) showToast('请先填写 Token 和 Gist ID');
      return;
    }
    const isGitee = syncConfig.gistProvider === 'gitee';
    const getUrl = isGitee
      ? `https://gitee.com/api/v5/gists/${encodeURIComponent(syncConfig.gistId)}?access_token=${encodeURIComponent(syncConfig.gistToken)}&_t=${Date.now()}`
      : `https://api.github.com/gists/${encodeURIComponent(syncConfig.gistId)}?_t=${Date.now()}`;
    const headers = isGitee ? {} : { Authorization: `Bearer ${syncConfig.gistToken}` };

    const getRes = await fetch(getUrl, { headers });
    if (!getRes.ok) throw new Error('拉取失败 HTTP ' + getRes.status);
    const gistObj = await getRes.json();
    const content = gistObj?.files?.[GIST_FILENAME]?.content;
    if (content) {
      const remoteObj = await decryptPayload(content, syncConfig.syncPassword);
      mergeRemoteState(remoteObj);
      saveState(false);
    }

    const encryptedStr = await encryptPayload(appState, syncConfig.syncPassword);
    const patchUrl = isGitee
      ? `https://gitee.com/api/v5/gists/${encodeURIComponent(syncConfig.gistId)}`
      : `https://api.github.com/gists/${encodeURIComponent(syncConfig.gistId)}`;
    const patchHeaders = { 'Content-Type': 'application/json' };
    if (!isGitee) patchHeaders.Authorization = `Bearer ${syncConfig.gistToken}`;
    const patchBody = { files: { [GIST_FILENAME]: { content: encryptedStr } } };
    if (isGitee) patchBody.access_token = syncConfig.gistToken;

    const patchRes = await fetch(patchUrl, { method: 'PATCH', headers: patchHeaders, body: JSON.stringify(patchBody) });
    if (!patchRes.ok) throw new Error('推送失败 HTTP ' + patchRes.status);

    syncConfig.lastSyncAt = Date.now();
    saveSyncConfig();
    updateSyncBadge(syncConfig.syncPassword ? '🔒 云端已加密同步' : '云端已同步', true);
    renderAll();
    if (showFeedback) showToast(syncConfig.syncPassword ? '🔒 AES-256 加密双向同步完成' : '🔄 Gist 双向合并同步完成');
  }

  // WebDAV Client (supports optional CORS proxy prefix for Jianguoyun + AES-256)
  async function webdavAction(mode) {
    syncConfig.webdavUrl = document.getElementById('webdavUrlInput').value.trim();
    syncConfig.webdavProxy = document.getElementById('webdavProxyInput').value.trim();
    syncConfig.webdavUser = document.getElementById('webdavUserInput').value.trim();
    syncConfig.webdavPass = document.getElementById('webdavPassInput').value;
    syncConfig.syncPassword = (document.getElementById('syncPasswordInput')?.value ?? syncConfig.syncPassword ?? '').trim();
    saveSyncConfig();

    if (!syncConfig.webdavUrl) { showToast('请先填写 WebDAV 文件 URL'); return; }
    const targetUrl = syncConfig.webdavProxy
      ? `${syncConfig.webdavProxy}${encodeURIComponent(syncConfig.webdavUrl)}`
      : syncConfig.webdavUrl;
    const auth = 'Basic ' + btoa(unescape(encodeURIComponent(`${syncConfig.webdavUser}:${syncConfig.webdavPass}`)));

    try {
      if (mode === 'push') {
        const bodyStr = await encryptPayload(appState, syncConfig.syncPassword);
        const res = await fetch(targetUrl, {
          method: 'PUT',
          headers: { Authorization: auth, 'Content-Type': 'application/json; charset=utf-8' },
          body: bodyStr
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        updateSyncBadge('WebDAV 已同步', true);
        showToast('⬆️ 已成功上传至 WebDAV');
      } else {
        const res = await fetch(targetUrl, {
          method: 'GET',
          headers: { Authorization: auth }
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const remote = await decryptPayload(await res.text(), syncConfig.syncPassword);
        mergeRemoteState(remote);
        saveState(false);
        renderAll();
        updateSyncBadge('WebDAV 已同步', true);
        showToast('⬇️ 已从 WebDAV 拉取并合并');
      }
    } catch (e) {
      showToast(e.message.includes('密码') ? e.message : 'WebDAV 请求受阻：直连坚果云需填入 Cloudflare CORS 代理地址，或直接使用 Gist 同步');
    }
  }

  // Trigger Excel Export
  async function triggerExcelExport() {
    try {
      const dyn = getActiveDynasty();
      const recs = getDynastyRecords(dyn.id).map(r => ({
        ...r,
        weekday: getWeekdayCN(r.date),
        weekKey: getISOWeekInfo(r.date).weekKey,
        monthKey: r.date.slice(0, 7),
        meetingSummary: (r.meetings || []).map(m => `${m.title}(${m.hours}h)`).join('、')
      }));
      const curYear = Number(todayStr().slice(0, 4));
      const blob = await window.WorkerAnnalsXlsx.exportWorkerAnnalsXlsx({
        dynasty: dyn,
        records: recs,
        weeklyRows: buildWeeklyRows(dyn.id),
        monthlyRows: buildMonthlyRows(dyn.id),
        annualSummary: buildAnnualSummary(dyn.id, curYear),
        highlights: appState.annualHighlights[`${dyn.id}::${curYear}`] || [],
        allDynastiesComparison: buildAllDynastiesComparison()
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `打工人本纪_${dyn.company || dyn.title}_${todayStr()}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('📊 标准 5-Sheet Excel (.xlsx) 已导出！');
    } catch (err) {
      showToast('导出失败：' + err.message);
    }
  }

  function renderAll() {
    renderHeaderControls();
    const activeTab = document.querySelector('#desktopTabs .nav-tab.active')?.getAttribute('data-view') || 'dashboard';
    if (activeTab === 'dashboard') renderDashboard();
    if (activeTab === 'daily') renderDailyView();
    if (activeTab === 'reports') renderReportsView();
    if (activeTab === 'dynasty') renderDynastyView();
    if (activeTab === 'vault') renderVaultView();
  }

  // Bind All Events
  function initEvents() {
    // Nav switching
    document.querySelectorAll('#desktopTabs .nav-tab, #mobileTabs button').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
    });

    document.getElementById('syncStatusPill').addEventListener('click', () => switchView('vault'));
    document.getElementById('jumpTodayLogBtn').addEventListener('click', () => {
      currentEditDate = todayStr();
      switchView('daily');
    });
    document.getElementById('dashGotoAnecdoteBtn').addEventListener('click', () => switchView('daily'));

    // Dynasty switch
    document.getElementById('dynastySelect').addEventListener('change', (e) => {
      appState.activeDynastyId = e.target.value;
      saveState();
      renderAll();
      showToast(`👑 已切换至「${getActiveDynasty().title}」`);
    });

    // Theme toggle cycle: auto -> imperial -> cyber -> auto
    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      const order = ['auto', 'imperial', 'cyber'];
      const next = order[(order.indexOf(appState.themeMode || 'auto') + 1) % order.length];
      appState.themeMode = next;
      saveState(false);
      applyTheme();
      renderAll();
    });

    // Clear demo data
    document.getElementById('clearDemoBtn').addEventListener('click', () => {
      if (!confirm('确认清空示范数据，正式开启你自己的《打工人本纪》吗？')) return;
      appState = buildEmptyState();
      saveState();
      renderAll();
      showToast('📜 演示数据已清卷，正式开启你的《打工人本纪》！');
    });

    // Dashboard punches & year change
    document.querySelectorAll('.punch-btn').forEach(btn => {
      btn.addEventListener('click', () => quickPunch(btn.getAttribute('data-punch')));
    });
    document.getElementById('dashYearSelect').addEventListener('change', renderDashboard);

    // Quick Excel export
    document.getElementById('quickExportXlsxBtn').addEventListener('click', triggerExcelExport);
    document.getElementById('vaultExportXlsxBtn').addEventListener('click', triggerExcelExport);
    document.getElementById('exportAnnualXlsxBtn').addEventListener('click', triggerExcelExport);

    // Daily log navigation & controls
    document.getElementById('logDateInput').addEventListener('change', (e) => {
      if (e.target.value) { currentEditDate = e.target.value; renderDailyView(); }
    });
    document.getElementById('prevDayBtn').addEventListener('click', () => {
      currentEditDate = addDays(currentEditDate, -1); renderDailyView();
    });
    document.getElementById('nextDayBtn').addEventListener('click', () => {
      currentEditDate = addDays(currentEditDate, 1); renderDailyView();
    });
    document.getElementById('todayDayBtn').addEventListener('click', () => {
      currentEditDate = todayStr(); renderDailyView();
    });

    document.querySelectorAll('[data-now]').forEach(btn => {
      btn.addEventListener('click', () => {
        const map = { morningIn: 'inMorning', lunchOut: 'inLunchOut', afternoonIn: 'inAfternoonIn', eveningOut: 'inEveningOut' };
        const inp = document.getElementById(map[btn.getAttribute('data-now')]);
        if (inp) { inp.value = nowTimeStr(); refreshDailyCalcPreview(); }
      });
    });

    ['inMorning', 'inLunchOut', 'inAfternoonIn', 'inEveningOut', 'inTotOverride'].forEach(id => {
      document.getElementById(id).addEventListener('input', refreshDailyCalcPreview);
    });

    document.getElementById('addMeetingBtn').addEventListener('click', () => {
      currentDraftMeetings.push({ title: '', hours: 0.5 });
      renderDraftMeetings();
      syncMeetingHoursToModule();
    });

    document.getElementById('saveDayBtn').addEventListener('click', saveCurrentDayRecord);

    document.getElementById('deleteDayBtn').addEventListener('click', () => {
      const dyn = getActiveDynasty();
      const id = `${dyn.id}::${currentEditDate}`;
      if (!appState.records[id]) { showToast('当日暂无记录可删'); return; }
      if (!confirm(`确定删除 ${currentEditDate} 的起居记录吗？`)) return;
      delete appState.records[id];
      saveState();
      renderDailyView();
      showToast('🗑️ 已删除当日记录');
    });

    document.getElementById('pinHighlightBtn').addEventListener('click', () => {
      const dyn = getActiveDynasty();
      const dt = document.getElementById('logDateInput').value || currentEditDate;
      const year = dt.slice(0, 4);
      const hlKey = `${dyn.id}::${year}`;
      const anecdote = document.getElementById('inAnecdote').value.trim();
      const title = prompt('给这条年度大事记拟个史书标题：', anecdote ? anecdote.slice(0, 18) : `${dt} 大事件`);
      if (!title) return;
      if (!appState.annualHighlights[hlKey]) appState.annualHighlights[hlKey] = [];
      appState.annualHighlights[hlKey].push({
        id: 'hl_' + Date.now(),
        date: dt,
        title: title.trim(),
        comment: anecdote || '史官钦定年度大事记'
      });
      saveState();
      showToast('⭐ 已收入年度十大事记！');
    });

    document.getElementById('searchAnecdoteInput').addEventListener('input', renderHistoryFiltersAndList);
    document.getElementById('filterAttSelect').addEventListener('change', renderHistoryFiltersAndList);
    document.getElementById('filterMoodSelect').addEventListener('change', renderHistoryFiltersAndList);

    // Report subtabs
    document.querySelectorAll('#reportSubtabs .chip-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        currentReportTab = btn.getAttribute('data-rtab');
        renderReportsView();
      });
    });

    document.getElementById('weeklySelect').addEventListener('change', renderWeeklyReport);
    document.getElementById('copyWeeklyReportBtn').addEventListener('click', () => {
      const dyn = getActiveDynasty();
      const weeks = buildWeeklyRows(dyn.id);
      const w = weeks.find(x => x.weekKey === document.getElementById('weeklySelect').value);
      if (!w) return;
      const modText = (dyn.workModules || []).map(m => `- ${m.name}：${(w.moduleHours[m.id] || 0).toFixed(2)}h`).join('\n');
      const text = `【《打工人本纪》周报奏折 · ${w.weekKey} (${w.range})】\n朝代：${dyn.title}\n出勤：折算 ${w.effectiveDays} 天（全勤 ${w.fullDays} / 半天 ${w.halfDays} / 请假 ${w.leaveDays}）\n总工时：${w.totHours.toFixed(2)}h（日均 ${w.avgHours.toFixed(2)}h）\n工时分布：\n${modText}\n- 机动缓冲：${w.flexHours.toFixed(2)}h\n精神状态：${w.topMood}\n奇闻逸事：${w.anecdotes || '无'}`;
      navigator.clipboard?.writeText(text).then(() => showToast('📋 已复制周报奏折！')).catch(() => showToast('复制失败，请手动选中复制'));
    });

    document.getElementById('monthlyPicker').addEventListener('change', renderMonthlyAndSalary);
    document.getElementById('monthlyYearTableSelect').addEventListener('change', renderMonthlyAndSalary);
    document.getElementById('annualYearSelect').addEventListener('change', renderAnnualReport);

    document.getElementById('saveSalaryBtn').addEventListener('click', () => {
      const dyn = getActiveDynasty();
      const sFields = dyn.salaryFields || [];
      const month = document.getElementById('monthlyPicker').value || todayStr().slice(0, 7);
      const amounts = {};
      sFields.forEach(f => {
        const inp = document.querySelector(`.salary-field-input[data-sf-id="${f.id}"]`);
        amounts[f.id] = Number(inp?.value) || 0;
      });
      appState.payrolls[`${dyn.id}::${month}`] = {
        id: `${dyn.id}::${month}`,
        dynastyId: dyn.id,
        month,
        amounts,
        note: document.getElementById('salaryNoteInput').value.trim(),
        updatedAt: Date.now()
      };
      saveState();
      renderMonthlyAndSalary();
      showToast(`🪙 已保存 ${month} 俸禄账本`);
    });

    document.getElementById('addManualHighlightBtn').addEventListener('click', () => {
      const dyn = getActiveDynasty();
      const year = document.getElementById('annualYearSelect').value || todayStr().slice(0, 4);
      const title = prompt('输入大事记标题：');
      if (!title) return;
      const comment = prompt('史官批注（可选）：', '') || '';
      const hlKey = `${dyn.id}::${year}`;
      if (!appState.annualHighlights[hlKey]) appState.annualHighlights[hlKey] = [];
      appState.annualHighlights[hlKey].push({
        id: 'hl_' + Date.now(),
        date: todayStr(),
        title: title.trim(),
        comment: comment.trim()
      });
      saveState();
      renderAnnualReport();
    });

    // Dynasty editing & creation
    document.getElementById('addWorkModuleBtn').addEventListener('click', () => {
      draftModules.push({ id: 'mod_' + Date.now(), name: '新模块', color: '#38bdf8' });
      renderDynastySubEditors();
    });
    document.getElementById('addSalaryFieldBtn').addEventListener('click', () => {
      draftSalaryFields.push({ id: 'sf_' + Date.now(), name: '新津贴项', sign: 1 });
      renderDynastySubEditors();
    });
    document.getElementById('saveDynastyBtn').addEventListener('click', () => {
      const dyn = getActiveDynasty();
      dyn.title = document.getElementById('dynTitleInput').value.trim() || dyn.title;
      dyn.company = document.getElementById('dynCompanyInput').value.trim();
      dyn.role = document.getElementById('dynRoleInput').value.trim();
      dyn.startDate = document.getElementById('dynStartInput').value;
      dyn.endDate = document.getElementById('dynEndInput').value;
      dyn.workModules = draftModules.filter(m => m.name && m.name.trim());
      dyn.salaryFields = draftSalaryFields.filter(f => f.name && f.name.trim());
      dyn.updatedAt = Date.now();
      saveState();
      renderAll();
      showToast('👑 已更新本朝典制配置');
    });

    document.getElementById('newDynastyBtn').addEventListener('click', () => {
      const name = prompt('恭喜高升/跳槽！给新朝代起个名字（例如：第二朝 · 新公司）：');
      if (!name) return;
      const newId = 'dyn_' + Date.now();
      appState.dynasties.push({
        id: newId,
        title: name.trim(),
        company: name.trim(),
        role: '新岗位',
        startDate: todayStr(),
        endDate: '',
        workModules: JSON.parse(JSON.stringify(DEFAULT_MODULES)),
        salaryFields: JSON.parse(JSON.stringify(DEFAULT_SALARY_FIELDS)),
        updatedAt: Date.now()
      });
      appState.activeDynastyId = newId;
      saveState();
      renderAll();
      showToast(`✨ 新朝「${name.trim()}」已开基立业！`);
    });

    // Vault actions
    document.getElementById('bindSyncFolderBtn').addEventListener('click', bindLocalSyncFolder);
    document.getElementById('writeSyncFolderNowBtn').addEventListener('click', () => writeLocalSyncFolder(false).catch(e => showToast(e.message)));
    document.getElementById('readSyncFolderNowBtn').addEventListener('click', () => readLocalSyncFolder().catch(e => showToast(e.message)));

    document.getElementById('exportJsonBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `打工人本纪_全量备份_${todayStr()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('📦 JSON 全量备份已下载（可直接存进阿里云盘/坚果云）');
    });

    document.getElementById('importJsonInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const remote = JSON.parse(await file.text());
        mergeRemoteState(remote);
        saveState();
        renderAll();
        showToast('📥 JSON 数据导入并合并成功！');
      } catch (err) {
        showToast('导入失败：' + err.message);
      }
      e.target.value = '';
    });

    document.getElementById('gistCreateBtn').addEventListener('click', () => {
      createPrivateGist().catch(e => showToast('创建失败：' + e.message));
    });
    document.getElementById('gistSyncNowBtn').addEventListener('click', () => {
      syncGist(true).catch(e => showToast('同步失败：' + e.message));
    });
    document.getElementById('syncPasswordInput').addEventListener('input', () => {
      syncConfig.syncPassword = document.getElementById('syncPasswordInput').value.trim();
      saveSyncConfig();
      updateCryptoBadge();
    });
    document.getElementById('exportPairCodeBtn').addEventListener('click', () => {
      const token = document.getElementById('gistTokenInput').value.trim();
      const gistId = document.getElementById('gistIdInput').value.trim();
      const provider = document.getElementById('gistProviderSelect').value;
      const pwd = document.getElementById('syncPasswordInput').value.trim();
      if (!token || !gistId) { showToast('请先填写 Token 和 Gist ID'); return; }
      const code = 'WA1-' + btoa(unescape(encodeURIComponent(JSON.stringify({ p: provider, t: token, g: gistId, k: pwd }))));
      navigator.clipboard?.writeText(code).then(() => showToast('🔑 WA1- 配对码（含加密锁）已复制，请妥善保管！'));
    });
    document.getElementById('importPairCodeBtn').addEventListener('click', () => {
      const raw = document.getElementById('pairCodeInput').value.trim();
      if (!raw.startsWith('WA1-')) { showToast('配对码需以 WA1- 开头'); return; }
      try {
        const obj = JSON.parse(decodeURIComponent(escape(atob(raw.slice(4)))));
        syncConfig.gistProvider = obj.p || 'gitee';
        syncConfig.gistToken = obj.t || '';
        syncConfig.gistId = obj.g || '';
        if (obj.k !== undefined) syncConfig.syncPassword = obj.k || '';
        saveSyncConfig();
        renderVaultView();
        syncGist(true).catch(e => showToast('同步失败：' + e.message));
      } catch (e) {
        showToast('配对码解析失败');
      }
    });

    document.getElementById('saveWebdavBtn').addEventListener('click', () => {
      syncConfig.webdavUrl = document.getElementById('webdavUrlInput').value.trim();
      syncConfig.webdavProxy = document.getElementById('webdavProxyInput').value.trim();
      syncConfig.webdavUser = document.getElementById('webdavUserInput').value.trim();
      syncConfig.webdavPass = document.getElementById('webdavPassInput').value;
      saveSyncConfig();
      showToast('💾 WebDAV 配置已保存');
    });
    document.getElementById('copyWorkerCodeBtn').addEventListener('click', () => {
      const code = `export default {
  async fetch(request) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,PUT,POST,DELETE,PROPFIND,MKCOL,OPTIONS",
      "Access-Control-Allow-Headers": "Authorization,Content-Type,Depth",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const target = new URL(request.url).searchParams.get("url");
    if (!target || !target.startsWith("https://dav.jianguoyun.com/")) {
      return new Response("Allowed only for Jianguoyun WebDAV", { status: 403, headers: cors });
    }
    const resp = await fetch(target, {
      method: request.method,
      headers: { Authorization: request.headers.get("Authorization") || "", "Content-Type": request.headers.get("Content-Type") || "application/json" },
      body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
    });
    const out = new Response(resp.body, resp);
    Object.entries(cors).forEach(([k, v]) => out.headers.set(k, v));
    return out;
  }
};`;
      navigator.clipboard?.writeText(code).then(() => showToast('📋 18行 Cloudflare Worker 代理代码已复制！'));
    });
    document.getElementById('webdavPushBtn').addEventListener('click', () => webdavAction('push'));
    document.getElementById('webdavPullBtn').addEventListener('click', () => webdavAction('pull'));

    // Resize redraw charts
    window.addEventListener('resize', () => {
      const activeTab = document.querySelector('#desktopTabs .nav-tab.active')?.getAttribute('data-view');
      if (activeTab === 'dashboard') renderDashboard();
    });
  }

  // Register Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Boot
  applyTheme();
  updateClock();
  setInterval(updateClock, 1000);
  setInterval(applyTheme, 60000);

  initEvents();
  restoreDirHandle();
  renderAll();
  if (syncConfig.gistToken && syncConfig.gistId) {
    syncGist(false).catch(() => {});
  }
})();
