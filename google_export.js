/* ==========================================================
   Google 服務匯出引擎 (google_export.js)
   零設定、免註冊 API，支援：
   1. Google 行事曆（單日日記事件、每日療癒提醒、整本 .ics 批次匯入檔）
   2. Google 文件（一鍵複製排版＋開啟 docs.new、下載可直轉 Google 文件之 .doc）
   3. Google 雲端硬碟（下載 .doc / 完整 .json 備份＋開啟雲端硬碟，並支援匯入還原）
   ========================================================== */

window.GoogleExport = (function () {
  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatCompactDate(dateKey) {
    return dateKey.replace(/-/g, '');
  }

  function nextDayKey(dateKey) {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(y, m - 1, d + 1);
    return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  }

  function escapeICS(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function escapeHTML(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- 1. Google 行事曆 ---------- */
  function buildGoogleCalendarDayUrl(dateKey, dayEntries, stageName) {
    const start = formatCompactDate(dateKey);
    const end = formatCompactDate(nextDayKey(dateKey));
    const title = dayEntries.length
      ? `🌿 自然療癒日記（${dayEntries.length} 則自我陪伴）`
      : '🌿 自然療癒之森・今日靜心時光';

    const detailsLines = [
      '【自然療癒之森｜每日自我陪伴紀錄】',
      `內在森林階段：${stageName}`,
      ''
    ];
    if (dayEntries.length) {
      dayEntries.forEach((e) => {
        detailsLines.push(`● ${e.title}`);
        detailsLines.push(e.body);
        detailsLines.push('');
      });
    } else {
      detailsLines.push('今天給自己五分鐘空白：深呼吸三次，傾聽身體與情緒的聲音。');
    }
    detailsLines.push('— 靈感取材自天乙居士《自然療癒之書》');

    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: title,
      dates: `${start}/${end}`,
      details: detailsLines.join('\n').slice(0, 1500)
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function buildGoogleCalendarRitualUrl(dateKey, timeHHMM, customTitle) {
    const [hh, mm] = (timeHHMM || '21:30').split(':').map((v) => pad2(Number(v) || 0));
    const startHour = Number(hh);
    const startMin = Number(mm);
    const endTotalMin = startHour * 60 + startMin + 15;
    const endH = pad2(Math.floor(endTotalMin / 60) % 24);
    const endM = pad2(endTotalMin % 60);
    const day = formatCompactDate(dateKey);

    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: customTitle || '🌿 每日自然療癒 5 分鐘儀式',
      dates: `${day}T${hh}${mm}00/${day}T${endH}${endM}00`,
      recur: 'RRULE:FREQ=DAILY',
      details: [
        '不急、不躁、剛剛好。',
        '1. 做三次深長呼吸，感受身體此刻的狀態',
        '2. 打開《自然療癒之森》記下今天的心情與三件小肯定',
        '3. 溫柔對自己說：「今天辛苦了，你已經做得很好了。」'
      ].join('\n')
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  function downloadICS(journalEntries, todayKey) {
    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const byDate = {};
    journalEntries.forEach((e) => {
      const k = e.dateKey || todayKey;
      if (!byDate[k]) byDate[k] = [];
      byDate[k].push(e);
    });

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Natural Healing Sanctuary//ZH-TW',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:自然療癒日記本'
    ];

    const dateKeys = Object.keys(byDate).sort();
    if (dateKeys.length === 0) {
      const start = formatCompactDate(todayKey);
      lines.push(
        'BEGIN:VEVENT',
        `UID:healing-daily-${start}@sanctuary.local`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART:${start}T213000`,
        `DTEND:${start}T214500`,
        'RRULE:FREQ=DAILY',
        'SUMMARY:🌿 每日自然療癒 5 分鐘儀式',
        'DESCRIPTION:停下來深呼吸三次，傾聽自己的感受，寫下今天的小肯定。',
        'END:VEVENT'
      );
    } else {
      dateKeys.forEach((k) => {
        const list = byDate[k];
        const start = formatCompactDate(k);
        const end = formatCompactDate(nextDayKey(k));
        const desc = list.map((e) => `● ${e.title}\n${e.body}`).join('\n\n');
        lines.push(
          'BEGIN:VEVENT',
          `UID:healing-diary-${start}@sanctuary.local`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART;VALUE=DATE:${start}`,
          `DTEND;VALUE=DATE:${end}`,
          `SUMMARY:${escapeICS(`🌿 自然療癒日記（${list.length} 則陪伴）`)}`,
          `DESCRIPTION:${escapeICS(desc)}`,
          'END:VEVENT'
        );
      });
    }

    lines.push('END:VCALENDAR');
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    triggerDownload(blob, `自然療癒行事曆_${todayKey}.ics`);
  }

  /* ---------- 2. Google 文件 (Docs) ---------- */
  function buildPlainTextDiary(state, stageName, todayKey) {
    const lines = [
      '自然療癒之森｜我的每日療癒日記本',
      `匯出日期：${todayKey}`,
      `內在森林階段：${stageName}（已點亮 ${state.completedSections.length} / 50 顆微光）`,
      '========================================',
      '',
      '【每日日記與自我陪伴足跡】'
    ];

    if (state.journal.length === 0) {
      lines.push('（尚未寫下日記，歡迎隨時開始記錄屬於自己的溫柔片刻。）');
    } else {
      state.journal.forEach((j) => {
        lines.push(`\n■ [${j.dateKey || ''}] ${j.title}`);
        lines.push(j.body);
      });
    }

    lines.push('', '========================================', '【給內在小孩的心靈信箱】');
    if (state.innerLetters.length === 0) {
      lines.push('（尚無收藏信件）');
    } else {
      state.innerLetters.forEach((l) => {
        lines.push(`\n💌 ${String(l.date || '').slice(0, 10)}`);
        lines.push(l.text);
      });
    }

    lines.push('', '— 靈感取材自天乙居士《自然療癒之書》');
    return lines.join('\n');
  }

  function buildWordHtmlDiary(state, stageName, todayKey) {
    const journalHtml = state.journal.length
      ? state.journal.map((j) => `
          <div style="border-left: 4px solid #3E6B4B; padding: 8px 14px; margin: 12px 0; background: #F7FAF6;">
            <p style="margin: 0 0 4px; font-size: 11pt; color: #7C8B80;">${escapeHTML(j.dateKey || '')}</p>
            <h3 style="margin: 0 0 6px; font-size: 13pt; color: #24402E;">${escapeHTML(j.title)}</h3>
            <p style="margin: 0; font-size: 11pt; line-height: 1.75; white-space: pre-wrap;">${escapeHTML(j.body)}</p>
          </div>
        `).join('')
      : '<p style="color:#7C8B80;">尚未寫下日記，歡迎隨時開始記錄屬於自己的溫柔片刻。</p>';

    const lettersHtml = state.innerLetters.length
      ? state.innerLetters.map((l) => `
          <div style="border: 1px solid #D9C9A3; padding: 12px 16px; margin: 12px 0; background: #FDF9EE;">
            <p style="margin: 0 0 6px; font-size: 10.5pt; color: #A67B34;">💌 寫於 ${escapeHTML(String(l.date || '').slice(0, 10))}</p>
            <p style="margin: 0; font-size: 11pt; line-height: 1.85; white-space: pre-wrap;">${escapeHTML(l.text)}</p>
          </div>
        `).join('')
      : '<p style="color:#7C8B80;">尚無收藏信件。</p>';

    return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <title>自然療癒之森｜我的每日療癒日記本</title>
</head>
<body style="font-family: 'Noto Serif TC', 'Microsoft JhengHei', serif; color: #2B362E; padding: 24px; max-width: 720px; margin: 0 auto;">
  <h1 style="color: #24402E; border-bottom: 2px solid #3E6B4B; padding-bottom: 10px;">🌿 自然療癒之森｜我的每日療癒日記本</h1>
  <p style="color: #536257; font-size: 11pt;">
    匯出日期：${escapeHTML(todayKey)}<br/>
    內在森林階段：<strong>${escapeHTML(stageName)}</strong>（已點亮 ${state.completedSections.length} / 50 顆微光）
  </p>
  <h2 style="color: #3E6B4B; margin-top: 24px;">📓 每日日記與自我陪伴足跡</h2>
  ${journalHtml}
  <h2 style="color: #3E6B4B; margin-top: 28px;">💌 給內在小孩的心靈信箱</h2>
  ${lettersHtml}
  <hr style="border: none; border-top: 1px solid #D5E2D6; margin-top: 32px;" />
  <p style="font-size: 9.5pt; color: #7C8B80; text-align: center;">靈感取材自天乙居士《自然療癒之書》・不急、不躁、剛剛好</p>
</body>
</html>`;
  }

  function downloadGoogleDocFile(state, stageName, todayKey) {
    const html = buildWordHtmlDiary(state, stageName, todayKey);
    const blob = new Blob(['\uFEFF' + html], { type: 'application/msword;charset=utf-8' });
    triggerDownload(blob, `自然療癒日記本_${todayKey}.doc`);
  }

  async function copyAndOpenGoogleDocs(state, stageName, todayKey) {
    const plain = buildPlainTextDiary(state, stageName, todayKey);
    const html = buildWordHtmlDiary(state, stageName, todayKey);
    let copied = false;
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([plain], { type: 'text/plain' })
          })
        ]);
        copied = true;
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(plain);
        copied = true;
      }
    } catch (_) {
      try {
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(plain);
          copied = true;
        }
      } catch (__) {}
    }
    window.open('https://docs.new', '_blank', 'noopener,noreferrer');
    return copied;
  }

  /* ---------- 3. Google 雲端硬碟 (Drive) 備份與還原 ---------- */
  function downloadDriveBackupJSON(state, todayKey) {
    const payload = {
      app: '自然療癒之森',
      version: 2,
      exportedAt: new Date().toISOString(),
      data: state
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    triggerDownload(blob, `自然療癒雲端備份_${todayKey}.json`);
  }

  function openGoogleDrive() {
    window.open('https://drive.google.com/drive/my-drive', '_blank', 'noopener,noreferrer');
  }

  return {
    buildGoogleCalendarDayUrl,
    buildGoogleCalendarRitualUrl,
    downloadICS,
    downloadGoogleDocFile,
    copyAndOpenGoogleDocs,
    downloadDriveBackupJSON,
    openGoogleDrive
  };
})();
