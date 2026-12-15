/* ==========================================================
   自然音景離線即時合成引擎 (audio.js)
   - 開啟即自動播放（若瀏覽器阻擋自動播放，於首次互動立即無縫喚醒）
   - 支援「自動流轉變換」平滑淡入淡出，與「自選固定音景」
   - 支援即時調整音量大小並保持平滑無爆音
   Presets: rain (森林微雨), ocean (晨曦海浪), wind (山谷微風), bowl (暖心頌缽)
   ========================================================== */

window.NatureAudio = (function () {
  const PRESET_ORDER = ['rain', 'ocean', 'wind', 'bowl'];
  let ctx = null;
  let masterGain = null;
  let currentPreset = null;
  let currentLayer = null;
  let volume = 0.45;

  // Auto-cycle state
  let mode = 'auto'; // 'auto' | 'manual'
  let autoIntervalSec = 120; // default 2 minutes
  let autoTimer = null;
  let onChangeCallback = null;
  let waitingForGesture = false;
  let gestureListenersAttached = false;

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = volume;
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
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

  function fadeOutLayer(layer, fadeSec = 1.6) {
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

  function stopAmbient(fadeSec = 0.7) {
    clearAutoTimer();
    waitingForGesture = false;
    detachGestureUnlock();
    fadeOutLayer(currentLayer, fadeSec);
    currentLayer = null;
    currentPreset = null;
    notifyChange();
  }

  function buildLayer(audioCtx, preset) {
    const nodes = [];
    const presetGain = audioCtx.createGain();
    const now = audioCtx.currentTime;
    presetGain.gain.setValueAtTime(0.0001, now);
    presetGain.gain.exponentialRampToValueAtTime(1.0, now + 1.8);
    presetGain.connect(masterGain);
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

      playChime(432, 0.14);
      bowlInterval = setInterval(() => {
        if (currentPreset === 'bowl') {
          playChime(432, 0.13);
        }
      }, 9000);
    }

    return { gain: presetGain, nodes, bowlInterval };
  }

  function scheduleAutoCycle() {
    clearAutoTimer();
    if (mode === 'auto' && currentPreset) {
      autoTimer = setInterval(() => {
        if (mode === 'auto' && currentPreset) {
          nextPreset(true);
        }
      }, autoIntervalSec * 1000);
    }
  }

  function startPreset(preset, keepCurrentMode = false) {
    const audioCtx = ensureContext();
    if (!keepCurrentMode) {
      mode = 'manual';
      clearAutoTimer();
    }
    const prevLayer = currentLayer;
    currentPreset = preset;
    currentLayer = buildLayer(audioCtx, preset);
    fadeOutLayer(prevLayer, 1.8);

    if (mode === 'auto') {
      scheduleAutoCycle();
    }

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
    notifyChange();
  }

  function startAutoCycle(initialPreset) {
    mode = 'auto';
    const target = initialPreset || currentPreset || PRESET_ORDER[0];
    startPreset(target, true);
  }

  function autoStartOnLoad(preferredMode = 'auto', preferredPreset = 'rain') {
    if (preferredMode === 'manual' && PRESET_ORDER.includes(preferredPreset)) {
      startPreset(preferredPreset, false);
    } else {
      startAutoCycle(PRESET_ORDER.includes(preferredPreset) ? preferredPreset : PRESET_ORDER[0]);
    }
  }

  function setMode(newMode) {
    mode = newMode === 'auto' ? 'auto' : 'manual';
    if (mode === 'auto') {
      if (currentPreset) {
        scheduleAutoCycle();
      } else {
        startAutoCycle(PRESET_ORDER[0]);
        return;
      }
    } else {
      clearAutoTimer();
    }
    notifyChange();
  }

  function setAutoInterval(seconds) {
    autoIntervalSec = Math.max(20, Number(seconds) || 120);
    if (mode === 'auto' && currentPreset) {
      scheduleAutoCycle();
    }
    notifyChange();
  }

  function nextPreset(fromAuto = false) {
    const idx = currentPreset ? PRESET_ORDER.indexOf(currentPreset) : -1;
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
    return {
      preset: currentPreset,
      mode,
      autoIntervalSec,
      volume,
      isPlaying: Boolean(currentPreset),
      waitingForGesture: Boolean(currentPreset) && waitingForGesture
    };
  }

  function onChange(cb) {
    onChangeCallback = cb;
  }

  return {
    startPreset,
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
    getCurrentPreset: () => currentPreset,
    onChange
  };
})();
