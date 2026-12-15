/* ==========================================================
   自然音景離線即時合成引擎 (audio.js)
   - 開啟即自動播放（瀏覽器阻擋時於首次互動無縫喚醒）
   - 支援「✨ 自動流轉變換」單曲柔和輪播
   - 支援「🎧 自選複選混音」同時疊加多種自然音景（如微雨＋頌缽）
   ========================================================== */

window.NatureAudio = (function () {
  const PRESET_ORDER = ['rain', 'ocean', 'wind', 'bowl'];
  let ctx = null;
  let masterGain = null;
  let mixNormGain = null;
  let layers = {}; // { [preset]: { gain, nodes, bowlInterval } }
  let volume = 0.45;

  let mode = 'auto'; // 'auto' | 'manual'
  let autoIntervalSec = 120;
  let autoTimer = null;
  let onChangeCallback = null;
  let waitingForGesture = false;
  let gestureListenersAttached = false;

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
      mixNormGain = ctx.createGain();
      mixNormGain.gain.value = 1.0;
      masterGain = ctx.createGain();
      masterGain.gain.value = volume;
      mixNormGain.connect(masterGain);
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function updateMixNormalization() {
    if (!ctx || !mixNormGain) return;
    const count = Object.keys(layers).length;
    const norm = count <= 1 ? 1.0 : Math.max(0.45, 1 / Math.sqrt(count));
    mixNormGain.gain.setTargetAtTime(norm, ctx.currentTime, 0.2);
  }

  function createNoiseBuffer(audioCtx, type) {
    const sampleRate = audioCtx.sampleRate;
    const length = sampleRate * 4;
    const buffer = audioCtx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const out = buffer.getChannelData(ch);
      if (type === 'brown') {
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          out[i] = (lastOut + 0.02 * white) / 1.02;
          lastOut = out[i];
          out[i] *= 3.2;
        }
      } else {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
          b6 = white * 0.115926;
        }
      }
    }
    return buffer;
  }

  function fadeOutLayer(layer, fadeSec = 1.2) {
    if (!layer) return;
    if (layer.bowlInterval) {
      clearInterval(layer.bowlInterval);
      layer.bowlInterval = null;
    }
    try {
      if (ctx && layer.gain) {
        const now = ctx.currentTime;
        layer.gain.gain.cancelScheduledValues(now);
        layer.gain.gain.setValueAtTime(Math.max(0.001, layer.gain.gain.value), now);
        layer.gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSec);
      }
    } catch (_) {}

    setTimeout(() => {
      layer.nodes.forEach((node) => {
        try {
          if (node.stop) node.stop();
          if (node.disconnect) node.disconnect();
        } catch (_) {}
      });
    }, Math.round(fadeSec * 1000) + 150);
  }

  function clearAutoTimer() {
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
  }

  function notifyChange() {
    if (typeof onChangeCallback === 'function') {
      onChangeCallback(getState());
    }
  }

  function detachGestureUnlock() {
    if (!gestureListenersAttached) return;
    gestureListenersAttached = false;
    ['pointerdown', 'keydown', 'touchstart'].forEach((evt) => {
      window.removeEventListener(evt, handleFirstGesture, true);
    });
  }

  function handleFirstGesture() {
    if (!ctx) return;
    ctx.resume().then(() => {
      if (ctx.state === 'running') {
        waitingForGesture = false;
        detachGestureUnlock();
        notifyChange();
      }
    }).catch(() => {});
  }

  function attachGestureUnlock() {
    if (gestureListenersAttached) return;
    gestureListenersAttached = true;
    ['pointerdown', 'keydown', 'touchstart'].forEach((evt) => {
      window.addEventListener(evt, handleFirstGesture, true);
    });
  }

  function ensureRunningOrWait(audioCtx) {
    if (audioCtx.state === 'suspended') {
      waitingForGesture = true;
      attachGestureUnlock();
      audioCtx.resume().then(() => {
        if (audioCtx.state === 'running') {
          waitingForGesture = false;
          detachGestureUnlock();
          notifyChange();
        }
      }).catch(() => {});
    } else {
      waitingForGesture = false;
      detachGestureUnlock();
    }
  }

  function stopAllLayers(fadeSec = 0.8) {
    Object.keys(layers).forEach((k) => {
      fadeOutLayer(layers[k], fadeSec);
    });
    layers = {};
    updateMixNormalization();
  }

  function stopAmbient(fadeSec = 0.7) {
    clearAutoTimer();
    waitingForGesture = false;
    detachGestureUnlock();
    stopAllLayers(fadeSec);
    notifyChange();
  }

  function buildLayer(audioCtx, preset) {
    const nodes = [];
    const presetGain = audioCtx.createGain();
    const now = audioCtx.currentTime;
    presetGain.gain.setValueAtTime(0.0001, now);
    presetGain.gain.exponentialRampToValueAtTime(1.0, now + 1.5);
    presetGain.connect(mixNormGain);
    nodes.push(presetGain);

    let bowlInterval = null;

    if (preset === 'rain') {
      const src = audioCtx.createBufferSource();
      src.buffer = createNoiseBuffer(audioCtx, 'pink');
      src.loop = true;

      const lowpass = audioCtx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 1450;

      const highpass = audioCtx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 260;

      const rainGain = audioCtx.createGain();
      rainGain.gain.value = 0.85;

      src.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(rainGain);
      rainGain.connect(presetGain);
      src.start();
      nodes.push(src, lowpass, highpass, rainGain);
    } else if (preset === 'ocean') {
      const src = audioCtx.createBufferSource();
      src.buffer = createNoiseBuffer(audioCtx, 'brown');
      src.loop = true;

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 460;

      const swellGain = audioCtx.createGain();
      swellGain.gain.value = 0.42;

      const lfo = audioCtx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.11;

      const lfoDepth = audioCtx.createGain();
      lfoDepth.gain.value = 0.28;

      const filterLfoDepth = audioCtx.createGain();
      filterLfoDepth.gain.value = 240;

      lfo.connect(lfoDepth);
      lfoDepth.connect(swellGain.gain);
      lfo.connect(filterLfoDepth);
      filterLfoDepth.connect(filter.frequency);

      src.connect(filter);
      filter.connect(swellGain);
      swellGain.connect(presetGain);

      src.start();
      lfo.start();
      nodes.push(src, filter, swellGain, lfo, lfoDepth, filterLfoDepth);
    } else if (preset === 'wind') {
      const src = audioCtx.createBufferSource();
      src.buffer = createNoiseBuffer(audioCtx, 'pink');
      src.loop = true;

      const bandpass = audioCtx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 420;
      bandpass.Q.value = 2.6;

      const lfo = audioCtx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.08;

      const lfoGain = audioCtx.createGain();
      lfoGain.gain.value = 210;

      lfo.connect(lfoGain);
      lfoGain.connect(bandpass.frequency);

      const windGain = audioCtx.createGain();
      windGain.gain.value = 0.9;

      src.connect(bandpass);
      bandpass.connect(windGain);
      windGain.connect(presetGain);

      src.start();
      lfo.start();
      nodes.push(src, bandpass, lfo, lfoGain, windGain);
    } else if (preset === 'bowl') {
      const freqs = [216, 432, 648];
      freqs.forEach((f, idx) => {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        const g = audioCtx.createGain();
        g.gain.value = idx === 0 ? 0.12 : idx === 1 ? 0.08 : 0.03;

        const lfo = audioCtx.createOscillator();
        lfo.frequency.value = 0.12 + idx * 0.05;
        const lfoG = audioCtx.createGain();
        lfoG.gain.value = g.gain.value * 0.35;
        lfo.connect(lfoG);
        lfoG.connect(g.gain);

        osc.connect(g);
        g.connect(presetGain);
        osc.start();
        lfo.start();
        nodes.push(osc, g, lfo, lfoG);
      });

      playChime(432, 0.13);
      bowlInterval = setInterval(() => {
        if (layers.bowl) {
          playChime(432, 0.12);
        }
      }, 9000);
    }

    return { gain: presetGain, nodes, bowlInterval };
  }

  function scheduleAutoCycle() {
    clearAutoTimer();
    if (mode === 'auto' && Object.keys(layers).length > 0) {
      autoTimer = setInterval(() => {
        if (mode === 'auto' && Object.keys(layers).length > 0) {
          nextPreset(true);
        }
      }, autoIntervalSec * 1000);
    }
  }

  // Exclusive start (used by auto-cycle or bedtime shortcut)
  function startPreset(preset, keepCurrentMode = false) {
    const audioCtx = ensureContext();
    if (!keepCurrentMode) {
      mode = 'manual';
      clearAutoTimer();
    }
    const prevLayers = layers;
    layers = {};
    layers[preset] = buildLayer(audioCtx, preset);
    Object.keys(prevLayers).forEach((k) => fadeOutLayer(prevLayers[k], 1.6));
    updateMixNormalization();

    if (mode === 'auto') {
      scheduleAutoCycle();
    }
    ensureRunningOrWait(audioCtx);
    notifyChange();
  }

  // Multi-select toggle (mix multiple soundscapes simultaneously!)
  function togglePreset(preset) {
    const audioCtx = ensureContext();
    mode = 'manual';
    clearAutoTimer();

    if (layers[preset]) {
      fadeOutLayer(layers[preset], 0.9);
      delete layers[preset];
      updateMixNormalization();
      if (Object.keys(layers).length === 0) {
        waitingForGesture = false;
        detachGestureUnlock();
      }
      notifyChange();
      return false;
    }

    layers[preset] = buildLayer(audioCtx, preset);
    updateMixNormalization();
    ensureRunningOrWait(audioCtx);
    notifyChange();
    return true;
  }

  function startPresets(presetList) {
    const valid = (presetList || []).filter((p) => PRESET_ORDER.includes(p));
    if (!valid.length) {
      startAutoCycle(PRESET_ORDER[0]);
      return;
    }
    const audioCtx = ensureContext();
    mode = 'manual';
    clearAutoTimer();
    stopAllLayers(1.2);
    valid.forEach((p) => {
      layers[p] = buildLayer(audioCtx, p);
    });
    updateMixNormalization();
    ensureRunningOrWait(audioCtx);
    notifyChange();
  }

  function startAutoCycle(initialPreset) {
    mode = 'auto';
    const currentList = Object.keys(layers);
    const target = initialPreset || currentList[0] || PRESET_ORDER[0];
    startPreset(target, true);
  }

  function autoStartOnLoad(preferredMode = 'auto', preferredPresets = ['rain']) {
    const list = Array.isArray(preferredPresets)
      ? preferredPresets
      : (preferredPresets ? [preferredPresets] : ['rain']);
    if (preferredMode === 'manual' && list.length > 0) {
      startPresets(list);
    } else {
      startAutoCycle(PRESET_ORDER.includes(list[0]) ? list[0] : PRESET_ORDER[0]);
    }
  }

  function setMode(newMode) {
    mode = newMode === 'auto' ? 'auto' : 'manual';
    if (mode === 'auto') {
      const activeList = Object.keys(layers);
      startAutoCycle(activeList[0] || PRESET_ORDER[0]);
      return;
    } else {
      clearAutoTimer();
    }
    notifyChange();
  }

  function setAutoInterval(seconds) {
    autoIntervalSec = Math.max(20, Number(seconds) || 120);
    if (mode === 'auto' && Object.keys(layers).length > 0) {
      scheduleAutoCycle();
    }
    notifyChange();
  }

  function nextPreset(fromAuto = false) {
    const active = Object.keys(layers);
    const idx = active.length ? PRESET_ORDER.indexOf(active[0]) : -1;
    const next = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length];
    startPreset(next, fromAuto || mode === 'auto');
  }

  function playChime(freq = 528, peakGain = 0.14) {
    try {
      const audioCtx = ensureContext();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const overtone = audioCtx.createOscillator();
      const g = audioCtx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2.0, now);

      const overtoneGain = audioCtx.createGain();
      overtoneGain.gain.value = 0.18;

      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(peakGain, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);

      osc.connect(g);
      overtone.connect(overtoneGain);
      overtoneGain.connect(g);
      g.connect(masterGain);

      osc.start(now);
      overtone.start(now);
      osc.stop(now + 2.7);
      overtone.stop(now + 2.7);
    } catch (_) {}
  }

  function setVolume(val01) {
    volume = Math.max(0, Math.min(1, val01));
    if (masterGain && ctx) {
      masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.06);
    }
    notifyChange();
  }

  function getVolume() {
    return volume;
  }

  function getState() {
    const presets = Object.keys(layers);
    return {
      presets,
      preset: presets[0] || null,
      mode,
      autoIntervalSec,
      volume,
      isPlaying: presets.length > 0,
      waitingForGesture: presets.length > 0 && waitingForGesture
    };
  }

  function onChange(cb) {
    onChangeCallback = cb;
  }

  return {
    startPreset,
    startPresets,
    togglePreset,
    startAutoCycle,
    autoStartOnLoad,
    stopAmbient,
    setMode,
    setAutoInterval,
    nextPreset,
    playChime,
    setVolume,
    getVolume,
    getState,
    getCurrentPreset: () => Object.keys(layers)[0] || null,
    getActivePresets: () => Object.keys(layers),
    onChange
  };
})();
