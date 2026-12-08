/* ==========================================================================
   iPhone SE Kid's Radio — 100% PURE OFFLINE MP3 ENGINE (IndexedDB + Audio)
   Zero external network requests. Works completely in Airplane Mode.
   ========================================================================== */

const STORAGE_KEY = "kid_radio_offline_mp3_v3";
const IDB_NAME = "kid_radio_audio_db";
const IDB_STORE = "tracks";

const DEFAULT_DATA = {
  pin: "1234",
  repeatMode: "all", // "all" | "one"
  ecoMode: false,
  clickSfx: true,
  calGrid: false,
  offsetX: 0,
  offsetY: 0,
  channelIndex: 0,
  trackIndex: 0,
  channels: [
    {
      id: "vn-danh-van",
      icon: "🇻🇳",
      freq: "FM 88.5",
      name: "TẬP ĐÁNH VẦN TIẾNG VIỆT",
      tracks: [],
    },
    {
      id: "stories",
      icon: "📖",
      freq: "FM 92.0",
      name: "THƠ & KỂ CHUYỆN BÉ YÊU",
      tracks: [],
    },
    {
      id: "en-kids",
      icon: "🇬🇧",
      freq: "FM 96.5",
      name: "TIẾNG ANH BÉ YÊU",
      tracks: [],
    },
    {
      id: "music",
      icon: "🎵",
      freq: "FM 101.2",
      name: "NHẠC THIẾU NHI VUI",
      tracks: [],
    },
  ],
};

// ---------------------------------------------------------------------------
// IndexedDB Offline MP3 Store (100% Airplane Mode / No Wi-Fi)
// ---------------------------------------------------------------------------
function openAudioDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveOfflineAudio(id, blob, size) {
  const db = await openAudioDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put({ id, blob, size, createdAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getOfflineAudio(id) {
  const db = await openAudioDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, "readonly");
    const req = tx.objectStore(IDB_STORE).get(id);
    req.onsuccess = () => resolve(req.result ? req.result.blob : null);
    req.onerror = () => reject(req.error);
  });
}

async function getAllOfflineIds() {
  try {
    const db = await openAudioDB();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).getAllKeys();
      req.onsuccess = () => resolve(new Set(req.result || []));
      req.onerror = () => resolve(new Set());
    });
  } catch {
    return new Set();
  }
}

async function deleteOfflineAudio(id) {
  try {
    const db = await openAudioDB();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore DB cleanup errors
  }
}

async function clearAllOfflineAudio() {
  try {
    const db = await openAudioDB();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

async function getOfflineStats() {
  try {
    const db = await openAudioDB();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => {
        const items = req.result || [];
        const bytes = items.reduce((acc, it) => acc + (it.size || (it.blob ? it.blob.size : 0)), 0);
        resolve({ count: items.length, mb: (bytes / (1024 * 1024)).toFixed(1) });
      };
      req.onerror = () => resolve({ count: 0, mb: "0.0" });
    });
  } catch {
    return { count: 0, mb: "0.0" };
  }
}

// ---------------------------------------------------------------------------
// State & Persistence
// ---------------------------------------------------------------------------
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_DATA);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.channels) || parsed.channels.length === 0) {
      return structuredClone(DEFAULT_DATA);
    }
    return { ...structuredClone(DEFAULT_DATA), ...parsed };
  } catch {
    return structuredClone(DEFAULT_DATA);
  }
}

let state = loadState();
let isPlaying = false;
let currentBlobUrl = null;
let loadedTrackId = null;
let activeMediaKind = "audio"; // "audio" | "video"
let sleepEndTime = null;
let sleepTimerInterval = null;

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function currentChannel() {
  if (state.channelIndex >= state.channels.length) state.channelIndex = 0;
  return state.channels[state.channelIndex];
}

function currentTrack() {
  const ch = currentChannel();
  if (!ch || !ch.tracks.length) return null;
  if (state.trackIndex >= ch.tracks.length) state.trackIndex = 0;
  return ch.tracks[state.trackIndex];
}

// ---------------------------------------------------------------------------
// DOM References
// ---------------------------------------------------------------------------
const el = {
  screenSurface: document.getElementById("screen-surface"),
  radioDisplay: document.getElementById("radio-display"),
  videoStage: document.getElementById("video-stage"),
  offlineAudio: document.getElementById("offline-audio"),
  offlineVideo: document.getElementById("offline-video"),
  channelIcon: document.getElementById("channel-icon"),
  channelFreq: document.getElementById("channel-freq"),
  channelName: document.getElementById("channel-name"),
  radioClock: document.getElementById("radio-clock"),
  mascotWrap: document.getElementById("mascot-wrap"),
  trackCounter: document.getElementById("track-counter"),
  trackTitle: document.getElementById("track-title"),
  trackSubtitle: document.getElementById("track-subtitle"),
  stateDot: document.getElementById("state-dot"),
  eqBars: document.getElementById("eq-bars"),
  timeCurrent: document.getElementById("time-current"),
  timeTotal: document.getElementById("time-total"),
  progressFill: document.getElementById("progress-fill"),
  sleepBadge: document.getElementById("sleep-badge"),
  calOverlay: document.getElementById("calibration-overlay"),

  btnPrev: document.getElementById("btn-prev"),
  btnPlay: document.getElementById("btn-play"),
  btnNext: document.getElementById("btn-next"),
  btnChannel: document.getElementById("btn-channel"),
  btnRepeat: document.getElementById("btn-repeat"),
  iconPlay: document.getElementById("icon-play"),
  iconPause: document.getElementById("icon-pause"),
  playLabel: document.getElementById("play-label"),
  desktopParentBtn: document.getElementById("desktop-parent-btn"),

  pinDialog: document.getElementById("pin-dialog"),
  pinDots: document.getElementById("pin-dots"),
  pinError: document.getElementById("pin-error"),

  parentDialog: document.getElementById("parent-dialog"),
  adminChannelSelect: document.getElementById("admin-channel-select"),
  btnAddChannel: document.getElementById("btn-add-channel"),
  btnDelChannel: document.getElementById("btn-del-channel"),
  newChannelBox: document.getElementById("new-channel-box"),
  channelIconPicker: document.getElementById("channel-icon-picker"),
  inputChannelName: document.getElementById("input-channel-name"),
  btnSaveChannel: document.getElementById("btn-save-channel"),
  btnCancelChannel: document.getElementById("btn-cancel-channel"),
  vkPanel: document.getElementById("vk-panel"),
  vkTargetLabel: document.getElementById("vk-target-label"),
  vkViRow: document.getElementById("vk-vi-row"),
  vkKeys: document.getElementById("vk-keys"),
  syncBanner: document.getElementById("sync-banner"),
  syncBannerText: document.getElementById("sync-banner-text"),
  syncBannerFill: document.getElementById("sync-banner-fill"),
  btnSyncStopMini: document.getElementById("btn-sync-stop-mini"),
  btnSyncServer: document.getElementById("btn-sync-server"),
  serverSyncBadge: document.getElementById("server-sync-badge"),
  serverSyncStatus: document.getElementById("server-sync-status"),
  adminSyncTrack: document.getElementById("admin-sync-track"),
  adminSyncFill: document.getElementById("admin-sync-fill"),
  inputOfflineFiles: document.getElementById("input-offline-files"),
  offlineStorageInfo: document.getElementById("offline-storage-info"),
  offlineImportStatus: document.getElementById("offline-import-status"),
  adminTrackList: document.getElementById("admin-track-list"),

  selectRepeatMode: document.getElementById("select-repeat-mode"),
  selectSleepTimer: document.getElementById("select-sleep-timer"),
  toggleEcoMode: document.getElementById("toggle-eco-mode"),
  toggleClickSfx: document.getElementById("toggle-click-sfx"),
  toggleCalGrid: document.getElementById("toggle-cal-grid"),
  rangeOffsetX: document.getElementById("range-offset-x"),
  rangeOffsetY: document.getElementById("range-offset-y"),
  valOffsetX: document.getElementById("val-offset-x"),
  valOffsetY: document.getElementById("val-offset-y"),
  inputNewPin: document.getElementById("input-new-pin"),
  btnSavePin: document.getElementById("btn-save-pin"),
  btnResetDefaults: document.getElementById("btn-reset-defaults"),
};

// ---------------------------------------------------------------------------
// Synthesized Tactile Radio Click / Chime (Web Audio API — 100% Offline)
// ---------------------------------------------------------------------------
let audioCtx = null;
function playClickSfx(freq = 540, duration = 0.045) {
  if (!state.clickSfx) return;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(0.09, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch {
    // Ignore audio context restrictions
  }
}

// ---------------------------------------------------------------------------
// Native Offline Media Engine (<audio> MP3 + <video> MP4)
// ---------------------------------------------------------------------------
function isVideoTrack(track) {
  if (!track) return false;
  if (track.mediaType === "video") return true;
  return typeof track.url === "string" && track.url.toLowerCase().endsWith(".mp4");
}

function activeMediaEl() {
  return activeMediaKind === "video" && el.offlineVideo ? el.offlineVideo : el.offlineAudio;
}

function setVideoModeUI(enabled) {
  const on = Boolean(enabled);
  if (el.screenSurface) el.screenSurface.classList.toggle("video-mode", on);
  if (el.radioDisplay) el.radioDisplay.classList.toggle("video-mode", on);
  if (el.videoStage) el.videoStage.hidden = !on;
}

let lastRenderedSecond = -1;

function bindMediaEvents(mediaEl, kind) {
  if (!mediaEl) return;

  mediaEl.addEventListener("play", () => {
    if (activeMediaKind !== kind) return;
    isPlaying = true;
    el.stateDot.dataset.state = "playing";
    el.trackSubtitle.textContent =
      kind === "video"
        ? "Đang phát Video Offline 📺 (Lặp tự động)"
        : "Đang phát Offline ✈️ (Không cần mạng)";
    updatePlayButtonUI();
  });

  mediaEl.addEventListener("pause", () => {
    if (activeMediaKind !== kind) return;
    if (!mediaEl.ended) {
      isPlaying = false;
      el.stateDot.dataset.state = "paused";
      el.trackSubtitle.textContent =
        kind === "video"
          ? "Đã tạm dừng Video — Nhấn ▶ để xem tiếp"
          : "Đã tạm dừng — Nhấn ▶ để nghe tiếp";
      updatePlayButtonUI();
    }
  });

  mediaEl.addEventListener("timeupdate", () => {
    if (activeMediaKind !== kind || document.hidden) return;
    const cur = mediaEl.currentTime || 0;
    const sec = Math.floor(cur);
    if (sec === lastRenderedSecond) return;
    lastRenderedSecond = sec;
    const dur = mediaEl.duration || 0;
    el.timeCurrent.textContent = formatTime(cur);
    el.timeTotal.textContent = formatTime(dur);
    const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
    el.progressFill.style.width = `${pct.toFixed(1)}%`;
  });

  mediaEl.addEventListener("ended", () => {
    if (activeMediaKind !== kind) return;
    const ch = currentChannel();
    if (state.repeatMode === "one" || !ch || ch.tracks.length <= 1) {
      lastRenderedSecond = -1;
      mediaEl.currentTime = 0;
      mediaEl.play().catch(() => {});
      return;
    }
    isPlaying = false;
    nextTrack(true);
  });

  mediaEl.addEventListener("error", () => {
    if (activeMediaKind !== kind) return;
    isPlaying = false;
    el.stateDot.dataset.state = "paused";
    el.trackSubtitle.textContent =
      kind === "video"
        ? "Không đọc được file Video MP4 này. Hãy nạp lại."
        : "Không đọc được file MP3 này. Hãy nạp lại.";
    updatePlayButtonUI();
  });
}

bindMediaEvents(el.offlineAudio, "audio");
bindMediaEvents(el.offlineVideo, "video");

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? "0" : ""}${r}`;
}

// ---------------------------------------------------------------------------
// Playback Controls
// ---------------------------------------------------------------------------
function stopPlayback() {
  if (el.offlineAudio && !el.offlineAudio.paused) {
    el.offlineAudio.pause();
  }
  if (el.offlineVideo && !el.offlineVideo.paused) {
    el.offlineVideo.pause();
  }
  isPlaying = false;
}

async function playCurrentTrack(autoStart = true) {
  const track = currentTrack();
  const isVid = isVideoTrack(track);
  activeMediaKind = isVid ? "video" : "audio";
  lastRenderedSecond = -1;

  renderRadioUI();
  stopPlayback();
  setVideoModeUI(isVid);

  if (!track) {
    el.progressFill.style.width = "0%";
    el.timeCurrent.textContent = "0:00";
    el.timeTotal.textContent = "0:00";
    el.stateDot.dataset.state = "paused";
    el.trackTitle.textContent = "Kênh chưa có file MP3 / MP4";
    el.trackSubtitle.textContent = "Giữ nút KÊNH 2.5 giây → nạp file Offline";
    updatePlayButtonUI();
    return;
  }

  el.progressFill.style.width = "0%";
  el.timeCurrent.textContent = "0:00";
  el.timeTotal.textContent = "0:00";
  el.stateDot.dataset.state = "loading";
  el.trackSubtitle.textContent = isVid
    ? "Đang mở Video MP4 Offline..."
    : "Đang mở file MP3 Offline...";

  try {
    let blob = await getOfflineAudio(track.id);
    if (!blob && track.url && navigator.onLine) {
      el.trackSubtitle.textContent = isVid
        ? "Đang tải Video về máy..."
        : "Đang tải nhanh bài này về máy...";
      const resp = await fetch(`./${track.url}`);
      if (resp.ok) {
        blob = await resp.blob();
        await saveOfflineAudio(track.id, blob, blob.size);
      }
    }
    if (!blob) {
      el.stateDot.dataset.state = "paused";
      el.trackSubtitle.textContent = navigator.onLine
        ? "Bài chưa tải xong — Bấm tải từ Server trong Cài đặt"
        : "Bài chưa được tải về máy trước khi tắt mạng";
      updatePlayButtonUI();
      return;
    }
    if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl);
    currentBlobUrl = URL.createObjectURL(blob);
    loadedTrackId = track.id;

    const mediaEl = activeMediaEl();
    mediaEl.src = currentBlobUrl;
    if (autoStart) {
      await mediaEl.play();
    } else {
      el.stateDot.dataset.state = "paused";
      el.trackSubtitle.textContent = isVid
        ? "Sẵn sàng — Nhấn ▶ để bắt đầu xem!"
        : "Sẵn sàng — Nhấn ▶ để bắt đầu nghe!";
      updatePlayButtonUI();
    }
  } catch {
    el.stateDot.dataset.state = "paused";
    el.trackSubtitle.textContent = isVid
      ? "Nhấn ▶ để phát Video MP4 Offline"
      : "Nhấn ▶ để phát bài MP3 Offline";
    updatePlayButtonUI();
  }
}

async function togglePlay() {
  playClickSfx(isPlaying ? 440 : 620);
  const track = currentTrack();
  if (!track) {
    el.trackSubtitle.textContent = "Kênh trống — Giữ nút KÊNH 2.5 giây để nạp file!";
    return;
  }

  const isVid = isVideoTrack(track);
  const expectedKind = isVid ? "video" : "audio";
  const mediaEl = expectedKind === "video" && el.offlineVideo ? el.offlineVideo : el.offlineAudio;

  if (loadedTrackId === track.id && activeMediaKind === expectedKind && mediaEl.src) {
    if (mediaEl.paused) {
      try {
        await mediaEl.play();
      } catch {
        // Ignore
      }
    } else {
      mediaEl.pause();
    }
  } else {
    await playCurrentTrack(true);
  }
}

function prevTrack() {
  playClickSfx(480);
  const ch = currentChannel();
  if (!ch || !ch.tracks.length) return;
  state.trackIndex = (state.trackIndex - 1 + ch.tracks.length) % ch.tracks.length;
  saveState();
  playCurrentTrack(true);
}

function nextTrack(fromAuto = false) {
  if (!fromAuto) playClickSfx(560);
  const ch = currentChannel();
  if (!ch || !ch.tracks.length) return;
  state.trackIndex = (state.trackIndex + 1) % ch.tracks.length;
  saveState();
  playCurrentTrack(true);
}

function switchChannel() {
  playClickSfx(740, 0.07);
  if (!state.channels.length) return;
  state.channelIndex = (state.channelIndex + 1) % state.channels.length;
  state.trackIndex = 0;
  saveState();
  playCurrentTrack(true);
}

// ---------------------------------------------------------------------------
// UI Rendering, Repeat & Calibration
// ---------------------------------------------------------------------------
function renderRepeatUI() {
  const isOne = state.repeatMode === "one";
  if (el.btnRepeat) {
    el.btnRepeat.dataset.active = String(isOne);
    el.btnRepeat.setAttribute("aria-pressed", String(isOne));
    el.btnRepeat.textContent = isOne ? "🔂 1 bài" : "🔁";
  }
  if (el.selectRepeatMode) {
    el.selectRepeatMode.value = state.repeatMode || "all";
  }
}

function toggleRepeatMode() {
  playClickSfx(state.repeatMode === "one" ? 460 : 680);
  state.repeatMode = state.repeatMode === "one" ? "all" : "one";
  saveState();
  renderRepeatUI();
  el.trackSubtitle.textContent =
    state.repeatMode === "one"
      ? "Đã bật: Lặp lại liên tục 1 bài đang nghe 🔂"
      : "Đã tắt lặp 1 bài: Phát lần lượt cả kênh 🔁";
}

function updatePlayButtonUI() {
  el.iconPlay.hidden = isPlaying;
  el.iconPause.hidden = !isPlaying;
  el.playLabel.textContent = isPlaying ? "DỪNG" : "PHÁT";
  el.btnPlay.classList.toggle("is-playing", isPlaying);
  el.eqBars.classList.toggle("playing", isPlaying);
  if (el.mascotWrap) {
    el.mascotWrap.classList.toggle("playing", isPlaying);
  }
}

function renderRadioUI() {
  const ch = currentChannel();
  const track = currentTrack();
  if (ch) {
    if (el.channelIcon) el.channelIcon.textContent = ch.icon || "📻";
    if (el.channelFreq) el.channelFreq.textContent = ch.freq || "FM 90.0";
    if (el.channelName) el.channelName.textContent = ch.name || "Đài của bé";
    if (el.trackCounter) {
      el.trackCounter.textContent = ch.tracks.length
        ? `${state.trackIndex + 1}/${ch.tracks.length}`
        : "0/0";
    }
  }
  if (track) {
    el.trackTitle.textContent = track.title;
  } else {
    el.trackTitle.textContent = "Chưa có file MP3 / MP4 trong kênh";
  }
  setVideoModeUI(isVideoTrack(track));
  updatePlayButtonUI();
  renderRepeatUI();
}

function applyCalibration() {
  document.body.classList.toggle("eco-mode", Boolean(state.ecoMode));
  el.calOverlay.hidden = !state.calGrid;
  document.documentElement.style.setProperty("--offset-x", `${state.offsetX}%`);
  document.documentElement.style.setProperty("--offset-y", `${state.offsetY}%`);
}

// ---------------------------------------------------------------------------
// Live Digital Clock
// ---------------------------------------------------------------------------
function updateClock() {
  if (!el.radioClock) return;
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  el.radioClock.textContent = `${hh}:${mm}`;
}

// ---------------------------------------------------------------------------
// Sleep Timer
// ---------------------------------------------------------------------------
function setSleepTimer(minutes) {
  if (sleepTimerInterval) {
    clearInterval(sleepTimerInterval);
    sleepTimerInterval = null;
  }
  if (!minutes || minutes <= 0) {
    sleepEndTime = null;
    el.sleepBadge.hidden = true;
    return;
  }
  sleepEndTime = Date.now() + minutes * 60 * 1000;
  updateSleepBadge();
  sleepTimerInterval = setInterval(updateSleepBadge, 5000);
}

function updateSleepBadge() {
  if (!sleepEndTime) {
    el.sleepBadge.hidden = true;
    return;
  }
  const remMs = sleepEndTime - Date.now();
  if (remMs <= 0) {
    setSleepTimer(0);
    el.selectSleepTimer.value = "0";
    stopPlayback();
    updatePlayButtonUI();
    el.trackSubtitle.textContent = "Đã hết giờ nghe đài — Bé nghỉ ngơi nhé! 🌙";
    return;
  }
  const remMin = Math.ceil(remMs / 60000);
  el.sleepBadge.textContent = `⏱ ${remMin}p`;
  el.sleepBadge.hidden = false;
}

// ---------------------------------------------------------------------------
// Button Event Binding (2.5s Long-Press on Channel for Parent Gate)
// ---------------------------------------------------------------------------
el.btnPrev.addEventListener("click", prevTrack);
el.btnPlay.addEventListener("click", togglePlay);
el.btnNext.addEventListener("click", () => nextTrack(false));
if (el.btnRepeat) {
  el.btnRepeat.addEventListener("click", toggleRepeatMode);
}

let holdTimer = null;
let didLongPress = false;

function startChannelHold(e) {
  if (e.type === "mousedown" && e.button !== 0) return;
  didLongPress = false;
  el.btnChannel.classList.add("holding");
  holdTimer = setTimeout(() => {
    didLongPress = true;
    el.btnChannel.classList.remove("holding");
    playClickSfx(880, 0.09);
    openPinDialog();
  }, 2500);
}

function cancelChannelHold() {
  el.btnChannel.classList.remove("holding");
  if (holdTimer) {
    clearTimeout(holdTimer);
    holdTimer = null;
  }
}

el.btnChannel.addEventListener("touchstart", startChannelHold, { passive: true });
el.btnChannel.addEventListener("touchend", cancelChannelHold);
el.btnChannel.addEventListener("touchcancel", cancelChannelHold);
el.btnChannel.addEventListener("mousedown", startChannelHold);
el.btnChannel.addEventListener("mouseup", cancelChannelHold);
el.btnChannel.addEventListener("mouseleave", cancelChannelHold);
el.btnChannel.addEventListener("click", () => {
  if (didLongPress) {
    didLongPress = false;
    return;
  }
  switchChannel();
});

if (el.desktopParentBtn) {
  el.desktopParentBtn.addEventListener("click", openPinDialog);
}

// ---------------------------------------------------------------------------
// Parent PIN Gate
// ---------------------------------------------------------------------------
let pinBuffer = "";

function openPinDialog() {
  pinBuffer = "";
  el.pinError.hidden = true;
  renderPinDots();
  el.pinDialog.showModal();
}

function renderPinDots() {
  const dots = el.pinDots.querySelectorAll("span");
  dots.forEach((d, i) => d.classList.toggle("filled", i < pinBuffer.length));
}

document.querySelector(".pin-keypad").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-pin]");
  if (!btn) return;
  const val = btn.dataset.pin;
  el.pinError.hidden = true;
  if (val === "clear") {
    pinBuffer = "";
  } else if (val === "back") {
    pinBuffer = pinBuffer.slice(0, -1);
  } else if (pinBuffer.length < 4) {
    pinBuffer += val;
  }
  renderPinDots();

  if (pinBuffer.length === 4) {
    if (pinBuffer === state.pin) {
      el.pinDialog.close();
      openParentDashboard();
    } else {
      el.pinError.hidden = false;
      pinBuffer = "";
      setTimeout(renderPinDots, 250);
    }
  }
});

document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const dlg = document.getElementById(btn.dataset.closeDialog);
    if (dlg) dlg.close();
  });
});

// ---------------------------------------------------------------------------
// Parent Dashboard Logic (Pure Offline MP3)
// ---------------------------------------------------------------------------
function openParentDashboard() {
  el.vkPanel.hidden = true;
  el.newChannelBox.hidden = true;
  syncAdminControls();
  el.parentDialog.showModal();
}

document.querySelector(".parent-tabs").addEventListener("click", (e) => {
  const tab = e.target.closest(".tab-btn");
  if (!tab) return;
  const name = tab.dataset.tab;
  el.vkPanel.hidden = true;
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b === tab));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.dataset.panel === name));
});

async function refreshOfflineStorageInfo() {
  const stats = await getOfflineStats();
  el.offlineStorageInfo.textContent = `${stats.count} bài (${stats.mb} MB)`;
}

function syncAdminControls() {
  el.adminChannelSelect.innerHTML = "";
  state.channels.forEach((ch, idx) => {
    const opt = document.createElement("option");
    opt.value = String(idx);
    opt.textContent = `${ch.icon} ${ch.freq} — ${ch.name}`;
    el.adminChannelSelect.appendChild(opt);
  });
  el.adminChannelSelect.value = String(state.channelIndex);
  renderAdminTrackList();
  refreshOfflineStorageInfo();

  el.selectRepeatMode.value = state.repeatMode || "all";
  if (el.toggleEcoMode) el.toggleEcoMode.checked = Boolean(state.ecoMode);
  el.toggleClickSfx.checked = state.clickSfx;
  el.toggleCalGrid.checked = state.calGrid;
  el.rangeOffsetX.value = String(state.offsetX);
  el.rangeOffsetY.value = String(state.offsetY);
  el.valOffsetX.textContent = `${state.offsetX}%`;
  el.valOffsetY.textContent = `${state.offsetY}%`;
}

function renderAdminTrackList() {
  const chIdx = Number(el.adminChannelSelect.value) || 0;
  const ch = state.channels[chIdx];
  el.adminTrackList.innerHTML = "";
  if (!ch || !ch.tracks.length) {
    const empty = document.createElement("li");
    empty.className = "admin-track-item";
    empty.textContent = "Kênh này chưa có file MP3 nào. Bấm nút xanh '📂 Chọn file MP3' ở trên để nạp bài học!";
    el.adminTrackList.appendChild(empty);
    return;
  }

  ch.tracks.forEach((tr, tIdx) => {
    const li = document.createElement("li");
    li.className = "admin-track-item";
    const isVid = isVideoTrack(tr);

    const info = document.createElement("div");
    info.className = "admin-track-info";
    const titleEl = document.createElement("div");
    titleEl.className = "admin-track-title";
    titleEl.textContent = `${tIdx + 1}. ${isVid ? "🎬" : "🎵"} ${tr.title}`;
    const idEl = document.createElement("div");
    idEl.className = "admin-track-id";
    idEl.textContent = `${isVid ? "MP4 Video Offline" : "MP3 Offline"} • ${tr.sizeMb || "?"} MB`;
    info.append(titleEl, idEl);

    const actions = document.createElement("div");
    actions.className = "admin-track-actions";

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "btn-mini";
    playBtn.textContent = "▶ Phát";
    playBtn.addEventListener("click", () => {
      state.channelIndex = chIdx;
      state.trackIndex = tIdx;
      saveState();
      el.parentDialog.close();
      playCurrentTrack(true);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-mini del";
    delBtn.textContent = "Xóa";
    delBtn.addEventListener("click", async () => {
      const removed = ch.tracks.splice(tIdx, 1)[0];
      if (removed) await deleteOfflineAudio(removed.id);
      if (state.channelIndex === chIdx && state.trackIndex >= ch.tracks.length) {
        state.trackIndex = 0;
      }
      saveState();
      renderAdminTrackList();
      refreshOfflineStorageInfo();
      renderRadioUI();
    });

    actions.append(playBtn, delBtn);
    li.append(info, actions);
    el.adminTrackList.appendChild(li);
  });
}

// Multi-file MP3 / MP4 Offline Import
el.inputOfflineFiles.addEventListener("change", async (e) => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  const chIdx = Number(el.adminChannelSelect.value) || 0;
  el.offlineImportStatus.textContent = `Đang nạp ${files.length} file vào bộ nhớ Offline...`;

  let added = 0;
  let skipped = 0;
  for (const file of files) {
    const lowerName = file.name.toLowerCase();
    const isMp3 =
      lowerName.endsWith(".mp3") ||
      file.type === "audio/mpeg" ||
      file.type === "audio/mp3";
    const isMp4 =
      lowerName.endsWith(".mp4") ||
      file.type === "video/mp4";
    if (!isMp3 && !isMp4) {
      skipped += 1;
      continue;
    }
    try {
      const prefix = isMp4 ? "mp4" : "mp3";
      const id = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const cleanTitle = file.name.replace(/\.(mp3|mp4)$/i, "").replace(/[_-]+/g, " ").trim();
      await saveOfflineAudio(id, file, file.size);
      state.channels[chIdx].tracks.push({
        type: "offline",
        mediaType: isMp4 ? "video" : "audio",
        id,
        title: cleanTitle || (isMp4 ? "Video MP4" : "Bài học MP3"),
        sizeMb: (file.size / (1024 * 1024)).toFixed(1),
      });
      added += 1;
    } catch {
      skipped += 1;
    }
  }

  saveState();
  el.inputOfflineFiles.value = "";
  if (skipped > 0) {
    el.offlineImportStatus.textContent = `Đã nạp ${added} file (bỏ qua ${skipped} file không phải .mp3 / .mp4).`;
  } else {
    el.offlineImportStatus.textContent = `Đã nạp thành công ${added} file! Chạy 100% không cần mạng.`;
  }
  renderAdminTrackList();
  refreshOfflineStorageInfo();
  renderRadioUI();
});

el.adminChannelSelect.addEventListener("change", renderAdminTrackList);

// Inline Channel Creator (Mounts Built-in Virtual Keyboard directly below input!)
let selectedChannelIcon = "⭐";

el.channelIconPicker.addEventListener("click", (e) => {
  const btn = e.target.closest(".icon-opt");
  if (!btn) return;
  selectedChannelIcon = btn.dataset.icon || "⭐";
  el.channelIconPicker.querySelectorAll(".icon-opt").forEach((b) => {
    b.classList.toggle("active", b === btn);
  });
});

el.btnAddChannel.addEventListener("click", () => {
  el.newChannelBox.hidden = false;
  el.inputChannelName.value = "";
  attachVirtualKeyboard(el.inputChannelName, "Tên kênh mới");
  el.inputChannelName.focus();
});

el.btnDelChannel.addEventListener("click", async () => {
  if (state.channels.length <= 1) {
    alert("Cần giữ lại ít nhất 1 kênh học tập!");
    return;
  }
  const chIdx = Number(el.adminChannelSelect.value) || 0;
  const ch = state.channels[chIdx];
  if (!confirm(`Xóa kênh "${ch.name}" và ${ch.tracks.length} file MP3 bên trong?`)) return;
  for (const tr of ch.tracks) {
    await deleteOfflineAudio(tr.id);
  }
  state.channels.splice(chIdx, 1);
  if (state.channelIndex >= state.channels.length) state.channelIndex = 0;
  state.trackIndex = 0;
  saveState();
  syncAdminControls();
  renderRadioUI();
});

el.btnCancelChannel.addEventListener("click", () => {
  el.newChannelBox.hidden = true;
  el.vkPanel.hidden = true;
});

el.btnSaveChannel.addEventListener("click", () => {
  const name = el.inputChannelName.value.trim();
  if (!name) {
    el.inputChannelName.placeholder = "⚠️ Hãy gõ tên kênh bằng bàn phím bên dưới!";
    attachVirtualKeyboard(el.inputChannelName, "Tên kênh mới");
    return;
  }
  const freq = `FM ${(88.5 + state.channels.length * 4.2).toFixed(1)}`;
  state.channels.push({
    id: `ch-${Date.now()}`,
    icon: selectedChannelIcon,
    freq,
    name: name.toUpperCase(),
    tracks: [],
  });
  saveState();
  el.newChannelBox.hidden = true;
  el.vkPanel.hidden = true;
  syncAdminControls();
  el.adminChannelSelect.value = String(state.channels.length - 1);
  renderAdminTrackList();
});

// ---------------------------------------------------------------------------
// Built-in On-Screen Virtual Keyboard (ALWAYS mounts directly below input!)
// ---------------------------------------------------------------------------
let vkTarget = null;
let vkCaps = true;
let vkViVisible = false;

const VK_ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "⌫"],
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L", "-"],
  ["⇧", "Z", "X", "C", "V", "B", "N", "M", "Cách"],
];

const VK_VI_CHARS = [
  "Ă", "Â", "Đ", "Ê", "Ô", "Ơ", "Ư",
  "Á", "À", "Ả", "Ã", "Ạ",
  "É", "È", "Ế", "Ề",
  "Í", "Ì", "Ó", "Ò", "Ố", "Ồ", "Ớ", "Ờ",
  "Ú", "Ù", "Ứ", "Ừ", "Ý",
];

function renderVirtualKeyboard() {
  el.vkKeys.innerHTML = "";
  VK_ROWS.forEach((row) => {
    const rowEl = document.createElement("div");
    rowEl.className = "vk-row";
    row.forEach((key) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vk-key";
      if (key === "⌫" || key === "⇧") btn.classList.add("vk-wide");
      if (key === "⇧") {
        btn.classList.add("vk-shift");
        if (vkCaps) btn.classList.add("active");
      }
      if (key === "Cách") btn.classList.add("vk-space");

      const display = key.length === 1 && /[A-Z]/.test(key)
        ? (vkCaps ? key : key.toLowerCase())
        : key;
      btn.textContent = display;
      btn.dataset.key = key;
      rowEl.appendChild(btn);
    });
    el.vkKeys.appendChild(rowEl);
  });

  el.vkViRow.innerHTML = "";
  VK_VI_CHARS.forEach((ch) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "vk-key";
    const display = vkCaps ? ch : ch.toLowerCase();
    btn.textContent = display;
    btn.dataset.key = display;
    el.vkViRow.appendChild(btn);
  });
  el.vkViRow.hidden = !vkViVisible;
}

function attachVirtualKeyboard(inputEl, label) {
  vkTarget = inputEl;
  el.vkTargetLabel.textContent = `⌨️ Đang nhập: ${label}`;

  // Mount the built-in keyboard DIRECTLY below the active input row!
  const anchor =
    inputEl.closest(".new-channel-row") ||
    inputEl.closest(".setting-row") ||
    inputEl;
  if (anchor && anchor.parentNode) {
    anchor.insertAdjacentElement("afterend", el.vkPanel);
  }

  el.vkPanel.hidden = false;
  renderVirtualKeyboard();
  requestAnimationFrame(() => {
    anchor.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function handleVkInsert(rawKey) {
  if (!vkTarget) return;
  playClickSfx(520, 0.025);
  const maxLen = vkTarget.maxLength > 0 ? vkTarget.maxLength : 999;

  if (rawKey === "⌫") {
    vkTarget.value = vkTarget.value.slice(0, -1);
  } else if (rawKey === "⇧") {
    vkCaps = !vkCaps;
    renderVirtualKeyboard();
    return;
  } else if (rawKey === "Cách") {
    if (vkTarget.value.length < maxLen) vkTarget.value += " ";
  } else {
    const ch = rawKey.length === 1 && /[A-Z]/.test(rawKey)
      ? (vkCaps ? rawKey : rawKey.toLowerCase())
      : rawKey;
    if (vkTarget.value.length < maxLen) vkTarget.value += ch;
  }
  vkTarget.dispatchEvent(new Event("input", { bubbles: true }));
}

el.vkPanel.addEventListener("click", (e) => {
  const keyBtn = e.target.closest(".vk-key");
  if (keyBtn) {
    handleVkInsert(keyBtn.dataset.key);
    return;
  }
  const actBtn = e.target.closest("[data-vk]");
  if (!actBtn) return;
  const act = actBtn.dataset.vk;
  if (act === "hide") {
    el.vkPanel.hidden = true;
  } else if (act === "clear" && vkTarget) {
    vkTarget.value = "";
  } else if (act === "vi-toggle") {
    vkViVisible = !vkViVisible;
    actBtn.classList.toggle("active", vkViVisible);
    el.vkViRow.hidden = !vkViVisible;
  }
});

// Auto-mount built-in virtual keyboard immediately under any tapped input
[
  [el.inputChannelName, "Tên kênh mới"],
  [el.inputNewPin, "Mã PIN mới (4 số)"],
].forEach(([inp, lbl]) => {
  if (!inp) return;
  inp.addEventListener("focus", () => attachVirtualKeyboard(inp, lbl));
  inp.addEventListener("click", () => attachVirtualKeyboard(inp, lbl));
});

// Settings Controls
el.selectRepeatMode.addEventListener("change", () => {
  state.repeatMode = el.selectRepeatMode.value;
  saveState();
  renderRepeatUI();
});

el.selectSleepTimer.addEventListener("change", () => {
  setSleepTimer(Number(el.selectSleepTimer.value) || 0);
});

if (el.toggleEcoMode) {
  el.toggleEcoMode.addEventListener("change", () => {
    state.ecoMode = el.toggleEcoMode.checked;
    saveState();
    applyCalibration();
  });
}

el.toggleClickSfx.addEventListener("change", () => {
  state.clickSfx = el.toggleClickSfx.checked;
  saveState();
});

el.toggleCalGrid.addEventListener("change", () => {
  state.calGrid = el.toggleCalGrid.checked;
  saveState();
  applyCalibration();
});

el.rangeOffsetX.addEventListener("input", () => {
  state.offsetX = Number(el.rangeOffsetX.value);
  el.valOffsetX.textContent = `${state.offsetX}%`;
  saveState();
  applyCalibration();
});

el.rangeOffsetY.addEventListener("input", () => {
  state.offsetY = Number(el.rangeOffsetY.value);
  el.valOffsetY.textContent = `${state.offsetY}%`;
  saveState();
  applyCalibration();
});

el.btnSavePin.addEventListener("click", () => {
  const np = el.inputNewPin.value.trim();
  if (!/^[0-9]{4}$/.test(np)) {
    alert("Mã PIN phải gồm đúng 4 chữ số!");
    return;
  }
  state.pin = np;
  saveState();
  el.inputNewPin.value = "";
  el.vkPanel.hidden = true;
  alert("Đã lưu mã PIN Phụ huynh mới!");
});

el.btnResetDefaults.addEventListener("click", async () => {
  if (!confirm("Xóa sạch toàn bộ file MP3 Offline và đặt lại kênh mặc định?")) return;
  stopPlayback();
  await clearAllOfflineAudio();
  state = structuredClone(DEFAULT_DATA);
  saveState();
  applyCalibration();
  syncAdminControls();
  renderRadioUI();
});

// ---------------------------------------------------------------------------
// Register Service Worker for 100% Offline PWA Boot
// ---------------------------------------------------------------------------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Service worker requires HTTPS or localhost
    });
  });
}

// ---------------------------------------------------------------------------
// Server Catalog Auto-Sync & Offline Downloader (with Live Progress)
// ---------------------------------------------------------------------------
let isSyncingServer = false;
let syncAbortRequested = false;

function updateSyncProgressUI(done, total, currentName = "") {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const label = currentName
    ? `☁️ Đang tải Offline ${done}/${total} (${pct}%): ${currentName}`
    : `☁️ Đang tải Offline ${done}/${total} bài (${pct}%)`;

  if (el.syncBanner) {
    el.syncBanner.hidden = false;
    el.syncBannerText.textContent = label;
    el.syncBannerFill.style.width = `${pct}%`;
  }
  if (el.adminSyncTrack) {
    el.adminSyncTrack.hidden = false;
    el.adminSyncFill.style.width = `${pct}%`;
  }
  if (el.serverSyncBadge) {
    el.serverSyncBadge.textContent = `${done}/${total} (${pct}%)`;
  }
  if (el.serverSyncStatus) {
    el.serverSyncStatus.textContent = label;
  }
}

function setSyncButtonsActive(active) {
  if (el.btnSyncServer) {
    el.btnSyncServer.classList.toggle("syncing", active);
    el.btnSyncServer.textContent = active ? "⏸ Tạm dừng tải" : "⬇️ Tải / Đồng bộ từ Server";
  }
}

function mergeCatalogIntoState(catalog) {
  if (!catalog || !Array.isArray(catalog.channels)) return;

  // Keep any custom user channels that aren't in the server catalog
  const serverIds = new Set(catalog.channels.map((c) => c.id));
  const customChannels = state.channels.filter(
    (c) => !serverIds.has(c.id) && c.tracks && c.tracks.length > 0
  );

  const mergedServerChannels = catalog.channels.map((sc) => {
    const existing = state.channels.find((c) => c.id === sc.id);
    const manualTracks = existing
      ? existing.tracks.filter((t) => !String(t.id).startsWith("srv_"))
      : [];
    const serverTracks = sc.tracks.map((t) => ({
      type: "offline",
      mediaType: t.mediaType || (String(t.url || "").toLowerCase().endsWith(".mp4") ? "video" : "audio"),
      id: t.id,
      title: t.title,
      url: t.url,
      sizeMb: t.sizeMb,
    }));
    return {
      id: sc.id,
      icon: sc.icon,
      freq: sc.freq,
      name: sc.name,
      tracks: [...serverTracks, ...manualTracks],
    };
  });

  state.channels = [...mergedServerChannels, ...customChannels];
  if (state.channelIndex >= state.channels.length) state.channelIndex = 0;
  saveState();
  renderRadioUI();
  if (el.parentDialog.open) syncAdminControls();
}

async function syncFromServer({ silentIfOffline = false } = {}) {
  if (isSyncingServer) {
    syncAbortRequested = true;
    return;
  }
  if (!navigator.onLine) {
    if (!silentIfOffline && el.serverSyncStatus) {
      el.serverSyncStatus.textContent = "Đang không có mạng. Hãy bật Wi-Fi để tải kho bài về máy!";
    }
    return;
  }

  isSyncingServer = true;
  syncAbortRequested = false;
  setSyncButtonsActive(true);

  try {
    if (el.serverSyncStatus) {
      el.serverSyncStatus.textContent = "Đang kiểm tra danh sách bài trên Server...";
    }
    const catResp = await fetch(`./audio/catalog.json?t=${Date.now()}`, { cache: "no-store" });
    if (!catResp.ok) throw new Error("catalog_not_found");
    const catalog = await catResp.json();
    mergeCatalogIntoState(catalog);

    const allServerTracks = catalog.channels.flatMap((c) => c.tracks);
    const total = allServerTracks.length;
    if (total === 0) {
      isSyncingServer = false;
      setSyncButtonsActive(false);
      return;
    }

    const existingIds = await getAllOfflineIds();
    let done = allServerTracks.filter((t) => existingIds.has(t.id)).length;

    if (done === total) {
      state.serverCatalogVersion = catalog.version;
      saveState();
      if (el.syncBanner) el.syncBanner.hidden = true;
      if (el.serverSyncBadge) el.serverSyncBadge.textContent = `Đủ ${total}/${total} bài ✓`;
      if (el.serverSyncStatus) {
        el.serverSyncStatus.textContent = `Đã lưu đủ ${total} bài (${catalog.totalMb} MB) Offline trong máy! Có thể bật Chế độ máy bay ✈️`;
      }
      if (el.adminSyncTrack) {
        el.adminSyncTrack.hidden = false;
        el.adminSyncFill.style.width = "100%";
      }
      refreshOfflineStorageInfo();
      return;
    }

    updateSyncProgressUI(done, total);

    for (const tr of allServerTracks) {
      if (syncAbortRequested) break;
      if (existingIds.has(tr.id)) continue;

      updateSyncProgressUI(done, total, tr.title);
      try {
        const resp = await fetch(`./${tr.url}`);
        if (resp.ok) {
          const blob = await resp.blob();
          await saveOfflineAudio(tr.id, blob, blob.size);
          existingIds.add(tr.id);
          done += 1;
          updateSyncProgressUI(done, total, tr.title);
          if (done % 5 === 0) refreshOfflineStorageInfo();
        }
      } catch {
        // Skip transient network error; user can resume anytime
      }
    }

    refreshOfflineStorageInfo();
    if (syncAbortRequested) {
      if (el.syncBanner) el.syncBanner.hidden = true;
      if (el.serverSyncStatus) {
        el.serverSyncStatus.textContent = `Đã tạm dừng (${done}/${total} bài). Bấm lại để tải tiếp phần còn lại.`;
      }
    } else if (done === total) {
      state.serverCatalogVersion = catalog.version;
      saveState();
      if (el.syncBannerText) {
        el.syncBannerText.textContent = `✅ Đã tải xong ${total}/${total} bài Offline! Bật Chế độ máy bay được rồi ✈️`;
      }
      setTimeout(() => {
        if (el.syncBanner) el.syncBanner.hidden = true;
      }, 4500);
      if (el.serverSyncBadge) el.serverSyncBadge.textContent = `Đủ ${total}/${total} bài ✓`;
      if (el.serverSyncStatus) {
        el.serverSyncStatus.textContent = `Hoàn tất! Đã lưu đủ ${total} bài (${catalog.totalMb} MB) Offline ✈️`;
      }
    } else {
      if (el.syncBanner) el.syncBanner.hidden = true;
      if (el.serverSyncStatus) {
        el.serverSyncStatus.textContent = `Đã tải ${done}/${total} bài. Bấm lại để tải nốt các bài còn thiếu.`;
      }
    }
  } catch {
    if (el.syncBanner) el.syncBanner.hidden = true;
    if (el.serverSyncStatus) {
      el.serverSyncStatus.textContent = "Không tải được danh sách từ Server. Kiểm tra kết nối mạng.";
    }
  } finally {
    isSyncingServer = false;
    syncAbortRequested = false;
    setSyncButtonsActive(false);
  }
}

if (el.btnSyncServer) {
  el.btnSyncServer.addEventListener("click", () => syncFromServer({ silentIfOffline: false }));
}
if (el.btnSyncStopMini) {
  el.btnSyncStopMini.addEventListener("click", () => {
    syncAbortRequested = true;
  });
}

// ---------------------------------------------------------------------------
// Init (Battery-Optimized: 1 clock tick/min, zero background network polling)
// ---------------------------------------------------------------------------
function startMinuteAlignedClock() {
  updateClock();
  const msToNextMin = (60 - new Date().getSeconds()) * 1000 + 50;
  setTimeout(() => {
    updateClock();
    setInterval(() => {
      if (!document.hidden) updateClock();
    }, 60 * 1000);
  }, msToNextMin);
}

// Pause all GPU animations when screen turns off / app goes background
document.addEventListener("visibilitychange", () => {
  const hidden = document.hidden;
  document.body.classList.toggle("page-hidden", hidden);
  if (!hidden) updateClock();
});

startMinuteAlignedClock();
applyCalibration();
renderRadioUI();

// Only auto-sync on very first open when library is empty; afterwards manual via Parent Settings!
(async () => {
  if (!navigator.onLine) return;
  const existing = await getAllOfflineIds();
  if (existing.size === 0) {
    syncFromServer({ silentIfOffline: true });
  }
})();
