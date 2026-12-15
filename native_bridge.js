/* ==========================================================
   iOS / Android 原生能力橋接層 (native_bridge.js)
   在 Capacitor App 內自動啟用：
   - 觸覺震動回饋（呼吸節奏、點亮微光、釋放儀式）
   - 狀態列深淺色自動切換（進入／退出暗夜睡眠模式）
   - Android 實體返回鍵溫柔處理（優先關閉睡眠模式或彈窗）
   - 原生分享表單（Share Sheet）
   - 每日療癒本地推播提醒（LocalNotifications）
   在一般瀏覽器中自動靜默降級，不影響任何功能。
   ========================================================== */

window.NativeBridge = (function () {
  function getCapacitor() {
    return window.Capacitor || null;
  }

  function isNative() {
    const cap = getCapacitor();
    return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
  }

  function getPlugin(name) {
    const cap = getCapacitor();
    return cap && cap.Plugins ? cap.Plugins[name] : null;
  }

  async function hapticLight() {
    const Haptics = getPlugin('Haptics');
    if (!Haptics) return;
    try {
      await Haptics.impact({ style: 'LIGHT' });
    } catch (_) {}
  }

  async function hapticSoftSuccess() {
    const Haptics = getPlugin('Haptics');
    if (!Haptics) return;
    try {
      await Haptics.notification({ type: 'SUCCESS' });
    } catch (_) {}
  }

  async function setStatusBarTheme(mode) {
    const StatusBar = getPlugin('StatusBar');
    if (!StatusBar) return;
    try {
      if (mode === 'sleep') {
        await StatusBar.setStyle({ style: 'DARK' });
        if (StatusBar.setBackgroundColor) {
          await StatusBar.setBackgroundColor({ color: '#0E1815' });
        }
      } else {
        await StatusBar.setStyle({ style: 'LIGHT' });
        if (StatusBar.setBackgroundColor) {
          await StatusBar.setBackgroundColor({ color: '#FAF7F0' });
        }
      }
    } catch (_) {}
  }

  async function shareText(title, text) {
    const Share = getPlugin('Share');
    if (Share) {
      try {
        await Share.share({ title, text, dialogTitle: title });
        return true;
      } catch (_) {
        return false;
      }
    }
    if (navigator.share) {
      try {
        await navigator.share({ title, text });
        return true;
      } catch (_) {
        return false;
      }
    }
    return false;
  }

  async function scheduleDailyHealingNotification(hour = 21, minute = 30) {
    const LocalNotifications = getPlugin('LocalNotifications');
    if (!LocalNotifications) return { supported: false };
    try {
      const perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') {
        return { supported: true, granted: false };
      }
      await LocalNotifications.cancel({ notifications: [{ id: 1001 }] }).catch(() => {});
      await LocalNotifications.schedule({
        notifications: [
          {
            id: 1001,
            title: '🌿 自然療癒之森｜給自己的五分鐘',
            body: '今天辛苦了。停下來深呼吸三次，記下今晚的心情與一件小肯定吧。',
            schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true }
          }
        ]
      });
      return { supported: true, granted: true };
    } catch (_) {
      return { supported: true, granted: false };
    }
  }

  function setupAndroidBackHandler(onBackRequest) {
    const AppPlugin = getPlugin('App');
    if (!AppPlugin || !AppPlugin.addListener) return;
    try {
      AppPlugin.addListener('backButton', () => {
        const handled = typeof onBackRequest === 'function' ? onBackRequest() : false;
        if (!handled && AppPlugin.exitApp) {
          AppPlugin.exitApp();
        }
      });
    } catch (_) {}
  }

  function initServiceWorker() {
    if (isNative()) return; // Native Capacitor bundles assets locally
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function init() {
    setStatusBarTheme('day');
    initServiceWorker();
    const SplashScreen = getPlugin('SplashScreen');
    if (SplashScreen && SplashScreen.hide) {
      setTimeout(() => {
        SplashScreen.hide().catch(() => {});
      }, 600);
    }
  }

  return {
    isNative,
    init,
    hapticLight,
    hapticSoftSuccess,
    setStatusBarTheme,
    shareText,
    scheduleDailyHealingNotification,
    setupAndroidBackHandler
  };
})();
