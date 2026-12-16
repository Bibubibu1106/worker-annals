// Pure-JS Zero-Dependency Multi-Sheet .xlsx (OOXML) Generator for 《打工人本纪》
(function (global) {
  const encoder = new TextEncoder();

  // Precompute CRC32 table
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[i] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  async function deflateRaw(bytes) {
    if (typeof CompressionStream !== 'undefined') {
      try {
        const cs = new CompressionStream('deflate-raw');
        const writer = cs.writable.getWriter();
        writer.write(bytes);
        writer.close();
        const buf = await new Response(cs.readable).arrayBuffer();
        return { method: 8, data: new Uint8Array(buf) };
      } catch (e) {
        // fallback to store
      }
    }
    return { method: 0, data: bytes };
  }

  async function buildZip(files) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    const now = new Date();
    const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

    for (const file of files) {
      const nameBytes = encoder.encode(file.name);
      const rawBytes = typeof file.content === 'string' ? encoder.encode(file.content) : file.content;
      const crc = crc32(rawBytes);
      const { method, data } = await deflateRaw(rawBytes);

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 flag
      lv.setUint16(8, method, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, rawBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, rawBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + data.length;
    }

    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
  }

  function escXml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colName(index0) {
    let n = index0 + 1;
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function renderCell(row1, col0, cell) {
    const ref = `${colName(col0)}${row1}`;
    if (cell == null) return `<c r="${ref}"/>`;
    if (typeof cell === 'object' && cell.f) {
      const styleAttr = cell.s != null ? ` s="${cell.s}"` : '';
      const valTag = (cell.v != null && Number.isFinite(Number(cell.v))) ? `<v>${Number(cell.v)}</v>` : '';
      return `<c r="${ref}"${styleAttr}><f>${escXml(cell.f)}</f>${valTag}</c>`;
    }
    if (typeof cell === 'object' && 'v' in cell) {
      const styleAttr = cell.s != null ? ` s="${cell.s}"` : '';
      if (typeof cell.v === 'number' && Number.isFinite(cell.v)) {
        return `<c r="${ref}"${styleAttr}><v>${cell.v}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escXml(cell.v)}</t></is></c>`;
    }
    if (typeof cell === 'number' && Number.isFinite(cell)) {
      return `<c r="${ref}"><v>${cell}</v></c>`;
    }
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escXml(cell)}</t></is></c>`;
  }

  function buildWorksheetXml(sheet) {
    const colsXml = sheet.widths
      ? `<cols>${sheet.widths.map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      : '';
    const freezeXml = sheet.freezeRow
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sheet.freezeRow}" topLeftCell="A${sheet.freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

    const rowsXml = sheet.rows.map((row, rIdx) => {
      const rNum = rIdx + 1;
      const ht = rIdx === 0 ? ' ht="26" customHeight="1"' : '';
      const cellsXml = row.map((c, cIdx) => renderCell(rNum, cIdx, c)).join('');
      return `<row r="${rNum}"${ht}>${cellsXml}</row>`;
    }).join('');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${freezeXml}
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
  }

  function buildStylesXml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="0.00"/>
    <numFmt numFmtId="165" formatCode="0.0%"/>
    <numFmt numFmtId="166" formatCode="&quot;¥&quot;#,##0.00"/>
  </numFmts>
  <fonts count="3">
    <font><sz val="11"/><name val="PingFang SC"/></font>
    <font><b/><sz val="11"/><color rgb="FFF5C85C"/><name val="PingFang SC"/></font>
    <font><b/><sz val="11"/><color rgb="FF1F1A14"/><name val="PingFang SC"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1A1612"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF9F2DF"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD8CEB8"/></left>
      <right style="thin"><color rgb="FFD8CEB8"/></right>
      <top style="thin"><color rgb="FFD8CEB8"/></top>
      <bottom style="thin"><color rgb="FFD8CEB8"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="1" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="164" fontId="2" fillId="3" borderId="1" applyFont="1" applyFill="1" applyNumberFormat="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`;
  }

  async function exportWorkerAnnalsXlsx(payload) {
    const {
      dynasty,
      records,
      weeklyRows,
      monthlyRows,
      annualSummary,
      highlights,
      allDynastiesComparison
    } = payload;

    const mods = dynasty.workModules || [];
    const sFields = dynasty.salaryFields || [];

    // Sheet 1: 01_本纪正文
    const s1Headers = [
      '日期', '星期', '周次', '月份', '出勤状态',
      '早入朝', '午膳休朝', '午后复朝', '退朝',
      '今日Tot时长(h)',
      '会议内容',
      ...mods.map(m => `${m.name}(h)`),
      '未归类/机动(h)',
      '精神状态',
      '奇闻逸事 / 太史公曰'
    ];
    const s1ColIdxTot = 9; // J
    const s1ModStart = 11; // L
    const s1ModEnd = s1ModStart + mods.length - 1;

    const s1Rows = [
      s1Headers.map(h => ({ v: h, s: 1 }))
    ];

    records.forEach((r, idx) => {
      const rowNum = idx + 2;
      const modSumStartCol = colName(s1ModStart);
      const modSumEndCol = colName(s1ModEnd);
      const totCol = colName(s1ColIdxTot);
      const modSum = mods.reduce((acc, m) => acc + (Number(r.moduleHours?.[m.id]) || 0), 0);
      const flexVal = Math.max(0, Number(((r.totHours || 0) - modSum).toFixed(2)));
      const flexFormula = mods.length > 0
        ? `MAX(0,${totCol}${rowNum}-SUM(${modSumStartCol}${rowNum}:${modSumEndCol}${rowNum}))`
        : `${totCol}${rowNum}`;

      s1Rows.push([
        { v: r.date, s: 0 },
        { v: r.weekday, s: 0 },
        { v: r.weekKey, s: 0 },
        { v: r.monthKey, s: 0 },
        { v: r.attendance, s: 0 },
        { v: r.morningIn || '', s: 0 },
        { v: r.lunchOut || '', s: 0 },
        { v: r.afternoonIn || '', s: 0 },
        { v: r.eveningOut || '', s: 0 },
        { v: Number((r.totHours || 0).toFixed(2)), s: 6 },
        { v: r.meetingSummary || '', s: 7 },
        ...mods.map(m => ({ v: Number((Number(r.moduleHours?.[m.id]) || 0).toFixed(2)), s: 3 })),
        { f: flexFormula, v: flexVal, s: 3 },
        { v: r.mood || '', s: 0 },
        { v: r.anecdote || '', s: 7 }
      ]);
    });

    const s1Widths = [13, 8, 11, 10, 12, 9, 10, 10, 9, 15, 26, ...mods.map(() => 13), 15, 13, 42];

    // Sheet 2: 02_周报奏折
    const s2Headers = [
      '周次', '日期范围', '出勤天数(折算)', '全勤天', '半天次', '请假天',
      'Tot总工时(h)', '日均工时(h)',
      ...mods.map(m => `${m.name}(h)`),
      '机动时长(h)', '高频精神状态', '本周奇闻精选'
    ];
    const s2Rows = [s2Headers.map(h => ({ v: h, s: 1 }))];
    weeklyRows.forEach(w => {
      s2Rows.push([
        { v: w.weekKey, s: 0 },
        { v: w.range, s: 0 },
        { v: w.effectiveDays, s: 3 },
        { v: w.fullDays, s: 2 },
        { v: w.halfDays, s: 2 },
        { v: w.leaveDays, s: 2 },
        { v: w.totHours, s: 6 },
        { v: w.avgHours, s: 3 },
        ...mods.map(m => ({ v: w.moduleHours[m.id] || 0, s: 3 })),
        { v: w.flexHours, s: 3 },
        { v: w.topMood, s: 0 },
        { v: w.anecdotes, s: 7 }
      ]);
    });
    const s2Widths = [12, 22, 14, 9, 9, 9, 14, 13, ...mods.map(() => 12), 13, 14, 42];

    // Sheet 3: 03_月报与俸禄
    const s3Headers = [
      '月份', '出勤折算天', '请假天', '月度Tot总工时(h)', '日均工时(h)',
      ...mods.map(m => `${m.name}(h)`),
      '机动时长(h)',
      ...sFields.map(f => `${f.name}(${f.sign < 0 ? '扣' : '增'})`),
      '税前应发(¥)', '扣款合计(¥)', '实发到手(¥)', '本月真实时薪(¥/h)', '月报备注'
    ];
    const s3Rows = [s3Headers.map(h => ({ v: h, s: 1 }))];
    const s3SalStart = 6 + mods.length;
    monthlyRows.forEach((m, idx) => {
      const rNum = idx + 2;
      const totCol = colName(3); // D
      const plusCols = [];
      const minusCols = [];
      sFields.forEach((f, fIdx) => {
        const cLet = colName(s3SalStart + fIdx);
        if (f.sign < 0) minusCols.push(`${cLet}${rNum}`);
        else plusCols.push(`${cLet}${rNum}`);
      });
      const grossCol = colName(s3SalStart + sFields.length);
      const dedCol = colName(s3SalStart + sFields.length + 1);
      const netCol = colName(s3SalStart + sFields.length + 2);
      const grossF = plusCols.length ? plusCols.join('+') : '0';
      const dedF = minusCols.length ? minusCols.join('+') : '0';
      const netF = `${grossCol}${rNum}-${dedCol}${rNum}`;
      const wageF = `IF(${totCol}${rNum}>0,${netCol}${rNum}/${totCol}${rNum},0)`;

      s3Rows.push([
        { v: m.monthKey, s: 0 },
        { v: m.effectiveDays, s: 3 },
        { v: m.leaveDays, s: 2 },
        { v: m.totHours, s: 6 },
        { v: m.avgHours, s: 3 },
        ...mods.map(mod => ({ v: m.moduleHours[mod.id] || 0, s: 3 })),
        { v: m.flexHours, s: 3 },
        ...sFields.map(f => ({ v: m.salaryAmounts[f.id] || 0, s: 5 })),
        { f: grossF, v: m.grossPay, s: 5 },
        { f: dedF, v: m.deductPay, s: 5 },
        { f: netF, v: m.netPay, s: 6 },
        { f: wageF, v: m.hourlyWage, s: 5 },
        { v: m.note || '', s: 7 }
      ]);
    });
    const s3Widths = [11, 12, 9, 16, 12, ...mods.map(() => 12), 12, ...sFields.map(() => 15), 14, 14, 15, 17, 28];

    // Sheet 4: 04_年终大典
    const s4Rows = [
      [{ v: `《打工人本纪》年终大典 · ${annualSummary.year}年 (${dynasty.title})`, s: 1 }, { v: '数值 / 详情', s: 1 }, { v: '占比 / 史官批注', s: 1 }],
      ['累计出勤折算天数', { v: annualSummary.effectiveDays, s: 3 }, `全勤 ${annualSummary.fullDays} 天 / 半天 ${annualSummary.halfDays} 次 / 请假 ${annualSummary.leaveDays} 天`],
      ['全年累计 Tot 总工时(h)', { v: annualSummary.totHours, s: 6 }, `有出勤日均 ${annualSummary.avgDailyHours.toFixed(2)} 小时`],
      ...mods.map(mod => [
        `${mod.name} 累计时长(h)`,
        { v: annualSummary.moduleHours[mod.id] || 0, s: 3 },
        { v: annualSummary.totHours > 0 ? (annualSummary.moduleHours[mod.id] || 0) / annualSummary.totHours : 0, s: 4 }
      ]),
      ['未归类/机动总时长(h)', { v: annualSummary.flexHours, s: 3 }, { v: annualSummary.totHours > 0 ? annualSummary.flexHours / annualSummary.totHours : 0, s: 4 }],
      ['全年税前应发合计(¥)', { v: annualSummary.grossPay, s: 5 }, '已录入月份合计'],
      ['全年实发到手合计(¥)', { v: annualSummary.netPay, s: 6 }, '实落袋为安总计'],
      ['全年平均真实时薪(¥/h)', { v: annualSummary.avgHourlyWage, s: 5 }, '全年实发 ÷ 全年Tot工时'],
      ['全年高频精神状态', { v: annualSummary.topMood, s: 0 }, annualSummary.moodBreakdownText],
      ['', '', ''],
      [{ v: '年度十大事记 / 奇闻榜', s: 1 }, { v: '日期', s: 1 }, { v: '史官批注', s: 1 }],
      ...highlights.map(h => [{ v: h.title, s: 0 }, { v: h.date, s: 0 }, { v: h.comment, s: 7 }])
    ];
    const s4Widths = [28, 20, 48];

    // Sheet 5: 05_朝代典制
    const s5Rows = [
      [{ v: '朝代称号', s: 1 }, { v: '公司名称', s: 1 }, { v: '岗位职级', s: 1 }, { v: '在朝起止', s: 1 }, { v: '记录天数', s: 1 }, { v: '累计工时(h)', s: 1 }, { v: '实发总额(¥)', s: 1 }, { v: '真实时薪(¥/h)', s: 1 }],
      ...allDynastiesComparison.map(d => [
        { v: d.title, s: 0 },
        { v: d.company, s: 0 },
        { v: d.role, s: 0 },
        { v: `${d.startDate || '?'} ~ ${d.endDate || '至今'}`, s: 0 },
        { v: d.daysCount, s: 2 },
        { v: d.totHours, s: 3 },
        { v: d.netPay, s: 5 },
        { v: d.hourlyWage, s: 5 }
      ])
    ];
    const s5Widths = [22, 18, 16, 24, 11, 14, 16, 15];

    const sheets = [
      { name: '01_本纪正文', rows: s1Rows, widths: s1Widths, freezeRow: 1 },
      { name: '02_周报奏折', rows: s2Rows, widths: s2Widths, freezeRow: 1 },
      { name: '03_月报与俸禄', rows: s3Rows, widths: s3Widths, freezeRow: 1 },
      { name: '04_年终大典', rows: s4Rows, widths: s4Widths, freezeRow: 1 },
      { name: '05_朝代典制', rows: s5Rows, widths: s5Widths, freezeRow: 1 }
    ];

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n  ')}
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets.map((s, i) => `<sheet name="${escXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('\n    ')}
  </sheets>
</workbook>`;

    const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n  ')}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const files = [
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: wbRelsXml },
      { name: 'xl/styles.xml', content: buildStylesXml() },
      ...sheets.map((s, i) => ({
        name: `xl/worksheets/sheet${i + 1}.xml`,
        content: buildWorksheetXml(s)
      }))
    ];

    return buildZip(files);
  }

  global.WorkerAnnalsXlsx = { exportWorkerAnnalsXlsx };
})(window);
