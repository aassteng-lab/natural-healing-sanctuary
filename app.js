/* ==========================================================
   自然療癒之森 — 主互動邏輯 (app.js)
   靈感源自天乙居士《自然療癒之書》
   ========================================================== */

(function () {
  const DATA = window.HEALING_DATA;
  const STORAGE_KEY = 'natural_healing_sanctuary_v1';

  const defaultState = {
    completedSections: [],
    journal: [],
    innerLetters: [],
    stabilityItems: DATA.DEFAULT_STABILITY_ITEMS.map((text, idx) => ({
      id: 'st_' + idx,
      text,
      checked: false
    })),
    safetyAnchor: '雙腳踏實踩在地板上，深呼吸三次，輕聲說：「我在這裡。」',
    controllableAnxieties: [],
    releasedAnxieties: [],
    onboardingDone: false,
    soundPrefs: {
      mode: 'auto',
      preset: 'rain',
      presets: ['rain'],
      interval: 120,
      volume: 45,
      muted: false
    }
  };

  let state = loadState();
  let selectedMoodIds = new Set();
  let lastSelectedMood = null;
  let currentPermissionIdx = 0;

  // Diary & Calendar state
  let journalScope = 'day'; // 'day' | 'all'
  let selectedJournalCats = new Set(); // multi-select category filters
  let selectedDateKey = getTodayDateKey();
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth(); // 0-11
  let selectedDiaryMoodIds = new Set([DATA.MOODS[0].id]);
  let diaryPromptIdx = 0;

  // Body scan feelings memory per zone (multi-select)
  const zoneFeelingsMap = {};

  // Breathing engine state
  let currentBreathMode = '426';
  let breathRunning = false;
  let breathTimer = null;
  let breathPhaseIdx = 0;
  let breathPhaseRemaining = 0;
  let breathTotalRemaining = 0;
  let breathCycles = 0;

  // Sleep mode state
  let sleepBreathRunning = false;
  let sleepBreathTimer = null;
  let sleepCountdownTimer = null;
  let sleepRemainingSec = 0;
  let sleepMantraIdx = 0;

  // Body scan state
  let currentBodyZoneIdx = 0;
  const scannedZones = new Set();

  // Grounding state
  const groundingDone = new Set();

  // Onboarding tour state
  let tourActive = false;
  let tourIndex = 0;
  let highlightedEl = null;
  let tourDraggedManually = false;

  // ---------------- Date & Storage Helpers ----------------
  function toDateKey(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function getTodayDateKey() {
    return toDateKey(new Date());
  }

  function formatDateKeyPretty(dateKey) {
    const [y, m, d] = dateKey.split('-');
    const isToday = dateKey === getTodayDateKey();
    return `${y}/${m}/${d}${isToday ? '（今天）' : ''}`;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredCloneSafe(defaultState);
      const parsed = JSON.parse(raw);
      const merged = {
        ...structuredCloneSafe(defaultState),
        ...parsed,
        soundPrefs: {
          ...defaultState.soundPrefs,
          ...(parsed.soundPrefs || {})
        },
        stabilityItems: Array.isArray(parsed.stabilityItems) && parsed.stabilityItems.length
          ? parsed.stabilityItems
          : structuredCloneSafe(defaultState.stabilityItems)
      };
      // Ensure legacy entries have dateKey
      merged.journal = (merged.journal || []).map((entry) => ({
        ...entry,
        dateKey: entry.dateKey || toDateKey(entry.date || new Date())
      }));
      return merged;
    } catch (_) {
      return structuredCloneSafe(defaultState);
    }
  }

  function structuredCloneSafe(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
    updateStatsUI();
  }

  function formatTime(iso) {
    const d = new Date(iso);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getForestStage(seeds) {
    if (seeds >= 45) return { emoji: '✨', label: '✨ 繁花自在', name: '繁花自在' };
    if (seeds >= 25) return { emoji: '🌳', label: '🌳 溫柔成林', name: '溫柔成林' };
    if (seeds >= 10) return { emoji: '🌿', label: '🌿 綠意微光', name: '綠意微光' };
    return { emoji: '🌱', label: '🌱 靜心萌芽', name: '靜心萌芽' };
  }

  // ---------------- Toast Notification ----------------
  let toastTimeout = null;
  function showToast(msg) {
    const el = document.getElementById('gentle-toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      el.classList.add('hidden');
    }, 2900);
  }

  // ---------------- Navigation ----------------
  function switchTab(tabId, shouldScroll = true) {
    document.querySelectorAll('.tab-view').forEach((v) => v.classList.remove('active'));
    const target = document.getElementById('view-' + tabId);
    if (target) target.classList.add('active');

    document.querySelectorAll('.nav-pill, .mobile-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    if (shouldScroll) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function switchSubtab(parentViewId, subtabId) {
    const view = document.getElementById(parentViewId);
    if (!view) return;
    view.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.subtab === subtabId);
    });
    view.querySelectorAll('.subtab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === 'panel-' + subtabId);
    });
  }

  function handleJump(jumpCode) {
    if (!jumpCode) return;
    const [tab, target] = jumpCode.split(':');
    switchTab(tab);

    if (tab === 'breathe') {
      if (target === 'sos') {
        switchSubtab('view-breathe', 'sos-grounding');
      } else if (DATA.BREATHING_MODES[target]) {
        switchSubtab('view-breathe', 'breathe-guide');
        selectBreathMode(target);
      }
    } else if (tab === 'letters') {
      switchSubtab('view-letters', target === 'release' ? 'release-ritual' : 'inner-child');
    } else if (tab === 'daily') {
      switchSubtab('view-daily', target || 'three-questions');
    } else if (tab === 'map') {
      switchSubtab('view-map', target || 'my-journal');
    }
  }

  // ---------------- Time-Based Warm Greeting ----------------
  function initGreeting() {
    const h = new Date().getHours();
    let badge = '🌿 溫柔陪伴';
    let title = '歡迎回到自己身邊';
    if (h >= 5 && h < 11) {
      badge = '☀️ 晨間自然醒';
      title = '早安，深呼吸迎接今天';
    } else if (h >= 11 && h < 17) {
      badge = '🍃 午後小憩';
      title = '午安，給自己一點留白';
    } else if (h >= 17 && h < 22) {
      badge = '🌇 黃昏歸位';
      title = '晚安，卸下白天的緊繃';
    } else {
      badge = '🌙 深夜陪伴';
      title = '夜深了，安心陪陪自己';
    }
    document.getElementById('greeting-time-badge').textContent = badge;
    document.getElementById('greeting-title').textContent = title;
  }

  function updateForestVisual(seeds) {
    const svg = document.getElementById('forest-visual-svg');
    if (!svg) return;
    const s2 = svg.querySelector('.forest-stage-2');
    const s3 = svg.querySelector('.forest-stage-3');
    const s4 = svg.querySelector('.forest-stage-4');
    if (s2) s2.setAttribute('opacity', seeds >= 3 ? '1' : seeds >= 1 ? '0.55' : '0.22');
    if (s3) s3.setAttribute('opacity', seeds >= 15 ? '1' : seeds >= 8 ? '0.55' : '0.16');
    if (s4) s4.setAttribute('opacity', seeds >= 30 ? '1' : seeds >= 15 ? '0.6' : '0.2');
  }

  function updateStatsUI() {
    const seeds = state.completedSections.length;
    const entries = state.journal.length;
    const uniqueDays = new Set(state.journal.map((j) => j.dateKey || toDateKey(j.date))).size;
    const stage = getForestStage(seeds);

    document.getElementById('stat-seeds').textContent = seeds;
    document.getElementById('stat-forest-stage').textContent = stage.label;
    document.getElementById('stat-entries').textContent = entries;
    document.getElementById('stat-diary-days').textContent = uniqueDays > 0
      ? `📓 陪伴 ${uniqueDays} 天`
      : '📓 寫第一篇';

    const pct = Math.round((seeds / 50) * 100);
    document.getElementById('map-progress-text').textContent = `${seeds} / 50 顆微光`;
    document.getElementById('map-forest-emoji').textContent = stage.emoji;
    document.getElementById('map-forest-stage-desc').textContent = stage.name;
    document.getElementById('map-progress-fill').style.width = `${pct}%`;

    const totalDaysEl = document.getElementById('diary-total-days');
    const totalNotesEl = document.getElementById('diary-total-notes');
    if (totalDaysEl) totalDaysEl.textContent = uniqueDays;
    if (totalNotesEl) totalNotesEl.textContent = entries;

    updateForestVisual(seeds);
  }

  // ---------------- Ambient Soundscape Controller (Auto-play + Auto-cycle + Live Volume) ----------------
  function syncAllVolumeSliders(volPercent) {
    const clamped = Math.max(0, Math.min(100, Math.round(volPercent)));
    ['header-volume-slider', 'sound-volume', 'sleep-volume-slider'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = String(clamped);
    });
  }

  function initAudioControls() {
    const popover = document.getElementById('sound-popover');
    const toggleBtn = document.getElementById('sound-panel-btn');
    const closeBtn = document.getElementById('close-sound-popover');
    const stopBtn = document.getElementById('stop-sound-btn');
    const volSlider = document.getElementById('sound-volume');
    const headerVolSlider = document.getElementById('header-volume-slider');
    const dot = document.getElementById('sound-status-dot');
    const label = document.getElementById('sound-btn-label');

    const modeAutoBtn = document.getElementById('sound-mode-auto');
    const modeManualBtn = document.getElementById('sound-mode-manual');
    const autoBar = document.getElementById('sound-auto-bar');
    const intervalSelect = document.getElementById('sound-auto-interval');
    const nextBtn = document.getElementById('sound-next-btn');
    const statusHint = document.getElementById('sound-status-hint');

    const presetNames = {
      rain: '森林微雨',
      ocean: '晨曦海浪',
      wind: '山谷微風',
      bowl: '暖心頌缽'
    };
    const presetShort = {
      rain: '微雨',
      ocean: '海浪',
      wind: '微風',
      bowl: '頌缽'
    };

    // Restore saved sound preferences & volume
    const savedVol = typeof state.soundPrefs.volume === 'number' ? state.soundPrefs.volume : 45;
    syncAllVolumeSliders(savedVol);
    window.NatureAudio.setVolume(savedVol / 100);
    intervalSelect.value = String(state.soundPrefs.interval || 120);
    window.NatureAudio.setAutoInterval(state.soundPrefs.interval || 120);

    function formatPresetsLabel(presets, mode) {
      if (!presets || !presets.length) return '音景';
      if (presets.length === 1) {
        return mode === 'auto' ? `自動・${presetShort[presets[0]]}` : presetNames[presets[0]];
      }
      if (presets.length === 2) {
        return `${presetShort[presets[0]]}＋${presetShort[presets[1]]}`;
      }
      return `${presets.length}種混音`;
    }

    function syncSleepSoundChips(s) {
      const activeList = s.presets || [];
      document.querySelectorAll('#sleep-sound-chips .sleep-chip').forEach((chip) => {
        const key = chip.dataset.sleepSound;
        let isActive = false;
        if (!s.isPlaying && key === 'off') isActive = true;
        else if (s.isPlaying && s.mode === 'auto' && key === 'auto') isActive = true;
        else if (s.isPlaying && s.mode === 'manual' && activeList.includes(key)) isActive = true;
        chip.classList.toggle('active', isActive);
      });
    }

    function refreshAudioUI(audioState) {
      const s = audioState || window.NatureAudio.getState();
      const activeList = s.presets || [];
      const activeMode = s.isPlaying ? s.mode : state.soundPrefs.mode;

      dot.classList.toggle('playing', s.isPlaying);
      if (s.isPlaying && activeList.length) {
        label.textContent = s.waitingForGesture
          ? `點擊喚醒・${presetShort[activeList[0]]}`
          : formatPresetsLabel(activeList, s.mode);
      } else {
        label.textContent = '音景';
      }

      modeAutoBtn.classList.toggle('active', activeMode === 'auto');
      modeManualBtn.classList.toggle('active', activeMode === 'manual');
      autoBar.classList.toggle('hidden', activeMode !== 'auto');

      document.querySelectorAll('.sound-card').forEach((card) => {
        card.classList.toggle('active', activeList.includes(card.dataset.sound));
      });

      if (s.isPlaying && activeList.length) {
        const mins = Math.round(s.autoIntervalSec / 60);
        const mixText = activeList.map((p) => presetNames[p]).join(' ＋ ');
        if (s.waitingForGesture) {
          statusHint.textContent = `🌿 點擊畫面任一處即可喚醒「${mixText}」`;
        } else {
          statusHint.textContent = s.mode === 'auto'
            ? `✨ 自動流轉：${mixText}（每 ${mins} 分鐘切換）`
            : `🎧 混音中：${mixText}（可再點選疊加或取消）`;
        }
      } else {
        statusHint.textContent = '點選下方音景可自由複選混音';
      }

      syncSleepSoundChips(s);
    }

    window.NatureAudio.onChange((audioState) => {
      if (audioState.presets && audioState.presets.length) {
        state.soundPrefs.presets = audioState.presets;
        state.soundPrefs.preset = audioState.presets[0];
      }
      refreshAudioUI(audioState);
    });

    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      popover.classList.toggle('hidden');
      refreshAudioUI();
    });

    closeBtn.addEventListener('click', () => popover.classList.add('hidden'));

    document.addEventListener('click', (e) => {
      if (
        !tourActive &&
        !popover.classList.contains('hidden') &&
        !popover.contains(e.target) &&
        !toggleBtn.contains(e.target)
      ) {
        popover.classList.add('hidden');
      }
    });

    modeAutoBtn.addEventListener('click', () => {
      state.soundPrefs.mode = 'auto';
      state.soundPrefs.muted = false;
      saveState();
      window.NatureAudio.setAutoInterval(Number(intervalSelect.value));
      window.NatureAudio.setMode('auto');
      const cur = window.NatureAudio.getCurrentPreset();
      showToast(`✨ 自動流轉中（${presetNames[cur] || '森林微雨'}）`);
    });

    modeManualBtn.addEventListener('click', () => {
      state.soundPrefs.mode = 'manual';
      saveState();
      window.NatureAudio.setMode('manual');
      showToast('🎧 複選混音模式：可同時點選多種自然音');
    });

    intervalSelect.addEventListener('change', () => {
      const sec = Number(intervalSelect.value);
      state.soundPrefs.interval = sec;
      saveState();
      window.NatureAudio.setAutoInterval(sec);
      showToast(`每 ${Math.round(sec / 60)} 分鐘柔和切換`);
    });

    nextBtn.addEventListener('click', () => {
      state.soundPrefs.mode = 'auto';
      state.soundPrefs.muted = false;
      saveState();
      window.NatureAudio.nextPreset(true);
      const cur = window.NatureAudio.getCurrentPreset();
      showToast(`🌿 切換為「${presetNames[cur]}」`);
    });

    // Multi-select sound cards!
    document.querySelectorAll('.sound-card').forEach((card) => {
      card.addEventListener('click', () => {
        const preset = card.dataset.sound;
        const added = window.NatureAudio.togglePreset(preset);
        const activeList = window.NatureAudio.getActivePresets();
        state.soundPrefs.mode = 'manual';
        state.soundPrefs.presets = activeList;
        state.soundPrefs.preset = activeList[0] || 'rain';
        state.soundPrefs.muted = activeList.length === 0;
        saveState();
        if (activeList.length === 0) {
          showToast('🔇 已靜音');
        } else if (added) {
          showToast(`🎧 已加入「${presetNames[preset]}」${activeList.length > 1 ? `（共 ${activeList.length} 種混音）` : ''}`);
        } else {
          showToast(`已移出「${presetNames[preset]}」`);
        }
      });
    });

    stopBtn.addEventListener('click', () => {
      state.soundPrefs.muted = true;
      saveState();
      window.NatureAudio.stopAmbient();
      showToast('🔇 已靜音');
    });

    function applyVolumeInput(val) {
      const v = Number(val);
      state.soundPrefs.volume = v;
      syncAllVolumeSliders(v);
      window.NatureAudio.setVolume(v / 100);
      if (v > 0 && !window.NatureAudio.getCurrentPreset()) {
        state.soundPrefs.muted = false;
        window.NatureAudio.autoStartOnLoad(
          state.soundPrefs.mode || 'auto',
          state.soundPrefs.presets || [state.soundPrefs.preset || 'rain']
        );
      }
      saveState();
    }

    volSlider.addEventListener('input', () => applyVolumeInput(volSlider.value));
    if (headerVolSlider) {
      headerVolSlider.addEventListener('input', () => applyVolumeInput(headerVolSlider.value));
    }

    document.getElementById('bedtime-sound-btn').addEventListener('click', () => {
      state.soundPrefs.mode = 'manual';
      state.soundPrefs.presets = ['ocean'];
      state.soundPrefs.preset = 'ocean';
      state.soundPrefs.muted = false;
      saveState();
      window.NatureAudio.startPreset('ocean', false);
      showToast('🌊 已開啟晨曦海浪');
    });

    if (!state.soundPrefs.muted) {
      window.NatureAudio.autoStartOnLoad(
        state.soundPrefs.mode || 'auto',
        state.soundPrefs.presets || [state.soundPrefs.preset || 'rain']
      );
    }

    refreshAudioUI();
  }

  // ---------------- Draggable Interactive Onboarding Tour ----------------
  function initOnboardingTour() {
    const tourEl = document.getElementById('onboarding-tour');
    const dragHandle = document.getElementById('tour-drag-handle');
    const iconEl = document.getElementById('tour-big-icon');
    const badgeEl = document.getElementById('tour-badge');
    const counterEl = document.getElementById('tour-step-counter');
    const fillEl = document.getElementById('tour-progress-fill');
    const titleEl = document.getElementById('tour-title');
    const descEl = document.getElementById('tour-desc');
    const prevBtn = document.getElementById('tour-prev-btn');
    const nextBtn = document.getElementById('tour-next-btn');
    const skipBtn = document.getElementById('tour-skip-btn');
    const closeBtn = document.getElementById('tour-close-btn');
    const openBtn = document.getElementById('open-tour-btn');
    const soundPopover = document.getElementById('sound-popover');

    const steps = DATA.ONBOARDING_STEPS;

    // Smooth Pointer Dragging for Tour Card
    let isDragging = false;
    let offsetX = 0;
    let offsetY = 0;

    function resetTourPosition() {
      tourDraggedManually = false;
      tourEl.style.left = '';
      tourEl.style.top = '';
      tourEl.style.right = '';
      tourEl.style.bottom = '';
    }

    function clampTourToViewport() {
      if (!tourDraggedManually) return;
      const rect = tourEl.getBoundingClientRect();
      const maxX = Math.max(12, window.innerWidth - rect.width - 12);
      const maxY = Math.max(12, window.innerHeight - rect.height - 12);
      const clampedX = Math.max(12, Math.min(maxX, rect.left));
      const clampedY = Math.max(12, Math.min(maxY, rect.top));
      tourEl.style.left = `${clampedX}px`;
      tourEl.style.top = `${clampedY}px`;
      tourEl.style.right = 'auto';
      tourEl.style.bottom = 'auto';
    }

    dragHandle.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return; // Allow close button click
      isDragging = true;
      tourDraggedManually = true;
      const rect = tourEl.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;

      tourEl.classList.remove('tour-left');
      tourEl.style.left = `${rect.left}px`;
      tourEl.style.top = `${rect.top}px`;
      tourEl.style.right = 'auto';
      tourEl.style.bottom = 'auto';
      dragHandle.classList.add('dragging');
      if (dragHandle.setPointerCapture) {
        dragHandle.setPointerCapture(e.pointerId);
      }
      e.preventDefault();
    });

    dragHandle.addEventListener('pointermove', (e) => {
      if (!isDragging) return;
      const rect = tourEl.getBoundingClientRect();
      const maxX = Math.max(12, window.innerWidth - rect.width - 12);
      const maxY = Math.max(12, window.innerHeight - rect.height - 12);
      const nextX = Math.max(12, Math.min(maxX, e.clientX - offsetX));
      const nextY = Math.max(12, Math.min(maxY, e.clientY - offsetY));
      tourEl.style.left = `${nextX}px`;
      tourEl.style.top = `${nextY}px`;
    });

    function finishDrag(e) {
      if (!isDragging) return;
      isDragging = false;
      dragHandle.classList.remove('dragging');
      if (dragHandle.releasePointerCapture) {
        try { dragHandle.releasePointerCapture(e.pointerId); } catch (_) {}
      }
    }

    dragHandle.addEventListener('pointerup', finishDrag);
    dragHandle.addEventListener('pointercancel', finishDrag);
    window.addEventListener('resize', clampTourToViewport);

    function clearHighlight() {
      if (highlightedEl) {
        highlightedEl.classList.remove('tour-highlight');
        highlightedEl = null;
      }
    }

    function renderStep(idx) {
      clearHighlight();
      tourIndex = Math.max(0, Math.min(steps.length - 1, idx));
      const step = steps[tourIndex];

      if (step.tab) {
        switchTab(step.tab, false);
      }
      if (step.tab && step.subtab) {
        switchSubtab('view-' + step.tab, step.subtab);
      }
      if (step.openSoundPopover) {
        soundPopover.classList.remove('hidden');
        if (!tourDraggedManually) tourEl.classList.add('tour-left');
      } else {
        soundPopover.classList.add('hidden');
        if (!tourDraggedManually) tourEl.classList.remove('tour-left');
      }

      if (iconEl) iconEl.textContent = step.icon || '🌿';
      badgeEl.textContent = step.badge;
      counterEl.textContent = `${tourIndex + 1} / ${steps.length}`;
      fillEl.style.width = `${Math.round(((tourIndex + 1) / steps.length) * 100)}%`;
      titleEl.textContent = step.title;
      descEl.textContent = step.desc;

      prevBtn.disabled = tourIndex === 0;
      prevBtn.style.opacity = tourIndex === 0 ? '0.45' : '1';
      nextBtn.textContent = tourIndex === steps.length - 1 ? '🌿 開始使用' : '下一步 →';

      if (step.highlight) {
        const target = document.querySelector(step.highlight);
        if (target) {
          highlightedEl = target;
          target.classList.add('tour-highlight');
          if (!step.openSoundPopover) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      }
      clampTourToViewport();
    }

    function startTour(startIdx = 0) {
      resetTourPosition();
      tourActive = true;
      tourEl.classList.remove('hidden');
      renderStep(startIdx);
    }

    function endTour(completed = false) {
      tourActive = false;
      clearHighlight();
      soundPopover.classList.add('hidden');
      tourEl.classList.remove('tour-left');
      resetTourPosition();
      tourEl.classList.add('hidden');
      state.onboardingDone = true;
      saveState();
      switchTab('home', true);
      if (completed) {
        showToast('🌿 歡迎來到自然療癒之森，照自己的步調慢慢開始吧');
      }
    }

    openBtn.addEventListener('click', () => startTour(0));
    prevBtn.addEventListener('click', () => {
      if (tourIndex > 0) renderStep(tourIndex - 1);
    });
    nextBtn.addEventListener('click', () => {
      if (tourIndex < steps.length - 1) {
        renderStep(tourIndex + 1);
      } else {
        endTour(true);
      }
    });
    skipBtn.addEventListener('click', () => endTour(false));
    closeBtn.addEventListener('click', () => endTour(false));

    if (!state.onboardingDone) {
      setTimeout(() => startTour(0), 450);
    }
  }

  // ---------------- Sleep Sanctuary Mode (暗夜睡眠模式) ----------------
  function initSleepMode() {
    const overlay = document.getElementById('sleep-overlay');
    const openBtn = document.getElementById('open-sleep-btn');
    const quickLaunchBtn = document.getElementById('quick-sleep-launch');
    const bedtimeEnterBtn = document.getElementById('bedtime-enter-sleep-btn');
    const closeBtn = document.getElementById('close-sleep-btn');

    const orb = document.getElementById('sleep-breath-orb');
    const orbPhaseEl = document.getElementById('sleep-orb-phase');
    const orbCountEl = document.getElementById('sleep-orb-count');
    const breathToggleBtn = document.getElementById('sleep-breath-toggle');
    const mantraEl = document.getElementById('sleep-mantra-text');
    const nextMantraBtn = document.getElementById('sleep-next-mantra');

    const worryInput = document.getElementById('sleep-worry-input');
    const releaseWorryBtn = document.getElementById('sleep-release-worry-btn');
    const timerStatusEl = document.getElementById('sleep-timer-status');
    const volSlider = document.getElementById('sleep-volume-slider');
    const brightSlider = document.getElementById('sleep-brightness-slider');
    const dimmerEl = document.getElementById('sleep-dimmer');

    const sleepPhases = [
      { label: '吸氣', seconds: 4, state: 'inhale' },
      { label: '輕停', seconds: 7, state: 'hold' },
      { label: '緩吐', seconds: 8, state: 'exhale' }
    ];

    function stopSleepBreath() {
      sleepBreathRunning = false;
      clearInterval(sleepBreathTimer);
      sleepBreathTimer = null;
      orb.classList.remove('inhale', 'hold', 'exhale');
      orb.style.transitionDuration = '0.8s';
      orbPhaseEl.textContent = '晚安';
      orbCountEl.textContent = '4-7-8 助眠呼吸';
      breathToggleBtn.textContent = '開始 4-7-8 助眠呼吸';
    }

    function startSleepBreath() {
      sleepBreathRunning = true;
      let pIdx = 0;
      let rem = sleepPhases[0].seconds;
      breathToggleBtn.textContent = '暫停呼吸光圈';

      function applyPhase(p) {
        orb.classList.remove('inhale', 'hold', 'exhale');
        orb.style.transitionDuration = `${p.seconds}s`;
        void orb.offsetWidth;
        orb.classList.add(p.state);
        orbPhaseEl.textContent = p.label;
        orbCountEl.textContent = `${rem} 秒`;
      }

      applyPhase(sleepPhases[0]);
      sleepBreathTimer = setInterval(() => {
        if (!sleepBreathRunning) return;
        rem -= 1;
        if (rem <= 0) {
          pIdx = (pIdx + 1) % sleepPhases.length;
          rem = sleepPhases[pIdx].seconds;
          applyPhase(sleepPhases[pIdx]);
        } else {
          orbCountEl.textContent = `${rem} 秒`;
        }
      }, 1000);
    }

    function updateTimerDisplay() {
      if (sleepRemainingSec <= 0) {
        timerStatusEl.textContent = '倒數自動關音：未設定';
        return;
      }
      const m = Math.floor(sleepRemainingSec / 60);
      const s = sleepRemainingSec % 60;
      timerStatusEl.textContent = `⏳ 倒數自動關音：${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }

    function setSleepTimerMinutes(mins) {
      clearInterval(sleepCountdownTimer);
      sleepCountdownTimer = null;
      sleepRemainingSec = mins * 60;

      document.querySelectorAll('#sleep-timer-chips .sleep-chip').forEach((c) => {
        c.classList.toggle('active', Number(c.dataset.sleepMin) === mins);
      });

      updateTimerDisplay();
      if (mins <= 0) {
        showToast('已取消自動關音定時');
        return;
      }

      showToast(`🌙 已設定 ${mins} 分鐘後柔和淡出背景音`);
      sleepCountdownTimer = setInterval(() => {
        sleepRemainingSec -= 1;
        if (sleepRemainingSec <= 0) {
          clearInterval(sleepCountdownTimer);
          sleepCountdownTimer = null;
          sleepRemainingSec = 0;
          updateTimerDisplay();
          document.querySelectorAll('#sleep-timer-chips .sleep-chip').forEach((c) => {
            c.classList.toggle('active', Number(c.dataset.sleepMin) === 0);
          });
          // Gentle 5-second fadeout so user won't be startled awake
          window.NatureAudio.stopAmbient(5.0);
          stopSleepBreath();
          timerStatusEl.textContent = '🌙 背景音已柔和淡出，祝你好夢';
        } else {
          updateTimerDisplay();
        }
      }, 1000);
    }

    function openSleepOverlay() {
      overlay.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
      if (window.NativeBridge) {
        window.NativeBridge.setStatusBarTheme('sleep');
        window.NativeBridge.hapticLight();
      }
      mantraEl.textContent = DATA.SLEEP_MANTRAS[sleepMantraIdx];
      // Sync brightness
      const bVal = Number(brightSlider.value);
      dimmerEl.style.opacity = ((100 - bVal) / 100) * 0.85;
      // Gently start ocean soundscape if nothing is playing yet
      if (!window.NatureAudio.getCurrentPreset()) {
        state.soundPrefs.mode = 'manual';
        saveState();
        window.NatureAudio.setVolume(Number(volSlider.value) / 100);
        window.NatureAudio.startPreset('ocean', false);
      }
    }

    function closeSleepOverlay() {
      stopSleepBreath();
      overlay.classList.add('hidden');
      document.body.style.overflow = '';
      if (window.NativeBridge) {
        window.NativeBridge.setStatusBarTheme('day');
      }
    }

    openBtn.addEventListener('click', openSleepOverlay);
    if (quickLaunchBtn) quickLaunchBtn.addEventListener('click', openSleepOverlay);
    if (bedtimeEnterBtn) bedtimeEnterBtn.addEventListener('click', openSleepOverlay);
    closeBtn.addEventListener('click', closeSleepOverlay);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !overlay.classList.contains('hidden')) {
        closeSleepOverlay();
      }
    });

    breathToggleBtn.addEventListener('click', () => {
      if (sleepBreathRunning) stopSleepBreath();
      else startSleepBreath();
    });

    nextMantraBtn.addEventListener('click', () => {
      sleepMantraIdx = (sleepMantraIdx + 1) % DATA.SLEEP_MANTRAS.length;
      mantraEl.textContent = DATA.SLEEP_MANTRAS[sleepMantraIdx];
    });

    releaseWorryBtn.addEventListener('click', () => {
      const val = worryInput.value.trim();
      if (!val) {
        showToast('沒有煩惱也很好，安心閉上眼睛休息吧 🌙');
        return;
      }
      worryInput.value = '';
      window.NatureAudio.playChime(396, 0.08);
      showToast('✨ 已輕輕把這件事放到明天，今晚只管好好睡覺');
    });

    document.querySelectorAll('#sleep-sound-chips .sleep-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const key = chip.dataset.sleepSound;
        if (key === 'off') {
          state.soundPrefs.muted = true;
          saveState();
          window.NatureAudio.stopAmbient(1.2);
        } else if (key === 'auto') {
          state.soundPrefs.mode = 'auto';
          state.soundPrefs.muted = false;
          saveState();
          window.NatureAudio.startAutoCycle('ocean');
        } else {
          // Multi-select mix in Sleep Mode!
          window.NatureAudio.togglePreset(key);
          const activeList = window.NatureAudio.getActivePresets();
          state.soundPrefs.mode = 'manual';
          state.soundPrefs.presets = activeList;
          state.soundPrefs.muted = activeList.length === 0;
          saveState();
        }
      });
    });

    document.querySelectorAll('#sleep-timer-chips .sleep-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        setSleepTimerMinutes(Number(chip.dataset.sleepMin));
      });
    });

    volSlider.addEventListener('input', () => {
      const v = Number(volSlider.value);
      state.soundPrefs.volume = v;
      syncAllVolumeSliders(v);
      window.NatureAudio.setVolume(v / 100);
      saveState();
    });

    brightSlider.addEventListener('input', () => {
      const bVal = Number(brightSlider.value);
      dimmerEl.style.opacity = ((100 - bVal) / 100) * 0.85;
    });
  }

  // ---------------- Home: Multi-Select Mood Weather Check-in ----------------
  function initMoodCheckin() {
    const grid = document.getElementById('mood-selector');
    const responseBox = document.getElementById('mood-response-box');
    const slider = document.getElementById('mood-temp-slider');
    const tempVal = document.getElementById('mood-temp-val');
    const startBtn = document.getElementById('mood-start-practice-btn');
    const saveBtn = document.getElementById('mood-save-checkin-btn');

    grid.innerHTML = DATA.MOODS.map((m) => `
      <button class="mood-btn" data-mood="${m.id}">
        <span class="mood-emoji">${m.emoji}</span>
        <span class="mood-name">${m.name}</span>
      </button>
    `).join('');

    function updateMoodResponse() {
      const activeMoods = DATA.MOODS.filter((m) => selectedMoodIds.has(m.id));
      grid.querySelectorAll('.mood-btn').forEach((b) => {
        b.classList.toggle('selected', selectedMoodIds.has(b.dataset.mood));
      });

      if (!activeMoods.length) {
        responseBox.classList.add('hidden');
        return;
      }

      const primary = (lastSelectedMood && selectedMoodIds.has(lastSelectedMood.id))
        ? lastSelectedMood
        : activeMoods[activeMoods.length - 1];

      if (activeMoods.length === 1) {
        document.getElementById('mood-naming-sentence').textContent = `「${primary.naming}」`;
        document.getElementById('mood-empathy-text').textContent = primary.empathy;
      } else {
        const names = activeMoods.map((m) => `${m.emoji}${m.name}`).join('・');
        document.getElementById('mood-naming-sentence').textContent = `「我看見此刻交織著 ${names}，允許這些感受存在。」`;
        document.getElementById('mood-empathy-text').textContent = primary.empathy;
      }
      startBtn.textContent = primary.practiceLabel;
      responseBox.classList.remove('hidden');
    }

    grid.querySelectorAll('.mood-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mood = DATA.MOODS.find((m) => m.id === btn.dataset.mood);
        if (!mood) return;
        if (selectedMoodIds.has(mood.id)) {
          selectedMoodIds.delete(mood.id);
        } else {
          selectedMoodIds.add(mood.id);
          lastSelectedMood = mood;
        }
        updateMoodResponse();
      });
    });

    slider.addEventListener('input', () => {
      tempVal.textContent = slider.value;
    });

    startBtn.addEventListener('click', () => {
      const activeMoods = DATA.MOODS.filter((m) => selectedMoodIds.has(m.id));
      const primary = (lastSelectedMood && selectedMoodIds.has(lastSelectedMood.id))
        ? lastSelectedMood
        : activeMoods[0];
      if (primary) handleJump(primary.jump);
    });

    saveBtn.addEventListener('click', () => {
      const activeMoods = DATA.MOODS.filter((m) => selectedMoodIds.has(m.id));
      if (!activeMoods.length) return;
      const titleCombo = activeMoods.map((m) => `${m.emoji}${m.name}`).join('・');
      const bodyLines = activeMoods.map((m) => `• ${m.naming}`).join('\n');
      addJournalEntry(
        'mood',
        `${titleCombo}（${slider.value}/10）`,
        bodyLines
      );
      showToast('📓 已將複選心情收進今日日記');
    });
  }

  // ---------------- Home: Daily Permission Card ----------------
  function initPermissionCard() {
    const daySeed = Math.floor(Date.now() / 86400000);
    currentPermissionIdx = daySeed % DATA.PERMISSION_CARDS.length;

    function renderPermission() {
      const card = DATA.PERMISSION_CARDS[currentPermissionIdx];
      const artEl = document.getElementById('permission-art');
      if (artEl) artEl.textContent = card.icon || '🌿';
      document.getElementById('permission-kicker').textContent = card.kicker;
      document.getElementById('permission-quote').textContent = card.quote;
      document.getElementById('permission-practice').textContent = `🌱 ${card.practice}`;
    }

    renderPermission();

    document.getElementById('draw-permission-btn').addEventListener('click', () => {
      currentPermissionIdx = (currentPermissionIdx + 1) % DATA.PERMISSION_CARDS.length;
      renderPermission();
    });

    document.getElementById('accept-permission-btn').addEventListener('click', () => {
      const card = DATA.PERMISSION_CARDS[currentPermissionIdx];
      addJournalEntry('joy', `🌿 今日允許時刻：${card.kicker}`, `${card.quote}\n${card.practice}`);
      showToast('已收進今日日記本 ✨');
    });
  }

  // ---------------- Breathing & 90s Wave Studio ----------------
  function selectBreathMode(modeKey) {
    stopBreathing(true);
    currentBreathMode = modeKey;
    const mode = DATA.BREATHING_MODES[modeKey];
    document.querySelectorAll('#breathing-mode-selector .mode-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.mode === modeKey);
    });
    const descEl = document.getElementById('breathing-mode-desc');
    descEl.innerHTML = (mode.rhythm || []).map((r, i) =>
      `<span class="rhythm-chip">${r}</span>${i < mode.rhythm.length - 1 ? '<span class="rhythm-arrow">→</span>' : ''}`
    ).join('');
    document.getElementById('breath-phase-label').textContent = '準備好了嗎';
    document.getElementById('breath-countdown').textContent = mode.isCountdown ? `${mode.totalSeconds}s` : '▶';
    document.getElementById('breath-whisper').textContent = '你安全了・可以放鬆';
    document.getElementById('breath-cycle-info').textContent = mode.isCountdown
      ? `${mode.totalSeconds} 秒倒數`
      : '0 回合';
  }

  function applyOrbPhase(phase) {
    const orb = document.getElementById('breath-orb');
    const halo = document.getElementById('breath-halo-outer');
    orb.classList.remove('inhale', 'hold', 'exhale');
    orb.style.transitionDuration = `${phase.seconds}s`;
    halo.style.transitionDuration = `${phase.seconds}s`;

    void orb.offsetWidth;
    orb.classList.add(phase.state);
    halo.style.transform = phase.state === 'exhale' ? 'scale(0.76)' : 'scale(1.16)';

    document.getElementById('breath-phase-label').textContent = phase.label;
    document.getElementById('breath-whisper').textContent = phase.whisper;

    if (document.getElementById('breath-chime-checkbox').checked) {
      const freq = phase.state === 'inhale' ? 432 : phase.state === 'hold' ? 528 : 396;
      window.NatureAudio.playChime(freq, 0.1);
    }
    if (window.NativeBridge) {
      window.NativeBridge.hapticLight();
    }
  }

  function stopBreathing(resetVisual = false) {
    breathRunning = false;
    clearInterval(breathTimer);
    breathTimer = null;
    document.getElementById('breath-toggle-btn').textContent = '開始陪伴呼吸';
    if (resetVisual) {
      breathCycles = 0;
      const orb = document.getElementById('breath-orb');
      const halo = document.getElementById('breath-halo-outer');
      orb.classList.remove('inhale', 'hold', 'exhale');
      orb.style.transitionDuration = '0.8s';
      halo.style.transform = 'scale(0.75)';
    }
  }

  function startBreathing() {
    const mode = DATA.BREATHING_MODES[currentBreathMode];
    breathRunning = true;
    breathPhaseIdx = 0;
    breathCycles = 0;
    breathTotalRemaining = mode.isCountdown ? mode.totalSeconds : 0;

    document.getElementById('breath-toggle-btn').textContent = '暫停休息一下';

    function enterPhase(idx) {
      const phase = mode.phases[idx];
      breathPhaseRemaining = phase.seconds;
      applyOrbPhase(phase);
      renderCountdown();
    }

    function renderCountdown() {
      if (mode.isCountdown) {
        document.getElementById('breath-countdown').textContent = `${breathTotalRemaining}s`;
        document.getElementById('breath-cycle-info').textContent =
          `還剩 ${breathTotalRemaining} 秒，慢慢呼吸，你做得很好`;
      } else {
        document.getElementById('breath-countdown').textContent = `${breathPhaseRemaining}`;
        document.getElementById('breath-cycle-info').textContent = `已完成 ${breathCycles} 個呼吸循環`;
      }
    }

    enterPhase(0);

    breathTimer = setInterval(() => {
      if (!breathRunning) return;

      if (mode.isCountdown) {
        breathTotalRemaining -= 1;
        if (breathTotalRemaining <= 0) {
          stopBreathing(true);
          document.getElementById('breath-phase-label').textContent = '已平穩度過';
          document.getElementById('breath-countdown').textContent = '🌿';
          document.getElementById('breath-whisper').textContent = '謝謝你願意停下來陪伴自己，感覺現在的呼吸是不是穩了一些？';
          document.getElementById('breath-cycle-info').textContent = `已完成 ${mode.name} 練習`;
          if (document.getElementById('breath-chime-checkbox').checked) {
            window.NatureAudio.playChime(528, 0.16);
          }
          showToast(`✨ 已完成「${mode.name}」`);
          return;
        }
      }

      breathPhaseRemaining -= 1;
      if (breathPhaseRemaining <= 0) {
        breathPhaseIdx = (breathPhaseIdx + 1) % mode.phases.length;
        if (breathPhaseIdx === 0) {
          breathCycles += 1;
        }
        enterPhase(breathPhaseIdx);
      } else {
        renderCountdown();
      }
    }, 1000);
  }

  function initBreathingStudio() {
    document.querySelectorAll('#breathing-mode-selector .mode-pill').forEach((pill) => {
      pill.addEventListener('click', () => selectBreathMode(pill.dataset.mode));
    });

    document.getElementById('breath-toggle-btn').addEventListener('click', () => {
      if (breathRunning) {
        stopBreathing(false);
        document.getElementById('breath-phase-label').textContent = '已暫停';
      } else {
        startBreathing();
      }
    });

    document.getElementById('breath-reset-btn').addEventListener('click', () => {
      selectBreathMode(currentBreathMode);
    });

    selectBreathMode('426');
  }

  // ---------------- 5-4-3-2-1 Grounding (Visual Sense Cards) ----------------
  function initGrounding() {
    const container = document.getElementById('grounding-steps-container');
    const doneBanner = document.getElementById('grounding-done-banner');

    function render() {
      container.innerHTML = DATA.GROUNDING_54321.map((step) => {
        const isDone = groundingDone.has(step.num);
        return `
          <button class="sense-tile ${isDone ? 'done' : ''}" data-gnum="${step.num}">
            <span class="sense-big-ico">${step.icon}</span>
            <span class="sense-count-badge">${step.num}</span>
            <span class="sense-short-label">${step.label}</span>
            <span class="sense-check-pill">${isDone ? '✓ 已感受' : '點亮'}</span>
          </button>
        `;
      }).join('');

      container.querySelectorAll('.sense-tile').forEach((btn) => {
        btn.addEventListener('click', () => {
          const num = Number(btn.dataset.gnum);
          if (groundingDone.has(num)) groundingDone.delete(num);
          else groundingDone.add(num);
          render();
          if (groundingDone.size === 5) {
            doneBanner.classList.remove('hidden');
            window.NatureAudio.playChime(528, 0.14);
            if (window.NativeBridge) window.NativeBridge.hapticSoftSuccess();
          } else {
            doneBanner.classList.add('hidden');
          }
        });
      });
    }

    document.getElementById('grounding-reset-btn').addEventListener('click', () => {
      groundingDone.clear();
      doneBanner.classList.add('hidden');
      render();
    });

    render();
  }

  // ---------------- Anxiety Sorter & Reframer ----------------
  function initAnxietyTools() {
    const input = document.getElementById('anxiety-input');
    const followBox = document.getElementById('anxiety-controllable-box');
    const tinyStepInput = document.getElementById('anxiety-tiny-step');
    let pendingConcern = '';

    function renderLists() {
      const cList = document.getElementById('controllable-list');
      const rList = document.getElementById('released-anxiety-list');

      cList.innerHTML = state.controllableAnxieties.length
        ? state.controllableAnxieties.map((item, idx) => `
            <li>
              <span><strong>${escapeHTML(item.concern)}</strong><br/><small>一小步：${escapeHTML(item.step)}</small></span>
              <button class="btn-text-sm" data-del-ctrl="${idx}">完成</button>
            </li>
          `).join('')
        : '<li class="muted-xs">把能控制的事拆成極小一步，壓力就會減半。</li>';

      rList.innerHTML = state.releasedAnxieties.length
        ? state.releasedAnxieties.map((item, idx) => `
            <li>
              <span>🍃 ${escapeHTML(item)}</span>
              <button class="btn-text-sm" data-del-rel="${idx}">移除</button>
            </li>
          `).join('')
        : '<li class="muted-xs">無法控制的事，練習輕輕交給時間。</li>';

      cList.querySelectorAll('[data-del-ctrl]').forEach((b) => {
        b.addEventListener('click', () => {
          state.controllableAnxieties.splice(Number(b.dataset.delCtrl), 1);
          saveState();
          renderLists();
          showToast('太棒了，為你的小行動鼓掌 ✨');
        });
      });

      rList.querySelectorAll('[data-del-rel]').forEach((b) => {
        b.addEventListener('click', () => {
          state.releasedAnxieties.splice(Number(b.dataset.delRel), 1);
          saveState();
          renderLists();
        });
      });
    }

    document.getElementById('anxiety-controllable-btn').addEventListener('click', () => {
      const val = input.value.trim();
      if (!val) {
        showToast('請先寫下一件讓你擔憂的事');
        return;
      }
      pendingConcern = val;
      followBox.classList.remove('hidden');
      tinyStepInput.focus();
    });

    document.getElementById('save-tiny-step-btn').addEventListener('click', () => {
      const step = tinyStepInput.value.trim() || '先深呼吸，做最小的第一步就好';
      if (!pendingConcern) pendingConcern = input.value.trim();
      if (!pendingConcern) return;
      state.controllableAnxieties.unshift({ concern: pendingConcern, step });
      pendingConcern = '';
      input.value = '';
      tinyStepInput.value = '';
      followBox.classList.add('hidden');
      saveState();
      renderLists();
      showToast('🌱 已化為一件溫柔的小行動');
    });

    document.getElementById('anxiety-uncontrollable-btn').addEventListener('click', () => {
      const val = input.value.trim();
      if (!val) {
        showToast('請先寫下一件讓你擔憂的事');
        return;
      }
      state.releasedAnxieties.unshift(val);
      input.value = '';
      followBox.classList.add('hidden');
      saveState();
      renderLists();
      showToast('🍃 已經幫你輕輕放手：「我允許自己不控制一切。」');
    });

    const resultBox = document.getElementById('reframe-result-box');
    const outputText = document.getElementById('reframe-output-text');
    let lastReframe = '';

    document.getElementById('generate-reframe-btn').addEventListener('click', () => {
      const fear = document.getElementById('reframe-fear').value.trim();
      const care = document.getElementById('reframe-care').value.trim();
      const maybe = document.getElementById('reframe-maybe').value.trim();
      if (!fear && !care) {
        showToast('可以先隨意填寫第一或第二格喔');
        return;
      }
      lastReframe = `「雖然我現在對『${fear || '這件事'}』感到緊張，但這其實代表我很在乎『${care || '自己的用心'}』。${maybe ? `也許這會帶來${maybe}。` : ''}雖然我不知道結果會怎樣，但我相信自己會好的。」`;
      outputText.textContent = lastReframe;
      resultBox.classList.remove('hidden');
    });

    document.getElementById('save-reframe-btn').addEventListener('click', () => {
      if (!lastReframe) return;
      addJournalEntry('boundary', '🍃 焦慮溫柔轉念', lastReframe);
      showToast('已收進今日日記本');
    });

    renderLists();
  }

  // ---------------- Stability Checklist & Safety Anchor ----------------
  function initStabilityChecklist() {
    const grid = document.getElementById('stability-checklist');
    const newItemInput = document.getElementById('stability-new-item');
    const anchorInput = document.getElementById('safety-anchor-input');
    anchorInput.value = state.safetyAnchor || '';

    function render() {
      grid.innerHTML = state.stabilityItems.map((item) => `
        <div class="check-tile ${item.checked ? 'checked' : ''}">
          <label>
            <input type="checkbox" ${item.checked ? 'checked' : ''} data-st-id="${item.id}" />
            <span>${escapeHTML(item.text)}</span>
          </label>
          <button class="btn-text-sm" data-st-del="${item.id}" title="移除">✕</button>
        </div>
      `).join('');

      grid.querySelectorAll('input[data-st-id]').forEach((cb) => {
        cb.addEventListener('change', () => {
          const found = state.stabilityItems.find((x) => x.id === cb.dataset.stId);
          if (found) {
            found.checked = cb.checked;
            saveState();
            render();
            if (cb.checked) showToast('做得很好，你正在穩穩接住自己 🌿');
          }
        });
      });

      grid.querySelectorAll('[data-st-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.stabilityItems = state.stabilityItems.filter((x) => x.id !== btn.dataset.stDel);
          saveState();
          render();
        });
      });
    }

    document.getElementById('add-stability-btn').addEventListener('click', () => {
      const txt = newItemInput.value.trim();
      if (!txt) return;
      state.stabilityItems.unshift({ id: 'st_' + Date.now(), text: txt, checked: false });
      newItemInput.value = '';
      saveState();
      render();
      showToast('已加入你的專屬穩定清單');
    });

    document.getElementById('save-anchor-btn').addEventListener('click', () => {
      state.safetyAnchor = anchorInput.value.trim();
      saveState();
      showToast('🪨 已儲存你的安全錨點');
    });

    render();
  }

  // ---------------- Inner Child Letters & Release Ritual ----------------
  function initLettersAndRitual() {
    const textarea = document.getElementById('inner-child-textarea');
    const archive = document.getElementById('inner-letters-archive');
    const modal = document.getElementById('read-aloud-modal');
    const modalContent = document.getElementById('read-aloud-content');

    document.querySelectorAll('#inner-child-prompts .prompt-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const prefix = textarea.value.trim() ? textarea.value + '\n' : '';
        textarea.value = prefix + chip.dataset.text;
        textarea.focus();
      });
    });

    function renderLetters() {
      if (!state.innerLetters.length) {
        archive.innerHTML = '<div class="archive-item muted-sm">信箱還空空的。隨時都可以寫一封短訊給那個一直等著被擁抱的小小自己。</div>';
        return;
      }
      archive.innerHTML = state.innerLetters.map((letter) => `
        <div class="archive-item">
          <div class="archive-meta">
            <span class="archive-badge">💌 給內在小孩的信</span>
            <span>${formatTime(letter.date)}</span>
          </div>
          <div class="archive-body">${escapeHTML(letter.text)}</div>
          <div style="margin-top: 8px; display: flex; gap: 10px;">
            <button class="btn-text-sm" data-read-letter="${letter.id}">🔊 唸給自己聽</button>
            <button class="btn-text-sm" data-del-letter="${letter.id}">刪除</button>
          </div>
        </div>
      `).join('');

      archive.querySelectorAll('[data-read-letter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const found = state.innerLetters.find((l) => l.id === btn.dataset.readLetter);
          if (found) openReadAloud(found.text);
        });
      });

      archive.querySelectorAll('[data-del-letter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.innerLetters = state.innerLetters.filter((l) => l.id !== btn.dataset.delLetter);
          saveState();
          renderLetters();
        });
      });
    }

    function openReadAloud(text) {
      if (!text.trim()) {
        showToast('先寫幾句想對自己說的話吧');
        return;
      }
      modalContent.textContent = text;
      modal.classList.remove('hidden');
    }

    document.getElementById('save-inner-letter-btn').addEventListener('click', () => {
      const txt = textarea.value.trim();
      if (!txt) {
        showToast('可以先寫下一兩句溫柔的話喔');
        return;
      }
      state.innerLetters.unshift({ id: 'ic_' + Date.now(), date: new Date().toISOString(), text: txt });
      textarea.value = '';
      saveState();
      renderLetters();
      showToast('💌 已珍藏到心靈信箱，謝謝你願意看見他');
    });

    document.getElementById('read-aloud-mode-btn').addEventListener('click', () => {
      openReadAloud(textarea.value);
    });

    document.getElementById('close-read-aloud').addEventListener('click', () => {
      modal.classList.add('hidden');
    });
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });

    // Release Letter Ritual
    const editorStage = document.getElementById('release-editor-stage');
    const canvasStage = document.getElementById('release-canvas-stage');
    const canvas = document.getElementById('release-canvas');
    const doneOverlay = document.getElementById('release-done-overlay');
    const releaseText = document.getElementById('release-textarea');
    const releaseTo = document.getElementById('release-to-input');

    document.querySelectorAll('.ritual-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const textVal = releaseText.value.trim();
        if (!textVal) {
          showToast('先把心裡想放下的話寫在信紙上吧');
          releaseText.focus();
          return;
        }
        const ritualType = btn.dataset.ritual;
        editorStage.classList.add('hidden');
        canvasStage.classList.remove('hidden');
        doneOverlay.classList.add('hidden');

        window.NatureAudio.playChime(432, 0.14);

        window.ReleaseRitual.run(canvas, ritualType, textVal, () => {
          releaseText.value = '';
          releaseTo.value = '';
          doneOverlay.classList.remove('hidden');
          window.NatureAudio.playChime(528, 0.14);
        });
      });
    });

    document.getElementById('release-again-btn').addEventListener('click', () => {
      window.ReleaseRitual.stop();
      canvasStage.classList.add('hidden');
      editorStage.classList.remove('hidden');
    });

    renderLetters();
  }

  // ---------------- Daily Practices ----------------
  function initDailyPractices() {
    // Three-Question Self-Care
    document.getElementById('save-tq-btn').addEventListener('click', () => {
      const q1 = document.getElementById('tq-1').value.trim();
      const q2 = document.getElementById('tq-2').value.trim();
      const q3 = document.getElementById('tq-3').value.trim();
      if (!q1 && !q2 && !q3) {
        showToast('可以先隨手寫下其中一個問題的感受喔');
        return;
      }
      const body = [
        q1 ? `• 此刻感受：${q1}` : '',
        q2 ? `• 最需要的：${q2}` : '',
        q3 ? `• 溫柔回應：${q3}` : ''
      ].filter(Boolean).join('\n');
      addJournalEntry('care', '🍵 三問自我照顧法', body);
      document.getElementById('tq-1').value = '';
      document.getElementById('tq-2').value = '';
      document.getElementById('tq-3').value = '';
      showToast('📓 已收進今日日記本');
    });

    // Interactive Body Scan with Clickable SVG Silhouette
    const zoneList = document.getElementById('body-zones-list');
    const svgHotspots = document.querySelectorAll('#body-silhouette-svg .body-hotspot');

    function renderBodyScan() {
      const zones = DATA.BODY_SCAN_ZONES;
      zoneList.innerHTML = zones.map((z, idx) => `
        <button class="body-mini-chip ${idx === currentBodyZoneIdx ? 'active' : ''}" data-bz="${idx}">
          ${scannedZones.has(idx) ? '✓ ' : ''}${z.short}
        </button>
      `).join('');

      zoneList.querySelectorAll('.body-mini-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          currentBodyZoneIdx = Number(btn.dataset.bz);
          renderBodyScan();
        });
      });

      svgHotspots.forEach((hs) => {
        const idx = Number(hs.dataset.bz);
        hs.classList.toggle('active', idx === currentBodyZoneIdx);
        hs.classList.toggle('scanned', scannedZones.has(idx));
      });

      const curr = zones[currentBodyZoneIdx];
      document.getElementById('bs-badge').textContent = `${currentBodyZoneIdx + 1} / ${zones.length}`;
      document.getElementById('bs-title').textContent = curr.title;
      document.getElementById('bs-guide').textContent = curr.guide;
      document.getElementById('bs-affirmation').textContent = curr.affirmation;
      document.getElementById('bs-next-btn').textContent =
        currentBodyZoneIdx === zones.length - 1 ? '✨ 完成掃描' : '下一個部位 →';

      const zoneFeelSet = zoneFeelingsMap[currentBodyZoneIdx] || new Set();
      document.querySelectorAll('#bs-feel-tags .bs-tag').forEach((t) => {
        t.classList.toggle('active', zoneFeelSet.has(t.dataset.feel));
      });
    }

    svgHotspots.forEach((hs) => {
      hs.addEventListener('click', () => {
        currentBodyZoneIdx = Number(hs.dataset.bz);
        if (window.NativeBridge) window.NativeBridge.hapticLight();
        renderBodyScan();
      });
    });

    // Multi-select sensations per body zone
    document.querySelectorAll('#bs-feel-tags .bs-tag').forEach((tag) => {
      tag.addEventListener('click', () => {
        if (!zoneFeelingsMap[currentBodyZoneIdx]) {
          zoneFeelingsMap[currentBodyZoneIdx] = new Set();
        }
        const set = zoneFeelingsMap[currentBodyZoneIdx];
        const feel = tag.dataset.feel;
        if (set.has(feel)) set.delete(feel);
        else set.add(feel);
        tag.classList.toggle('active', set.has(feel));
        if (set.size > 0) {
          showToast(`已看見這裡：${Array.from(set).join('・')}`);
        }
      });
    });

    document.getElementById('bs-next-btn').addEventListener('click', () => {
      scannedZones.add(currentBodyZoneIdx);
      if (currentBodyZoneIdx < DATA.BODY_SCAN_ZONES.length - 1) {
        currentBodyZoneIdx += 1;
        renderBodyScan();
      } else {
        renderBodyScan();
        window.NatureAudio.playChime(528, 0.14);
        showToast('🌿 完成全身掃描，謝謝身體');
      }
    });
    renderBodyScan();

    // Stress Battery Gauge (Visual 5-Icon Check)
    const stressGrid = document.getElementById('stress-signs-grid');
    const checkedStress = new Set();
    function renderStress() {
      stressGrid.innerHTML = DATA.STRESS_SIGNS.map((s) => `
        <label class="stress-icon-tile ${checkedStress.has(s.id) ? 'checked' : ''}">
          <input type="checkbox" ${checkedStress.has(s.id) ? 'checked' : ''} data-stress="${s.id}" />
          <span class="stress-big-ico">${s.icon}</span>
          <strong>${s.title}</strong>
        </label>
      `).join('');

      stressGrid.querySelectorAll('input[data-stress]').forEach((cb) => {
        cb.addEventListener('change', () => {
          if (cb.checked) checkedStress.add(cb.dataset.stress);
          else checkedStress.delete(cb.dataset.stress);
          renderStress();
        });
      });

      const count = checkedStress.size;
      const pct = Math.max(15, 100 - count * 18);
      const fillEl = document.getElementById('stress-battery-fill');
      const pctEl = document.getElementById('stress-battery-pct');
      if (fillEl) {
        fillEl.style.width = `${pct}%`;
        fillEl.style.background = count >= 3
          ? 'linear-gradient(90deg, #C9765B, #DF9C6E)'
          : count >= 1
            ? 'linear-gradient(90deg, #D5A34C, #E8C46F)'
            : 'linear-gradient(90deg, #529969, #7BB689)';
      }
      if (pctEl) pctEl.textContent = `電量 ${pct}%`;

      const fb = document.getElementById('stress-feedback-text');
      if (count === 0) fb.textContent = '🔋 身心電量充足，保持溫柔步調 🌿';
      else if (count <= 2) fb.textContent = '🪫 略微耗電：今天做到 70% 就很棒，留 10 分鐘給自己。';
      else fb.textContent = '🪫 低電量提醒：身體喊累了，先去「呼吸光圈」喘口氣吧 🫧';
    }
    renderStress();

    // Gentle Boundaries & I-Message Builder (Multi-select scenarios!)
    const pillWrap = document.getElementById('boundary-scenario-pills');
    const examplesWrap = document.getElementById('boundary-examples-wrap');
    const selectedBoundaryIds = new Set([DATA.BOUNDARY_SCENARIOS[0].id]);

    function renderBoundaryScenarios() {
      pillWrap.querySelectorAll('.filter-chip').forEach((c) => {
        c.classList.toggle('active', selectedBoundaryIds.has(c.dataset.sc));
      });
      const chosen = DATA.BOUNDARY_SCENARIOS.filter((s) => selectedBoundaryIds.has(s.id));
      examplesWrap.innerHTML = chosen.length
        ? chosen.map((sc) => `
            <div class="boundary-transform-grid">
              <div class="transform-card old">
                <span class="t-label">😣 ${escapeHTML(sc.label)}（壓抑／指責）</span>
                <p>${escapeHTML(sc.oldText)}</p>
              </div>
              <div class="transform-card new">
                <span class="t-label">🌿 ${escapeHTML(sc.label)}（溫柔堅定）</span>
                <p>${escapeHTML(sc.newText)}</p>
              </div>
            </div>
          `).join('')
        : '<p class="muted-xs">點選上方任一或多個情境檢視範例</p>';
    }

    pillWrap.innerHTML = DATA.BOUNDARY_SCENARIOS.map((sc) => `
      <button class="filter-chip" data-sc="${sc.id}">${sc.label}</button>
    `).join('');
    pillWrap.querySelectorAll('.filter-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.sc;
        if (selectedBoundaryIds.has(id)) {
          if (selectedBoundaryIds.size > 1) selectedBoundaryIds.delete(id);
        } else {
          selectedBoundaryIds.add(id);
        }
        renderBoundaryScenarios();
      });
    });
    renderBoundaryScenarios();

    const wIn = document.getElementById('imsg-when');
    const fIn = document.getElementById('imsg-feel');
    const nIn = document.getElementById('imsg-need');
    const preview = document.getElementById('imsg-preview-text');

    function updateImsgPreview() {
      const w = wIn.value.trim() || '……';
      const f = fIn.value.trim() || '……';
      const n = nIn.value.trim() || '……';
      preview.textContent = `「當${w}時，我感覺${f}，我希望${n}。」`;
    }
    [wIn, fIn, nIn].forEach((el) => el.addEventListener('input', updateImsgPreview));

    document.getElementById('copy-imsg-btn').addEventListener('click', () => {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(preview.textContent).catch(() => {});
      }
      showToast('已複製這句溫柔而堅定的表達 💬');
    });

    document.getElementById('save-imsg-btn').addEventListener('click', () => {
      if (!wIn.value.trim() && !fIn.value.trim() && !nIn.value.trim()) {
        showToast('先寫下你想練習說的話喔');
        return;
      }
      addJournalEntry('boundary', '💬 溫柔界線「我」訊息練習', preview.textContent);
      wIn.value = fIn.value = nIn.value = '';
      updateImsgPreview();
      showToast('已收進今日日記本');
    });

    // Bedtime Steps & 3 Small Joys
    const bedList = document.getElementById('bedtime-steps-list');
    bedList.innerHTML = DATA.BEDTIME_STEPS.map((txt, idx) => `
      <div class="check-tile">
        <label>
          <input type="checkbox" data-bed="${idx}" />
          <span>${txt}</span>
        </label>
      </div>
    `).join('');

    bedList.querySelectorAll('input[data-bed]').forEach((cb) => {
      cb.addEventListener('change', () => {
        cb.closest('.check-tile').classList.toggle('checked', cb.checked);
      });
    });

    document.getElementById('save-joys-btn').addEventListener('click', () => {
      const j1 = document.getElementById('joy-1').value.trim();
      const j2 = document.getElementById('joy-2').value.trim();
      const j3 = document.getElementById('joy-3').value.trim();
      if (!j1 && !j2 && !j3) {
        showToast('寫下一件今天的小小微光吧 ✨');
        return;
      }
      const lines = [j1, j2, j3].filter(Boolean).map((x, i) => `${i + 1}. ${x}`).join('\n');
      addJournalEntry('joy', '✨ 今日微光與自我肯定', lines);
      document.getElementById('joy-1').value = '';
      document.getElementById('joy-2').value = '';
      document.getElementById('joy-3').value = '';
      showToast('✨ 已收進今日日記本，你做得很好！');
    });
  }

  // ---------------- Healing Map (Pure Chinese Themes) ----------------
  function initBookMap() {
    const acc = document.getElementById('chapters-accordion');
    const openChapters = new Set([0]);

    function renderMap() {
      const doneSet = new Set(state.completedSections);
      acc.innerHTML = DATA.BOOK_CHAPTERS.map((ch, idx) => {
        const doneCount = ch.sections.filter((s) => doneSet.has(s.id)).length;
        const isOpen = openChapters.has(idx);
        return `
          <div class="chapter-box ${isOpen ? 'open' : ''}">
            <button class="chapter-summary-btn" data-ch-idx="${idx}">
              <div class="chapter-head-left">
                <span class="chapter-num-badge">${ch.icon}</span>
                <div>
                  <h4>${ch.title}</h4>
                  <p>${ch.theme}</p>
                </div>
              </div>
              <span class="chapter-count-tag">${doneCount} / 5 顆微光</span>
            </button>
            <div class="chapter-sections-list">
              ${ch.sections.map((sec) => {
                const done = doneSet.has(sec.id);
                return `
                  <div class="section-card ${done ? 'completed' : ''}">
                    <div class="section-top">
                      <h5>${sec.title}</h5>
                      <button class="seed-toggle-btn" data-sec-id="${sec.id}" data-sec-title="${escapeHTML(sec.title)}">
                        ${done ? '🌱 已點亮微光' : '點亮微光'}
                      </button>
                    </div>
                    <p class="section-core">${sec.core}</p>
                    <div class="section-reminders">
                      <strong>指引式閱讀提醒：</strong>
                      <ul>
                        ${sec.reminders.map((r) => `<li>${r}</li>`).join('')}
                      </ul>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `;
      }).join('');

      acc.querySelectorAll('.chapter-summary-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const i = Number(btn.dataset.chIdx);
          if (openChapters.has(i)) openChapters.delete(i);
          else openChapters.add(i);
          renderMap();
        });
      });

      acc.querySelectorAll('.seed-toggle-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.secId;
          const title = btn.dataset.secTitle;
          const idx = state.completedSections.indexOf(id);
          if (idx >= 0) {
            state.completedSections.splice(idx, 1);
            saveState();
          } else {
            state.completedSections.push(id);
            addJournalEntry('joy', '🌱 點亮一顆內在森林微光', `我溫柔陪伴自己完成了：「${title}」`);
            if (window.NativeBridge) window.NativeBridge.hapticSoftSuccess();
            showToast('🌱 已點亮微光並記進今日日記，灌溉你的內在森林！');
          }
          renderMap();
        });
      });
    }

    renderMap();
  }

  // ---------------- Daily Healing Diary Book (Calendar + Composer + Timeline) ----------------
  function addJournalEntry(type, title, body, customDateKey) {
    const dateKey = customDateKey || getTodayDateKey();
    state.journal.unshift({
      id: 'jn_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      type,
      title,
      body,
      dateKey,
      date: new Date().toISOString()
    });
    saveState();
    renderDiaryCalendar();
    renderJournal();
  }

  function renderDiaryCalendar() {
    const grid = document.getElementById('diary-cal-grid');
    const monthLabel = document.getElementById('cal-month-label');
    if (!grid || !monthLabel) return;

    monthLabel.textContent = `${calYear} 年 ${calMonth + 1} 月`;

    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const todayKey = getTodayDateKey();
    const datesWithEntries = new Set(state.journal.map((j) => j.dateKey || toDateKey(j.date)));

    const pad = (n) => String(n).padStart(2, '0');
    let html = '';
    for (let i = 0; i < firstDay; i++) {
      html += '<span class="cal-day-empty"></span>';
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${calYear}-${pad(calMonth + 1)}-${pad(d)}`;
      const classes = ['cal-day-btn'];
      if (key === todayKey) classes.push('today');
      if (datesWithEntries.has(key)) classes.push('has-entry');
      if (key === selectedDateKey) classes.push('selected');
      html += `<button class="${classes.join(' ')}" data-cal-date="${key}">${d}</button>`;
    }

    grid.innerHTML = html;
    grid.querySelectorAll('.cal-day-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDateKey = btn.dataset.calDate;
        journalScope = 'day';
        updateDiaryDateHeading();
        updateFilterChipUI();
        renderDiaryCalendar();
        renderJournal();
      });
    });
  }

  function updateDiaryDateHeading() {
    const pretty = formatDateKeyPretty(selectedDateKey);
    const titleEl = document.getElementById('diary-selected-date-title');
    const listHeading = document.getElementById('diary-list-heading');
    if (titleEl) titleEl.textContent = `${pretty} 療癒日記`;
    if (listHeading) {
      listHeading.textContent = journalScope === 'day'
        ? `${pretty} 足跡`
        : '全部歷史足跡';
    }
  }

  function updateFilterChipUI() {
    document.querySelectorAll('#journal-filter-row .filter-chip').forEach((c) => {
      const f = c.dataset.filter;
      if (f === 'day' || f === 'all') {
        c.classList.toggle('active', journalScope === f);
      } else {
        c.classList.toggle('active', selectedJournalCats.has(f));
      }
    });
  }

  function renderJournal() {
    const timeline = document.getElementById('journal-timeline');
    if (!timeline) return;

    let items = state.journal;
    if (journalScope === 'day') {
      items = items.filter((j) => (j.dateKey || toDateKey(j.date)) === selectedDateKey);
    }
    if (selectedJournalCats.size > 0) {
      items = items.filter((j) => selectedJournalCats.has(j.type));
    }

    if (!items.length) {
      timeline.innerHTML = journalScope === 'day'
        ? `<div class="archive-item muted-sm">${formatDateKeyPretty(selectedDateKey)} 還沒有符合篩選的紀錄 🌿</div>`
        : '<div class="archive-item muted-sm">目前還沒有符合篩選的紀錄 🌿</div>';
      return;
    }

    timeline.innerHTML = items.map((entry) => `
      <div class="archive-item">
        <div class="archive-meta">
          <span class="archive-badge">${escapeHTML(entry.title)}</span>
          <span>${entry.dateKey ? entry.dateKey.replace(/-/g, '/') : formatTime(entry.date)}</span>
        </div>
        <div class="archive-body">${escapeHTML(entry.body)}</div>
        <div style="margin-top: 6px; text-align: right;">
          <button class="btn-text-sm" data-del-jn="${entry.id}">刪除</button>
        </div>
      </div>
    `).join('');

    timeline.querySelectorAll('[data-del-jn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.journal = state.journal.filter((j) => j.id !== btn.dataset.delJn);
        saveState();
        renderDiaryCalendar();
        renderJournal();
      });
    });
  }

  function initDiaryBook() {
    const moodPicker = document.getElementById('diary-mood-picker');
    const titleInput = document.getElementById('diary-title-input');
    const contentInput = document.getElementById('diary-content-input');

    // Render multi-select diary mood chips
    moodPicker.innerHTML = DATA.MOODS.map((m) => `
      <button class="diary-mood-chip ${selectedDiaryMoodIds.has(m.id) ? 'active' : ''}" data-dmood="${m.id}">
        ${m.emoji} ${m.name}
      </button>
    `).join('');

    moodPicker.querySelectorAll('.diary-mood-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const id = chip.dataset.dmood;
        if (selectedDiaryMoodIds.has(id)) {
          if (selectedDiaryMoodIds.size > 1) selectedDiaryMoodIds.delete(id);
        } else {
          selectedDiaryMoodIds.add(id);
        }
        moodPicker.querySelectorAll('.diary-mood-chip').forEach((c) => {
          c.classList.toggle('active', selectedDiaryMoodIds.has(c.dataset.dmood));
        });
      });
    });

    // Writing inspiration prompt
    document.getElementById('diary-inspire-btn').addEventListener('click', () => {
      const prompt = DATA.DIARY_PROMPTS[diaryPromptIdx % DATA.DIARY_PROMPTS.length];
      diaryPromptIdx += 1;
      const prefix = contentInput.value.trim() ? contentInput.value + '\n\n' : '';
      contentInput.value = prefix + `🌿 ${prompt}\n`;
      contentInput.focus();
    });

    // Save daily diary entry (with all multi-selected moods!)
    document.getElementById('save-diary-btn').addEventListener('click', () => {
      const rawBody = contentInput.value.trim();
      const rawTitle = titleInput.value.trim();
      if (!rawBody && !rawTitle) {
        showToast('先寫下一兩句今日心情吧');
        contentInput.focus();
        return;
      }
      const chosenMoods = DATA.MOODS.filter((m) => selectedDiaryMoodIds.has(m.id));
      const emojis = chosenMoods.map((m) => m.emoji).join('');
      const names = chosenMoods.map((m) => m.name).join('・');
      const badgeTitle = rawTitle
        ? `📓 ${emojis} ${rawTitle}`
        : `📓 ${emojis} ${names}`;
      const bodyText = rawBody || `今日心情：${names}`;

      addJournalEntry('diary', badgeTitle, bodyText, selectedDateKey);
      titleInput.value = '';
      contentInput.value = '';
      showToast(`📓 已存入 ${formatDateKeyPretty(selectedDateKey)} 日記`);
    });

    // Calendar month controls
    document.getElementById('cal-prev-month').addEventListener('click', () => {
      calMonth -= 1;
      if (calMonth < 0) {
        calMonth = 11;
        calYear -= 1;
      }
      renderDiaryCalendar();
    });

    document.getElementById('cal-next-month').addEventListener('click', () => {
      calMonth += 1;
      if (calMonth > 11) {
        calMonth = 0;
        calYear += 1;
      }
      renderDiaryCalendar();
    });

    document.getElementById('cal-jump-today').addEventListener('click', () => {
      const now = new Date();
      calYear = now.getFullYear();
      calMonth = now.getMonth();
      selectedDateKey = getTodayDateKey();
      journalScope = 'day';
      updateDiaryDateHeading();
      updateFilterChipUI();
      renderDiaryCalendar();
      renderJournal();
    });

    // Multi-select filter chips (scope: day/all + multi-select categories)
    document.querySelectorAll('#journal-filter-row .filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const f = chip.dataset.filter;
        if (f === 'day' || f === 'all') {
          journalScope = f;
        } else {
          if (selectedJournalCats.has(f)) selectedJournalCats.delete(f);
          else selectedJournalCats.add(f);
        }
        updateDiaryDateHeading();
        updateFilterChipUI();
        renderJournal();
      });
    });

    // Export full diary book
    document.getElementById('export-journal-btn').addEventListener('click', () => {
      const stage = getForestStage(state.completedSections.length);
      const lines = [
        '=== 自然療癒之森｜我的每日療癒日記本 ===',
        `匯出時間：${formatTime(new Date().toISOString())}`,
        `內在森林階段：${stage.name}（已點亮 ${state.completedSections.length} / 50 顆微光）`,
        '',
        '【每日日記與自我陪伴足跡】',
        ...state.journal.map((j) => `[${j.dateKey || formatTime(j.date)}] ${j.title}\n${j.body}\n`),
        '',
        '【給內在小孩的信】',
        ...state.innerLetters.map((l) => `[${formatTime(l.date)}]\n${l.text}\n`)
      ];
      const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `自然療癒日記本_${getTodayDateKey()}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('已匯出你的專屬療癒日記本 🌿');
    });

    document.getElementById('clear-journal-btn').addEventListener('click', () => {
      if (state.journal.length === 0) return;
      if (window.confirm('確定要清空本機的日記與陪伴紀錄嗎？（心靈信箱的信件會保留）')) {
        state.journal = [];
        saveState();
        renderDiaryCalendar();
        renderJournal();
        showToast('已清空日記紀錄');
      }
    });

    updateDiaryDateHeading();
    renderDiaryCalendar();
    renderJournal();
  }

  // ---------------- Google Export Center (Calendar, Docs, Drive) ----------------
  function initGoogleExport() {
    const modal = document.getElementById('google-export-modal');
    const openBtn = document.getElementById('open-google-export-btn');
    const closeBtn = document.getElementById('close-gexport-modal');
    const quickDayGcalBtn = document.getElementById('diary-gcal-day-btn');

    function openModal() {
      modal.classList.remove('hidden');
    }
    function closeModal() {
      modal.classList.add('hidden');
    }

    if (openBtn) openBtn.addEventListener('click', openModal);
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
        closeModal();
      }
    });

    function exportSelectedDayToGoogleCalendar() {
      const dayEntries = state.journal.filter((j) => (j.dateKey || toDateKey(j.date)) === selectedDateKey);
      const stage = getForestStage(state.completedSections.length);
      const url = window.GoogleExport.buildGoogleCalendarDayUrl(selectedDateKey, dayEntries, stage.name);
      window.open(url, '_blank', 'noopener,noreferrer');
      showToast(`📅 已開啟 Google 行事曆，帶入 ${formatDateKeyPretty(selectedDateKey)} 日記內容`);
    }

    if (quickDayGcalBtn) {
      quickDayGcalBtn.addEventListener('click', exportSelectedDayToGoogleCalendar);
    }

    document.getElementById('gcal-export-selected-day').addEventListener('click', exportSelectedDayToGoogleCalendar);

    document.getElementById('gcal-add-daily-ritual').addEventListener('click', () => {
      const timeVal = document.getElementById('gcal-ritual-time').value || '21:30';
      const url = window.GoogleExport.buildGoogleCalendarRitualUrl(
        getTodayDateKey(),
        timeVal,
        '🌿 每日自然療癒 5 分鐘儀式'
      );
      window.open(url, '_blank', 'noopener,noreferrer');
      showToast(`📅 已開啟 Google 行事曆建立每日 ${timeVal} 療癒提醒`);
    });

    document.getElementById('gcal-download-ics').addEventListener('click', () => {
      window.GoogleExport.downloadICS(state.journal, getTodayDateKey());
      showToast('📅 已下載 .ics 行事曆檔，可在 Google 行事曆「匯入」一次帶入！');
    });

    document.getElementById('gdocs-copy-open-btn').addEventListener('click', async () => {
      const stage = getForestStage(state.completedSections.length);
      const copied = await window.GoogleExport.copyAndOpenGoogleDocs(state, stage.name, getTodayDateKey());
      showToast(copied
        ? '📄 已複製精美排版日記並開啟 Google 文件！在新視窗按 Ctrl+V 即可貼上'
        : '📄 已開啟全新 Google 文件，若未自動複製可改用下方 .doc 下載');
    });

    document.getElementById('gdocs-download-doc-btn').addEventListener('click', () => {
      const stage = getForestStage(state.completedSections.length);
      window.GoogleExport.downloadGoogleDocFile(state, stage.name, getTodayDateKey());
      showToast('📄 已下載 .doc 日記檔，上傳至 Google 雲端即可直接以 Google 文件編輯');
    });

    document.getElementById('gdrive-backup-json-btn').addEventListener('click', () => {
      window.GoogleExport.downloadDriveBackupJSON(state, getTodayDateKey());
      window.GoogleExport.openGoogleDrive();
      showToast('☁️ 已下載完整備份檔（.json）並開啟 Google 雲端硬碟，直接拖曳上傳即可保存');
    });

    document.getElementById('gdrive-backup-doc-btn').addEventListener('click', () => {
      const stage = getForestStage(state.completedSections.length);
      window.GoogleExport.downloadGoogleDocFile(state, stage.name, getTodayDateKey());
      window.GoogleExport.openGoogleDrive();
      showToast('☁️ 已下載日記檔（.doc）並開啟 Google 雲端硬碟，直接拖曳上傳即可保存');
    });

    // Restore from Google Drive JSON backup
    const restoreInput = document.getElementById('restore-backup-input');
    restoreInput.addEventListener('change', () => {
      const file = restoreInput.files && restoreInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '{}'));
          const restored = parsed.data || parsed;
          if (!restored || !Array.isArray(restored.journal)) {
            showToast('這似乎不是自然療癒之森的備份檔喔');
            return;
          }
          state = {
            ...structuredCloneSafe(defaultState),
            ...restored,
            soundPrefs: {
              ...defaultState.soundPrefs,
              ...(restored.soundPrefs || {})
            },
            journal: restored.journal.map((entry) => ({
              ...entry,
              dateKey: entry.dateKey || toDateKey(entry.date || new Date())
            }))
          };
          saveState();
          renderDiaryCalendar();
          renderJournal();
          initBookMap();
          initStabilityChecklist();
          initLettersAndRitual();
          closeModal();
          showToast('🌿 已成功從雲端備份還原你的療癒日記與內在森林！');
        } catch (_) {
          showToast('讀取備份檔時發生問題，請確認檔案為 .json 格式');
        } finally {
          restoreInput.value = '';
        }
      };
      reader.readAsText(file, 'utf-8');
    });
  }

  // ---------------- Global Event Wiring ----------------
  function initNavigation() {
    document.querySelectorAll('.nav-pill, .mobile-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('brand-home').addEventListener('click', () => switchTab('home'));
    document.getElementById('quick-sos-btn').addEventListener('click', () => {
      switchTab('breathe');
      switchSubtab('view-breathe', 'sos-grounding');
      showToast('🫧 慢慢來，我們一起接住此刻的你');
    });

    // Clickable Home Hero Stats
    document.getElementById('hero-stat-seeds-btn').addEventListener('click', () => {
      switchTab('map');
      switchSubtab('view-map', 'book-map');
    });
    document.getElementById('hero-stat-diary-btn').addEventListener('click', () => {
      switchTab('map');
      switchSubtab('view-map', 'my-journal');
    });

    // Privacy shield modal
    const shieldModal = document.getElementById('privacy-shield-modal');
    const openShieldBtn = document.getElementById('open-privacy-shield-btn');
    const closeShieldBtn = document.getElementById('close-privacy-shield');
    const confirmShieldBtn = document.getElementById('confirm-privacy-shield');
    if (shieldModal && openShieldBtn) {
      openShieldBtn.addEventListener('click', () => shieldModal.classList.remove('hidden'));
      closeShieldBtn.addEventListener('click', () => shieldModal.classList.add('hidden'));
      confirmShieldBtn.addEventListener('click', () => shieldModal.classList.add('hidden'));
      shieldModal.addEventListener('click', (e) => {
        if (e.target === shieldModal) shieldModal.classList.add('hidden');
      });
    }

    document.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const parentView = btn.closest('.tab-view');
        if (parentView) switchSubtab(parentView.id, btn.dataset.subtab);
      });
    });

    document.querySelectorAll('[data-jump]').forEach((el) => {
      el.addEventListener('click', () => handleJump(el.dataset.jump));
    });
  }

  // ---------------- Boot ----------------
  document.addEventListener('DOMContentLoaded', () => {
    initGreeting();
    initNavigation();
    initAudioControls();
    initSleepMode();
    initMoodCheckin();
    initPermissionCard();
    initBreathingStudio();
    initGrounding();
    initAnxietyTools();
    initStabilityChecklist();
    initLettersAndRitual();
    initDailyPractices();
    initBookMap();
    initDiaryBook();
    initGoogleExport();
    updateStatsUI();
    initOnboardingTour();
    if (window.NativeBridge) {
      window.NativeBridge.init();
      window.NativeBridge.setupAndroidBackHandler(() => {
        const sleepEl = document.getElementById('sleep-overlay');
        if (sleepEl && !sleepEl.classList.contains('hidden')) {
          document.getElementById('close-sleep-btn').click();
          return true;
        }
        const gModal = document.getElementById('google-export-modal');
        if (gModal && !gModal.classList.contains('hidden')) {
          gModal.classList.add('hidden');
          return true;
        }
        const raModal = document.getElementById('read-aloud-modal');
        if (raModal && !raModal.classList.contains('hidden')) {
          raModal.classList.add('hidden');
          return true;
        }
        const tourEl = document.getElementById('onboarding-tour');
        if (tourEl && !tourEl.classList.contains('hidden')) {
          document.getElementById('tour-close-btn').click();
          return true;
        }
        return false;
      });
    }
  });
})();
