// Pure Canvas / SVG Interactive Data Center Chart Engine for 《打工人本纪》
(function (global) {
  function getThemeColors() {
    const cs = getComputedStyle(document.body);
    return {
      text: cs.getPropertyValue('--text-main').trim() || '#f5ebd6',
      muted: cs.getPropertyValue('--text-muted').trim() || '#b09f7f',
      accent: cs.getPropertyValue('--accent').trim() || '#eab338',
      accent2: cs.getPropertyValue('--accent-2').trim() || '#e05242',
      accent3: cs.getPropertyValue('--accent-3').trim() || '#36c496',
      accent4: cs.getPropertyValue('--accent-4').trim() || '#60a5fa',
      grid: cs.getPropertyValue('--chart-grid').trim() || 'rgba(255,255,255,0.1)',
      axis: cs.getPropertyValue('--chart-axis').trim() || '#999',
      card2: cs.getPropertyValue('--bg-card-2').trim() || '#1a1a1a',
      border: cs.getPropertyValue('--border').trim() || 'rgba(255,255,255,0.2)'
    };
  }

  function showTip(x, y, html) {
    const tip = document.getElementById('chartTooltip');
    if (!tip) return;
    tip.innerHTML = html;
    tip.style.display = 'block';
    const pad = 14;
    const rect = tip.getBoundingClientRect();
    let left = x + pad;
    let top = y + pad;
    if (left + rect.width > window.innerWidth - 10) left = x - rect.width - pad;
    if (top + rect.height > window.innerHeight - 10) top = y - rect.height - pad;
    tip.style.left = Math.max(8, left) + 'px';
    tip.style.top = Math.max(8, top) + 'px';
  }

  function hideTip() {
    const tip = document.getElementById('chartTooltip');
    if (tip) tip.style.display = 'none';
  }

  function setupHiDPICanvas(canvas, heightPx) {
    const dpr = window.devicePixelRatio || 1;
    const parentW = canvas.parentElement ? canvas.parentElement.clientWidth : 600;
    const w = Math.max(260, parentW);
    const h = heightPx || 240;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  // 1. 年度出勤与工时热力图 (SVG)
  function renderYearHeatmap(container, year, recordsByDate, onSelectDate) {
    const colors = getThemeColors();
    const isCyber = document.body.getAttribute('data-theme') === 'cyber';
    const start = new Date(year, 0, 1);
    const end = new Date(year, 11, 31);

    // Align grid start to Monday
    const startDay = (start.getDay() + 6) % 7; // Mon=0..Sun=6
    const cells = [];
    const totalDays = Math.round((end - start) / 86400000) + 1;

    for (let i = 0; i < totalDays; i++) {
      const d = new Date(year, 0, 1 + i);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const key = `${yyyy}-${mm}-${dd}`;
      const col = Math.floor((i + startDay) / 7);
      const row = (d.getDay() + 6) % 7;
      cells.push({ key, col, row, month: d.getMonth(), rec: recordsByDate[key] || null });
    }

    const totalCols = Math.ceil((totalDays + startDay) / 7);
    const cellSize = 13;
    const gap = 3;
    const leftPad = 28;
    const topPad = 20;
    const svgW = leftPad + totalCols * (cellSize + gap) + 8;
    const svgH = topPad + 7 * (cellSize + gap) + 6;

    const monthLabels = [];
    let lastMonth = -1;
    cells.forEach(c => {
      if (c.row === 0 && c.month !== lastMonth) {
        lastMonth = c.month;
        monthLabels.push({ x: leftPad + c.col * (cellSize + gap), label: `${c.month + 1}月` });
      }
    });

    function cellColor(rec) {
      if (!rec) return isCyber ? 'rgba(56,189,248,0.08)' : 'rgba(218,174,72,0.08)';
      const att = rec.attendance || '';
      if (['年假', '病假', '事假', '调休', '法定节假日'].includes(att)) {
        return isCyber ? '#6366f1' : '#3b82f6';
      }
      if (att === '上午半天' || att === '下午半天') {
        return isCyber ? '#0ea5e9' : '#ca8a04';
      }
      const hrs = Number(rec.totHours) || 0;
      if (hrs >= 10) return colors.accent2;
      if (hrs >= 8.5) return colors.accent;
      if (hrs >= 6) return colors.accent3;
      return isCyber ? 'rgba(34,211,238,0.38)' : 'rgba(234,179,56,0.42)';
    }

    const weekdays = ['一', '', '三', '', '五', '', '日'];
    let svg = `<svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="display:block;font-family:var(--font-mono);">`;
    monthLabels.forEach(m => {
      svg += `<text x="${m.x}" y="12" fill="${colors.muted}" font-size="10">${m.label}</text>`;
    });
    weekdays.forEach((w, r) => {
      if (!w) return;
      svg += `<text x="6" y="${topPad + r * (cellSize + gap) + 10}" fill="${colors.muted}" font-size="10">${w}</text>`;
    });
    cells.forEach(c => {
      const x = leftPad + c.col * (cellSize + gap);
      const y = topPad + c.row * (cellSize + gap);
      const fill = cellColor(c.rec);
      svg += `<rect class="hm-cell" data-date="${c.key}" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="3" fill="${fill}" style="cursor:pointer;transition:opacity .15s"/>`;
    });
    svg += `</svg>`;
    container.innerHTML = svg;

    container.querySelectorAll('.hm-cell').forEach(el => {
      el.addEventListener('mouseenter', (e) => {
        const dt = el.getAttribute('data-date');
        const rec = recordsByDate[dt];
        if (!rec) {
          showTip(e.clientX, e.clientY, `<b>${dt}</b><br/><span style="color:var(--text-muted)">暂无起居记录（点击录入）</span>`);
        } else {
          const punch = [rec.morningIn, rec.lunchOut, rec.afternoonIn, rec.eveningOut].filter(Boolean).join(' · ') || '未打卡';
          showTip(
            e.clientX,
            e.clientY,
            `<b>${dt} · ${rec.attendance}</b><br/>Tot 工时：<b style="color:var(--accent)">${(rec.totHours || 0).toFixed(2)}h</b><br/>打卡：${punch}<br/>状态：${rec.mood || '-'}${rec.anecdote ? `<br/>奇闻：${rec.anecdote.slice(0, 38)}...` : ''}`
          );
        }
      });
      el.addEventListener('mousemove', (e) => {
        const tip = document.getElementById('chartTooltip');
        if (tip && tip.style.display === 'block') {
          showTip(e.clientX, e.clientY, tip.innerHTML);
        }
      });
      el.addEventListener('mouseleave', hideTip);
      el.addEventListener('click', () => {
        hideTip();
        if (onSelectDate) onSelectDate(el.getAttribute('data-date'));
      });
    });
  }

  // 2. 每日 Tot 工时构成堆叠柱状图
  function renderDailyStackedBar(canvas, daysData, modules) {
    const colors = getThemeColors();
    const { ctx, w, h } = setupHiDPICanvas(canvas, 245);
    ctx.clearRect(0, 0, w, h);

    if (!daysData.length) {
      ctx.fillStyle = colors.muted;
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('暂无近期工时数据', w / 2, h / 2);
      return;
    }

    const pad = { top: 24, right: 16, bottom: 34, left: 40 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;
    const maxVal = Math.max(10, ...daysData.map(d => d.totHours || 0));
    const yMax = Math.ceil(maxVal / 2) * 2;

    // Grid lines
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = colors.axis;
    ctx.font = '11px monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const val = (yMax * i) / 4;
      const y = pad.top + plotH - (val / yMax) * plotH;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillText(val.toFixed(0) + 'h', pad.left - 6, y + 4);
    }

    // 8h benchmark line
    if (yMax >= 8) {
      const y8 = pad.top + plotH - (8 / yMax) * plotH;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = colors.accent2;
      ctx.beginPath();
      ctx.moveTo(pad.left, y8);
      ctx.lineTo(w - pad.right, y8);
      ctx.stroke();
      ctx.restore();
    }

    const step = plotW / daysData.length;
    const barW = Math.min(28, Math.max(8, step * 0.56));
    const barsMeta = [];

    daysData.forEach((d, idx) => {
      const x = pad.left + idx * step + (step - barW) / 2;
      let currentY = pad.top + plotH;

      const segments = modules.map(m => ({
        name: m.name,
        color: m.color,
        hours: Number(d.moduleHours?.[m.id]) || 0
      }));
      const modSum = segments.reduce((a, b) => a + b.hours, 0);
      const flex = Math.max(0, (Number(d.totHours) || 0) - modSum);
      if (flex > 0.01) {
        segments.push({ name: '机动/未归类', color: 'rgba(148,163,184,0.55)', hours: flex });
      }

      segments.forEach(seg => {
        if (seg.hours <= 0) return;
        const segH = (seg.hours / yMax) * plotH;
        ctx.fillStyle = seg.color;
        ctx.fillRect(x, currentY - segH, barW, segH);
        currentY -= segH;
      });

      barsMeta.push({ x, w: barW, d, segments });

      // X axis label (skip if dense)
      const showEvery = daysData.length > 16 ? 2 : 1;
      if (idx % showEvery === 0) {
        ctx.fillStyle = colors.axis;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(d.date.slice(5), x + barW / 2, h - 12);
      }
    });

    canvas.onmousemove = (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const hit = barsMeta.find(b => mx >= b.x - 4 && mx <= b.x + b.w + 4);
      if (!hit) { hideTip(); return; }
      const lines = hit.segments.filter(s => s.hours > 0).map(s => `<span style="color:${s.color}">●</span> ${s.name}: <b>${s.hours.toFixed(2)}h</b>`).join('<br/>');
      showTip(e.clientX, e.clientY, `<b>${hit.d.date} (${hit.d.attendance})</b><br/>Tot: <b style="color:var(--accent)">${(hit.d.totHours || 0).toFixed(2)}h</b><br/>${lines || '无工时'}`);
    };
    canvas.onmouseleave = hideTip;
  }

  // 3. 工时构成环形图 (Donut)
  function renderModuleDonut(canvas, moduleTotals, flexTotal, modules) {
    const colors = getThemeColors();
    const { ctx, w, h } = setupHiDPICanvas(canvas, 235);
    ctx.clearRect(0, 0, w, h);

    const items = modules.map(m => ({
      name: m.name,
      color: m.color,
      value: Number(moduleTotals[m.id] || 0)
    }));
    if (flexTotal > 0.01) {
      items.push({ name: '机动/未归类', color: '#64748b', value: flexTotal });
    }
    const total = items.reduce((s, it) => s + it.value, 0);

    if (total <= 0) {
      ctx.fillStyle = colors.muted;
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('本月暂无工时组成数据', w / 2, h / 2);
      return;
    }

    const cx = Math.min(w * 0.34, 125);
    const cy = h / 2;
    const outerR = Math.min(cx - 14, h * 0.42);
    const innerR = outerR * 0.58;
    let angle = -Math.PI / 2;
    const slices = [];

    items.forEach(it => {
      if (it.value <= 0) return;
      const span = (it.value / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, angle, angle + span);
      ctx.arc(cx, cy, innerR, angle + span, angle, true);
      ctx.closePath();
      ctx.fillStyle = it.color;
      ctx.fill();
      slices.push({ ...it, start: angle, end: angle + span, pct: (it.value / total) * 100 });
      angle += span;
    });

    // Center Total
    ctx.fillStyle = colors.text;
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(total.toFixed(1) + 'h', cx, cy + 2);
    ctx.fillStyle = colors.muted;
    ctx.font = '11px sans-serif';
    ctx.fillText('累计 Tot', cx, cy + 19);

    // Legend on right
    const legX = cx + outerR + 24;
    let legY = Math.max(28, cy - (slices.length * 26) / 2);
    ctx.textAlign = 'left';
    slices.forEach(s => {
      ctx.fillStyle = s.color;
      ctx.fillRect(legX, legY - 9, 10, 10);
      ctx.fillStyle = colors.text;
      ctx.font = '12px sans-serif';
      ctx.fillText(`${s.name}`, legX + 16, legY);
      ctx.fillStyle = colors.muted;
      ctx.font = '11px monospace';
      ctx.fillText(`${s.value.toFixed(1)}h (${s.pct.toFixed(1)}%)`, legX + 16, legY + 14);
      legY += 32;
    });

    canvas.onmousemove = (e) => {
      const rect = canvas.getBoundingClientRect();
      const dx = (e.clientX - rect.left) - cx;
      const dy = (e.clientY - rect.top) - cy;
      const dist = Math.hypot(dx, dy);
      if (dist < innerR || dist > outerR) { hideTip(); return; }
      let a = Math.atan2(dy, dx);
      if (a < -Math.PI / 2) a += Math.PI * 2;
      const hit = slices.find(s => a >= s.start && a <= s.end);
      if (hit) {
        showTip(e.clientX, e.clientY, `<b style="color:${hit.color}">${hit.name}</b><br/>时长：<b>${hit.value.toFixed(2)}h</b><br/>占比：<b>${hit.pct.toFixed(1)}%</b>`);
      } else {
        hideTip();
      }
    };
    canvas.onmouseleave = hideTip;
  }

  // 4. 月度实发工资 & 真实时薪双轴趋势图
  function renderSalaryTrend(canvas, monthlyRows) {
    const colors = getThemeColors();
    const { ctx, w, h } = setupHiDPICanvas(canvas, 240);
    ctx.clearRect(0, 0, w, h);

    if (!monthlyRows.length) {
      ctx.fillStyle = colors.muted;
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('暂无月度工时与俸禄数据', w / 2, h / 2);
      return;
    }

    const pad = { top: 26, right: 48, bottom: 32, left: 54 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    const maxPay = Math.max(5000, ...monthlyRows.map(m => m.netPay || 0));
    const maxWage = Math.max(50, ...monthlyRows.map(m => m.hourlyWage || 0));

    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.font = '10px monospace';
    for (let i = 0; i <= 4; i++) {
      const y = pad.top + plotH - (i / 4) * plotH;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();

      ctx.fillStyle = colors.axis;
      ctx.textAlign = 'right';
      ctx.fillText('¥' + Math.round((maxPay * i) / 4 / 1000) + 'k', pad.left - 6, y + 3);

      ctx.textAlign = 'left';
      ctx.fillStyle = colors.accent;
      ctx.fillText(Math.round((maxWage * i) / 4) + '/h', w - pad.right + 6, y + 3);
    }

    const step = plotW / monthlyRows.length;
    const barW = Math.min(26, Math.max(10, step * 0.45));
    const points = [];

    monthlyRows.forEach((m, idx) => {
      const x = pad.left + idx * step + (step - barW) / 2;
      const payH = ((m.netPay || 0) / maxPay) * plotH;
      ctx.fillStyle = colors.accent4;
      ctx.globalAlpha = 0.72;
      ctx.fillRect(x, pad.top + plotH - payH, barW, payH);
      ctx.globalAlpha = 1;

      const cx = x + barW / 2;
      const wy = pad.top + plotH - ((m.hourlyWage || 0) / maxWage) * plotH;
      points.push({ x: cx, y: wy, barX: x, barW, m });

      ctx.fillStyle = colors.axis;
      ctx.textAlign = 'center';
      ctx.fillText(m.monthKey.slice(5) + '月', cx, h - 10);
    });

    // Wage line
    if (points.length > 0) {
      ctx.beginPath();
      points.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      points.forEach(p => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = colors.accent;
        ctx.fill();
        ctx.strokeStyle = '#0a0a0c';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
    }

    canvas.onmousemove = (e) => {
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const hit = points.find(p => Math.abs(mx - p.x) <= Math.max(16, step * 0.45));
      if (!hit) { hideTip(); return; }
      const m = hit.m;
      showTip(
        e.clientX,
        e.clientY,
        `<b>${m.monthKey}</b><br/>月总工时：<b>${m.totHours.toFixed(1)}h</b><br/>实发到手：<b style="color:var(--accent-4)">¥${m.netPay.toFixed(2)}</b><br/>真实时薪：<b style="color:var(--accent)">¥${m.hourlyWage.toFixed(2)}/h</b>`
      );
    };
    canvas.onmouseleave = hideTip;
  }

  // 5. 精神状态分布条
  function renderMoodBars(container, moodCounts) {
    const entries = Object.entries(moodCounts).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((s, [, v]) => s + v, 0);
    if (!total) {
      container.innerHTML = `<div class="muted small">暂无精神状态记录</div>`;
      return;
    }
    const palette = {
      '精神焕发': 'var(--accent-3)',
      '心如止水': 'var(--accent-4)',
      '困顿续命': 'var(--accent)',
      '微微烦躁': '#f97316',
      '心态崩了': 'var(--accent-2)',
      '灵魂出窍': '#a855f7'
    };
    container.innerHTML = entries.map(([mood, count]) => {
      const pct = ((count / total) * 100).toFixed(1);
      const col = palette[mood] || 'var(--accent)';
      return `
        <div style="margin-bottom:10px;">
          <div class="flex-between small" style="margin-bottom:4px;">
            <span>${mood}</span>
            <span class="mono muted">${count} 天 (${pct}%)</span>
          </div>
          <div style="height:8px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;">
            <div style="width:${pct}%;height:100%;background:${col};border-radius:999px;transition:width .35s ease;"></div>
          </div>
        </div>`;
    }).join('');
  }

  global.WorkerAnnalsCharts = {
    renderYearHeatmap,
    renderDailyStackedBar,
    renderModuleDonut,
    renderSalaryTrend,
    renderMoodBars
  };
})(window);
