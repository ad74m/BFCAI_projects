// ========== FIREBASE CONFIG (Firestore + Auth) ==========
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getFirestore, doc, setDoc, updateDoc, arrayUnion,
  serverTimestamp, collection, getDocs, getDoc,
  onSnapshot, addDoc, query, orderBy, limit, where, deleteDoc, arrayRemove, increment,
  documentId, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCE7H7gMnBWj-H39jbYHoy3c-TKMu5Zl1o",
  authDomain: "collegehub-d7c06.firebaseapp.com",
  projectId: "collegehub-d7c06",
  storageBucket: "collegehub-d7c06.firebasestorage.app",
  messagingSenderId: "889022156949",
  appId: "1:889022156949:web:d779bd1e63f55e11f2cb9c",
};

const app      = initializeApp(firebaseConfig);
// ── Modern persistence: multi-tab safe, no deprecation warning ──
const db       = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
const auth     = getAuth(app);
const provider = new GoogleAuthProvider();

// (Persistence is now configured directly in initializeFirestore above)

// ========== PERF: passive scroll listeners setup ==========
// Register any future scroll/touch listeners as passive by default
// (individual listeners already use {passive:true} where needed)

// ========== OWNER CONFIG ==========
// Set the owner's Google email here — only this account gets owner privileges
const OWNER_EMAIL = 'adhamashrafsaeed@gmail.com';

// ========== SWAL HELPERS (replaces browser confirm/alert) ==========
async function swalConfirm(title, html, confirmTxt, confirmColor) {
  const r = await Swal.fire({
    title: `<span style="color:${confirmColor||'#ff4444'}">${title}</span>`,
    html: `<p style="color:rgba(255,255,255,0.78);font-size:0.9rem;">${html||''}</p>`,
    icon: 'warning', iconColor: confirmColor || '#ff9f43',
    background: 'rgba(10,10,10,0.98)', color: '#fff',
    showCancelButton: true,
    confirmButtonText: confirmTxt || 'Yes, delete',
    cancelButtonText: 'Cancel',
    confirmButtonColor: confirmColor || '#ff4444',
    reverseButtons: true,
  });
  return r.isConfirmed;
}
function swalError(msg) {
  Swal.fire({ toast:true, position:'top-end', icon:'error', title: msg||'Error occurred',
    showConfirmButton:false, timer:3000, timerProgressBar:true,
    background:'rgba(20,0,0,0.97)', color:'#ff8888' });
}
function swalWarn(msg) {
  Swal.fire({ toast:true, position:'top-end', icon:'warning', title: msg,
    showConfirmButton:false, timer:2500, background:'rgba(10,10,10,0.97)', color:'#ffd700' });
}

// In-memory current user object
let _currentUser = null;

function getCurrentUser() {
  return _currentUser;
}

// ── PERF: Global users cache with 5-minute TTL ──
// getDocs(users) is expensive — cache it so it's fetched ONCE and reused everywhere.
// All leaderboard, quiz stats, notifications viewer, and admin calls share this cache.
let _usersCacheTTL = { docs: null, ts: 0 };
async function getUsers() {
  const TTL = 5 * 60 * 1000; // 5 minutes
  if (_usersCacheTTL.docs && (Date.now() - _usersCacheTTL.ts) < TTL) {
    return _usersCacheTTL.docs;
  }
  const snap = await getDocs(collection(db, 'users'));
  _usersCacheTTL = { docs: snap.docs, ts: Date.now() };
  return snap.docs;
}
// Invalidate cache when user roles change (called after admin role updates)
window._invalidateUsersCache = () => { _usersCacheTTL.ts = 0; };

function isAdmin() {
  const u = getCurrentUser();
  if (!u) return false;
  return u.role === 'owner' || u.role === 'admin' || u.role === 'moderator';
}

function isOwner() {
  const u = getCurrentUser();
  return u && u.role === 'owner';
}

// True for owner/admin only — moderators are excluded
// Used to skip badge/view logic for full admins while keeping it for moderators
function isOwnerOrAdmin() {
  const u = getCurrentUser();
  if (!u) return false;
  return u.role === 'owner' || u.role === 'admin';
}

// ========== PRESENCE & SECTION TRACKING ==========
// Tracks online status + current section for admin view
let _presenceUid        = null;
let _presenceHeartbeat  = null;
let _presenceOfflineTimer = null; // delay before marking offline
let _lastTrackedSection = null;
let _sectionDebounce    = null;

// Human-readable section names shown in admin Students tab
const SECTION_LABELS = {
  'home-section':             '🏠 Home',
  'exams-section':            '📅 Exams',
  'schedule-section':         '🕐 Schedule',
  'quiz-section':             '⚡ Quiz',
  'announcements-section':    '📢 Announcements',
  'profile-section':          '👤 Profile',
  'admin-panel':              '⚙️ Admin',
  'subject-page':             '📚 Subject Page',
  'tagroups-section':         '👥 TA Groups',
  'schedule-planner-section': '📋 Study Planner',
  'video-player':             '🎬 Watching Video',
  'pdf-viewer':               '📄 Reading PDF',
};

async function _writePresence(data) {
  if (!_presenceUid) return;
  try {
    await setDoc(doc(db, 'users', _presenceUid), data, { merge: true });
  } catch(e) { /* silent — never block UX */ }
}

function startPresence(uid) {
  _presenceUid = uid;

  // Mark online immediately + write current section so badge shows right away
  const _initSection = sessionStorage.getItem('currentSection') || 'home-section';
  _writePresence({ isOnline: true, lastSeen: serverTimestamp(), currentSection: _initSection });

  // ── Heartbeat: fires every 20s while tab is VISIBLE ──
  // Browsers throttle setInterval when tab is hidden, so we only run it when visible.
  // The online threshold is 90s — plenty of margin even if one heartbeat is delayed.
  function _startHeartbeat() {
    if (_presenceHeartbeat) clearInterval(_presenceHeartbeat);
    _presenceHeartbeat = setInterval(() => {
      if (!document.hidden) {
        _writePresence({ isOnline: true, lastSeen: serverTimestamp() });
      }
    }, 60_000);
  }
  _startHeartbeat();

  // Go offline ONLY on actual page close
  const goOfflineNow = () => {
    if (_presenceOfflineTimer) { clearTimeout(_presenceOfflineTimer); _presenceOfflineTimer = null; }
    _writePresence({ isOnline: false }).catch(() => {});
  };

  // On tab visible: write immediately + restart interval (clears any browser throttle)
  // On tab hidden: start 120s grace timer before going offline (user just switched tabs)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      // Grace period — don't go offline immediately (user might switch back)
      if (_presenceOfflineTimer) clearTimeout(_presenceOfflineTimer);
      _presenceOfflineTimer = setTimeout(() => {
        if (document.hidden) goOfflineNow();
      }, 120_000); // 2 minutes grace
    } else {
      // Tab is visible again — cancel offline timer, write online, restart heartbeat
      if (_presenceOfflineTimer) { clearTimeout(_presenceOfflineTimer); _presenceOfflineTimer = null; }
      _writePresence({ isOnline: true, lastSeen: serverTimestamp() });
      _startHeartbeat(); // restart to reset browser throttling
    }
  });

  window.addEventListener('focus', () => {
    if (_presenceOfflineTimer) { clearTimeout(_presenceOfflineTimer); _presenceOfflineTimer = null; }
    if (!document.hidden) {
      _writePresence({ isOnline: true, lastSeen: serverTimestamp() });
      _startHeartbeat();
    }
  });

  window.addEventListener('beforeunload', goOfflineNow);
  window.addEventListener('pagehide',     goOfflineNow);
}

function stopPresence() {
  if (_presenceHeartbeat) clearInterval(_presenceHeartbeat);
  if (_presenceOfflineTimer) { clearTimeout(_presenceOfflineTimer); _presenceOfflineTimer = null; }
  _presenceHeartbeat = null;
  _presenceUid       = null;
}

// Called from showSection — debounced 5s to avoid a write on every quick navigation tap
function trackCurrentSection(sectionId, subjectName) {
  // Allow re-track if subjectName changed even on same section
  const key = sectionId + (subjectName || '');
  if (!_presenceUid || _lastTrackedSection === key) return;
  _lastTrackedSection = key;

  // Store pending section locally — the debounced write carries it to Firestore
  window._pendingSection = {
    currentSection: sectionId,
    currentSubject: subjectName || null,
  };

  // Write only if user stays on this section for ≥5s (prevents rapid-navigation write storms)
  clearTimeout(window._sectionWriteTimer);
  window._sectionWriteTimer = setTimeout(() => {
    if (window._pendingSection) {
      _writePresence({
        isOnline:       true,
        lastSeen:       serverTimestamp(),
        ...window._pendingSection,
      });
      window._pendingSection = null;
    }
  }, 5000);
}

// ========== SERVER-SIDE ROLE VERIFICATION ==========
// Verifies role directly from Firestore — cannot be bypassed via DevTools
async function verifyRoleFromServer(uid) {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return 'student';
    return snap.data().role || 'student';
  } catch(e) {
    console.warn('Role verification failed (network?):', e.message);
    return null; // null = unknown, caller should NOT downgrade role on network errors
  }
}

// Note: DevTools detection removed — it caused false sign-outs on mobile devices
// and browsers with large toolbars. Role security is enforced server-side via
// the periodic Firestore re-verification every 3 minutes in showApp().

// Disable right-click context menu
document.addEventListener('contextmenu', e => e.preventDefault());

// Disable F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+U (view source)
document.addEventListener('keydown', e => {
  if (
    e.key === 'F12' ||
    (e.ctrlKey && e.shiftKey && ['I','J','C'].includes(e.key.toUpperCase())) ||
    (e.ctrlKey && e.key.toUpperCase() === 'U')
  ) {
    e.preventDefault();
    return false;
  }
});

// ========== SUBJECTS CONFIG ==========
const SUBJECTS = {
  arch: {
    name: "Computer Architecture", icon: "fas fa-microchip", color: "#00ffff",
    ytLink: "https://www.youtube.com/playlist?list=PL8PzKiHptEaxCPT-usQ2G-8appO0uTvtu",
    driveLink: "https://drive.google.com/drive/folders/1sEIVkfV5WjkvbiH4tX30q2-WIxZBt1kx?usp=drive_link",
  },
  algo: {
    name: "Design & Analysis Algorithms", icon: "fas fa-project-diagram", color: "#00ff88",
    ytLink: "https://www.youtube.com/playlist?list=PLD1xcitxzgu0BcuOM05qB4sXCov0HsHym",
    driveLink: "https://drive.google.com/drive/folders/171K5jbcJj52bukGJS8txKYgjHRPSZz_A?usp=drive_link",
  },
  math: {
    name: "Differential Equations", icon: "sym:\u222B", color: "#ff6b6b",
    ytLink: "https://www.youtube.com/playlist?list=PLJu7qd08MzUeJOcE5jg_3Mg7jx6auT6Ym",
    driveLink: "https://drive.google.com/drive/folders/1DjuHrR4bSsw1NhGn5bi3EqvUOhffQth7?usp=drive_link",
  },
  net: {
    name: "Intro To Computer Network", icon: "fas fa-globe", color: "#a855f7",
    ytLink: null,
    driveLink: "https://drive.google.com/drive/folders/10nS4-HzJK9vdiWu-Khqihe-gRT3wI8uh?usp=drive_link",
  },
  sad: {
    name: "System Analysis & Design", icon: "fas fa-chart-bar", color: "#f39c12",
    ytLink: null,
    driveLink: "https://drive.google.com/drive/folders/1x_vsjtBKgSAF83V6DXDUW8Z3fqk3LIMi?usp=drive_link",
  },
  eth: {
    name: "Ethics", icon: "fas fa-balance-scale", color: "#1abc9c",
    ytLink: null,
    driveLink: "https://drive.google.com/drive/folders/1GD6GHyTc23xGzicf7gy9EJjqPDdIXuOZ?usp=drive_link",
  },
  ai: {
    name: "Artificial Intelligence", icon: "fas fa-brain", color: "#ff9f43",
    ytLink: null,
    driveLink: "https://drive.google.com/drive/folders/1yJQtLxjz4RRPB1K2z6QXoOxib1esQv4S",
  },
};

// ========== SUBJECT ICON RENDERER ==========
// icon: "fas fa-*" → <i> tag | "sym:∫" → styled <span>
function renderSubjectIcon(iconStr, color, size) {
  const sz = size || '1.1rem';
  if (!iconStr) return '<i class="fas fa-book" style="color:'+color+';font-size:'+sz+';"></i>';
  if (iconStr.startsWith('sym:')) {
    const sym = iconStr.slice(4);
    return '<span style="font-family:Georgia,serif;font-size:'+sz+';font-weight:700;color:'+color+';line-height:1;display:inline-block;">'+sym+'</span>';
  }
  return '<i class="'+iconStr+'" style="color:'+color+';font-size:'+sz+';"></i>';
}

// ========== LOADER ==========
function hideLoader() {
  if (window._loaderSafetyTimeout) clearTimeout(window._loaderSafetyTimeout);
  const loader = document.getElementById('main-loader');
  if (!loader || loader._removed) return;
  loader._removed = true;
  requestAnimationFrame(() => {
    loader.style.transition = 'opacity 0.3s ease';
    loader.style.opacity = '0';
  });
  setTimeout(() => { if (loader && loader.parentNode) loader.parentNode.removeChild(loader); }, 300);
}

// ========== GOOGLE SIGN-IN ==========
async function showGoogleLogin() {
  hideLoader();
  await Swal.fire({
    title: '<span style="color:#00ffff;letter-spacing:2px;">BFCAI HUB</span>',
    html: `
      <p style="color:rgba(255,255,255,0.45);font-size:0.82rem;margin-bottom:22px;">Sign in with your Google account to access your dashboard</p>
      <button id="google-signin-btn" style="
        display:flex;align-items:center;gap:12px;justify-content:center;
        width:100%;padding:13px 20px;
        background:#fff;color:#1a1a1a;
        border:none;border-radius:12px;
        font-size:0.92rem;font-weight:700;font-family:Poppins,sans-serif;
        cursor:pointer;transition:all 0.2s;box-shadow:0 4px 18px rgba(0,0,0,0.35);
      ">
        <svg width="20" height="20" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.35-8.16 2.35-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/><path fill="none" d="M0 0h48v48H0z"/></svg>
        Continue with Google
      </button>
      <p style="color:rgba(255,255,255,0.18);font-size:0.65rem;margin-top:14px;line-height:1.6;">
        Your Google account uniquely identifies you. No one can impersonate you.
      </p>`,
    background: '#0a0a0a',
    color: '#fff',
    showConfirmButton: false,
    allowOutsideClick: false,
    allowEscapeKey: false,
    showClass: { popup: 'animate__animated animate__fadeInDown animate__faster' },
    didOpen: () => {
      document.getElementById('google-signin-btn').addEventListener('click', async () => {
        try {
          document.getElementById('google-signin-btn').disabled = true;
          document.getElementById('google-signin-btn').textContent = 'Signing in...';
          await signInWithPopup(auth, provider);
          Swal.close();
        } catch(e) {
          document.getElementById('google-signin-btn').disabled = false;
          document.getElementById('google-signin-btn').innerHTML = `
            <svg width="20" height="20" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.35-8.16 2.35-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/><path fill="none" d="M0 0h48v48H0z"/></svg>
            Continue with Google`;
          if (e.code !== 'auth/popup-closed-by-user') {
            Swal.showValidationMessage && Swal.showValidationMessage('Sign-in failed: ' + e.message);
          }
        }
      });
    },
  });
}

// ---- Device Detection ----
function getDeviceInfo() {
  const ua = navigator.userAgent;
  let deviceType = 'desktop';
  let os = 'Unknown';
  let browser = 'Unknown';
  let deviceIcon = '🖥️';

  // OS Detection
  if (/iPhone/i.test(ua))                             { os = 'iPhone';          deviceType = 'mobile';  }
  else if (/iPad/i.test(ua))                          { os = 'iPad';            deviceType = 'tablet';  }
  else if (/Android/i.test(ua) && /Mobile/i.test(ua)){ os = 'Android Phone';   deviceType = 'mobile';  }
  else if (/Android/i.test(ua))                       { os = 'Android Tablet';  deviceType = 'tablet';  }
  else if (/Windows Phone/i.test(ua))                 { os = 'Windows Phone';   deviceType = 'mobile';  }
  else if (/Windows NT 10/i.test(ua))                 { os = 'Windows 10/11';   deviceType = 'desktop'; }
  else if (/Windows NT 6\.3/i.test(ua))               { os = 'Windows 8.1';    deviceType = 'desktop'; }
  else if (/Windows/i.test(ua))                       { os = 'Windows';         deviceType = 'desktop'; }
  else if (/Mac OS X/i.test(ua) && !/Mobile/i.test(ua)){ os = 'macOS';         deviceType = 'desktop'; }
  else if (/Linux/i.test(ua))                         { os = 'Linux';           deviceType = 'desktop'; }

  // Browser Detection
  if      (/Edg\//i.test(ua))       browser = 'Edge';
  else if (/OPR\//i.test(ua))       browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Browser';
  else if (/Chrome/i.test(ua))      browser = 'Chrome';
  else if (/Firefox/i.test(ua))     browser = 'Firefox';
  else if (/Safari/i.test(ua))      browser = 'Safari';

  // Icon based on device + OS
  if      (os === 'iPhone')         deviceIcon = '🍎';
  else if (os === 'iPad')           deviceIcon = '🍎';
  else if (deviceType === 'mobile') deviceIcon = '📱';
  else if (deviceType === 'tablet') deviceIcon = '📟';
  else if (os === 'macOS')          deviceIcon = '💻';
  else                              deviceIcon = '🖥️';

  return { deviceType, os, browser, deviceIcon };
}

// ========== INIT — Firebase Auth listener ==========
onAuthStateChanged(auth, async (firebaseUser) => {
  if (firebaseUser) {
    const uid         = firebaseUser.uid;
    const displayName = firebaseUser.displayName || firebaseUser.email.split('@')[0];
    const email       = firebaseUser.email;
    const photoURL    = firebaseUser.photoURL || null;

    // ── PERF CRITICAL: Cache-first strategy ──────────────────────────────────
    // Returning users (99% of visits) already have their role in localStorage.
    // Show the app IMMEDIATELY from cache — zero network wait.
    // Then verify from Firestore in background and silently reload if role changed.
    let role = 'student';
    let joinedAt = Date.now();
    let isNewUser = true;
    let snap = null;

    const _cached = (() => { try { return JSON.parse(localStorage.getItem('bfcai_user')||'null'); } catch(e) { return null; } })();
    const _hasCachedRole = _cached && _cached.uid === uid && _cached.role;

    if (_hasCachedRole) {
      // ── INSTANT: show app from cache, no network ──
      role      = _cached.role;
      joinedAt  = _cached.joinedAt || Date.now();
      isNewUser = false;
      _currentUser = { uid, username: displayName, email, photoURL, role, joinedAt, lastSeen: Date.now() };
      try { localStorage.setItem('bfcai_user', JSON.stringify({ uid, username: displayName, photoURL, role, joinedAt })); } catch(e) {}
      showApp(_currentUser);
      startPresence(uid); // ── Presence: mark online + start heartbeat ──
      setTimeout(() => window._startupQuizLiveCheck?.(), 1500);

      // ── Background: verify role from Firestore (catches role upgrades/downgrades) ──
      ;(async () => {
        try {
          snap = await getDoc(doc(db, 'users', uid));
          isNewUser = !snap.exists();
          const serverRole = snap.exists() ? (snap.data().role || 'student') : (email === OWNER_EMAIL ? 'owner' : 'student');
          if (serverRole !== role) {
            // Role changed on server → update cache + reload to apply new permissions
            try { localStorage.setItem('bfcai_user', JSON.stringify({ uid, username: displayName, photoURL, role: serverRole, joinedAt })); } catch(e) {}
            window.location.reload();
            return;
          }
          const { deviceType, os, browser, deviceIcon } = getDeviceInfo();
          const writeData = {
            username: displayName, email, photoURL: photoURL || '',
            lastSeen: serverTimestamp(),
            lastDevice: { deviceType, os, browser, deviceIcon },
            colorMode: (typeof localStorage !== 'undefined' ? (localStorage.getItem('bfcai_theme') || 'dark') : 'dark'),
          };
          if (!snap.exists()) { writeData.joinedAt = serverTimestamp(); writeData.role = role; }
          else if (!snap.data().role) { writeData.role = 'student'; }
          for (let attempt = 1; attempt <= 3; attempt++) {
            try { await setDoc(doc(db, 'users', uid), writeData, { merge: true }); break; }
            catch(writeErr) { if (attempt < 3) await new Promise(r => setTimeout(r, 1000 * attempt)); }
          }
        } catch(e) { console.warn('Background verify error:', e.message); }
      })();

    } else {
      // ── FIRST VISIT or no cache: must do network read (new user needs role assignment) ──
      try {
        snap = await getDoc(doc(db, 'users', uid));
        isNewUser = !snap.exists();
        if (!isNewUser) {
          role = snap.data().role || 'student';
          const jat = snap.data().joinedAt;
          if (jat && jat.toMillis) joinedAt = jat.toMillis();
          else if (jat) joinedAt = Number(jat) || joinedAt;
        } else {
          if (email === OWNER_EMAIL) role = 'owner';
        }
      } catch(e) {
        console.warn('Firestore read error:', e.message);
        if (email === OWNER_EMAIL) role = 'owner';
      }

      _currentUser = { uid, username: displayName, email, photoURL, role, joinedAt, lastSeen: Date.now() };
      try { localStorage.setItem('bfcai_user', JSON.stringify({ uid, username: displayName, photoURL, role, joinedAt })); } catch(e) {}
      showApp(_currentUser);
      startPresence(uid); // ── Presence: mark online + start heartbeat ──
      setTimeout(() => window._startupQuizLiveCheck?.(), 1500);

      // ── Background write ──
      ;(async () => {
        try {
          const { deviceType, os, browser, deviceIcon } = getDeviceInfo();
          const writeData = {
            username: displayName, email, photoURL: photoURL || '',
            lastSeen: serverTimestamp(),
            lastDevice: { deviceType, os, browser, deviceIcon },
            colorMode: (typeof localStorage !== 'undefined' ? (localStorage.getItem('bfcai_theme') || 'dark') : 'dark'),
          };
          if (isNewUser) { writeData.joinedAt = serverTimestamp(); writeData.role = role; }
          else if (snap && !snap.data().role) { writeData.role = 'student'; }
          for (let attempt = 1; attempt <= 3; attempt++) {
            try { await setDoc(doc(db, 'users', uid), writeData, { merge: true }); break; }
            catch(writeErr) { if (attempt < 3) await new Promise(r => setTimeout(r, 1000 * attempt)); }
          }
        } catch(e) { console.warn('Background write error:', e.message); }
      })();
    }

  } else {
    hideLoader();
    showGoogleLogin();
  }
});


// ========== SIGN OUT ==========
window.signOutUser = async function() {
  const result = await Swal.fire({
    title: '<span style="color:#ff4444;">Sign Out?</span>',
    html: '<p style="color:rgba(255,255,255,0.55);font-size:0.85rem;">You will be returned to the login screen.</p>',
    background: '#0a0a0a', color: '#fff',
    showCancelButton: true,
    confirmButtonText: 'Sign Out',
    confirmButtonColor: '#ff4444',
    cancelButtonText: 'Cancel',
    cancelButtonColor: 'rgba(255,255,255,0.08)',
  });
  if (!result.isConfirmed) return;
  try {
    await signOut(auth);
    _currentUser = null;
    try { localStorage.removeItem('bfcai_user'); localStorage.removeItem(SUBJECTS_CACHE_KEY); localStorage.removeItem('bfcai_quiz_prefetch'); localStorage.removeItem('bfcai_exams_v2'); localStorage.removeItem('bfcai_examfiles_v2'); localStorage.removeItem('bfcai_subjects_v2'); } catch(e) {}
    // Reset UI
    const appShell = document.getElementById('app-shell');
    if (appShell) appShell.style.display = 'none';
  } catch(e) {
    swalError('Error signing out: ' + e.message);
  }
};


// ========== VERSION PING — zero-cost real-time cache invalidation ==========
// ONE tiny doc (config/dataVersion) replaces all collection onSnapshots.
// Admin bumps a timestamp → all clients see it instantly → invalidate + refetch.
// Cost per client: 1 persistent onSnapshot on a single 3-field document.
// Cost per admin write: 1 extra setDoc merge (fire-and-forget, never awaited).
let _dataVersionCache = {};
let _versionListenerStarted = false;
function startVersionListener() {
  if (_versionListenerStarted) return;
  _versionListenerStarted = true;
  onSnapshot(doc(db, 'config', 'dataVersion'), (snap) => {
    if (!snap.exists()) return;
    const d = snap.data();

    // ── Exams ──
    const examsAt = d.examsAt?.toMillis?.() || 0;
    if (examsAt && examsAt !== _dataVersionCache.examsAt) {
      if (_dataVersionCache.examsAt) { // skip first-load (data is already fresh)
        try { localStorage.removeItem('bfcai_exams_v2'); localStorage.removeItem('bfcai_examfiles_v2'); } catch(_) {}
        window._refreshExamsCache?.();
        window._refreshExamFilesCache?.();
      }
      _dataVersionCache.examsAt = examsAt;
    }

    // ── Subjects ──
    const subjectsAt = d.subjectsAt?.toMillis?.() || 0;
    if (subjectsAt && subjectsAt !== _dataVersionCache.subjectsAt) {
      if (_dataVersionCache.subjectsAt) {
        try { localStorage.removeItem('bfcai_subjects_v2'); localStorage.removeItem('bfcai_subjects_v1'); } catch(_) {}
        window._invalidateSubjectsCache?.();
      }
      _dataVersionCache.subjectsAt = subjectsAt;
    }

    // ── Quizzes ──
    const quizzesAt = d.quizzesAt?.toMillis?.() || 0;
    if (quizzesAt && quizzesAt !== _dataVersionCache.quizzesAt) {
      if (_dataVersionCache.quizzesAt) {
        try { localStorage.removeItem('bfcai_quiz_prefetch'); } catch(_) {}
        window._quizCache = null;
        // If quiz section is open, reload it immediately (1 getDocs — no new listener)
        const quizSec = document.getElementById('quiz-section');
        if (quizSec && quizSec.classList.contains('active')) {
          window.loadQuizSection?.();
        }
      }
      _dataVersionCache.quizzesAt = quizzesAt;
    }
  }, () => {});
}

// Fire-and-forget — never blocks the admin's action. One merge write per action.
function _bumpVersion(key) {
  setDoc(doc(db, 'config', 'dataVersion'), { [key]: serverTimestamp() }, { merge: true }).catch(() => {});
}

// ========== SHOW APP ==========
async function showApp(user) {
  // PERF: role already read in onAuthStateChanged — no duplicate Firestore call here.
  // Security kept by the 3-min periodic setInterval re-check below.

  const loginPage   = document.getElementById('login-page');
  const mainContent = document.getElementById('app-shell');

  if (loginPage)   loginPage.style.display = 'none';
  if (mainContent) mainContent.style.display = 'block';

  // ── INSTANT UI: show cached name/avatar before any async call ──
  try {
    const cachedUser = JSON.parse(localStorage.getItem('bfcai_user') || 'null');
    if (cachedUser && cachedUser.username) {
      const initial = cachedUser.username.charAt(0).toUpperCase();
      const avatarEl = document.getElementById('user-avatar-text');
      const nameEl   = document.getElementById('user-name');
      const heroEl   = document.getElementById('hero-user-name');
      if (nameEl)   nameEl.textContent = cachedUser.username;
      if (heroEl)   heroEl.innerHTML = '<span class="wc-wave-emoji">👋</span> ' + cachedUser.username.split(' ')[0];
      if (avatarEl) {
        if (cachedUser.photoURL) {
          avatarEl.innerHTML = `<img src="${cachedUser.photoURL}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;" onerror="this.parentElement.textContent='${initial}'">`;
          avatarEl.style.background = 'transparent';
          avatarEl.style.padding = '0';
        } else {
          avatarEl.textContent = initial;
        }
      }
    }
  } catch(e) {}

  // Set counter immediately so it never flashes wrong number
  const counterEl = document.querySelector('.wc-stat-val');
  if (counterEl) counterEl.textContent = Object.keys(SUBJECTS).length;

  // Set user name + avatar in UI
  const initial  = user.username ? user.username.charAt(0).toUpperCase() : '?';
  const avatarEl = document.getElementById('user-avatar-text');
  const nameEl   = document.getElementById('user-name');
  const heroEl   = document.getElementById('hero-user-name');

  if (avatarEl) {
    if (user.photoURL) {
      avatarEl.innerHTML = `<img src="${user.photoURL}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;" onerror="this.parentElement.textContent='${initial}'">`;
      avatarEl.style.background = 'transparent';
      avatarEl.style.padding = '0';
    } else {
      avatarEl.textContent = initial;
      avatarEl.style.background = 'linear-gradient(135deg,#00ffff,#00ff00)';
    }
  }
  if (nameEl)   nameEl.textContent = user.username;
  if (heroEl)   heroEl.innerHTML = '<span class="wc-wave-emoji">👋</span> ' + user.username.split(' ')[0];

  const adminNav    = document.getElementById('admin-nav');
  const adminUdItem = document.getElementById('admin-ud-item');
  if (isAdmin()) {
    // Show admin controls for admins/mods
    if (adminNav)    adminNav.style.display = 'flex';
    if (adminUdItem) adminUdItem.style.display = 'flex';
  } else {
    // SECURITY: Completely REMOVE admin panel from DOM for non-admins
    // Using display:none is NOT safe — DevTools can toggle it back
    const adminPanel = document.getElementById('admin-panel');
    if (adminPanel)  adminPanel.remove();
    if (adminNav)    adminNav.remove();
    if (adminUdItem) adminUdItem.remove();
    const adminLabel = document.getElementById('admin-nav-label');
    if (adminLabel)  adminLabel.remove();
  }

  // Restore last section (block admin redirect for non-admins)
  // sessionStorage: persists on refresh, clears when browser/tab is closed
  let savedSection = sessionStorage.getItem('currentSection') || 'home-section';
  if (savedSection === 'admin-panel' && !isAdmin()) savedSection = 'home-section';

  // Restore subject page with its data if refreshed while on a subject
  if (savedSection === 'subject-page') {
    const savedSubjectId = sessionStorage.getItem('currentSubjectId');
    if (savedSubjectId && SUBJECTS[savedSubjectId]) {
      openSubjectPage(savedSubjectId);
    } else {
      sessionStorage.removeItem('currentSection');
      showSection('home-section');
    }
  } else {
    // PERF: set _activeSectionId to null so showSection doesn't skip the first call
    _activeSectionId = null;
    showSection(savedSection);
    // If restored to quiz section (e.g. after refresh), trigger quiz load
    if (savedSection === 'quiz-section') {
      setTimeout(() => window.loadQuizSection && window.loadQuizSection(), 0);
    }
    // If restored to study schedule section, reinitialize it
    if (savedSection === 'schedule-planner-section') {
      setTimeout(() => window.initSchedulePlanner && window.initSchedulePlanner(), 0);
    }
  }
  hideLoader();

  // PERF: stagger listeners — critical (subjects) is immediate, rest after first paint settles
  listenToAllSubjects();                                                   // immediate — needed for home screen
  setTimeout(() => listenToBellNotifications(),                       60); // bell badge — faster first render
  setTimeout(() => listenToExams(),                                  120); // exams section
  setTimeout(() => setupNotifications(),                             300); // notification panel
  setTimeout(() => listenToReplies(),                                420); // replies badge
  setTimeout(() => window._startLiveViewCounts?.(),                  550); // view counts (least critical)
  setTimeout(() => window._preloadAnnouncements && window._preloadAnnouncements(), 900); // announcements cache warmup
  setTimeout(() => startVersionListener(), 1200); // version ping — 1 doc, instant cache busting

  // ── PERF: Background Prefetch — تحميل الداتا في الخلفية فور الـ login ──
  // على الموبايل والديسكتوب: يبدأ فوراً بعد أول render بدون تأخير
  const _isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    || (window.innerWidth <= 860);
  const _prefetchDelay = _isMobile ? 0 : 0; // فوري على الكل

  // بدأ الـ prefetch في requestIdleCallback لو متاح (مش بيعوق الـ render)
  // لو مش متاح — setTimeout(0) كافي
  const _runPrefetch = (cb) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(cb, { timeout: 800 });
    } else {
      setTimeout(cb, _prefetchDelay);
    }
  };

  // ── 1. Prefetch Schedule — أهم حاجة على الموبايل ──
  // يبدأ فوراً قبل أي حاجة تانية عشان الـ schedule يكون جاهز
  if (_currentUser && window.prefetchSchedule) {
    window.prefetchSchedule(_currentUser.uid);
  }

  _runPrefetch(() => {
    // 2. Prefetch Quizzes بدون ما يفتح الصفحة
    if (!window._quizCache) {
      const uid = _currentUser?.uid;
      Promise.all([
        getDocs(query(collection(db,'quizzes'), orderBy('createdAt','desc'))),
        uid ? getDocs(query(collection(db,'quizResponses'), where('userId','==',uid))) : Promise.resolve(null),
      ]).then(([qs, rs]) => {
        const doneMap = {};
        if (rs) rs.docs.forEach(d => { doneMap[d.data().quizId] = d.data(); });
        window._quizCache = { qs, doneMap, ts: Date.now() };
        try {
          const quizList = qs.docs.map(d => ({ id: d.id, ...d.data() }));
          localStorage.setItem('bfcai_quiz_prefetch', JSON.stringify({
            quizzes: quizList,
            doneMap: doneMap,
            ts: Date.now()
          }));
        } catch(e) {}
      }).catch(() => {});
    }

    // 3. Prefetch TA Groups وتخزينها في memory
    if (window._taGroupsPrefetched === undefined) {
      getDoc(doc(db, 'config', 'taGroups')).then(snap => {
        window._taGroupsPrefetched = snap.exists() ? (snap.data().list || []) : [];
      }).catch(() => {});
    }

    // 4. Prefetch Lectures Schedule PDF + pre-render pages
    if (!window._pdfPrefetched) {
      window._pdfPrefetched = true;
      fetch(new URL('assets/lectures-schedule.pdf?v=3', window.location.href).href, { cache:'force-cache' })
        .catch(() => {});
      window._bgPreloadPdf?.();
    }

    // 5. Warm up video CDN connections
    if (typeof _ensurePreconnect === 'function') _ensurePreconnect();
  });

  // Store user info in SW for reply attribution
  if (_currentUser) storeUserInSW(_currentUser);

  // ── Performance: pause background video when tab is not visible ──
  if (!window._vidVisibilityBound) {
    window._vidVisibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      const v1 = document.getElementById('bgVideo');
      const v2 = document.getElementById('catVideo');
      if (document.hidden) {
        v1 && v1.pause();
        v2 && v2.pause();
      } else {
        v1 && v1.play().catch(() => {});
        v2 && v2.play().catch(() => {});
      }
    });

    // PERF: promote videos to GPU compositing layer → smoother playback, no stutter
    requestAnimationFrame(() => {
      const v1 = document.getElementById('bgVideo');
      const v2 = document.getElementById('catVideo');
      if (v1) { v1.style.transform = 'translateZ(0)'; v1.style.willChange = 'transform'; }
      if (v2) { v2.style.transform = 'translateZ(0)'; v2.style.willChange = 'transform'; }
    });

    // ── ROBUST video loop: ended event catches any loop failure (mobile Safari, etc.) ──
    const _ensureVideoLoop = (v) => {
      if (!v) return;
      v.addEventListener('ended', () => {
        v.currentTime = 0;
        v.play().catch(() => {});
      });
      // Also recover from stall: if video is playing but stuck (readyState drops)
      // IMPORTANT: Never call v.load() — it resets src and causes a visible stop/restart.
      // Just call play() to resume from where it buffered.
      v.addEventListener('stalled',  () => { if (!document.hidden) v.play().catch(() => {}); });
      v.addEventListener('waiting',  () => { /* browser will resume automatically */ });
      v.addEventListener('suspend',  () => { if (!v.paused && !document.hidden) v.play().catch(() => {}); });
    };
    _ensureVideoLoop(document.getElementById('bgVideo'));
    _ensureVideoLoop(document.getElementById('catVideo'));

    // PERF: lightweight stall check — never reload, only resume playback
    const _recoverStall = () => {
      [document.getElementById('bgVideo'), document.getElementById('catVideo')].forEach(v => {
        if (!v || document.hidden) return;
        // If video should be playing but is paused unexpectedly → resume
        const isLightMode = document.body.classList.contains('light-mode');
        const shouldPlay = (v.id === 'bgVideo' && !isLightMode) || (v.id === 'catVideo' && isLightMode);
        if (shouldPlay && v.paused && !v.ended && v.readyState >= 2) {
          v.play().catch(() => {});
        }
      });
    };
    setInterval(_recoverStall, 5000); // check every 5s (was 8s)
  }

  // Update profile page
  updateProfileSection(user);

  // SECURITY: Periodically re-verify role from server (every 3 minutes)
  setInterval(async () => {
    if (!_currentUser) return;
    const latestRole = await verifyRoleFromServer(_currentUser.uid);
    if (latestRole !== null && latestRole !== _currentUser.role) {
      // Role genuinely changed on server — reload to reflect new permissions
      window.location.reload();
    }
  }, 8 * 60 * 1000);
}

// ========== NAVIGATION ==========
// PERF: track the currently active section — avoids querySelectorAll('.content-section')
// on every navigation (was scanning ALL sections = full layout recalc each time)
let _activeSectionId = null;

window.showSection = function(sectionId) {
  // SECURITY: Block direct navigation to admin panel for non-admins
  if (sectionId === 'admin-panel' && !isAdmin()) {
    sectionId = 'home-section';
  }

  // Skip if already on this section (prevents redundant paint)
  if (sectionId === _activeSectionId) return;

  // AUTO-EXIT admin schedule view when navigating away
  if (sectionId !== 'schedule-planner-section' && window._schedAutoExit) {
    window._schedAutoExit();
  }

  // Reset quiz UI state immediately (before rAF — cheap DOM ops)
  if (sectionId === 'quiz-section') {
    const _lobby  = document.getElementById('quiz-lobby');
    const _takeUI = document.getElementById('quiz-take-ui');
    const _lbUI   = document.getElementById('quiz-leaderboard-ui');
    if (_lobby)  _lobby.style.display  = 'block';
    if (_takeUI) _takeUI.style.display = 'none';
    if (_lbUI)   _lbUI.style.display   = 'none';
  }

  // ── FRAME 1: swap section visibility — ONLY touch prev+next elements, never querySelectorAll ──
  requestAnimationFrame(() => {
    // Hide previous section (direct element reference — zero DOM scan)
    if (_activeSectionId) {
      const prev = document.getElementById(_activeSectionId);
      if (prev) prev.classList.remove('active');
    }

    const target = document.getElementById(sectionId);
    if (target) {
      target.classList.add('active');
      _activeSectionId = sectionId;
    }

    // ── FRAME 2: sidebar close + nav highlight + breadcrumb — deferred so paint fires first ──
    requestAnimationFrame(() => {
      // Close sidebar on mobile (after section is already visible)
      if (window.innerWidth <= 860) closeSidebar();

      // Update nav highlight
      const navMap = {
        'home-section':              'nav-home',
        'exams-section':             'nav-exams',
        'profile-section':           'nav-profile',
        'admin-panel':               'admin-nav',
        'schedule-section':          'nav-schedule',
        'subject-page':              'nav-home',
        'tagroups-section':          'nav-tagroups',
        'quiz-section':              'nav-quiz',
        'schedule-planner-section':  'nav-schedule-planner',
        'announcements-section':     'nav-announcements',
      };
      if (navMap[sectionId]) setActiveNav(navMap[sectionId]);

      // Breadcrumb text
      const titles = {
        'home-section':              'Home',
        'exams-section':             'Exams Schedule',
        'profile-section':           'My Profile',
        'admin-panel':               'Admin Control',
        'schedule-section':          'Lectures Schedule',
        'tagroups-section':          'TA Groups',
        'quiz-section':              'Quizzes',
        'schedule-planner-section':  'Study Schedule',
        'announcements-section':     'Announcements',
      };
      const bc = document.getElementById('nav-breadcrumb');
      if (bc) bc.textContent = titles[sectionId] || '';

      // Persist — moved here (after paint) so it never blocks the visual transition
      sessionStorage.setItem('currentSection', sectionId);
      // FIX: skip trackCurrentSection for 'subject-page' here — openSubjectPage() already
      // calls trackCurrentSection with the subject name. Calling it again here (without a name)
      // would overwrite currentSubject with null and make the subject badge disappear.
      if (sectionId !== 'subject-page') {
        trackCurrentSection(sectionId); // ── Presence: update current section in Firestore ──
      }

      // Load TA groups data whenever the section is opened
      if (sectionId === 'tagroups-section') {
        window.loadTASidebar && window.loadTASidebar();
      }

      // Load announcements when section is opened
      if (sectionId === 'announcements-section') {
        window.loadAnnouncements && window.loadAnnouncements();
        // Optimistic immediate clear — badge hides the moment user opens the section
        // Firestore onSnapshot will keep the count correct going forward
        if (!isAdmin()) {
          const _bIds = ['ann-badge-sb','ann-badge-ssb','ann-badge-tn','ann-badge-mbn'];
          const _iIds = ['ann-nav-icon-sb','ann-nav-icon-ssb','ann-nav-icon-tn','ann-nav-icon-mbn'];
          _bIds.forEach(bid => {
            const el = document.getElementById(bid);
            if (el) { el.textContent = ''; el.classList.remove('visible'); }
          });
          _iIds.forEach(iid => {
            const el = document.getElementById(iid);
            if (el) el.classList.remove('ann-icon-shake');
          });
        }
      }

      // Hide Gift Replies tab from moderators — owner only
      const giftTab = document.getElementById('adm-tab-gift');
      if (giftTab) giftTab.style.display = isOwner() ? '' : 'none';

      // Lazy-load active admin tab data when admin panel opens
      if (sectionId === 'admin-panel') {
        requestAnimationFrame(() => {
          const activePane = document.querySelector('#admin-panel .adm-pane.active');
          if (activePane) {
            const pid = activePane.id;
            if (pid==='tp-students')  { window._adminStudentsCache = null; window.loadStudentsTab && window.loadStudentsTab(); }
            if (pid==='tp-projects')  window.loadAllProjects      && window.loadAllProjects();
            if (pid==='tp-exams')     window.loadAdminExams       && window.loadAdminExams();
            if (pid==='tp-links')     window.loadAdminLinks       && window.loadAdminLinks();
            if (pid==='tp-tagroups')  window.loadAdminTAGroups    && window.loadAdminTAGroups();
            if (pid==='tp-broadcast') window.loadNotifReplies     && window.loadNotifReplies();
            if (pid==='tp-quizzes')   window.loadAdminQuizList    && window.loadAdminQuizList();
            if (pid==='tp-playlist')  window.loadAdminPlaylist    && window.loadAdminPlaylist();
            if (pid==='tp-schedules') window.loadAdminScheduleOverview && window.loadAdminScheduleOverview();
          }
        });
      }
    }); // end frame 2
  }); // end frame 1
};

window.setActiveNav = function(navId) {
  // PERF: cache all nav elements on first call — avoid repeated querySelectorAll
  if (!window._navEls) {
    window._navEls = {
      sbItems:   [...document.querySelectorAll('.sb-item')],
      ssbItems:  [...document.querySelectorAll('#slim-sidebar .ssb-item')],
      bnItems:   [...document.querySelectorAll('.bn-item')],
    };
  }

  // Remove active from all (direct array iteration — no DOM scan)
  window._navEls.sbItems.forEach(i => i.classList.remove('active'));
  const el = document.getElementById(navId);
  if (el) el.classList.add('active');

  // Sync slim sidebar
  const ssbMap = {
    'nav-home':             'ssb-home',
    'nav-exams':            'ssb-exams',
    'nav-schedule':         'ssb-schedule',
    'nav-tagroups':         'ssb-tagroups',
    'nav-quiz':             'ssb-quiz',
    'nav-schedule-planner': 'ssb-study',
    'nav-announcements':    'ssb-announcements',
    'nav-profile':          'ssb-profile',
    'admin-nav':            'ssb-admin',
  };
  window._navEls.ssbItems.forEach(i => i.classList.remove('active'));
  const ssbId = ssbMap[navId];
  if (ssbId) { const ssb = document.getElementById(ssbId); if (ssb) ssb.classList.add('active'); }

  // Sync bottom nav
  const map = { 'nav-home':'bn-home','nav-exams':'bn-exams','nav-quiz':'bn-quiz','nav-profile':'bn-profile' };
  window._navEls.bnItems.forEach(i => i.classList.remove('active'));
  const bnId = map[navId];
  if (bnId) {
    const bn = document.getElementById(bnId);
    if (bn) bn.classList.add('active');
  } else {
    const more = document.getElementById('bn-more');
    if (more) more.classList.add('active');
  }
};

// ========== PDF.js VIEWER ==========
// Zoom via CSS transform (instant/GPU) + re-render on settle for sharpness
(function() {
  let _pdfDoc      = null;
  let _scale       = 1.0;   // current visual scale multiplier
  let _baseScale   = 1.0;   // fit-width scale at 1×
  let _loaded      = false;
  let _docReady    = false; // true once PDF.js is loaded + pdfDoc is parsed
  let _renderTimer = null;
  let _preRendered = null;  // offscreen pre-rendered canvases (one per page)

  // ── Load PDF.js from CDN once ──
  function loadPdfJs(cb) {
    if (window.pdfjsLib) { cb(); return; }
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
    s.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      cb();
    };
    s.onerror = () => {
      const fb = document.getElementById('pdf-fallback');
      const ld = document.getElementById('pdf-loader');
      if (ld) ld.style.display = 'none';
      if (fb) fb.style.display = 'block';
    };
    document.head.appendChild(s);
  }

  // ── Background init: load PDF.js + parse + PRE-RENDER all pages after login ──
  // Pre-renders every page to off-screen canvases → schedule section opens instantly
  window._bgPreloadPdf = function() {
    if (_docReady || _loaded) return;
    loadPdfJs(async () => {
      try {
        const pdfUrl = new URL('assets/lectures-schedule.pdf?v=3', window.location.href).href;
        _pdfDoc   = await window.pdfjsLib.getDocument(pdfUrl).promise;
        _docReady = true;
        // Pre-render every page to off-screen canvases so first open has zero delay
        const containerW = Math.min(Math.max((window.innerWidth || 900) - 80, 300), 1200);
        const firstPage  = await _pdfDoc.getPage(1);
        const vp0        = firstPage.getViewport({ scale: 1 });
        _baseScale       = containerW / vp0.width;
        _preRendered     = [];
        for (let i = 1; i <= _pdfDoc.numPages; i++) {
          const page = await _pdfDoc.getPage(i);
          const c = document.createElement('canvas');
          c.id = 'pdf-page-' + i;
          c.style.cssText = 'border-radius:6px;box-shadow:0 4px 20px rgba(0,0,0,0.5);display:block;';
          await renderPage(page, c, _baseScale);
          _preRendered.push(c);
        }
      } catch(e) { /* silent — will retry in initPdf */ }
    });
  };

  // ── Render a single page at given scale ──
  async function renderPage(page, canvas, scale) {
    const dpr      = Math.min(window.devicePixelRatio || 1, 2); // cap at 2× for perf
    const viewport = page.getViewport({ scale: scale * dpr });
    canvas.width   = viewport.width;
    canvas.height  = viewport.height;
    canvas.style.width  = (viewport.width  / dpr) + 'px';
    canvas.style.height = (viewport.height / dpr) + 'px';
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  }

  // ── Hard re-render all pages at current scale (called after zoom settles) ──
  async function reRenderAll() {
    const wrap = document.getElementById('pdf-canvas-wrap');
    if (!wrap || !_pdfDoc) return;
    // Reset transform first so layout is correct
    wrap.style.transform = '';
    wrap.style.transformOrigin = '';
    // Update label
    const lbl = document.getElementById('pdf-zoom-label');
    if (lbl) lbl.textContent = Math.round(_scale * 100) + '%';
    for (let i = 1; i <= _pdfDoc.numPages; i++) {
      const canvas = document.getElementById('pdf-page-' + i);
      if (!canvas) continue;
      const page = await _pdfDoc.getPage(i);
      await renderPage(page, canvas, _baseScale * _scale);
    }
  }

  // ── Apply zoom instantly via CSS transform, then re-render after 400ms ──
  function applyZoom(newScale) {
    newScale = Math.min(Math.max(newScale, 0.5), 4.0);
    _scale   = newScale;

    const wrap = document.getElementById('pdf-canvas-wrap');
    if (!wrap) return;

    // Instant GPU transform — no canvas re-render needed during gesture
    wrap.style.transformOrigin = 'top center';
    wrap.style.transform       = 'scale(' + _scale + ')';

    // Update zoom label
    const lbl = document.getElementById('pdf-zoom-label');
    if (lbl) lbl.textContent = Math.round(_scale * 100) + '%';

    // Re-render at proper resolution once zoom settles (debounced)
    clearTimeout(_renderTimer);
    _renderTimer = setTimeout(async () => {
      await reRenderAll();
    }, 400);
  }

  // Expose to global scope for toolbar buttons (delta-based)
  window._pdfApplyZoom = function(delta) { applyZoom(_scale + delta); };
  // Expose reset to global scope
  window._pdfZoomReset = function() {
    applyZoom(1.0);
  };

  // ── Initial render: render at base scale, no transform ──
  async function renderInitial() {
    const wrap = document.getElementById('pdf-canvas-wrap');
    if (!wrap || !_pdfDoc) return;
    for (let i = 1; i <= _pdfDoc.numPages; i++) {
      let canvas = document.getElementById('pdf-page-' + i);
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.id = 'pdf-page-' + i;
        canvas.style.cssText = 'border-radius:6px;box-shadow:0 4px 20px rgba(0,0,0,0.5);display:block;';
        wrap.appendChild(canvas);
      }
      const page = await _pdfDoc.getPage(i);
      await renderPage(page, canvas, _baseScale);
    }
  }

  // ── Main init ──
  async function initPdf() {
    if (_loaded) return;
    _loaded = true;

    const loader = document.getElementById('pdf-loader');
    const wrap   = document.getElementById('pdf-canvas-wrap');
    if (!wrap) return;

    // ── ULTRA-FAST PATH: pages already pre-rendered to off-screen canvases ──
    if (_docReady && _pdfDoc && _preRendered && _preRendered.length > 0) {
      try {
        if (loader) loader.style.display = 'none';
        wrap.style.display = 'flex';
        // Recompute baseScale in case viewport width changed since pre-render
        const firstPage  = await _pdfDoc.getPage(1);
        const vp0        = firstPage.getViewport({ scale: 1 });
        const containerW = (wrap.clientWidth || wrap.offsetWidth || 900);
        const freshScale = containerW / vp0.width;
        _scale = 1.0;
        if (Math.abs(freshScale - _baseScale) < 0.05) {
          // Same size — just move pre-rendered canvases into the visible wrap (zero re-render)
          _preRendered.forEach(c => wrap.appendChild(c));
          _preRendered = null;
        } else {
          // Size changed — attach then re-render at correct scale
          _baseScale = freshScale;
          _preRendered.forEach(c => wrap.appendChild(c));
          _preRendered = null;
          await reRenderAll();
        }
        setupWheelZoom();
        setupPinchZoom();
        return;
      } catch(e) { /* fall through to normal path */ }
    }

    // ── FAST PATH: PDF.js already loaded + doc already parsed in background ──
    if (_docReady && _pdfDoc) {
      try {
        const firstPage = await _pdfDoc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        const containerW = (wrap.clientWidth || wrap.offsetWidth || 900);
        _baseScale = containerW / vp.width;
        _scale = 1.0;
        if (loader) loader.style.display = 'none';
        wrap.style.display = 'flex';
        await renderInitial();
        setupWheelZoom();
        setupPinchZoom();
        return;
      } catch(e) { /* fall through to normal path */ }
    }

    // ── NORMAL PATH: load PDF.js + parse from scratch ──
    loadPdfJs(async () => {
      try {
        const pdfUrl = new URL('assets/lectures-schedule.pdf?v=3', window.location.href).href;
        _pdfDoc = await window.pdfjsLib.getDocument(pdfUrl).promise;

        // Fit-width base scale
        const firstPage = await _pdfDoc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        const containerW = (wrap.clientWidth || wrap.offsetWidth || 900);
        _baseScale = containerW / vp.width;
        _scale = 1.0; // visual multiplier starts at 1×

        if (loader) loader.style.display = 'none';
        wrap.style.display = 'flex';

        await renderInitial();

      } catch(e) {
        console.warn('PDF.js error:', e);
        if (loader) loader.style.display = 'none';
        const fb = document.getElementById('pdf-fallback');
        if (fb) fb.style.display = 'block';
      }
    });
  }

  // ── Mouse / trackpad wheel zoom (no Ctrl required) ──
  function setupWheelZoom() {
    const wrap = document.getElementById('pdf-canvas-wrap');
    if (!wrap || wrap._wheelBound) return;
    wrap._wheelBound = true;

    // Also listen on the outer container so wheel over padding works
    const outer = document.getElementById('pdfjs-viewer');
    const el = outer || wrap;

    el.addEventListener('wheel', (e) => {
      // Zoom only when Ctrl or Meta (⌘) held — normal scroll otherwise
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.15 : -0.15;
        applyZoom(_scale + delta);
      }
      // No preventDefault otherwise → normal scroll works freely
    }, { passive: false });
  }

  // ── Pinch-to-zoom (touch: mobile) ──
  function setupPinchZoom() {
    const wrap = document.getElementById('pdf-canvas-wrap');
    if (!wrap || wrap._pinchBound) return;
    wrap._pinchBound = true;

    let _pinchStartDist = 0;
    let _pinchStartScale = 1;
    let _isPinching = false;

    wrap.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        _isPinching = true;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        _pinchStartDist  = Math.hypot(dx, dy);
        _pinchStartScale = _scale;
        // Disable scroll during pinch
        wrap.style.touchAction = 'none';
      }
    }, { passive: true });

    wrap.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && _isPinching) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist  = Math.hypot(dx, dy);
        const ratio = dist / _pinchStartDist;
        const newScale = Math.min(Math.max(_pinchStartScale * ratio, 0.5), 4.0);
        _scale = newScale;
        wrap.style.transformOrigin = 'top center';
        wrap.style.transform       = 'scale(' + _scale + ')';
        const lbl = document.getElementById('pdf-zoom-label');
        if (lbl) lbl.textContent = Math.round(_scale * 100) + '%';
        clearTimeout(_renderTimer);
        _renderTimer = setTimeout(() => reRenderAll(), 500);
      }
    }, { passive: false });

    wrap.addEventListener('touchend', (e) => {
      if (e.touches.length < 2 && _isPinching) {
        _isPinching = false;
        // Re-enable scroll after pinch ends
        wrap.style.touchAction = 'pan-x pan-y';
        clearTimeout(_renderTimer);
        _renderTimer = setTimeout(() => reRenderAll(), 200);
      }
    }, { passive: true });
  }

  window.showSchedule = function() {
    showSection('schedule-section');
    // If pages pre-rendered → render immediately (zero delay), else tiny delay for section paint
    const ready = window.pdfjsLib && typeof _preRendered !== 'undefined';
    if (ready && _preRendered && _preRendered.length > 0) {
      initPdf(); // instant — canvases just get moved into wrap, no async work
    } else {
      setTimeout(() => { initPdf(); }, _docReady ? 0 : 30);
    }
  };
})();

// ========== SHOW NO LINK ==========
window.showNoLink = function(type) {
  Swal.fire({
    title: '<span style="color:#00ffff;">Not Added Yet</span>',
    html: '<p style="color:#fff;opacity:0.8;"><strong>' + type + '</strong> link hasn\'t been added yet.</p>',
    icon: 'info', iconColor: '#00ffff',
    background: 'rgba(10,10,10,0.98)',
    showConfirmButton: false, timer: 2000, timerProgressBar: true,
  });
};

// ========== PROFILE SECTION ==========
function updateProfileSection(user) {
  const nameEl      = document.getElementById('profile-name');
  const roleEl      = document.getElementById('profile-role');
  const joinEl      = document.getElementById('profile-joined');
  const lastSeenEl  = document.getElementById('profile-last-login');
  const uidEl       = document.getElementById('profile-uid');
  const avatarEl    = document.getElementById('profile-avatar-text');

  if (nameEl)     nameEl.textContent = user.username || '';
  if (avatarEl) {
    if (user.photoURL) {
      avatarEl.innerHTML = `<img src="${user.photoURL}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">`;
      avatarEl.style.background = 'transparent';
      avatarEl.style.fontSize = '0';
    } else {
      avatarEl.textContent = (user.username || '?').charAt(0).toUpperCase();
      avatarEl.style.background = 'linear-gradient(135deg,#00ffff,#00ff00)';
    }
  }
  if (uidEl)      uidEl.textContent = user.email || user.username || '';

  if (roleEl) {
    const roleLabel = { owner:'🛡 Owner', admin:'⚡ Admin', moderator:'🔰 Moderator', student:'🎓 Student' };
    roleEl.textContent = roleLabel[user.role] || '🎓 Student';
    roleEl.style.color = user.role === 'owner' ? '#ff0055' : user.role === 'admin' ? '#ff6b6b' : user.role === 'moderator' ? '#00ffff' : '#00ff00';
  }

  if (joinEl) {
    joinEl.textContent = new Date().toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' });
  }
  if (lastSeenEl && user.lastSeen) {
    lastSeenEl.textContent = new Date(user.lastSeen).toLocaleString('en-US', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
  }

  // Populate user dropdown info card
  const udName    = document.getElementById('ud-info-name');
  const udEmail   = document.getElementById('ud-info-email');
  const udLast    = document.getElementById('ud-info-last');
  const udLastRow = document.getElementById('ud-info-last-row');
  if (udName)  udName.textContent  = user.username || '';
  if (udEmail) udEmail.textContent = user.email    || '';
  // Show live current time instead of last login (last login already on profile page)
  if (udLastRow) udLastRow.style.display = 'flex';
  if (udLast) {
    const updateClock = () => {
      if (udLast) udLast.textContent = new Date().toLocaleString('en-US', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit' });
    };
    updateClock();
    // PERF: only tick when dropdown is actually open — stop when closed
    if (!window._userDropdownClockFns) {
      window._userDropdownClockFns = {
        start: () => {
          if (!window._userDropdownClock) {
            updateClock();
            window._userDropdownClock = setInterval(updateClock, 1000);
          }
        },
        stop: () => {
          if (window._userDropdownClock) {
            clearInterval(window._userDropdownClock);
            window._userDropdownClock = null;
          }
        }
      };
    }
  }
}

// ========== SUBJECTS GRID ==========
const subjectsCache = {};

// ── INSTANT LOAD: render from localStorage cache immediately (before Firebase responds) ──
const SUBJECTS_CACHE_KEY = 'bfcai_subjects_v1';
(function preloadSubjectsFromCache() {
  try {
    const cached = localStorage.getItem(SUBJECTS_CACHE_KEY);
    if (cached) {
      const data = JSON.parse(cached);
      Object.assign(subjectsCache, data);
      // Render immediately — will be overwritten when Firebase responds
      requestAnimationFrame(() => renderSubjectsGrid(subjectsCache));
    }
  } catch(e) {}
})();

// PERF: debounce grid renders so 7 simultaneous subject snapshots = 1 render
// Longer debounce on mobile (100ms) to batch more aggressively during slow CPU
const _isMob = window.innerWidth <= 860 || /Android|iPhone|iPad/i.test(navigator.userAgent);
let _subjectsRenderTimer = null;
function scheduleSubjectsRender() {
  if (_subjectsRenderTimer) clearTimeout(_subjectsRenderTimer);
  _subjectsRenderTimer = setTimeout(() => {
    renderSubjectsGrid(subjectsCache);
    // Save to localStorage for instant next-load
    try { localStorage.setItem(SUBJECTS_CACHE_KEY, JSON.stringify(subjectsCache)); } catch(e) {}
    // 3D tilt is mouse-only — skip entirely on touch devices (pure overhead on mobile)
    if (!('ontouchstart' in window)) {
      apply3DTilt([...document.querySelectorAll('.sc-card')]);
    }
    // PERF: hint browser to skip off-screen card layout/paint
    const grid = document.getElementById('subjects-grid');
    if (grid) grid.style.contentVisibility = 'auto';
  }, _isMob ? 100 : 60);
}

// ── CACHE FIX: subjects use getDocs + 30-min localStorage cache
// onSnapshot was keeping a persistent connection that re-read all subjects
// every time ANY subject doc changed (even a single professor name edit).
const _SUBJECTS_CACHE_KEY = 'bfcai_subjects_v2';
const _SUBJECTS_CACHE_TTL = 30 * 60 * 1000; // 30 minutes

function listenToAllSubjects() {
  const subjectIds = Object.keys(SUBJECTS);

  // Try localStorage cache first
  try {
    const raw = localStorage.getItem(_SUBJECTS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.ts && (Date.now() - parsed.ts) < _SUBJECTS_CACHE_TTL && parsed.data) {
        // Restore from cache — no Firestore read needed
        subjectIds.forEach(id => {
          subjectsCache[id] = parsed.data[id] || {};
        });
        scheduleSubjectsRender();
        // Refresh in background after a short delay (won't block render)
        setTimeout(() => _fetchSubjectsFromFirestore(subjectIds), 2000);
        return;
      }
    }
  } catch(e) {}

  // No valid cache → fetch now
  _fetchSubjectsFromFirestore(subjectIds);
}

async function _fetchSubjectsFromFirestore(subjectIds) {
  try {
    const querySnap = await getDocs(
      query(collection(db, 'subjects'), where(documentId(), 'in', subjectIds))
    );
    const cacheData = {};
    querySnap.docs.forEach(docSnap => {
      subjectsCache[docSnap.id] = docSnap.data();
      cacheData[docSnap.id] = docSnap.data();
    });
    subjectIds.forEach(id => {
      if (!(id in subjectsCache)) subjectsCache[id] = {};
      if (!(id in cacheData)) cacheData[id] = {};
    });
    // Save to localStorage
    try {
      localStorage.setItem(_SUBJECTS_CACHE_KEY, JSON.stringify({ data: cacheData, ts: Date.now() }));
    } catch(e) {}
    scheduleSubjectsRender();
  } catch(err) {
    console.warn('[subjects] fetch error:', err.message);
    scheduleSubjectsRender();
  }
}

// Call this after admin edits a subject so next open gets fresh data
window._invalidateSubjectsCache = () => {
  try { localStorage.removeItem(_SUBJECTS_CACHE_KEY); } catch(e) {}
  // ── INSTANT UPDATE: clear in-memory cache so stale data is never served ──
  // 1 getDocs call only — no new persistent listener, minimum Firestore cost
  Object.keys(SUBJECTS).forEach(id => { subjectsCache[id] = {}; });
  _fetchSubjectsFromFirestore(Object.keys(SUBJECTS)).then(() => {
    // If a subject page is currently open, re-render it in-place with fresh data
    const subID  = sessionStorage.getItem('currentSubjectId');
    const subPage = document.getElementById('subject-page');
    if (subID && subPage && subPage.classList.contains('active')) {
      window.openSubjectPage(subID);
    }
  }).catch(() => {});
};

function renderSubjectsGrid(data) {
  const grid = document.getElementById('subjects-grid');
  if (!grid) return;
  const counterEl = document.querySelector('.wc-stat-val');
  if (counterEl) counterEl.textContent = Object.keys(SUBJECTS).length;
  grid.innerHTML = Object.entries(SUBJECTS).map(([id, sub]) => {
    const d    = data[id] || {};
    const prof = d.professor || '';
    const prog = d.progress  || '';
    return `<div class="sub-menu-card smc-v2" style="--sc:${sub.color};--sc-wash:${sub.color}12;" onclick="openSubjectPage('${id}')">
      <div class="smc-v2-bg-wash"></div>
      <div class="smc-v2-body">
        <div class="smc-v2-icon" style="background:linear-gradient(145deg,${sub.color}ee 0%,${sub.color}88 100%);box-shadow:0 6px 20px ${sub.color}44,inset 0 1px 0 rgba(255,255,255,0.2);">${renderSubjectIcon(sub.icon, '#fff', '1.85rem')}</div>
        <div class="smc-v2-text">
          <div class="smc-title">${sub.name}</div>
          <div class="smc-prof">${prof ? `<i class="fas fa-chalkboard-teacher" style="color:${sub.color}77;"></i> ${prof}` : '<span style="opacity:.3">Professor not set</span>'}</div>
          ${prog ? `<div class="smc-prog-tag" style="color:${sub.color};border-color:${sub.color}44;background:${sub.color}12;">${prog}</div>` : ''}
        </div>
        <div class="smc-v2-arr" style="color:${sub.color};"><i class="fas fa-chevron-right"></i></div>
      </div>
    </div>`;
  }).join('');
}

// ========== SUBJECT PAGE ==========
window.openSubjectPage = function(subID) {
  const sub = SUBJECTS[subID];
  if (!sub) return;

  sessionStorage.setItem('currentSubjectId', subID); // For refresh restore

  // PERF: Warm up video CDN connections as soon as subject page opens
  // so that by the time user clicks a video, TCP handshake is already done
  if (typeof _ensurePreconnect === 'function') _ensurePreconnect();

  showSection('subject-page');
  trackCurrentSection('subject-page', sub.name); // Track subject name immediately

  const bc = document.getElementById('nav-breadcrumb'); if (bc) bc.textContent = sub.name;
  const iconEl  = document.getElementById('subj-icon');
  if (iconEl) {
    iconEl.innerHTML = renderSubjectIcon(sub.icon, sub.color, '1.85rem');
    iconEl.style.background   = sub.color+'18';
    iconEl.style.borderColor  = sub.color+'44';
    iconEl.style.boxShadow    = '0 0 28px '+sub.color+'22';
  }
  const titleEl = document.getElementById('subj-title'); if (titleEl) titleEl.textContent = sub.name;

  if (window._currentSubjectUnsub) { window._currentSubjectUnsub(); window._currentSubjectUnsub = null; }
  // ── CACHE FIX: use in-memory subjectsCache (filled by listenToAllSubjects).
  // Only do a Firestore read if the subject isn't cached yet.
  // This eliminates a persistent onSnapshot per subject page open.
  const _renderSubjectPage = (d) => {

    // ---- Materials & Links (static + dynamic from Firestore) ----
    const matsEl = document.getElementById('subj-materials');
    if (matsEl) {
      const staticLinks = [];
      if (sub.ytLink)    staticLinks.push({ icon:'fab fa-youtube',     label:'YouTube Playlist',       href:sub.ytLink,    color:'#ff0000' });
      if (sub.driveLink) staticLinks.push({ icon:'fas fa-folder-open', label:'Google Drive Materials', href:sub.driveLink, color:'#1da462' });
      const dynamicLinks = (d.links || []).map(l => {
        const meta = getLinkMeta(l.url);
        return { icon: meta.icon, label: l.name, href: l.url, color: meta.color };
      });
      const allLinks = [...staticLinks, ...dynamicLinks];
      matsEl.innerHTML = allLinks.length
        ? allLinks.map(l => `<div class="mat-row">
            <a href="${l.href}" target="_blank"><i class="${l.icon}" style="color:${l.color};"></i> ${l.label}</a>
            <i class="fas fa-external-link-alt" style="color:rgba(255,255,255,0.2);font-size:0.75rem;"></i>
          </div>`).join('')
        : '<div class="no-data">No links available</div>';
    }

    const pb = document.getElementById('subj-prof-badge');
    const pn = document.getElementById('subj-prof-name');
    if (pb && pn) { if (d.professor) { pb.style.display='inline-flex'; pn.textContent=d.professor; } else { pb.style.display='none'; } }

    const projEl = document.getElementById('subj-projects');
    if (projEl) {
      const summaries = d.projects || [];
      if (summaries.length) {
        projEl.innerHTML = summaries.map((p) => {
          const pu=(p.link||'').replace(/'/g,"&#39;"), pn=(p.name||'').replace(/'/g,"&#39;");
          return `<div class="file-row proj-pdf-open" data-url='${pu}' data-name='${pn}' style="cursor:${p.link?'pointer':'default'};"><div class="file-icon-box"><i class="fas fa-file-pdf"></i></div><div style="flex:1;min-width:0;"><div class="file-name">${p.name}</div></div></div>`;
        }).join('');
        projEl.querySelectorAll('.proj-pdf-open').forEach(function(el){
          el.addEventListener('click',function(){ if(el.dataset.url) window.openPdfViewer(el.dataset.url,el.dataset.name); });
        });
      } else {
        projEl.innerHTML = '<div class="no-data"><i class="fas fa-file-pdf"></i><strong>No summaries yet</strong><span>Will be added soon</span></div>';
      }
    }

    // ---- Playlist Links ----
    const playlistEl = document.getElementById('subj-playlist');
    if (playlistEl) {
      const playlistLinks = d.playlistLinks || [];
      if (!playlistLinks.length) {
        playlistEl.innerHTML = '<div class="no-data"><i class="fas fa-play-circle"></i><strong>No video links yet</strong><span>Will be added by admin</span></div>';
      } else {
        playlistEl.innerHTML = playlistLinks.map(l => {
          const meta = getLinkMeta(l.url);
          // Build the video range / single badge
          let rangeHtml;
          if (l.single) {
            // Single video — one number badge only
            rangeHtml = `<div class="pl-range">
              <div class="pl-num" style="color:${meta.color};background:${meta.color}18;border-color:${meta.color}35;">${l.single}</div>
            </div>`;
          } else if (l.from && l.to) {
            rangeHtml = `<div class="pl-range">
              <div class="pl-num" style="color:${meta.color};background:${meta.color}18;border-color:${meta.color}35;">${l.from}</div>
              <span class="pl-arrow">→</span>
              <div class="pl-num" style="color:${meta.color};background:${meta.color}18;border-color:${meta.color}35;">${l.to}</div>
            </div>`;
          } else {
            rangeHtml = `<span class="pl-platform-badge" style="color:${meta.color};background:${meta.color}18;border-color:${meta.color}30;">${l.label || 'Link'}</span>`;
          }
          // Title label
          const titleHtml = l.title
            ? `<span class="pl-title-label">${l.title}</span>`
            : '';
          if (l.from && l.to) {
            const _ld = JSON.stringify({from:l.from,to:l.to,title:l.title||'',url:l.url,videos:l.videos||[],playlistUrl:l.playlistUrl||''}).replace(/'/g,"&#39;");
            const _md = JSON.stringify({icon:meta.icon,color:meta.color,label:meta.label}).replace(/'/g,"&#39;");
            return `<div class="playlist-link-row" data-pl-range="1" data-ld='${_ld}' data-md='${_md}' style="--pl-color:${meta.color};cursor:pointer;">
              <div class="pl-icon-box" style="border-color:${meta.color}30;"><i class="${meta.icon}" style="color:${meta.color};"></i></div>
              <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;">${titleHtml}${rangeHtml}</div>
              <span class="pl-platform-badge" style="color:${meta.color};background:${meta.color}18;border-color:${meta.color}30;">${meta.label}</span>
              <i class="fas fa-play pl-ext-icon"></i>
            </div>`;
          } else {
            const _sPlUrl = l.playlistUrl||'';
            return `<div class="playlist-link-row" data-pl-single="1" data-url='${(l.url||'').replace(/'/g,"&#39;")}' data-title='${(l.title||'').replace(/'/g,"&#39;")}' data-playlist='${_sPlUrl.replace(/'/g,"&#39;")}' style="--pl-color:${meta.color};cursor:pointer;">
              <div class="pl-icon-box" style="border-color:${meta.color}30;"><i class="${meta.icon}" style="color:${meta.color};"></i></div>
              <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;">${titleHtml}${rangeHtml}</div>
              <span class="pl-platform-badge" style="color:${meta.color};background:${meta.color}18;border-color:${meta.color}30;">${meta.label}</span>
              <i class="fas fa-play pl-ext-icon"></i>
            </div>`;
          }
        }).join('');
        playlistEl.querySelectorAll('[data-pl-range]').forEach(function(el){
          el.addEventListener('click',function(){try{window.openVideoList(JSON.parse(el.dataset.ld),JSON.parse(el.dataset.md));}catch(e){console.error(e);}});
        });
        playlistEl.querySelectorAll('[data-pl-single]').forEach(function(el){
          el.addEventListener('click',function(){var _pu=el.dataset.playlist||'';window.openVideoPlayer(el.dataset.url,el.dataset.title,_pu?{playlistUrl:_pu}:null,null);});
        });
      }
    }

    const tasksEl = document.getElementById('subj-tasks');
    if (tasksEl) {
      const tasks = d.tasks || [];
      if (tasks.length) {
        // ── Check if a task link is viewable in the in-app PDF modal ──
        const _isViewable = url => {
          if (!url) return false;
          const u = url.trim();
          return /drive\.google\.com\/file\/d\//.test(u) ||
                 /drive\.google\.com\/(open|uc)\?/.test(u) ||
                 /docs\.google\.com\/(document|spreadsheets|presentation)\/d\//.test(u) ||
                 u.includes('/preview') ||
                 /\.pdf(\?|#|$)/i.test(u) ||
                 u.includes('/pdf');
        };
        tasksEl.innerHTML = tasks.map(t => {
          const viewable  = _isViewable(t.link);
          const iconColor = viewable ? '#ff6666' : '#ffcc00';
          const iconCls   = viewable ? 'fas fa-file-pdf' : 'fas fa-link';
          const pu = (t.link  || '').replace(/'/g, '&#39;');
          const pn = (t.name  || '').replace(/'/g, '&#39;');
          if (viewable) {
            return `<div class="mat-row pdf-open-row" data-url='${pu}' data-name='${pn}' style="cursor:pointer;"><a style="pointer-events:none;"><i class="${iconCls}" style="color:${iconColor};"></i> ${t.name}</a><i class="fas fa-external-link-alt" style="color:rgba(255,255,255,0.2);font-size:0.75rem;"></i></div>`;
          } else {
            return `<div class="mat-row"><a href="${t.link}" target="_blank"><i class="${iconCls}" style="color:${iconColor};"></i> ${t.name}</a><i class="fas fa-external-link-alt" style="color:rgba(255,255,255,0.2);font-size:0.75rem;"></i></div>`;
          }
        }).join('');
        tasksEl.querySelectorAll('.pdf-open-row').forEach(function(el) {
          el.addEventListener('click', function() { window.openPdfViewer(el.dataset.url, el.dataset.name); });
        });
      } else {
        tasksEl.innerHTML = '<div class="no-data" style="min-height:80px;"><i class="fas fa-check-double" style="font-size:1.4rem;"></i><span>No assignments yet</span></div>';
      }
    }

    const updatesEl = document.getElementById('subj-updates');
    if (updatesEl) {
      const updates = d.updates || [];
      updatesEl.innerHTML = updates.length
        ? updates.map(u => `<div class="upd-row"><div class="upd-dot"></div><div><div>${u.text}</div>${u.time ? '<div style="font-size:0.72rem;color:rgba(255,255,255,0.3);margin-top:3px;">'+u.time+'</div>' : ''}</div></div>`).join('')
        : '<div class="no-data">No updates from professor yet.</div>';
    }

    // ---- PDFs (summaries + lecture files) ----
    const pdfsEl = document.getElementById('subj-pdfs');
    if (pdfsEl) {
      const pdfs = d.pdfs || [];
      if (!pdfs.length) {
        pdfsEl.innerHTML = '<div class="no-data" style="min-height:80px;"><i class="fas fa-file-pdf" style="font-size:1.4rem;color:rgba(255,102,102,0.4);"></i><span>No PDF files yet</span></div>';
      } else {
        // Group by type — "book" = textbook, "lecture" = lecture file
        const books     = pdfs.filter(p => p.type === 'book' || p.type === 'summary');
        const lectures  = pdfs.filter(p => p.type === 'lecture');
        const others    = pdfs.filter(p => !p.type || (p.type !== 'book' && p.type !== 'summary' && p.type !== 'lecture'));
        let html = '';
        const renderGroup = (label, icon, color, items) => {
          if (!items.length) return '';
          return `<div style="margin-bottom:10px;">
            <div style="font-size:0.65rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.3);margin-bottom:5px;padding-left:2px;"><i class="${icon}" style="color:${color};margin-right:5px;"></i>${label}</div>
            ${items.map(p => {
              const pu=(p.url||'').replace(/'/g,"&#39;"), pn=(p.name||'').replace(/'/g,"&#39;");
              return `<div class="mat-row pdf-open-row" data-url='${pu}' data-name='${pn}' style="cursor:pointer;"><a style="pointer-events:none;"><i class="fas fa-file-pdf" style="color:#ff6666;"></i> ${p.name}</a><i class="fas fa-external-link-alt" style="color:rgba(255,255,255,0.2);font-size:0.75rem;"></i></div>`;
            }).join('')}
          </div>`;
        };
        html += renderGroup('Book', 'fas fa-book', '#a855f7', books);
        html += renderGroup('Lecture Files', 'fas fa-chalkboard', '#00ffff', lectures);
        html += renderGroup('Files', 'fas fa-file-pdf', '#ff6666', others);
        pdfsEl.innerHTML = html;
        pdfsEl.querySelectorAll('.pdf-open-row').forEach(function(el){
          el.addEventListener('click',function(){window.openPdfViewer(el.dataset.url,el.dataset.name);});
        });
      }
    }

    const contactEl = document.getElementById('subj-contact');
    if (contactEl) {
      contactEl.innerHTML = d.profContact
        ? '<div class="cont-row"><i class="fas fa-phone-alt"></i>' + (d.profContact.startsWith('http') ? '<a href="'+d.profContact+'" target="_blank">Professor Contact</a>' : '<span>'+d.profContact+'</span>') + '</div>'
        : '';
    }

    const pf = document.getElementById('subj-progress-fill');
    const pt = document.getElementById('subj-progress-text');
    const prog = d.progress || '';
    if (pf) pf.style.width = (parseInt(prog)||0) + '%';
    if (pt) { pt.textContent = prog || 'None'; pt.style.color = prog ? '#00ff00' : '#ff4d4d'; }

    // ── PERF: Warm up Drive connections for all PDFs + videos in this subject ──
    // fetch() with no-cors establishes TCP connection + completes DNS early.
    // By the time user clicks, Drive iframe loads ~200-500ms faster.
    setTimeout(function() {
      const allUrls = [
        ...(d.pdfs || []).map(p => p.url),
        ...(d.playlistLinks || []).flatMap(l => [l.url, ...(l.videos||[]).map(v=>v.url)])
      ].filter(function(u) {
        return u && u.includes('drive.google.com');
      });
      // Deduplicate
      const seen = {};
      allUrls.forEach(function(rawUrl) {
        if (!rawUrl || seen[rawUrl]) return;
        seen[rawUrl] = true;
        // Extract Drive file ID → build /preview URL to warm
        var m = rawUrl.match(/drive\.google\.com\/file\/d\/([^/?#]+)/);
        var id = m ? m[1] : (rawUrl.match(/[?&]id=([^&#]+)/) || [])[1];
        if (!id) return;
        var warmUrl = 'https://drive.google.com/file/d/' + id + '/preview';
        fetch(warmUrl, { mode: 'no-cors', cache: 'force-cache' }).catch(function(){});
      });
    }, 1500); // slight delay — don't compete with critical Firestore reads
  }; // end _renderSubjectPage

  // Use in-memory cache if available, otherwise fetch once from Firestore
  if (subjectsCache[subID] && Object.keys(subjectsCache[subID]).length > 0) {
    _renderSubjectPage(subjectsCache[subID]);
  } else {
    getDoc(doc(db, 'subjects', subID)).then(docSnap => {
      const d = docSnap.exists() ? docSnap.data() : {};
      subjectsCache[subID] = d;
      _renderSubjectPage(d);
    }).catch(err => {
      console.warn('[subject page] fetch error:', err.message);
      _renderSubjectPage({});
    });
  }
};

// ========== SERVICE WORKER REGISTRATION ==========
async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    return reg;
  } catch(e) {
    console.warn('[SW] Registration failed:', e);
    return null;
  }
}

// Store user info in SW so replies have name/email attached
async function storeUserInSW(user) {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    if (reg.active) {
      reg.active.postMessage({
        type: 'STORE_USER',
        user: { uid: user.uid, name: user.username, email: user.email, photo: user.photoURL || '' }
      });
    }
  } catch(e) {}
}

// Show notification via SW (supports Reply action) — falls back to Notification API
async function showPushNotification(title, body, notifId) {
  if (!('serviceWorker' in navigator)) {
    // Fallback: basic notification
    if (Notification.permission === 'granted') {
      new Notification(title, { body, icon: 'assets/favicon.png' });
    }
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({ type: 'SHOW_NOTIFICATION', title, body, notifId });
  } catch(e) {
    if (Notification.permission === 'granted') new Notification(title, { body, icon: 'assets/favicon.png' });
  }
}

// ========== NOTIFICATIONS (bell) ==========
async function setupNotifications() {
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'granted') await Notification.requestPermission().catch(()=>{});

  // Register SW & store user info so replies have identity
  const reg = await registerServiceWorker();
  if (_currentUser) storeUserInSW(_currentUser);

  // PERF FIX: limit(10) + orderBy — prevents this listener from firing on EVERY viewCount
  // update (which happens when any student opens the bell). Without limit, all connected
  // users receive a full collection snapshot on each view-count write = major mobile lag.
  const _notifPushQ = query(
    collection(db, 'notifications'),
    orderBy('timestamp', 'desc'),
    limit(10)
  );
  onSnapshot(_notifPushQ, (snapshot) => {
    snapshot.docChanges().forEach(change => {
      if (change.type === 'added') {
        const data = change.doc.data();
        const isNew = data.timestamp && Date.now() - data.timestamp.toMillis() < 10000;
        if (isNew && Notification.permission === 'granted') {
          showPushNotification('📢 BFCAI HUB', data.message || 'New update!', change.doc.id);
        }
      }
    });
  });
}

// Session cache: track views we already wrote this session (avoids duplicate Firestore writes)
const _sessionViewedIds = new Set();

// ========== تسجيل المشاهدات لما الطالب يفتح الجرس ==========
// PERF: module-level cache — shared between bell listener and markNotificationsAsViewed
// avoids a redundant getDocs() every time the user opens the bell dropdown
let _cachedBellSnapshotGlobal = null;

window.markNotificationsAsViewed = async function() {
  const uid = getCurrentUser()?.uid;
  if (!uid || isAdmin()) return;
  try {
    // PERF: use the live snapshot already held by the bell onSnapshot listener
    // No new Firestore round-trip needed — data is always fresh from the listener
    const snapshot = _cachedBellSnapshotGlobal;
    if (!snapshot) return; // bell listener not started yet
    snapshot.forEach(docSnap => {
      const data  = docSnap.data();
      const docId = docSnap.id;
      const sessionKey = uid + '_' + docId;
      if (_sessionViewedIds.has(sessionKey)) return;
      const views = data.views || [];
      if (!views.includes(uid)) {
        _sessionViewedIds.add(sessionKey);
        updateDoc(doc(db, 'notifications', docId), {
          views:     arrayUnion(uid),
          viewCount: increment(1),
        }).catch(e => console.warn('[views] update failed:', e.message));
      } else {
        _sessionViewedIds.add(sessionKey);
      }
    });
  } catch(e) {
    console.warn('[markNotificationsAsViewed] error:', e.message);
  }
};

window.listenToBellNotifications = function() {
  const q = query(collection(db, 'notifications'), orderBy('timestamp', 'desc'), limit(15));
  let _bellRenderTimer = null;

  // PERF: timeAgo defined once — not recreated for every notification on every render
  const _timeAgo = ts => {
    const s = Math.floor((Date.now()-ts)/1000);
    if (s<60) return 'Just now';
    const m=Math.floor(s/60); if(m<60) return m+'m ago';
    const h=Math.floor(m/60); if(h<24) return h+'h ago';
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  onSnapshot(q, (snapshot) => {
    _cachedBellSnapshotGlobal = snapshot; // PERF: share with markNotificationsAsViewed
    // ── FAST PATH (admin only): update view counts inline — no full re-render needed ──
    if (isAdmin()) {
      snapshot.forEach(docSnap => {
        const countEl = document.getElementById('view-count-' + docSnap.id);
        if (countEl) countEl.textContent = docSnap.data().viewCount || 0;
      });
    }
    // Debounce: avoid re-rendering bell on rapid Firestore changes (e.g. view count increments)
    clearTimeout(_bellRenderTimer);
    _bellRenderTimer = setTimeout(() => {
    const list  = document.getElementById('notif-items-list');
    const badge = document.getElementById('notification-count');
    if (!list || !badge) return;

    const lastRead = parseInt(localStorage.getItem('lastReadTimestamp') || '0');
    let unread = 0;
    const _isAdmin = isAdmin();
    const uid = getCurrentUser()?.uid || null;

    // PERF: collect all HTML into array — one innerHTML assignment instead of N re-parses
    const _parts = [];
    snapshot.docs.forEach((docSnap, _ni) => {
      const data    = docSnap.data();
      const docId   = docSnap.id;
      const docTime = data.timestamp ? data.timestamp.toMillis() : Date.now();
      const isNew   = docTime > lastRead;
      if (isNew) unread++;

      const _nd = (_ni * 0.05).toFixed(2);
      const borderStyle = isNew ? 'border-left:3px solid #00ffff;background:rgba(0,255,255,0.06);' : 'border-left:3px solid transparent;opacity:0.8;';
      const animStyle = `animation:notifItemIn 0.14s ease both;animation-delay:${_nd}s;`;

      // Admin: show view count + delete button
      const viewBadge = _isAdmin
        ? `<span id="view-badge-${docId}" style="font-size:0.62rem;color:rgba(0,255,255,0.6);background:rgba(0,255,255,0.07);border:1px solid rgba(0,255,255,0.15);padding:2px 7px;border-radius:20px;white-space:nowrap;display:inline-flex;align-items:center;gap:3px;">
            <i class="fas fa-eye"></i><span id="view-count-${docId}">${data.viewCount || 0}</span>
           </span>` : '';
      const replyBadge = _isAdmin && data.allowReply
        ? `<span style="font-size:0.62rem;color:rgba(0,255,0,0.7);background:rgba(0,255,0,0.07);border:1px solid rgba(0,255,0,0.2);padding:2px 7px;border-radius:20px;white-space:nowrap;">
            <i class="fas fa-reply" style="margin-right:3px;"></i>Replies ON
           </span>` : '';
      const del = _isAdmin ? `<i class="fas fa-times" onclick="window.deleteSingleNotif('${docId}')" style="color:#ff4444;cursor:pointer;padding:4px;" title="Delete"></i>` : '';

      // Student: show Reply button only if allowReply === true
      const userAlreadyReplied = !_isAdmin && uid && Array.isArray(data.repliedBy) && data.repliedBy.includes(uid);
      const replyBtn = (!_isAdmin && data.allowReply) ? `
        ${userAlreadyReplied
          ? `<div style="display:inline-flex;align-items:center;gap:6px;margin-top:9px;padding:6px 14px;
                background:rgba(0,255,100,0.07);border:1px solid rgba(0,255,100,0.2);
                border-radius:20px;color:#00ff88;font-size:0.76rem;font-weight:700;">
               <i class="fas fa-check-circle"></i> Replied
             </div>`
          : `<button onclick="event.stopPropagation(); window.toggleReplyBox('${docId}')" style="
               display:inline-flex;align-items:center;gap:6px;
               margin-top:9px;padding:7px 16px;
               background:rgba(0,255,255,0.07);
               border:1px solid rgba(0,255,255,0.3);
               border-radius:20px;color:#00ffff;
               font-size:0.78rem;font-weight:700;
               cursor:pointer;font-family:inherit;
               -webkit-tap-highlight-color:transparent;
               touch-action:manipulation;
               transition:all 0.18s ease;
             ">
               <i class="fas fa-reply" style="font-size:0.72rem;"></i> Reply
             </button>`
        }
        <div id="reply-box-${docId}" style="display:none;margin-top:10px;" onclick="event.stopPropagation()">
          <textarea id="reply-input-${docId}" placeholder="Write your reply here..." style="
            width:100%;box-sizing:border-box;
            padding:11px 13px;
            background:rgba(255,255,255,0.05);
            border:1px solid rgba(0,255,255,0.2);
            border-radius:12px;color:#fff;
            font-size:0.9rem;font-family:inherit;
            resize:none;height:85px;outline:none;
            display:block;margin-bottom:9px;
            -webkit-appearance:none;
          " onfocus="this.style.borderColor='rgba(0,255,255,0.5)'" onblur="this.style.borderColor='rgba(0,255,255,0.2)'"
          onclick="event.stopPropagation()"></textarea>
          <button onclick="event.stopPropagation(); window.sendReply('${docId}')" style="
            width:100%;padding:13px;
            background:linear-gradient(135deg,rgba(0,255,255,0.22),rgba(0,255,255,0.08));
            border:1px solid rgba(0,255,255,0.4);
            border-radius:12px;color:#00ffff;
            font-weight:800;cursor:pointer;
            font-size:0.88rem;font-family:inherit;
            display:flex;align-items:center;justify-content:center;gap:8px;
            -webkit-tap-highlight-color:transparent;
            touch-action:manipulation;
            letter-spacing:0.3px;
          ">
            <i class="fas fa-paper-plane"></i> Send
          </button>
        </div>` : '';

      _parts.push(`
        <div class="${isNew ? 'notif-item-unread' : ''}" style="padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.05);font-size:0.85em;${borderStyle}${animStyle}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <span style="color:#fff;line-height:1.5;flex:1;">
              <i class="fas fa-bullhorn" style="color:${isNew?'#00ffff':'#555'};margin-right:6px;"></i>${data.message}
            </span>
            <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
              ${viewBadge}${replyBadge}
              <small style="color:#00ff00;font-size:0.68rem;white-space:nowrap;">${_timeAgo(docTime)}</small>
              ${del}
            </div>
          </div>
          ${replyBtn}
        </div>`);
    });

    // PERF: single DOM write — no re-parse per notification
    list.innerHTML = snapshot.empty
      ? '<p style="padding:20px;text-align:center;color:rgba(255,255,255,0.3);font-size:0.85rem;">No notifications</p>'
      : _parts.join('');
    badge.innerText = unread > 0 ? unread : '';
    badge.style.display = unread > 0 ? 'flex' : 'none';

    // ── AUTO BELL RING — يرن الجرس كل 7 ثواني لو في إشعارات جديدة ──
    if (!window._bellAutoRingBound) {
      window._bellAutoRingBound = true;
      window._bellAutoRingInterval = null;
    }
    const _doRing = () => {
      const dd = document.getElementById('notification-dropdown');
      if (dd && dd.style.display === 'block') return; // مفيش ring لو الـ dropdown مفتوح
      const bellBtn = document.querySelector('.bell-btn');
      if (!bellBtn) return;
      bellBtn.classList.add('ringing');
      setTimeout(() => bellBtn.classList.remove('ringing'), 650);
    };
    if (unread > 0) {
      if (!window._bellAutoRingInterval) {
        _doRing(); // رن دلوقتي فورًا
        window._bellAutoRingInterval = setInterval(() => {
          // رن مرتين متتاليين عشان يبان أكتر
          _doRing();
          setTimeout(_doRing, 900);
        }, 3000);
      }
    } else {
      if (window._bellAutoRingInterval) {
        clearInterval(window._bellAutoRingInterval);
        window._bellAutoRingInterval = null;
      }
    }

    }, 80); // end debounce — 80ms balances batching vs responsiveness
  });
};
// Toggle reply textarea visibility
window.toggleReplyBox = function(docId) {
  const box = document.getElementById('reply-box-' + docId);
  if (!box) return;
  const isHidden = box.style.display === 'none';
  box.style.display = isHidden ? 'block' : 'none';
  if (isHidden) {
    const inp = document.getElementById('reply-input-' + docId);
    if (inp) setTimeout(() => inp.focus(), 50);
  }
};

// Send reply to Firestore
window.sendReply = async function(docId) {
  const inp = document.getElementById('reply-input-' + docId);
  if (!inp) return;
  const text = inp.value.trim();
  if (!text) return;

  const user = getCurrentUser();
  if (!user) return;

  const btn = document.querySelector(`#reply-box-${docId} button`);
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending...'; }

  try {
    await addDoc(collection(db, 'notif_replies'), {
      notifId:   docId,
      message:   text,
      userName:  user.username || user.email || 'Unknown',
      userEmail: user.email || '',
      userPhoto: user.photoURL || '',
      userId:    user.uid,
      timestamp: serverTimestamp(),
      read:      false,
    });

    // ── بيضيف uid في repliedBy عشان يمنعه من الرد مرة تانية ──
    await updateDoc(doc(db, 'notifications', docId), {
      repliedBy: arrayUnion(user.uid),
    }).catch(()=>{});

    // Success feedback
    inp.value = '';
    const box = document.getElementById('reply-box-' + docId);
    if (box) {
      box.innerHTML = `<div style="padding:8px 12px;background:rgba(0,255,0,0.07);border:1px solid rgba(0,255,0,0.2);border-radius:10px;color:#00ff00;font-size:0.78rem;text-align:center;">
        <i class="fas fa-check-circle" style="margin-right:5px;"></i>Reply sent!
      </div>`;
      setTimeout(() => { if(box) box.style.display = 'none'; }, 2000);
    }
  } catch(e) {
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane"></i> Send Reply'; }
    Swal.fire({ toast:true, position:'top-start', icon:'error', title:'Failed: '+e.message, showConfirmButton:false, timer:3000, background:'#111', color:'#fff' });
  }
};

// PERF: View count updates are now handled inside listenToBellNotifications
// (single onSnapshot for both bell render + live view counts)
window._startLiveViewCounts = function() {}; // no-op — merged to avoid duplicate Firestore listener

window.markAllRead = function() {
  localStorage.setItem('lastReadTimestamp', Date.now().toString());

  // ── Animate all unread items → read state (staggered) ──
  const unreadItems = document.querySelectorAll('.notif-item-unread');
  unreadItems.forEach((item, idx) => {
    setTimeout(() => {
      // Set transition first, then change props on next frame so browser sees the change
      item.style.transition = 'border-left-color 0.4s ease, background 0.5s ease, opacity 0.4s ease';
      requestAnimationFrame(() => {
        item.style.borderLeftColor = 'transparent';
        item.style.background      = 'transparent';
        item.style.opacity         = '0.8';
        item.classList.remove('notif-item-unread');
        // Fade icon from cyan to dim
        const icon = item.querySelector('.fa-bullhorn');
        if (icon) {
          icon.style.transition = 'color 0.4s ease';
          icon.style.color      = '#555';
        }
      });
    }, idx * 60); // stagger each item by 60ms
  });

  // Hide badge
  const badge = document.getElementById('notification-count');
  if (badge) {
    badge.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
    badge.style.opacity    = '0';
    badge.style.transform  = 'scale(0.5)';
    setTimeout(() => {
      badge.style.display   = 'none';
      badge.style.opacity   = '';
      badge.style.transform = '';
      badge.style.transition = '';
    }, 300);
  }

  Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Marked as read', showConfirmButton:false, timer:1500, background:'#111', color:'#fff' });
};

// ── Helper: close notif dropdown with slide-out animation ──
window._closeNotifDropdown = function() {
  const dd = document.getElementById('notification-dropdown');
  if (!dd || dd.style.display === 'none') return;
  dd.classList.remove('open');
  dd.classList.add('closing');
  setTimeout(() => {
    dd.style.display = 'none';
    dd.classList.remove('closing');
  }, 220);
};

window.toggleNotifications = function(e) {
  e.stopPropagation();
  const dd   = document.getElementById('notification-dropdown');
  const bell = document.querySelector('.bell-btn');
  if (!dd) return;
  const isOpen = dd.style.display === 'block';
  if (isOpen) {
    window._closeNotifDropdown();
  } else {
    dd.style.display = 'block';
    // Force reflow before adding class so animation triggers
    void dd.offsetWidth;
    dd.classList.add('open');
    dd.classList.remove('closing');
    if (bell) { bell.classList.add('ringing'); setTimeout(() => bell.classList.remove('ringing'), 650); }
    window.markNotificationsAsViewed();
  }
};

window.toggleUserDropdown = function(e) {
  e.stopPropagation();
  const dd   = document.getElementById('user-dropdown');
  const pill = document.querySelector('.user-pill');
  if (!dd) return;
  const isOpen = dd.style.display === 'block';
  dd.style.display = isOpen ? 'none' : 'block';
  dd.classList.toggle('open', !isOpen);
  pill?.classList.toggle('active', !isOpen);
  // ── FIX: تشغيل الساعة لما الـ dropdown يفتح، وإيقافها لما يقفل ──
  if (!isOpen) {
    window._userDropdownClockFns?.start();
  } else {
    window._userDropdownClockFns?.stop();
  }
};

window.addEventListener('click', function(e) {
  try {
    const notifDd  = document.getElementById('notification-dropdown');
    const userDd   = document.getElementById('user-dropdown');
    const bellBtn  = document.querySelector('.bell-btn');
    const userPill = document.querySelector('.user-pill');
    // Use contains() — most reliable cross-browser method
    const insideNotif = (notifDd  && notifDd.contains(e.target))  || (bellBtn  && bellBtn.contains(e.target));
    const insideUser  = (userDd   && userDd.contains(e.target))   || (userPill && userPill.contains(e.target));
    if (notifDd && notifDd.style.display === 'block' && !insideNotif) {
      window._closeNotifDropdown();
    }
    if (userDd && userDd.style.display === 'block' && !insideUser) {
      userDd.style.display = 'none';
      userDd.classList.remove('open');
      userPill?.classList.remove('active');
      window._userDropdownClockFns?.stop(); // إيقاف الساعة لما يقفل من برّه
    }
  } catch(err) {}
});

window.deleteSingleNotif = async function(docId) {
  if (!(await swalConfirm('Confirm', 'Delete this notification?'))) return;
  try { await deleteDoc(doc(db, 'notifications', docId)); } catch(e) { swalError('Error: '+e.message); }
};

window.clearAllNotifications = async function() {
  if (!(await swalConfirm('Confirm', 'Delete ALL notifications?'))) return;
  try {
    const qs = await getDocs(collection(db, 'notifications'));
    await Promise.all(qs.docs.map(d => deleteDoc(doc(db, 'notifications', d.id))));
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Cleared!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
  } catch(e) { swalError('Error: '+e.message); }
};

// ========== EXAMS ==========
function listenToExams() {
  // PERF: Render from localStorage INSTANTLY before any network round-trip
  try {
    const ec  = JSON.parse(localStorage.getItem('bfcai_exams_v2')     || 'null');
    const efc = JSON.parse(localStorage.getItem('bfcai_examfiles_v2') || 'null');
    if (ec  && ec.data)  renderExams(ec.data, true);
    if (efc && efc.data) renderExamFiles(efc.data, true);
  } catch(e) {}

  // ── CACHE FIX: exams use getDocs + 20-min localStorage cache.
  // The previous onSnapshot had NO limit — meaning every write to any exam doc
  // (even adding 1 exam) caused ALL exam docs to be re-sent to ALL connected clients.
  // With 100+ students connected, one change = 100 × N_exams reads instantly.
  const _EXAMS_CACHE_KEY  = 'bfcai_exams_v2';
  const _EXAMS_FILES_KEY  = 'bfcai_examfiles_v2';
  const _EXAMS_CACHE_TTL  = 20 * 60 * 1000; // 20 minutes

  const _examTo24 = t => { if(!t) return '99:99'; const m=t.match(/(\d+):(\d+)\s*(AM|PM)/i); if(!m) return t; let h=parseInt(m[1]); const ap=m[3].toUpperCase(); if(ap==='PM'&&h!==12) h+=12; if(ap==='AM'&&h===12) h=0; return String(h).padStart(2,'0')+':'+m[2]; };

  async function _loadExams(forceRefresh) {
    // Try cache
    if (!forceRefresh) {
      try {
        const raw = localStorage.getItem(_EXAMS_CACHE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.ts && (Date.now() - parsed.ts) < _EXAMS_CACHE_TTL && parsed.data) {
            // Reconstruct fake docs array for renderExams
            renderExams(parsed.data, true);
            return;
          }
        }
      } catch(e) {}
    }
    // Fetch from Firestore
    try {
      const snap = await getDocs(collection(db,'exams'));
      const docs = snap.docs.sort((a,b)=>{ const da=a.data(),db_=b.data(); const diff=(da.date||'').localeCompare(db_.date||''); return diff!==0?diff:_examTo24(da.time||'').localeCompare(_examTo24(db_.time||'')); });
      const serialized = docs.map(d=>({id:d.id,...d.data()}));
      try { localStorage.setItem(_EXAMS_CACHE_KEY, JSON.stringify({ data: serialized, ts: Date.now() })); } catch(e) {}
      renderExams(serialized, true);
    } catch(err) { console.warn('[exams] fetch error:', err); renderExams([], true); }
  }

  async function _loadExamFiles(forceRefresh) {
    if (!forceRefresh) {
      try {
        const raw = localStorage.getItem(_EXAMS_FILES_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.ts && (Date.now() - parsed.ts) < _EXAMS_CACHE_TTL && parsed.data) {
            renderExamFiles(parsed.data, true);
            return;
          }
        }
      } catch(e) {}
    }
    try {
      const snap = await getDocs(query(collection(db,'examFiles'), orderBy('createdAt','desc'), limit(40)));
      const serialized = snap.docs.map(d=>({id:d.id,...d.data()}));
      try { localStorage.setItem(_EXAMS_FILES_KEY, JSON.stringify({ data: serialized, ts: Date.now() })); } catch(e) {}
      renderExamFiles(serialized, true);
    } catch(err) { console.warn('[examFiles] fetch error:', err); renderExamFiles([], true); }
  }

  // Expose refresh functions for admin (called after adding/editing an exam)
  window._refreshExamsCache  = () => _loadExams(true);
  window._refreshExamFilesCache = () => _loadExamFiles(true);

  _loadExams(false);
  _loadExamFiles(false);
}

async function renderExams(prefetchedDocs, isPlain) {
  const listEl = document.getElementById('exams-list');
  if (!listEl) return;
  try {
    // Use pre-fetched docs from cache/getDocs, or fallback to getDocs
    let docs;
    if (prefetchedDocs) {
      // isPlain=true means plain objects {id, ...fields}; otherwise Firestore doc objects
      docs = isPlain
        ? prefetchedDocs
        : prefetchedDocs.map(d => ({ id: d.id, ...d.data() }));
    } else {
      const _qs = await getDocs(collection(db,'exams'));
      const _to24 = t => { if(!t) return '99:99'; const m=t.match(/(\d+):(\d+)\s*(AM|PM)/i); if(!m) return t; let h=parseInt(m[1]); const ap=m[3].toUpperCase(); if(ap==='PM'&&h!==12) h+=12; if(ap==='AM'&&h===12) h=0; return String(h).padStart(2,'0')+':'+m[2]; };
      docs = _qs.docs.sort((a,b)=>{ const da=a.data(),db_=b.data(); const diff=(da.date||'').localeCompare(db_.date||''); return diff!==0?diff:_to24(da.time||'').localeCompare(_to24(db_.time||'')); }).map(d=>({id:d.id,...d.data()}));
    }
    if (!docs.length) {
      listEl.innerHTML = '<div class="no-exam"><i class="fas fa-calendar-times"></i><h3>No Exams Scheduled Yet</h3><p>Dates will appear here once announced.</p><div class="cs-tag" style="margin-top:8px;"><i class="fas fa-bell"></i> You\'ll be notified</div></div>';
      return;
    }
    const today = new Date(); today.setHours(0,0,0,0);
    // Clear any old countdown
    if (window._examCountdownRAF) { cancelAnimationFrame(window._examCountdownRAF); window._examCountdownRAF = null; }
    if (window._examCountdownInterval) { clearInterval(window._examCountdownInterval); window._examCountdownInterval = null; }
    listEl.innerHTML = docs.map(d => {
      const exam = d; // docs are already plain objects
      const examDate = exam.date ? new Date(exam.date) : null;
      const sub = SUBJECTS[exam.subject] || { name:exam.subject, icon:'📋', color:'#fff' };
      // Only mark as statically 'done' if the exam date was strictly before today (yesterday or older)
      // Today's exams and future exams always get a live countdown — the tick function handles Now!/Done dynamically
      let status = 'upcoming';
      if (examDate) {
        const dayDiff = Math.floor((examDate - today) / 86400000);
        if (dayDiff < 0) status = 'done'; // yesterday or older → static Done badge
      }
      const day   = examDate ? examDate.getDate() : '?';
      const month = examDate ? examDate.toLocaleString('en',{month:'short'}) : '—';
      const cdId  = 'exam-cd-' + d.id;

      // Badge HTML depending on status
      let badgeHtml;
      if (status === 'done') {
        badgeHtml = `<span class="e-badge eb-dn"><i class="fas fa-check" style="margin-right:4px;opacity:0.6;"></i>Done</span>`;
      } else {
        // upcoming + today: always show live countdown segments
        badgeHtml = `<div id="${cdId}" class="exam-cd-wrap">
          <div class="cd-seg" id="${cdId}-d"><span class="cd-num">--</span><span class="cd-lbl">Day</span></div>
          <span class="cd-sep">:</span>
          <div class="cd-seg" id="${cdId}-h"><span class="cd-num">--</span><span class="cd-lbl">Hour</span></div>
          <span class="cd-sep">:</span>
          <div class="cd-seg" id="${cdId}-m"><span class="cd-num">--</span><span class="cd-lbl">Min</span></div>
          <span class="cd-sep">:</span>
          <div class="cd-seg" id="${cdId}-s"><span class="cd-num">--</span><span class="cd-lbl">Sec</span></div>
        </div>`;
      }

      return `<div class="exam-row" style="contain:layout style;"><div class="exam-date"><div class="ed-day">${day}</div><div class="ed-mon">${month}</div></div><div><div class="exam-subname" style="display:flex;align-items:center;gap:6px;">${renderSubjectIcon(sub.icon,sub.color,'0.88rem')} ${sub.name}</div><div class="exam-meta">${exam.type||'Exam'} · ${exam.time||'TBA'}${exam.hall?' · Hall: '+exam.hall:''}</div></div>${badgeHtml}</div>`;
    }).join('');

    // Live countdown tick
    const examDataList = docs.map(d => ({ id: d.id, date: d.date, time: d.time }));
    function tickExamCountdowns() {
      const now = Date.now();
      examDataList.forEach(({ id, date, time }) => {
        const wrap = document.getElementById('exam-cd-' + id);
        if (!wrap) return;
        let target;
        if (time) {
          const combined = date + 'T' + (time.includes(':') && !time.includes('T') ? convertTo24h(time) : time);
          target = new Date(combined).getTime();
          if (isNaN(target)) target = new Date(date).getTime();
        } else {
          target = new Date(date).getTime();
        }
        const diff = target - now;
        const ONE_HOUR_MS = 60 * 60 * 1000;
        if (diff <= 0) {
          if (diff <= -ONE_HOUR_MS) {
            // More than 1 hour since exam started → Done
            wrap.outerHTML = `<span class="e-badge eb-dn"><i class="fas fa-check" style="margin-right:4px;opacity:0.6;"></i>Done</span>`;
          } else {
            // Exam started, within 1-hour window → Now!
            wrap.innerHTML = `<span style="color:#22c55e;font-weight:800;font-size:0.78rem;letter-spacing:.3px;">Now!</span>`;
          }
          return;
        }
        const totalSec = Math.floor(diff / 1000);
        const days = Math.floor(totalSec / 86400);
        const hrs  = Math.floor((totalSec % 86400) / 3600);
        const mins = Math.floor((totalSec % 3600) / 60);
        const secs = totalSec % 60;
        const pad  = n => String(n).padStart(2,'0');
        const setEl = (sfx, val) => {
          const el = document.getElementById('exam-cd-' + id + '-' + sfx);
          if (el) { const n = el.querySelector('.cd-num'); if(n) n.textContent = val; }
        };
        setEl('d', pad(days));
        setEl('h', pad(hrs));
        setEl('m', pad(mins));
        setEl('s', pad(secs));
        // Color shift: red when under 24h
        if (wrap) wrap.classList.toggle('cd-urgent', totalSec < 86400);
      });
    }
    function convertTo24h(t) {
      const m = t.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (!m) return t;
      let h = parseInt(m[1]); const mn = m[2]; const ap = m[3].toUpperCase();
      if (ap === 'PM' && h !== 12) h += 12;
      if (ap === 'AM' && h === 12) h = 0;
      return String(h).padStart(2,'0') + ':' + mn + ':00';
    }
    // PERF: rAF-based ticker — auto-pauses when tab hidden, no drift, saves battery on mobile
    let _lastExamTick = 0;
    function _examRafTick(ts) {
      // PERF: pause ticker when exams section is not visible — zero CPU waste
      const examSection = document.getElementById('exams-section');
      if (examSection && !examSection.classList.contains('active')) {
        window._examCountdownRAF = requestAnimationFrame(_examRafTick);
        return;
      }
      if (ts - _lastExamTick >= 1000) { _lastExamTick = ts; tickExamCountdowns(); }
      window._examCountdownRAF = requestAnimationFrame(_examRafTick);
    }
    if (window._examCountdownRAF) cancelAnimationFrame(window._examCountdownRAF);
    if (window._examCountdownInterval) { clearInterval(window._examCountdownInterval); window._examCountdownInterval = null; }
    tickExamCountdowns();
    window._examCountdownRAF = requestAnimationFrame(_examRafTick);
  } catch(e) { console.error('renderExams:',e); }
}

async function renderExamFiles(prefetchedDocs, isPlain) {
  const listEl = document.getElementById('exam-files-list');
  if (!listEl) return;
  try {
    let docs;
    if (prefetchedDocs) {
      docs = isPlain
        ? prefetchedDocs
        : prefetchedDocs.map(d => ({ id: d.id, ...d.data() }));
    } else {
      const qs = await getDocs(collection(db,'examFiles'));
      docs = qs.docs.map(d => ({ id: d.id, ...d.data() }));
    }
    if (!docs.length) {
      listEl.innerHTML = `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:44px 18px;border:2px dashed rgba(255,102,102,0.12);border-radius:16px;text-align:center;">
        <i class="fas fa-file-pdf" style="font-size:2.2rem;color:rgba(255,102,102,0.22);"></i>
        <div style="font-size:0.82rem;color:rgba(255,255,255,0.28);font-weight:600;">No files uploaded yet</div>
        <div style="font-size:0.7rem;color:rgba(255,255,255,0.15);">Past papers & exam files will appear here</div>
      </div>`;
      return;
    }
    // Separate images from other files
    const images = docs.filter(d => d.fileType === 'Image');
    const others = docs.filter(d => d.fileType !== 'Image');

    let html = '';

    // ── Image display - full width large ──
    if (images.length) {
      html += `<div style="margin-bottom:14px;">
        <div style="font-size:0.6rem;text-transform:uppercase;letter-spacing:1.2px;color:rgba(255,255,255,0.22);margin-bottom:9px;padding:0 2px;display:flex;align-items:center;gap:6px;">
          <i class="fas fa-images" style="color:rgba(0,200,255,0.5);"></i>Images
        </div>
        ${images.map(d => {
          const f = d; // plain object
          return `<div onclick="window._imgLightbox('${d.id}')" style="cursor:zoom-in;border-radius:14px;overflow:hidden;border:1px solid rgba(0,200,255,0.12);background:rgba(0,0,0,0.4);position:relative;margin-bottom:8px;transition:border-color 0.22s,box-shadow 0.22s;"
            onmouseover="this.style.borderColor='rgba(0,200,255,0.4)';this.style.boxShadow='0 0 24px rgba(0,200,255,0.1)'"
            onmouseout="this.style.borderColor='rgba(0,200,255,0.12)';this.style.boxShadow='none'">
            <img id="efimg-${d.id}" src="${f.url}" alt="${f.name}"
              style="width:100%;max-height:320px;object-fit:contain;display:block;"
              loading="lazy"
              onerror="this.parentElement.innerHTML='<div style=\'padding:40px;text-align:center;\'><i class=\'fas fa-image\' style=\'color:rgba(255,255,255,0.15);font-size:2rem;\'></i></div>'"/>
            <div style="position:absolute;bottom:8px;right:10px;background:rgba(0,0,0,0.55);border:1px solid rgba(0,200,255,0.2);padding:3px 10px;border-radius:20px;font-size:0.62rem;color:rgba(0,200,255,0.85);display:flex;align-items:center;gap:5px;pointer-events:none;">
              <i class="fas fa-expand-alt"></i>Click to expand
            </div>
          </div>`;
        }).join('')}
      </div>`;
    }

    // ── Other files list ──
    if (others.length) {
      if (images.length) html += `<div style="height:1px;background:rgba(255,255,255,0.05);margin:4px 0 12px;"></div>`;
      html += `<div style="font-size:0.6rem;text-transform:uppercase;letter-spacing:1.2px;color:rgba(255,255,255,0.22);margin-bottom:9px;padding:0 2px;display:flex;align-items:center;gap:6px;">
        <i class="fas fa-paperclip" style="color:rgba(255,102,102,0.55);"></i>Files & Links
      </div>`;
      html += others.map(d => {
        const f = d; // plain object
        const isPDF  = f.fileType === 'PDF';
        const iconCls = isPDF ? 'fas fa-file-pdf' : 'fas fa-link';
        const iconClr = isPDF ? '#ff6666' : '#00ccff';
        const bgClr   = isPDF ? 'rgba(255,68,68,0.07)' : 'rgba(0,200,255,0.06)';
        const brClr   = isPDF ? 'rgba(255,68,68,0.16)' : 'rgba(0,200,255,0.14)';
        return `<div class="file-row" onclick="window.open('${f.url}','_blank')" style="margin-bottom:7px;">
          <div style="width:38px;height:38px;border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:1rem;background:${bgClr};border:1px solid ${brClr};color:${iconClr};flex-shrink:0;">
            <i class="${iconCls}"></i>
          </div>
          <div style="min-width:0;flex:1;">
            <div class="file-name">${f.name}</div>
            <div class="file-meta">${f.fileType} · Click to open</div>
          </div>
          <i class="fas fa-external-link-alt" style="color:rgba(255,255,255,0.15);font-size:0.78rem;flex-shrink:0;"></i>
        </div>`;
      }).join('');
    }

    listEl.innerHTML = html;
  } catch(e) { console.error('renderExamFiles:',e); }
}

// Image lightbox for exam images
window._imgLightbox = function(docId) {
  const img = document.getElementById('efimg-' + docId);
  if (!img) return;
  const src = img.src;
  const overlay = document.createElement('div');
  overlay.id = 'img-lightbox-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.93);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;animation:fadeIn 0.2s ease;';
  overlay.innerHTML = `
    <button onclick="document.getElementById('img-lightbox-overlay').remove()" style="position:absolute;top:16px;right:18px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:#fff;width:38px;height:38px;border-radius:50%;font-size:1rem;cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:1;">
      <i class="fas fa-times"></i>
    </button>
    <img src="${src}" style="max-width:100%;max-height:90vh;border-radius:14px;box-shadow:0 25px 80px rgba(0,0,0,0.9);object-fit:contain;cursor:zoom-out;" onclick="this.closest('#img-lightbox-overlay').remove()"/>
  `;
  // Close on background click
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  // Close on ESC
  const escHandler = e => { if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', escHandler); } };
  document.addEventListener('keydown', escHandler);
};

// ========== ADMIN FUNCTIONS ==========
// ========== LINK TYPE DETECTOR ==========
function getLinkMeta(url) {
  const u = url.toLowerCase();
  if (u.includes('youtube.com') || u.includes('youtu.be'))
    return { icon:'fab fa-youtube',         color:'#ff0000', label:'YouTube'      };
  if (u.includes('drive.google.com'))
    return { icon:'fab fa-google-drive',     color:'#1da462', label:'Google Drive' };
  if (u.includes('docs.google.com/document'))
    return { icon:'fas fa-file-word',        color:'#4285f4', label:'Google Docs'  };
  if (u.includes('docs.google.com/spreadsheet'))
    return { icon:'fas fa-file-excel',       color:'#0f9d58', label:'Google Sheets'};
  if (u.includes('docs.google.com/presentation'))
    return { icon:'fas fa-file-powerpoint',  color:'#f4b400', label:'Google Slides'};
  if (u.includes('forms.google.com') || u.includes('docs.google.com/forms'))
    return { icon:'fab fa-wpforms',          color:'#9c27b0', label:'Google Forms' };
  if (u.includes('github.com'))
    return { icon:'fab fa-github',           color:'#fff',    label:'GitHub'       };
  if (u.includes('t.me') || u.includes('telegram'))
    return { icon:'fab fa-telegram-plane',   color:'#0088cc', label:'Telegram'     };
  if (u.includes('whatsapp.com') || u.includes('wa.me'))
    return { icon:'fab fa-whatsapp',         color:'#25d366', label:'WhatsApp'     };
  if (u.includes('facebook.com') || u.includes('fb.com'))
    return { icon:'fab fa-facebook',         color:'#1877f2', label:'Facebook'     };
  if (u.includes('instagram.com'))
    return { icon:'fab fa-instagram',        color:'#e1306c', label:'Instagram'    };
  if (u.includes('twitter.com') || u.includes('x.com'))
    return { icon:'fab fa-twitter',          color:'#1da1f2', label:'Twitter / X'  };
  if (u.includes('linkedin.com'))
    return { icon:'fab fa-linkedin',         color:'#0077b5', label:'LinkedIn'     };
  if (u.includes('notion.so') || u.includes('notion.site'))
    return { icon:'fas fa-book-open',        color:'#fff',    label:'Notion'       };
  if (u.includes('trello.com'))
    return { icon:'fab fa-trello',           color:'#0052cc', label:'Trello'       };
  if (u.includes('figma.com'))
    return { icon:'fab fa-figma',            color:'#f24e1e', label:'Figma'        };
  if (u.includes('dropbox.com'))
    return { icon:'fab fa-dropbox',          color:'#0061ff', label:'Dropbox'      };
  if (u.includes('onedrive') || u.includes('1drv.ms') || u.includes('sharepoint.com'))
    return { icon:'fab fa-microsoft',        color:'#0078d4', label:'OneDrive'     };
  if (u.endsWith('.pdf') || u.includes('/pdf') || u.includes('pdf?'))
    return { icon:'fas fa-file-pdf',         color:'#ff6666', label:'PDF File'     };
  if (u.endsWith('.zip') || u.endsWith('.rar'))
    return { icon:'fas fa-file-archive',     color:'#ffcc00', label:'Archive'      };
  if (u.endsWith('.mp4') || u.endsWith('.mkv') || u.endsWith('.avi'))
    return { icon:'fas fa-file-video',       color:'#ff9f43', label:'Video'        };
  // default
  return { icon:'fas fa-link',               color:'#00ffff', label:'Link'         };
}

// ========== ADMIN LINKS (per subject) ==========
window.addSubjectLink = async function() {
  const subID   = document.getElementById('adm-link-sub').value;
  const name    = document.getElementById('adm-link-name').value.trim();
  const url     = document.getElementById('adm-link-url').value.trim();
  if (!subID) return Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Choose a subject first', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
  if (!name || !url) return Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Enter both name and URL', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
  const fullUrl = url.startsWith('http') ? url : 'https://' + url;
  const newLink = { id: Date.now().toString(), name, url: fullUrl };
  try {
    const ref  = doc(db, 'subjects', subID);
    const snap = await getDoc(ref);
    const existing = snap.exists() ? (snap.data().links || []) : [];
    await setDoc(ref, { links: [...existing, newLink] }, { merge: true });
    _invalidateLinksCache();
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    document.getElementById('adm-link-name').value = '';
    document.getElementById('adm-link-url').value  = '';
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Link added!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    window.loadAdminLinks && window.loadAdminLinks();
  } catch(e) { swalError('Error: '+e.message); }
};

window.deleteSubjectLink = async function(subID, linkId) {
  const result = await Swal.fire({
    title: '<span style="color:#ff4444;font-size:1rem;">Delete Link?</span>',
    html: '<p style="color:rgba(255,255,255,0.5);font-size:0.82rem;">This will remove the link immediately.</p>',
    background: '#0a0a0a', color: '#fff',
    showCancelButton: true,
    confirmButtonText: '<i class="fas fa-trash-alt"></i> Delete',
    confirmButtonColor: '#ff4444',
    cancelButtonText: 'Cancel',
    cancelButtonColor: 'rgba(255,255,255,0.08)',
    reverseButtons: true,
  });
  if (!result.isConfirmed) return;
  try {
    const ref  = doc(db, 'subjects', subID);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const links = (snap.data().links || []).filter(l => l.id !== linkId);
    await setDoc(ref, { links }, { merge: true });
    _invalidateLinksCache();
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Link deleted', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    window.loadAdminLinks && window.loadAdminLinks();
  } catch(e) {
    Swal.fire({ toast:true, position:'top-start', icon:'error', title:'Error: ' + e.message, showConfirmButton:false, timer:3000, background:'#111', color:'#fff' });
  }
};

window.loadAdminLinks = async function() {
  const listEl = document.getElementById('admin-links-list');
  if (!listEl) return;
  // ── CACHE: skip refetch if data is fresh (< 45s old) ──
  const now = Date.now();
  if (window._adminLinksCache && (now - window._adminLinksCache.ts) < 45_000) {
    listEl.innerHTML = window._adminLinksCache.html;
    return;
  }
  try {
    const rows = [];
    // ── PERF: parallel reads instead of sequential await in loop ──
    const entries = Object.entries(SUBJECTS);
    const snaps = await Promise.all(entries.map(([id]) => getDoc(doc(db, 'subjects', id))));
    for (let _i = 0; _i < entries.length; _i++) {
      const [id, sub] = entries[_i];
      const snap = snaps[_i];
      const links = snap.exists() ? (snap.data().links || []) : [];
      if (links.length) {
        rows.push(`<div style="margin-bottom:12px;"><div style="font-size:0.72rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.32);margin-bottom:5px;display:flex;align-items:center;gap:6px;">${renderSubjectIcon(sub.icon,sub.color,'0.75rem')} ${sub.name}</div>`);
        links.forEach(l => {
          const meta = getLinkMeta(l.url);
          rows.push(`<div style="display:flex;align-items:center;gap:10px;padding:7px 11px;background:rgba(0,255,255,0.04);border:1px solid rgba(0,255,255,0.1);border-radius:8px;margin-bottom:4px;">
            <i class="${meta.icon}" style="color:${meta.color};font-size:1rem;flex-shrink:0;width:18px;text-align:center;"></i>
            <div style="flex:1;min-width:0;">
              <div style="font-size:0.82rem;font-weight:600;">${l.name}</div>
              <div style="font-size:0.65rem;color:rgba(255,255,255,0.3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;">${l.url}</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-shrink:0;">
              <a href="${l.url}" target="_blank" style="color:#00ffff;font-size:0.75rem;"><i class="fas fa-external-link-alt"></i></a>
              <i class="fas fa-trash-alt" onclick="deleteSubjectLink('${id}','${l.id}')" style="color:#ff4444;cursor:pointer;font-size:0.78rem;"></i>
            </div>
          </div>`);
        });
        rows.push('</div>');
      }
    }
    const html = rows.length ? rows.join('') : '<p style="color:rgba(255,255,255,0.28);font-size:0.8rem;">No custom links added yet.</p>';
    listEl.innerHTML = html;
    window._adminLinksCache = { html, ts: Date.now() };
  } catch(e) { listEl.innerHTML = '<p style="color:#ff4444;">Error: ' + e.message + '</p>'; }
};
// ── Invalidate links cache after mutation ──
function _invalidateLinksCache() { window._adminLinksCache = null; }

// ========== PLAYLIST LINKS ==========
// ── Single video toggle ──
let _plSingleMode = false;
window.toggleSingleVideo = function() {
  _plSingleMode = !_plSingleMode;
  const toggle  = document.getElementById('adm-pl-single-toggle');
  const knob    = document.getElementById('adm-pl-single-knob');
  const rangeRow  = document.getElementById('adm-pl-range-row');
  const singleRow = document.getElementById('adm-pl-single-row2');
  const label   = document.querySelector('#adm-pl-single-row span');
  if (_plSingleMode) {
    toggle.style.background = 'rgba(255,107,53,0.45)';
    toggle.style.borderColor = 'rgba(255,107,53,0.8)';
    knob.style.background = '#ff6b35';
    knob.style.left = '17px';
    rangeRow.style.display  = 'none';
    singleRow.style.display = 'block';
    if (label) label.style.color = '#ff8a5b';
    var urlField=document.getElementById('adm-pl-url'); if(urlField) urlField.style.display='block';
  } else {
    toggle.style.background = 'rgba(255,255,255,0.1)';
    toggle.style.borderColor = 'rgba(255,107,53,0.3)';
    knob.style.background = 'rgba(255,255,255,0.4)';
    knob.style.left = '1px';
    rangeRow.style.display  = 'flex';
    singleRow.style.display = 'none';
    if (label) label.style.color = 'rgba(255,255,255,0.5)';
    var urlField=document.getElementById('adm-pl-url'); if(urlField) urlField.style.display='none';
  }
};

window.addPlaylistLink = async function() {
  const subId = document.getElementById('adm-pl-sub').value;
  const title = document.getElementById('adm-pl-title').value.trim();
  if (!subId) return Swal.fire({toast:true,position:'top-start',icon:'warning',title:'Choose a subject',showConfirmButton:false,timer:2200,background:'#111',color:'#fff'});
  if (!title) return Swal.fire({toast:true,position:'top-start',icon:'warning',title:'Enter a title (e.g. Chapter 1)',showConfirmButton:false,timer:2200,background:'#111',color:'#fff'});
  let from=null,to=null,single=null,videos=[],mainUrl='';
  if (_plSingleMode) {
    const url=(document.getElementById('adm-pl-url')||{value:''}).value.trim();
    if (!url) return Swal.fire({toast:true,position:'top-start',icon:'warning',title:'Enter a URL',showConfirmButton:false,timer:2200,background:'#111',color:'#fff'});
    single=parseInt(document.getElementById('adm-pl-single-num').value,10);
    if (!single||single<1) return Swal.fire({toast:true,position:'top-start',icon:'warning',title:'Enter a valid video number',showConfirmButton:false,timer:2200,background:'#111',color:'#fff'});
    mainUrl=url.startsWith('http')?url:'https://'+url;
  } else {
    from=parseInt(document.getElementById('adm-pl-from').value,10);
    to=parseInt(document.getElementById('adm-pl-to').value,10);
    if (!from||!to||from<1||to<1) return Swal.fire({toast:true,position:'top-start',icon:'warning',title:'Enter valid video numbers',showConfirmButton:false,timer:2200,background:'#111',color:'#fff'});
    if (from>to) return Swal.fire({toast:true,position:'top-start',icon:'warning',title:'From must be ≤ To',showConfirmButton:false,timer:2200,background:'#111',color:'#fff'});
    for (let n=from;n<=to;n++){const el=document.getElementById('adm-pl-vid-'+n),u=el?el.value.trim():'';if(u)videos.push({num:n,url:u.startsWith('http')?u:'https://'+u});}
    if (!videos.length) return Swal.fire({toast:true,position:'top-start',icon:'warning',title:'Enter at least one video URL',showConfirmButton:false,timer:2200,background:'#111',color:'#fff'});
    mainUrl=videos[0].url;
  }
  const _puRaw=(document.getElementById('adm-pl-playlist-url')||{value:''}).value.trim();
  const _pUrl=_puRaw?(_puRaw.startsWith('http')?_puRaw:'https://'+_puRaw):'';
  const newLink={id:Date.now().toString(),title,url:mainUrl};
  if (_pUrl) newLink.playlistUrl=_pUrl;
  if (_plSingleMode){newLink.single=single;}else{newLink.from=from;newLink.to=to;newLink.videos=videos;}
  try {
    const ref=doc(db,'subjects',subId),snap=await getDoc(ref);
    const existing=snap.exists()?(snap.data().playlistLinks||[]):[];
    await setDoc(ref,{playlistLinks:[...existing,newLink]},{merge:true});
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    document.getElementById('adm-pl-title').value='';
    document.getElementById('adm-pl-from').value='';
    document.getElementById('adm-pl-to').value='';
    const urlEl=document.getElementById('adm-pl-url');if(urlEl)urlEl.value='';
    const sn=document.getElementById('adm-pl-single-num');if(sn)sn.value='';
    const vf=document.getElementById('adm-pl-video-fields');if(vf)vf.innerHTML='';
    const _puf=document.getElementById('adm-pl-playlist-url');if(_puf)_puf.value='';
    Swal.fire({toast:true,position:'top-start',icon:'success',title:'Video link added!',showConfirmButton:false,timer:1800,background:'#111',color:'#0f0'});
    window.loadAdminPlaylist&&window.loadAdminPlaylist();
  } catch(e){Swal.fire({toast:true,position:'top-start',icon:'error',title:'Error: '+e.message,showConfirmButton:false,timer:2800,background:'#111',color:'#fff'});}
};

window.deletePlaylistLink = async function(subId, linkId) {
  try {
    const ref  = doc(db, 'subjects', subId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const links = (snap.data().playlistLinks || []).filter(l => l.id !== linkId);
    await setDoc(ref, { playlistLinks: links }, { merge: true });
    window.loadAdminPlaylist && window.loadAdminPlaylist();
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
  } catch(e) { console.error(e); }
};

window.loadAdminPlaylist = async function() {
  const listEl = document.getElementById('admin-playlist-list');
  const subSel = document.getElementById('adm-pl-view-sub');
  if (!listEl) return;
  const pane = document.getElementById('tp-playlist');
  if (pane && !pane.classList.contains('active')) return;
  const filterId = subSel ? subSel.value : '';
  listEl.innerHTML = '<div style="color:rgba(255,255,255,0.3);font-size:0.8rem;padding:10px 0;">Loading...</div>';
  try {
    const rows = [];
    const subjects = filterId
      ? (SUBJECTS[filterId] ? { [filterId]: SUBJECTS[filterId] } : {})
      : SUBJECTS;
    for (const [id, sub] of Object.entries(subjects)) {
      const snap  = await getDoc(doc(db, 'subjects', id));
      const links = snap.exists() ? (snap.data().playlistLinks || []) : [];
      if (links.length) {
        rows.push(`<div style="margin-bottom:13px;"><div style="font-size:0.7rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,107,53,0.6);margin-bottom:5px;font-weight:700;display:flex;align-items:center;gap:6px;">${renderSubjectIcon(sub.icon,sub.color,'0.75rem')} ${sub.name}</div>`);
        links.forEach(l => {
          const meta = getLinkMeta(l.url);
          // Build range label
          let rangeLabel;
          if (l.single)        rangeLabel = `Video ${l.single}`;
          else if (l.from && l.to) rangeLabel = `Video ${l.from} → ${l.to}`;
          else                 rangeLabel = l.label || 'Link';
          const titleStr = l.title ? `<div style="font-size:0.82rem;font-weight:700;color:#fff;margin-bottom:1px;">${l.title}</div>` : '';
          rows.push(`<div style="display:flex;align-items:center;gap:10px;padding:8px 11px;background:rgba(255,107,53,0.05);border:1px solid rgba(255,107,53,0.14);border-radius:9px;margin-bottom:5px;">
            <i class="${meta.icon}" style="color:${meta.color};font-size:1rem;flex-shrink:0;width:18px;text-align:center;"></i>
            <div style="flex:1;min-width:0;">
              ${titleStr}
              <div style="font-size:0.75rem;font-weight:700;color:#ff8a5b;">${rangeLabel}</div>
              <div style="font-size:0.65rem;color:rgba(255,255,255,0.28);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:200px;">${l.url}</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-shrink:0;">
              <a href="${l.url}" target="_blank" style="color:#ff8a5b;font-size:0.75rem;"><i class="fas fa-external-link-alt"></i></a>
              <i class="fas fa-pen" onclick="window.editPlaylistLink('${id}','${l.id}')" style="color:#00ccff;cursor:pointer;font-size:0.78rem;" title="Edit"></i>
              <i class="fas fa-trash-alt" onclick="deletePlaylistLink('${id}','${l.id}')" style="color:#ff4444;cursor:pointer;font-size:0.78rem;"></i>
            </div>
          </div>`);
        });
        rows.push('</div>');
      }
    }
    listEl.innerHTML = rows.length
      ? rows.join('')
      : `<p style="color:rgba(255,255,255,0.28);font-size:0.8rem;">${filterId ? 'No video links for this subject yet.' : 'No video links added yet.'}</p>`;
  } catch(e) { listEl.innerHTML = '<p style="color:#ff4444;">Error: ' + e.message + '</p>'; }
};


window.addTAGroup = async function() {
  const name    = document.getElementById('adm-ta-name').value.trim();
  const subject = document.getElementById('adm-ta-subject').value.trim();
  const link    = document.getElementById('adm-ta-link').value.trim();
  if (!name || !link) return Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Enter TA name and WhatsApp link', showConfirmButton:false, timer:2500, background:'#111', color:'#fff' });
  const fullLink = link.startsWith('http') ? link : 'https://' + link;
  const newTA = { id: Date.now().toString(), name, subject: subject || '', link: fullLink };
  try {
    const ref  = doc(db, 'config', 'taGroups');
    const snap = await getDoc(ref);
    const existing = snap.exists() ? (snap.data().list || []) : [];
    await setDoc(ref, { list: [...existing, newTA] }, { merge: true });
    document.getElementById('adm-ta-name').value    = '';
    document.getElementById('adm-ta-subject').value = '';
    document.getElementById('adm-ta-link').value    = '';
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'TA Group added!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    window.loadAdminTAGroups();
    window._taLoaded = false; window.loadTASidebar(true);
  } catch(e) { swalError('Error: '+e.message); }
};

window.deleteTAGroup = async function(taId) {
  const result = await Swal.fire({
    title: '<span style="color:#ff4444;font-size:1rem;">Remove TA Group?</span>',
    html: '<p style="color:rgba(255,255,255,0.5);font-size:0.82rem;">This will remove the group link immediately.</p>',
    background: '#0a0a0a', color: '#fff',
    showCancelButton: true,
    confirmButtonText: '<i class="fas fa-trash-alt"></i> Remove',
    confirmButtonColor: '#ff4444',
    cancelButtonText: 'Cancel',
    cancelButtonColor: 'rgba(255,255,255,0.08)',
    reverseButtons: true,
  });
  if (!result.isConfirmed) return;
  try {
    const ref  = doc(db, 'config', 'taGroups');
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const list = (snap.data().list || []).filter(t => t.id !== taId);
    await setDoc(ref, { list }, { merge: true });
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Removed', showConfirmButton:false, timer:1500, background:'#111', color:'#fff' });
    window.loadAdminTAGroups();
    window._taLoaded = false; window.loadTASidebar(true);
  } catch(e) { swalError('Error: '+e.message); }
};

window.loadAdminTAGroups = async function() {
  const listEl = document.getElementById('admin-ta-list');
  if (!listEl) return;
  try {
    const snap = await getDoc(doc(db, 'config', 'taGroups'));
    const list = snap.exists() ? (snap.data().list || []) : [];
    if (!list.length) {
      listEl.innerHTML = '<p style="color:rgba(255,255,255,0.28);font-size:0.8rem;">No TA groups added yet.</p>';
      return;
    }
    listEl.innerHTML = list.map(t => {
      const isTelegram = t.link && t.link.includes('t.me');
      const isWhatsApp = t.link && (t.link.includes('whatsapp.com') || t.link.includes('wa.me'));
      const isFacebook = t.link && (t.link.includes('facebook.com') || t.link.includes('fb.com') || t.link.includes('fb.me'));
      const taIcon  = isTelegram ? 'fab fa-telegram-plane' : isWhatsApp ? 'fab fa-whatsapp' : isFacebook ? 'fab fa-facebook' : 'fas fa-link';
      const taColor = isTelegram ? '#0088cc' : isWhatsApp ? '#25d366' : isFacebook ? '#1877f2' : '#aaa';
      const taBg    = isTelegram ? 'rgba(0,136,204,0.05)' : isWhatsApp ? 'rgba(37,211,102,0.05)' : isFacebook ? 'rgba(24,119,242,0.05)' : 'rgba(255,255,255,0.04)';
      const taBorder= isTelegram ? 'rgba(0,136,204,0.15)' : isWhatsApp ? 'rgba(37,211,102,0.15)' : isFacebook ? 'rgba(24,119,242,0.15)' : 'rgba(255,255,255,0.08)';
      return `
      <div style="display:flex;align-items:center;gap:10px;padding:9px 12px;background:${taBg};border:1px solid ${taBorder};border-radius:10px;margin-bottom:6px;">
        <i class="${taIcon}" style="color:${taColor};font-size:1.1rem;flex-shrink:0;"></i>
        <div style="flex:1;min-width:0;">
          <div style="font-size:0.84rem;font-weight:700;color:#fff;">${t.name}</div>
          ${t.subject ? `<div style="font-size:0.68rem;color:rgba(255,255,255,0.35);margin-top:1px;">${t.subject}</div>` : ''}
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-shrink:0;">
          <a href="${t.link}" target="_blank" style="color:${taColor};font-size:0.78rem;"><i class="fas fa-external-link-alt"></i></a>
          <i class="fas fa-trash-alt" onclick="deleteTAGroup('${t.id}')" style="color:#ff4444;cursor:pointer;font-size:0.78rem;"></i>
        </div>
      </div>`;
    }).join('');
  } catch(e) { listEl.innerHTML = '<p style="color:#ff4444;">Error: ' + e.message + '</p>'; }
};

// Load TA groups into page section
window._taGroupsLoaded = false;
window._taLoaded = false;
// 3D Tilt effect for subject cards
function apply3DTilt(cards) {
  cards.forEach(card => {
    if (card._tiltBound) return; // avoid duplicate listeners
    card._tiltBound = true;
    let _tiltRAF = null;
    card.addEventListener('mousemove', e => {
      if (_tiltRAF) return; // skip if frame already queued (throttle to 60fps)
      _tiltRAF = requestAnimationFrame(() => {
        _tiltRAF = null;
        const r = card.getBoundingClientRect();
        const rotX = ((e.clientY - r.top  - r.height/2) / r.height) * -7;
        const rotY = ((e.clientX - r.left - r.width/2)  / r.width)  *  7;
        card.style.transition = 'transform 0.06s ease';
        card.style.transform  = `perspective(600px) rotateX(${rotX}deg) rotateY(${rotY}deg) translateY(-3px)`;
      });
    });
    card.addEventListener('mouseleave', () => {
      card.style.transition = 'transform 0.25s cubic-bezier(0.34,1.56,0.64,1)';
      card.style.transform  = '';
    });
  });
}

window.loadTASidebar = async function(forceReload = false) {
  try {
    let list;
    // PERF: use prefetched data if available (no Firestore round-trip)
    if (!forceReload && window._taGroupsPrefetched !== undefined) {
      list = window._taGroupsPrefetched;
    } else {
      const snap = await getDoc(doc(db, 'config', 'taGroups'));
      list = snap.exists() ? (snap.data().list || []) : [];
      window._taGroupsPrefetched = list;
    }

    const pageEl = document.getElementById('tagroups-page-list');
    // Skip re-render if already loaded and not forced (prevents double animation)
    if (pageEl && window._taLoaded && !forceReload && pageEl.querySelector('.ta-card-new')) return;
    window._taLoaded = true;
    if (pageEl) {
      if (!list.length) {
        pageEl.innerHTML = `<div style="color:rgba(255,255,255,0.28);font-size:0.82rem;padding:60px;text-align:center;grid-column:1/-1;">
          <i class="fas fa-chalkboard-teacher" style="font-size:2rem;display:block;margin-bottom:12px;color:#25d366;opacity:0.3;"></i>No TA groups added yet.</div>`;
      } else {
        // ── PERF: Build HTML string once, inject once — zero per-card JS hover overhead ──
        // Hover effects handled by CSS (.ta-card-new:hover) not inline onmouseover/onmouseout
        pageEl.innerHTML = list.map((t, i) => {
          const isTelegram = t.link && t.link.includes('t.me');
          const isWhatsApp = t.link && (t.link.includes('whatsapp.com') || t.link.includes('wa.me'));
          const isFacebook = t.link && (t.link.includes('facebook.com') || t.link.includes('fb.com') || t.link.includes('fb.me'));

          const icon    = isTelegram ? 'fab fa-telegram-plane' : isWhatsApp ? 'fab fa-whatsapp' : isFacebook ? 'fab fa-facebook' : 'fas fa-link';
          const color   = isTelegram ? '#29b6f6' : isWhatsApp ? '#25d366' : isFacebook ? '#1877f2' : '#aaa';
          const delay   = (i * 0.06).toFixed(2);

          // Extract sections from subject string (e.g. "Computer Architecture - S17, S19")
          const subParts  = t.subject ? t.subject.split(' - ') : [];
          const subName   = subParts[0] || t.subject || '';
          const sections  = subParts[1] ? subParts[1].split(',').map(s => s.trim()) : [];

          // Use CSS custom properties — browser applies hover via stylesheet, zero JS cost
          return `
          <a href="${t.link}" target="_blank" class="ta-card-new" style="
            --ta-color:${color};
            animation-delay:${Math.min(delay,0.3)}s;
            content-visibility:auto;
            contain-intrinsic-size:0 180px;
          ">
            <!-- Top accent line -->
            <div class="ta-accent-line"></div>
            <!-- Corner glow -->
            <div class="ta-corner-glow"></div>

            <div style="display:flex;align-items:flex-start;gap:15px;">
              <div class="ta-icon-wrap">
                <i class="${icon}" style="font-size:1.5rem;"></i>
              </div>
              <div style="flex:1;min-width:0;">
                <div style="font-size:0.95rem;font-weight:800;color:#fff;letter-spacing:0.2px;margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${t.name}</div>
                ${subName ? `<div style="font-size:0.72rem;font-weight:600;margin-bottom:8px;opacity:0.85;">${subName}</div>` : ''}
                ${sections.length ? `
                <div style="display:flex;flex-wrap:wrap;gap:4px;">
                  ${sections.map(s => `<span class="ta-section-badge">${s}</span>`).join('')}
                </div>` : ''}
              </div>
            </div>
            <div class="ta-bottom-row">
              <div style="display:flex;align-items:center;gap:6px;">
                <div class="ta-pulse-dot"></div>
                <span style="font-size:0.68rem;color:rgba(255,255,255,0.4);font-weight:500;">Active group</span>
              </div>
              <span class="ta-join-btn">Join →</span>
            </div>
          </a>`;
        }).join('');

        // ── PERF: One delegated mousemove listener on the grid — not one per card ──
        if (!pageEl._tiltDelegated) {
          pageEl._tiltDelegated = true;
          pageEl.addEventListener('mousemove', e => {
            const card = e.target.closest('.ta-card-new');
            if (!card) return;
            const r = card.getBoundingClientRect();
            const rotX = ((e.clientY - r.top  - r.height/2) / r.height) * -7;
            const rotY = ((e.clientX - r.left - r.width/2)  / r.width)  *  7;
            card.style.transform = `perspective(600px) rotateX(${rotX}deg) rotateY(${rotY}deg) translateY(-6px) scale(1.02)`;
          }, { passive: true });
          pageEl.addEventListener('mouseleave', e => {
            const card = e.target.closest?.('.ta-card-new');
            // Reset all cards on grid leave
            pageEl.querySelectorAll('.ta-card-new').forEach(c => { c.style.transform = ''; });
          }, { passive: true });
          // Per-card mouseleave for clean reset
          pageEl.addEventListener('mouseout', e => {
            const card = e.target.closest('.ta-card-new');
            if (card && !card.contains(e.relatedTarget)) card.style.transform = '';
          }, { passive: true });
        }
      }
    }
  } catch(e) { console.warn('loadTASidebar:', e.message); }
};

window.saveAdminData = async function() {
  const id   = document.getElementById('adm-sub').value;
  const prof  = document.getElementById('adm-prof').value;
  const profC = document.getElementById('adm-prof-contact').value;
  const prog  = document.getElementById('adm-prog').value;
  const tn    = document.getElementById('adm-tname').value;
  const tl    = document.getElementById('adm-tlink').value;
  if (!id) return swalWarn('Please select a subject!');
  const ref = doc(db,'subjects',id);
  const updates = {};
  if (prof)  updates.professor  = prof;
  if (profC) updates.profContact = profC;
  if (prog)  updates.progress   = prog;
  try {
    if (Object.keys(updates).length) await setDoc(ref, updates, { merge:true });
    if (tn && tl) await updateDoc(ref, { tasks: arrayUnion({ name:tn, link:tl }) });
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Subject updated!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    ['adm-prog','adm-tname','adm-tlink','adm-prof','adm-prof-contact'].forEach(i => { const el=document.getElementById(i); if(el) el.value=''; });
  } catch(e) { swalError('❌ '+e.message); }
};

window.clearSubTasks = async function() {
  const id = document.getElementById('adm-sub').value;
  if (!id) return swalWarn('Select a subject first');
  if (!(await swalConfirm('Delete Tasks', 'Delete all tasks for this subject?'))) return;
  await setDoc(doc(db,'subjects',id), { tasks:[] }, { merge:true });
  window._invalidateSubjectsCache && window._invalidateSubjectsCache();
  Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Tasks cleared!', showConfirmButton:false, timer:1500, background:'#111', color:'#fff' });
};

// ========== ADMIN PDF MANAGEMENT (Google Drive / URL Link) ==========
window.addSubjectPDF = async function() {
  const subID = document.getElementById('adm-pdf-sub').value;
  const name  = document.getElementById('adm-pdf-name').value.trim();
  const url   = document.getElementById('adm-pdf-url').value.trim();
  const type  = document.getElementById('adm-pdf-type').value;
  if (!subID) return Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Choose a subject first', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
  if (!name || !url) return Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Enter both name and URL', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
  const fullUrl = url.startsWith('http') ? url : 'https://' + url;
  const newPDF  = { id: Date.now().toString(), name, url: fullUrl, type };
  try {
    const ref  = doc(db, 'subjects', subID);
    const snap = await getDoc(ref);
    await setDoc(ref, { pdfs: [...(snap.exists() ? snap.data().pdfs || [] : []), newPDF] }, { merge: true });
    document.getElementById('adm-pdf-name').value = '';
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    document.getElementById('adm-pdf-url').value  = '';
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'PDF link added!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    window.loadAdminPDFs && window.loadAdminPDFs();
  } catch(e) { swalError('Error: '+e.message); }
};

window.deleteSubjectPDF = async function(subID, pdfId) {
  const result = await Swal.fire({
    title: '<span style="color:#ff4444;font-size:1rem;">Delete PDF?</span>',
    html: '<p style="color:rgba(255,255,255,0.5);font-size:0.82rem;">This will remove the link immediately.</p>',
    background: '#0a0a0a', color: '#fff',
    showCancelButton: true,
    confirmButtonText: '<i class="fas fa-trash-alt"></i> Delete',
    confirmButtonColor: '#ff4444',
    cancelButtonText: 'Cancel',
    cancelButtonColor: 'rgba(255,255,255,0.08)',
    reverseButtons: true,
  });
  if (!result.isConfirmed) return;
  try {
    const ref  = doc(db, 'subjects', subID);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await setDoc(ref, { pdfs: (snap.data().pdfs || []).filter(p => p.id !== pdfId) }, { merge: true });
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'PDF removed', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    window.loadAdminPDFs && window.loadAdminPDFs();
  } catch(e) { swalError('Error: '+e.message); }
};

window.clearAllPDFs = async function() {
  const id = document.getElementById('adm-pdf-sub').value;
  if (!id) return Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Select a subject first', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
  if (!(await swalConfirm('Clear PDFs', 'Delete ALL PDFs for this subject?'))) return;
  try {
    await setDoc(doc(db, 'subjects', id), { pdfs: [] }, { merge: true });
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'All PDFs cleared!', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
    window.loadAdminPDFs && window.loadAdminPDFs();
  } catch(e) { swalError('Error: '+e.message); }
};

window.loadAdminPDFs = async function() {
  const listEl = document.getElementById('admin-pdfs-list');
  if (!listEl) return;
  try {
    const subID = document.getElementById('adm-pdf-sub').value;
    if (!subID) { listEl.innerHTML = '<p style="color:rgba(255,255,255,0.28);font-size:0.8rem;">Select a subject to view its PDFs.</p>'; return; }
    const snap = await getDoc(doc(db, 'subjects', subID));
    const pdfs = snap.exists() ? (snap.data().pdfs || []) : [];
    if (!pdfs.length) { listEl.innerHTML = '<p style="color:rgba(255,255,255,0.28);font-size:0.8rem;">No PDFs added yet.</p>'; return; }
    const typeLabel = { summary: '📑 Summary', lecture: '📖 Lecture', '': '📄 File' };
    const typeColor = { summary: '#ffcc00', lecture: '#00ffff', '': '#ff6666' };
    listEl.innerHTML = pdfs.map(p => {
      const tLabel = typeLabel[p.type||''] || '📄 File';
      const tColor = typeColor[p.type||''] || '#ff6666';
      return `<div style="display:flex;align-items:center;gap:10px;padding:9px 11px;background:rgba(255,102,102,0.04);border:1px solid rgba(255,102,102,0.12);border-radius:8px;margin-bottom:5px;">
        <i class="fas fa-file-pdf" style="color:#ff6666;font-size:1.1rem;flex-shrink:0;"></i>
        <div style="flex:1;min-width:0;">
          <div style="font-size:0.83rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${p.name}</div>
          <span style="color:${tColor};font-size:0.65rem;font-weight:600;">${tLabel}</span>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-shrink:0;">
          <a href="${p.url}" target="_blank" style="color:#00ffff;font-size:0.75rem;" title="Open"><i class="fas fa-external-link-alt"></i></a>
          <i class="fas fa-trash-alt" onclick="deleteSubjectPDF('${subID}','${p.id}')" style="color:#ff4444;cursor:pointer;font-size:0.78rem;" title="Delete"></i>
        </div>
      </div>`;
    }).join('');
  } catch(e) { listEl.innerHTML = '<p style="color:#ff4444;">Error: ' + e.message + '</p>'; }
};

window.loadSubjectData = async function(subID) {
  if (!subID) return;
  try {
    const snap = await getDoc(doc(db,'subjects',subID));
    if (snap.exists()) {
      const d = snap.data();
      const p=document.getElementById('adm-prog'); if(p) p.value=d.progress||'';
      const r=document.getElementById('adm-prof'); if(r) r.value=d.professor||'';
      const c=document.getElementById('adm-prof-contact'); if(c) c.value=d.profContact||'';
    }
  } catch(e) { console.error(e); }
};

window.saveProfUpdate = async function() {
  const subID = document.getElementById('adm-update-sub').value;
  const msg   = document.getElementById('adm-update-msg').value.trim();
  if (!subID) return swalWarn('Select a subject!');
  if (!msg)   return swalWarn('Write a message!');
  const now = new Date().toLocaleString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  try {
    try { await updateDoc(doc(db,'subjects',subID), { updates: arrayUnion({text:msg, time:now}) }); }
    catch { await setDoc(doc(db,'subjects',subID), { updates:[{text:msg,time:now}] }, {merge:true}); }
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Update published!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    const el=document.getElementById('adm-update-msg'); if(el) el.value='';
  } catch(e) { swalError('Error: '+e.message); }
};

window.addProject = async function() {
  const subID = document.getElementById('adm-proj-sub').value;
  const name  = document.getElementById('adm-proj-name').value.trim();
  const link  = document.getElementById('adm-proj-link').value.trim();
  if (!subID) return swalWarn('Select a subject!');
  if (!name)  return swalWarn('Enter summary name!');
  const ref  = doc(db,'subjects',subID);
  const proj = { name, link:link||'' };
  try {
    try { await updateDoc(ref, {projects: arrayUnion(proj)}); }
    catch { await setDoc(ref, {projects:[proj]}, {merge:true}); }
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Summary added!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    const n=document.getElementById('adm-proj-name'); if(n) n.value='';
    const l=document.getElementById('adm-proj-link'); if(l) l.value='';
  } catch(e) { swalError('Error: '+e.message); }
};

window.addExam = async function() {
  const subject = document.getElementById('adm-exam-sub').value;
  const type    = document.getElementById('adm-exam-type').value;
  const date    = document.getElementById('adm-exam-date').value;
  const timeRaw = document.getElementById('adm-exam-time').value;
  const hall    = document.getElementById('adm-exam-hall').value;
  if (!subject || !date) return swalWarn('Select subject and date!');
  // Convert 24h time picker value to 12h display string
  let time = '';
  if (timeRaw) {
    const [hh, mm] = timeRaw.split(':').map(Number);
    const ampm = hh >= 12 ? 'PM' : 'AM';
    const h12  = hh % 12 || 12;
    time = `${h12}:${String(mm).padStart(2,'0')} ${ampm}`;
  }
  try {
    await addDoc(collection(db,'exams'), { subject, type, date, time, hall, createdAt:serverTimestamp() });
    _bumpVersion('examsAt');
    try { localStorage.removeItem('bfcai_exams_v2'); } catch(e) {}
    window._refreshExamsCache && window._refreshExamsCache();
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Exam added!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    ['adm-exam-date','adm-exam-time','adm-exam-hall'].forEach(i => { const el=document.getElementById(i); if(el) el.value=''; });
  } catch(e) { swalError('Error: '+e.message); }
};

// Preview local file before upload
window.previewExamFile = function(input) {
  const file = input.files[0];
  if (!file) return;
  const preview    = document.getElementById('adm-file-preview');
  const previewImg = document.getElementById('adm-file-preview-img');
  const previewNm  = document.getElementById('adm-file-preview-name');
  const uploadBtn  = document.getElementById('adm-file-upload-local-btn');
  const nameInput  = document.getElementById('adm-file-name');
  if (!preview) return;
  preview.style.display = 'block';
  if (uploadBtn) uploadBtn.style.display = 'block';
  if (!nameInput.value) nameInput.value = file.name.replace(/\.[^/.]+$/, '');
  if (file.type.startsWith('image/')) {
    document.getElementById('adm-file-type').value = 'Image';
    const reader = new FileReader();
    reader.onload = e => {
      if (previewImg) { previewImg.src = e.target.result; previewImg.style.display = 'block'; }
      if (previewNm)  previewNm.style.display = 'none';
    };
    reader.readAsDataURL(file);
  } else {
    if (previewImg) previewImg.style.display = 'none';
    if (previewNm)  { previewNm.textContent = '📄 '+file.name; previewNm.style.display = 'block'; }
    document.getElementById('adm-file-type').value = 'PDF';
  }
};

window.uploadLocalExamFile = async function() {
  const input = document.getElementById('adm-file-local');
  const file  = input?.files[0];
  if (!file) return swalWarn('No file selected!');
  const name     = document.getElementById('adm-file-name')?.value?.trim() || file.name;
  const fileType = document.getElementById('adm-file-type')?.value || 'Image';
  const btn      = document.getElementById('adm-file-upload-local-btn');
  if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Uploading...'; }
  try {
        // Compress image to max ~1920px — stored directly in Firestore
        const base64url = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = e => {
            if (!file.type.startsWith('image/')) { resolve(e.target.result); return; }
            const img = new Image();
            img.onload = () => {
              const MAX = 1920;
              let w = img.width, h = img.height;
              if (w > MAX || h > MAX) {
                if (w > h) { h = Math.round(h * MAX / w); w = MAX; }
                else       { w = Math.round(w * MAX / h); h = MAX; }
              }
              const canvas = document.createElement('canvas');
              canvas.width = w; canvas.height = h;
              canvas.getContext('2d').drawImage(img, 0, 0, w, h);
              resolve(canvas.toDataURL('image/jpeg', 0.92));
            };
            img.onerror = reject;
            img.src = e.target.result;
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
    await addDoc(collection(db,'examFiles'), {
      name, url: base64url, fileType, isBase64: true, createdAt: serverTimestamp()
    });
    _bumpVersion('examsAt');
    try { localStorage.removeItem('bfcai_examfiles_v2'); } catch(e) {}
    renderExamFiles();
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Image uploaded!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    // Reset UI
    input.value = '';
    const preview = document.getElementById('adm-file-preview');
    if (preview) preview.style.display = 'none';
    if (btn) { btn.style.display = 'none'; btn.disabled = false; btn.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> Save Image to Site'; }
    const nameInput = document.getElementById('adm-file-name');
    if (nameInput) nameInput.value = '';
  } catch(e) {
    swalError('Upload failed: ' + e.message);
    if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> Save Image to Site'; }
  }
};

window.addExamFile = async function() {
  const name     = document.getElementById('adm-file-name').value.trim();
  const url      = document.getElementById('adm-file-url').value.trim();
  const fileType = document.getElementById('adm-file-type').value;
  if (!name||!url) return swalWarn('Enter file name and URL!');
  try {
    await addDoc(collection(db,'examFiles'), { name, url, fileType, createdAt:serverTimestamp() });
    _bumpVersion('examsAt');
    try { localStorage.removeItem('bfcai_examfiles_v2'); } catch(e) {}
    window._refreshExamFilesCache && window._refreshExamFilesCache();
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'File uploaded!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    const n=document.getElementById('adm-file-name'); if(n) n.value='';
    const u=document.getElementById('adm-file-url');  if(u) u.value='';
  } catch(e) { swalError('Error: '+e.message); }
};

window.loadAdminExams = async function() {
  const listEl = document.getElementById('admin-exams-list');
  if (!listEl) return;
  try {
    const qs = await getDocs(collection(db,'exams'));
    if (qs.empty) { listEl.innerHTML='<p style="color:rgba(255,255,255,0.3);font-size:0.8rem;text-align:center;padding:14px 0;">No exams added yet.</p>'; return; }
    // Sort by date asc, then by time asc
    const _to24 = t => { if(!t) return '99:99'; const m=t.match(/(\d+):(\d+)\s*(AM|PM)/i); if(!m) return t; let h=parseInt(m[1]); const ap=m[3].toUpperCase(); if(ap==='PM'&&h!==12) h+=12; if(ap==='AM'&&h===12) h=0; return String(h).padStart(2,'0')+':'+m[2]; };
    const sorted = qs.docs.slice().sort((a,b)=>{ const da=a.data(),db2=b.data(); const dd=(da.date||'').localeCompare(db2.date||''); return dd!==0?dd:_to24(da.time||'').localeCompare(_to24(db2.time||'')); });
    listEl.innerHTML = sorted.map(d => {
      const e=d.data();
      const sub=SUBJECTS[e.subject]||{name:e.subject,color:'#fff'};
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;margin-bottom:5px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:10px;">
        <div style="flex:1;min-width:0;">
          <div style="font-size:0.8rem;font-weight:700;color:${sub.color};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${sub.name}</div>
          <div style="font-size:0.7rem;color:rgba(255,255,255,0.4);margin-top:2px;">${e.type} · ${e.date}${e.time?' · '+e.time:''}${e.hall?' · '+e.hall:''}</div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button onclick="editExam('${d.id}')" style="background:rgba(0,255,200,0.08);border:1px solid rgba(0,255,200,0.25);color:#00ffcc;padding:4px 10px;border-radius:8px;cursor:pointer;font-size:0.7rem;font-family:inherit;font-weight:700;transition:background .15s;" onmouseenter="this.style.background='rgba(0,255,200,0.16)'" onmouseleave="this.style.background='rgba(0,255,200,0.08)'"><i class="fas fa-pen" style="margin-right:3px;"></i>Edit</button>
          <button onclick="deleteExam('${d.id}')" style="background:rgba(255,68,68,0.08);border:1px solid rgba(255,68,68,0.25);color:#ff5555;padding:4px 10px;border-radius:8px;cursor:pointer;font-size:0.7rem;font-family:inherit;transition:background .15s;" onmouseenter="this.style.background='rgba(255,68,68,0.16)'" onmouseleave="this.style.background='rgba(255,68,68,0.08)'"><i class="fas fa-trash-alt"></i></button>
        </div>
      </div>`;
    }).join('');
  } catch(e) { listEl.innerHTML='<p style="color:#ff5555;font-size:0.8rem;">Error: '+e.message+'</p>'; }
};

window.deleteExam = async function(id) {
  if (!(await swalConfirm('Confirm', 'Delete this exam?'))) return;
  await deleteDoc(doc(db,'exams',id));
  _bumpVersion('examsAt');
  try { localStorage.removeItem('bfcai_exams_v2'); } catch(e) {}
  window._refreshExamsCache && window._refreshExamsCache();
  window.loadAdminExams && window.loadAdminExams();
};

window.editExam = async function(id) {
  try {
    const snap = await getDoc(doc(db,'exams',id));
    if (!snap.exists()) return swalWarn('Exam not found!');
    const e = snap.data();
    // Convert stored 12h time back to 24h for the time input
    let time24 = '';
    if (e.time) {
      const m = e.time.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (m) {
        let h = parseInt(m[1]); const mn = m[2]; const ap = m[3].toUpperCase();
        if (ap==='PM' && h!==12) h+=12;
        if (ap==='AM' && h===12) h=0;
        time24 = String(h).padStart(2,'0')+':'+mn;
      }
    }
    const subOpts = Object.entries(SUBJECTS).map(([k,v])=>`<option value="${k}"${e.subject===k?' selected':''}>${v.name}</option>`).join('');
    const typeOpts = ['Midterm','Final','Quiz','Practical'].map(t=>`<option${e.type===t?' selected':''}>${t}</option>`).join('');
    const { value: formVals } = await Swal.fire({
      title: '<span style="color:#00ffcc;font-size:1rem;">Edit Exam</span>',
      background: '#0d1117',
      color: '#fff',
      showCancelButton: true,
      confirmButtonText: 'Save',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#00cc88',
      html: `
        <div style="display:flex;flex-direction:column;gap:8px;text-align:left;">
          <select id="se-sub" style="width:100%;padding:9px 12px;background:#1a1f2e;border:1px solid rgba(255,255,255,0.12);border-radius:9px;color:#fff;font-family:inherit;font-size:0.85rem;">${subOpts}</select>
          <select id="se-type" style="width:100%;padding:9px 12px;background:#1a1f2e;border:1px solid rgba(255,255,255,0.12);border-radius:9px;color:#fff;font-family:inherit;font-size:0.85rem;">${typeOpts}</select>
          <input id="se-date" type="date" value="${e.date||''}" style="width:100%;padding:9px 12px;background:#1a1f2e;border:1px solid rgba(255,255,255,0.12);border-radius:9px;color:#fff;font-family:inherit;font-size:0.85rem;color-scheme:dark;"/>
          <input id="se-time" type="time" value="${time24}" style="width:100%;padding:9px 12px;background:#1a1f2e;border:1px solid rgba(255,255,255,0.12);border-radius:9px;color:#fff;font-family:inherit;font-size:0.85rem;color-scheme:dark;"/>
          <input id="se-hall" placeholder="Hall / Location" value="${e.hall||''}" style="width:100%;padding:9px 12px;background:#1a1f2e;border:1px solid rgba(255,255,255,0.12);border-radius:9px;color:#fff;font-family:inherit;font-size:0.85rem;"/>
        </div>`,
      preConfirm: () => ({
        subject: document.getElementById('se-sub').value,
        type:    document.getElementById('se-type').value,
        date:    document.getElementById('se-date').value,
        timeRaw: document.getElementById('se-time').value,
        hall:    document.getElementById('se-hall').value.trim(),
      })
    });
    if (!formVals) return;
    if (!formVals.subject || !formVals.date) return swalWarn('Subject and date are required!');
    let time = '';
    if (formVals.timeRaw) {
      const [hh,mm] = formVals.timeRaw.split(':').map(Number);
      const ampm = hh>=12?'PM':'AM'; const h12 = hh%12||12;
      time = `${h12}:${String(mm).padStart(2,'0')} ${ampm}`;
    }
    await updateDoc(doc(db,'exams',id), { subject:formVals.subject, type:formVals.type, date:formVals.date, time, hall:formVals.hall });
    _bumpVersion('examsAt');
    try { localStorage.removeItem('bfcai_exams_v2'); } catch(e2) {}
    window._refreshExamsCache && window._refreshExamsCache();
    window.loadAdminExams && window.loadAdminExams();
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Exam updated!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
  } catch(e) { swalError('Error: '+e.message); }
};

window.loadAllProjects = async function() {
  const listEl = document.getElementById('admin-projects-list');
  if (!listEl) return;
  // ── CACHE: skip refetch if data is fresh (< 45s old) ──
  const now = Date.now();
  if (window._adminProjectsCache && (now - window._adminProjectsCache.ts) < 45_000) {
    listEl.innerHTML = window._adminProjectsCache.html;
    return;
  }
  listEl.innerHTML = '<p>Loading...</p>';
  const rows = [];
  // ── PERF: parallel reads ──
  const entries = Object.entries(SUBJECTS);
  const snaps = await Promise.all(entries.map(([id]) => getDoc(doc(db,'subjects',id))));
  for (let _i = 0; _i < entries.length; _i++) {
    const [id, sub] = entries[_i];
    const snap = snaps[_i];
    const projects = snap.exists() ? (snap.data().projects||[]) : [];
    if (projects.length) {
      rows.push('<div style="margin-bottom:14px;"><div style="font-size:0.78rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.35);margin-bottom:6px;">'+sub.name+'</div>');
      projects.forEach((p,i) => {
        rows.push('<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:rgba(255,255,255,0.03);border-radius:8px;margin-bottom:5px;"><span style="font-size:0.85rem;display:flex;align-items:center;gap:7px;"><i class="fas fa-file-pdf" style="color:#ff6666;"></i>'+p.name+'</span><div style="display:flex;gap:8px;align-items:center;">'+(p.link?'<a href="'+p.link+'" target="_blank" style="color:#ff6666;font-size:0.75rem;"><i class="fas fa-external-link-alt"></i></a>':'')+'<i class="fas fa-trash-alt" onclick="deleteProject(\''+id+'\','+i+')" style="color:#ff4444;cursor:pointer;font-size:0.78rem;"></i></div></div>');
      });
      rows.push('</div>');
    }
  }
  const html = rows.length ? rows.join('') : '<p style="color:rgba(255,255,255,0.3);">No summaries added yet.</p>';
  listEl.innerHTML = html;
  window._adminProjectsCache = { html, ts: Date.now() };
};
function _invalidateProjectsCache() { window._adminProjectsCache = null; }

window.deleteProject = async function(subID, index) {
  if (!(await swalConfirm('Confirm', 'Delete this summary?'))) return;
  const ref = doc(db,'subjects',subID);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const projects = [...(snap.data().projects||[])];
  projects.splice(index,1);
  await setDoc(ref, {projects}, {merge:true});
  window._invalidateSubjectsCache && window._invalidateSubjectsCache();
  _invalidateProjectsCache();
  window.loadAllProjects && window.loadAllProjects();
};

// ========== STUDENTS TAB ==========
// ── Real-time students listener — auto-updates without refresh ──
let _studentsUnsub      = null;
let _studentsDocsCache  = null;   // latest docs snapshot for periodic re-render
let _studentsReRender   = null;   // interval handle

function renderStudentsList(docs) {
  _studentsDocsCache = docs; // keep latest for periodic re-render
  const container = document.getElementById('admin-table-container');
  const countEl   = document.getElementById('total-students-count');
  if (!container) return;

  const _isOwner    = isOwner();
  const _isModerator = _currentUser?.role === 'moderator';

  if (countEl) countEl.textContent = docs.length;

  const sortedDocs = [...docs].sort((a, b) => {
    const aRole = a.data().role || 'student';
    const bRole = b.data().role || 'student';
    if (aRole === 'owner') return 1;
    if (bRole === 'owner') return -1;
    const getMs = ts => ts && ts.toMillis ? ts.toMillis() : (ts ? Number(ts) : 0);
    return getMs(b.data().lastSeen) - getMs(a.data().lastSeen);
  });

  const isUID = str => str && str.length >= 20 && /^[A-Za-z0-9_-]{20,}$/.test(str);
  const formatTime = (timestamp) => {
    if (!timestamp) return null;
    if (timestamp.toDate) return timestamp.toDate().toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return new Date(timestamp).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const roleLabel = { owner:'🛡 Owner', admin:'⚡ Admin', moderator:'🔰 Mod', student:'🎓 Student' };
  const roleColor = { owner:'#ff0055', admin:'#ff6b6b', moderator:'#00ffff', student:'#00ff00' };
  const roleBg    = { owner:'rgba(255,0,85,0.1)', admin:'rgba(255,107,107,0.1)', moderator:'rgba(0,255,255,0.1)', student:'rgba(0,255,0,0.07)' };
  const roleBord  = { owner:'rgba(255,0,85,0.28)', admin:'rgba(255,107,107,0.28)', moderator:'rgba(0,255,255,0.28)', student:'rgba(0,255,0,0.18)' };

  container.innerHTML = sortedDocs.map(d => {
    const u   = d.data();
    const uid = d.id;
    const role = u.role || 'student';
    const ownerStealth = role === 'owner' && _isModerator;

    const rawName     = u.username || '';
    const email       = u.email || '';
    const displayName = (rawName && !isUID(rawName)) ? rawName : (email ? email.split('@')[0] : '—');

    const joined   = ownerStealth ? null : formatTime(u.joinedAt);
    const lastSeen = ownerStealth ? null : formatTime(u.lastSeen);
    const showDevice = !ownerStealth && u.lastDevice;

    // ── Presence: online = isOnline not explicitly false AND lastSeen within 25s ──
    // (u.isOnline !== false handles old docs that don't have the isOnline field yet)
    const getMs = ts => ts && ts.toMillis ? ts.toMillis() : (ts ? Number(ts) : 0);
    const lastSeenMs = getMs(u.lastSeen);
    const isOnlineNow = !ownerStealth && u.isOnline !== false && (Date.now() - lastSeenMs) < 90_000; // 90s = 4x heartbeat with safe margin
    const currentSectionLabel = !ownerStealth && u.currentSection ? (SECTION_LABELS[u.currentSection] || u.currentSection) : null;
    // FIX: show subject/title name for subject-page, video-player AND pdf-viewer
    const currentSubjectName  = !ownerStealth && ['subject-page','video-player','pdf-viewer'].includes(u.currentSection) && u.currentSubject ? u.currentSubject : null;

    const onlineDot = isOnlineNow
      ? `<span id="stu-dot-${uid}" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#00ff88;flex-shrink:0;will-change:transform,opacity;animation:pulse-dot 1.5s ease-in-out infinite;" title="Online now"></span>`
      : `<span id="stu-dot-${uid}" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:rgba(255,255,255,0.18);flex-shrink:0;" title="Offline"></span>`;

    const manageBtn = _isOwner && role !== 'owner'
      ? (role === 'student'
        ? `<button onclick="grantModerator('${uid}')" style="background:rgba(0,255,255,0.1);border:1px solid rgba(0,255,255,0.3);color:#00ffff;padding:4px 11px;border-radius:6px;cursor:pointer;font-size:0.67rem;font-family:inherit;font-weight:600;">+ Mod</button>`
        : `<button onclick="revokeModerator('${uid}')" style="background:rgba(255,68,68,0.1);border:1px solid rgba(255,68,68,0.3);color:#ff4444;padding:4px 11px;border-radius:6px;cursor:pointer;font-size:0.67rem;font-family:inherit;font-weight:600;">− Mod</button>`)
      : '';

    const initial    = displayName.charAt(0).toUpperCase();
    const avatarHtml = u.photoURL
      ? `<img src="${u.photoURL}" style="width:44px;height:44px;border-radius:50%;object-fit:cover;flex-shrink:0;border:2px solid rgba(0,255,255,0.25);" onerror="this.outerHTML='<div style=\\'width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#00ffff,#00ff00);color:#000;font-weight:800;font-size:1rem;display:flex;align-items:center;justify-content:center;flex-shrink:0;\\'>${initial}</div>'">`
      : `<div style="width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#00ffff,#00ff00);color:#000;font-weight:800;font-size:1rem;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${initial}</div>`;

    return `<div class="stu-row" style="align-items:center;padding:12px 4px;gap:13px;">
      <div style="position:relative;flex-shrink:0;">
        ${avatarHtml}
        <span style="position:absolute;bottom:1px;right:1px;">${onlineDot}</span>
      </div>
      <div style="flex:1;min-width:0;">
        <div style="font-size:0.88rem;font-weight:700;color:#fff;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
          ${displayName}
          <span id="stu-status-${uid}">${isOnlineNow ? `<span style="font-size:0.6rem;font-weight:700;color:#00ff88;background:rgba(0,255,136,0.1);border:1px solid rgba(0,255,136,0.3);padding:1px 7px;border-radius:20px;letter-spacing:0.03em;flex-shrink:0;">ONLINE</span>` : ''}${isOnlineNow && currentSectionLabel ? `<span style="font-size:0.58rem;font-weight:700;color:#00e5ff;background:rgba(0,229,255,0.09);border:1px solid rgba(0,229,255,0.3);padding:1px 8px;border-radius:20px;display:inline-flex;align-items:center;gap:3px;flex-shrink:0;"><i class="fas fa-location-dot" style="font-size:0.5rem;"></i>${currentSectionLabel}</span>` : ''}${isOnlineNow && currentSubjectName ? `<span style="font-size:0.58rem;font-weight:700;color:#f59e0b;background:rgba(245,158,11,0.09);border:1px solid rgba(245,158,11,0.3);padding:1px 8px;border-radius:20px;display:inline-flex;align-items:center;gap:3px;flex-shrink:0;"><i class="fas fa-book-open" style="font-size:0.5rem;"></i>${currentSubjectName}</span>` : ''}</span>
        </div>
        <div style="font-size:0.72rem;color:rgba(255,255,255,0.42);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          <i class="fas fa-envelope" style="color:rgba(0,255,255,0.5);margin-right:4px;font-size:0.62rem;"></i>${email || '—'}
        </div>
        ${!ownerStealth ? (lastSeen ? `<div style="font-size:0.68rem;color:rgba(0,255,200,0.65);margin-top:4px;"><i class="fas fa-clock" style="font-size:0.58rem;margin-right:3px;"></i>Last login: ${lastSeen}</div>` : '<div style="font-size:0.68rem;color:rgba(255,255,255,0.2);margin-top:4px;"><i class="fas fa-clock" style="font-size:0.58rem;margin-right:3px;"></i>Never logged in via Google</div>') : ''}
        ${showDevice ? `<div style="font-size:0.67rem;margin-top:3px;display:flex;align-items:center;gap:5px;">
          <span style="background:${u.lastDevice.deviceType==='mobile'?'rgba(168,85,247,0.12)':u.lastDevice.deviceType==='tablet'?'rgba(255,204,0,0.1)':'rgba(0,255,255,0.08)'};border:1px solid ${u.lastDevice.deviceType==='mobile'?'rgba(168,85,247,0.3)':u.lastDevice.deviceType==='tablet'?'rgba(255,204,0,0.25)':'rgba(0,255,255,0.2)'};color:${u.lastDevice.deviceType==='mobile'?'#c084fc':u.lastDevice.deviceType==='tablet'?'#ffcc00':'#00ffff'};padding:2px 8px;border-radius:20px;font-weight:600;white-space:nowrap;">
            ${u.lastDevice.deviceIcon} ${u.lastDevice.os}
          </span>
          <span style="color:rgba(255,255,255,0.3);font-size:0.62rem;">${u.lastDevice.browser}</span>
          ${u.colorMode ? `<span style="background:${u.colorMode==='dark'?'rgba(100,100,255,0.12)':'rgba(255,220,50,0.12)'};border:1px solid ${u.colorMode==='dark'?'rgba(100,100,255,0.3)':'rgba(255,220,50,0.3)'};color:${u.colorMode==='dark'?'#a0a0ff':'#ffd700'};padding:2px 8px;border-radius:20px;font-weight:600;white-space:nowrap;font-size:0.62rem;">
            ${u.colorMode==='dark'?'🌙 Dark':'☀️ Light'}
          </span>` : ''}
        </div>` : ''}
        ${joined ? `<div style="font-size:0.67rem;color:rgba(255,255,255,0.25);margin-top:2px;">Joined: ${joined}</div>` : ''}
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:7px;flex-shrink:0;">
        <span style="color:${roleColor[role]||'#00ff00'};background:${roleBg[role]||'rgba(0,255,0,0.07)'};border:1px solid ${roleBord[role]||'rgba(0,255,0,0.18)'};font-size:0.68rem;font-weight:700;padding:3px 9px;border-radius:20px;">${roleLabel[role]||role}</span>
        ${manageBtn}
      </div>
    </div>`;
  }).join('') || '<p style="text-align:center;color:rgba(255,255,255,0.25);font-size:0.82rem;padding:20px;">No users yet.</p>';
}

// ── Lightweight dots-only refresh: updates online dots & status badges WITHOUT rebuilding DOM ──
// Called every 20s instead of full innerHTML rebuild every 3s → zero lag
function _refreshOnlineDots(docs) {
  const SECTION_LABELS_LOCAL = SECTION_LABELS;
  docs.forEach(d => {
    const u   = d.data();
    const uid = d.id;
    const _isModerator = _currentUser?.role === 'moderator';
    const ownerStealth = (u.role || 'student') === 'owner' && _isModerator;
    if (ownerStealth) return;

    const getMs = ts => ts && ts.toMillis ? ts.toMillis() : (ts ? Number(ts) : 0);
    const isOnlineNow = u.isOnline !== false && (Date.now() - getMs(u.lastSeen)) < 90_000;
    const currentSectionLabel = u.currentSection ? (SECTION_LABELS_LOCAL[u.currentSection] || u.currentSection) : null;
    const currentSubjectName  = ['subject-page','video-player','pdf-viewer'].includes(u.currentSection) && u.currentSubject ? u.currentSubject : null;

    // Update dot
    const dotEl = document.getElementById('stu-dot-' + uid);
    if (dotEl) {
      if (isOnlineNow) {
        dotEl.style.background   = '#00ff88';
        dotEl.style.boxShadow    = ''; // PERF: removed — animation now uses transform+opacity
        dotEl.style.animation    = 'pulse-dot 1.5s ease-in-out infinite';
        dotEl.title              = 'Online now';
      } else {
        dotEl.style.background   = 'rgba(255,255,255,0.18)';
        dotEl.style.boxShadow    = '';
        dotEl.style.animation    = '';
        dotEl.title              = 'Offline';
      }
    }

    // Update status badges (ONLINE label + section + subject)
    const statusEl = document.getElementById('stu-status-' + uid);
    if (statusEl) {
      statusEl.innerHTML =
        (isOnlineNow ? `<span style="font-size:0.6rem;font-weight:700;color:#00ff88;background:rgba(0,255,136,0.1);border:1px solid rgba(0,255,136,0.3);padding:1px 7px;border-radius:20px;letter-spacing:0.03em;flex-shrink:0;">ONLINE</span>` : '') +
        (isOnlineNow && currentSectionLabel ? `<span style="font-size:0.58rem;font-weight:700;color:#00e5ff;background:rgba(0,229,255,0.09);border:1px solid rgba(0,229,255,0.3);padding:1px 8px;border-radius:20px;display:inline-flex;align-items:center;gap:3px;flex-shrink:0;"><i class="fas fa-location-dot" style="font-size:0.5rem;"></i>${currentSectionLabel}</span>` : '') +
        (isOnlineNow && currentSubjectName ? `<span style="font-size:0.58rem;font-weight:700;color:#f59e0b;background:rgba(245,158,11,0.09);border:1px solid rgba(245,158,11,0.3);padding:1px 8px;border-radius:20px;display:inline-flex;align-items:center;gap:3px;flex-shrink:0;"><i class="fas fa-book-open" style="font-size:0.5rem;"></i>${currentSubjectName}</span>` : '');
    }
  });
}

window.loadStudentsTab = function() {
  const container = document.getElementById('admin-table-container');
  if (!container) return;

  // إذا في listener شغال خليه، بس لو مش شغال ابدأ واحد جديد
  if (_studentsUnsub) return; // already live

  container.innerHTML = '<p style="text-align:center;color:rgba(255,255,255,0.25);font-size:0.82rem;padding:20px;"><i class="fas fa-spinner fa-spin" style="margin-right:6px;"></i>Loading live...</p>';

  // PERF FIX: debounce rapid Firestore pushes — on mobile, a full innerHTML rebuild
  // on every single snapshot (even a heartbeat lastSeen update) causes severe jank.
  // 300ms debounce collapses burst updates into one render with zero perceived delay.
  let _snapshotDebounce = null;
  _studentsUnsub = onSnapshot(
    collection(db, 'users'),
    (snapshot) => {
      if (_snapshotDebounce) clearTimeout(_snapshotDebounce);
      _snapshotDebounce = setTimeout(() => {
        _snapshotDebounce = null;
        renderStudentsList(snapshot.docs);
      }, 300);
    },
    (err) => {
      const c = document.getElementById('admin-table-container');
      if (c) c.innerHTML = `<p style="color:#ff4444;text-align:center;padding:15px;font-size:0.8rem;">Error: ${err.message}</p>`;
    }
  );

  // ── Targeted dots-only refresh every 20s — no DOM rebuild, zero lag ──
  // Full rebuild only happens when Firestore pushes real data changes (onSnapshot above).
  // The 90s online threshold gives plenty of margin for a 20s refresh cycle.
  if (_studentsReRender) clearInterval(_studentsReRender);
  _studentsReRender = setInterval(() => {
    if (_studentsDocsCache) _refreshOnlineDots(_studentsDocsCache);
  }, 20_000);
};

// Stop live listener when leaving students tab (cleanup)
window._stopStudentsLive = function() {
  if (_studentsUnsub)    { _studentsUnsub();                  _studentsUnsub    = null; }
  if (_studentsReRender) { clearInterval(_studentsReRender);  _studentsReRender = null; }
};

// Legacy kept for compat (grantModerator / revokeModerator call this — not needed anymore but kept safe)
function _invalidateStudentsCache() { /* no-op — realtime handles it */ }

// ── Export the Registered Users list to an .xlsx file ──
// Uses whatever data is already loaded (live listener cache) — falls back to a fresh
// getDocs() if the Students tab hasn't been opened yet. No extra Firestore reads needed
// in the common case.
window.exportUsersToExcel = async function() {
  if (typeof XLSX === 'undefined') {
    swalError('Export library is still loading, try again in a second.');
    return;
  }

  let docs = _studentsDocsCache;
  if (!docs) {
    try {
      const snap = await getDocs(collection(db, 'users'));
      docs = snap.docs;
    } catch (e) {
      swalError('Failed to load users: ' + e.message);
      return;
    }
  }

  const isUID = str => str && str.length >= 20 && /^[A-Za-z0-9_-]{20,}$/.test(str);
  const fmt = ts => {
    if (!ts) return '';
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    return isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  };

  const rows = docs.map(d => {
    const u = d.data();
    const rawName = u.username || '';
    const email = u.email || '';
    const displayName = (rawName && !isUID(rawName)) ? rawName : (email ? email.split('@')[0] : '—');
    const getMs = ts => ts && ts.toMillis ? ts.toMillis() : (ts ? Number(ts) : 0);
    const isOnlineNow = u.isOnline !== false && (Date.now() - getMs(u.lastSeen)) < 90_000;

    return {
      'Name':         displayName,
      'Email':        email,
      'Role':         u.role || 'student',
      'Status':       isOnlineNow ? 'Online' : 'Offline',
      'Last Seen':    fmt(u.lastSeen),
      'Joined':       fmt(u.joinedAt),
      'Device Type':  u.lastDevice?.deviceType || '',
      'OS':           u.lastDevice?.os || '',
      'Browser':      u.lastDevice?.browser || '',
      'Color Mode':   u.colorMode || '',
      'UID':          d.id,
    };
  });

  if (!rows.length) {
    swalWarn('No users to export.');
    return;
  }

  try {
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 20 }, { wch: 28 }, { wch: 10 }, { wch: 9 }, { wch: 20 },
      { wch: 20 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 10 }, { wch: 30 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Users');
    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `CollegeHub_Users_${stamp}.xlsx`);
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:`Exported ${rows.length} users`, showConfirmButton:false, timer:2200, background:'#111', color:'#fff' });
  } catch (e) {
    swalError('Export failed: ' + e.message);
  }
};

window.grantModerator = async function(uid) {
  if (!(await swalConfirm('Confirm', 'Grant moderator access to this user?'))) return;
  try {
    await setDoc(doc(db,'users',uid), { role:'moderator' }, { merge:true });
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'User is now a Moderator', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    // onSnapshot listener auto-updates the list — no manual reload needed
  } catch(e) { swalError('Error: '+e.message); }
};

window.revokeModerator = async function(uid) {
  if (!(await swalConfirm('Confirm', 'Remove moderator access from this user?'))) return;
  try {
    await setDoc(doc(db,'users',uid), { role:'student' }, { merge:true });
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'User is now a Student', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    // onSnapshot listener auto-updates the list — no manual reload needed
  } catch(e) { swalError('Error: '+e.message); }
};

// Toggle the Allow Replies switch
window.toggleReplyOption = function() {
  const input  = document.getElementById('adm-allow-reply');
  const toggle = document.getElementById('reply-toggle');
  const knob   = document.getElementById('reply-toggle-knob');
  const isOn   = input.value === 'true';
  input.value  = isOn ? 'false' : 'true';
  if (!isOn) {
    toggle.style.background = 'rgba(0,255,255,0.3)';
    toggle.style.borderColor = 'rgba(0,255,255,0.5)';
    knob.style.transform = 'translateX(18px)';
    knob.style.background = '#00ffff';
  } else {
    toggle.style.background = 'rgba(255,255,255,0.1)';
    toggle.style.borderColor = 'rgba(255,255,255,0.15)';
    knob.style.transform = 'translateX(0)';
    knob.style.background = '#888';
  }
};

window.publishNotice = async function() {
  const msgInput    = document.getElementById('adm-msg');
  const allowReply  = document.getElementById('adm-allow-reply');
  if (!msgInput) return;
  const msg      = msgInput.value.trim();
  const canReply = allowReply ? allowReply.value === 'true' : false;
  if (!msg) return swalWarn('Please enter a message!');
  try {
    await addDoc(collection(db,'notifications'), {
      message:    msg,
      timestamp:  serverTimestamp(),
      type:       'global',
      allowReply: canReply,
      views:      [],        // array of uids who viewed
      viewCount:  0,
    });
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Notification pushed!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
    msgInput.value = '';
    // Reset toggle
    if (allowReply) allowReply.value = 'false';
    const toggle = document.getElementById('reply-toggle');
    const knob   = document.getElementById('reply-toggle-knob');
    if (toggle) { toggle.style.background='rgba(255,255,255,0.1)'; toggle.style.borderColor='rgba(255,255,255,0.15)'; }
    if (knob)   { knob.style.transform='translateX(0)'; knob.style.background='#888'; }
  } catch(e) { swalError('❌ '+e.message); }
};

// ========== CLEAR ALL ==========
window.clearAllUpdates = async function() {
  const id = (document.getElementById('adm-update-sub')||{}).value || (document.getElementById('adm-sub')||{}).value;
  if (!id) return Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Select a subject first', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
  if (!(await swalConfirm('Clear Updates', 'Delete ALL updates for this subject?'))) return;
  try {
    await setDoc(doc(db,'subjects',id), { updates:[] }, { merge:true });
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Updates cleared!', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
  } catch(e) { swalError('Error: '+e.message); }
};

window.clearAllProjects = async function() {
  const id = (document.getElementById('adm-proj-sub')||{}).value;
  if (!id) return Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Select a subject first', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
  if (!(await swalConfirm('Clear Summaries', 'Delete ALL summaries for this subject?'))) return;
  try {
    await setDoc(doc(db,'subjects',id), { projects:[] }, { merge:true });
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Summaries cleared!', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
    window.loadAllProjects && window.loadAllProjects();
  } catch(e) { swalError('Error: '+e.message); }
};

window.clearAllExams = async function() {
  if (!(await swalConfirm('Confirm', 'Delete ALL exam entries?'))) return;
  try {
    const qs = await getDocs(collection(db,'exams'));
    await Promise.all(qs.docs.map(d => deleteDoc(doc(db,'exams',d.id))));
    _bumpVersion('examsAt');
    try { localStorage.removeItem('bfcai_exams_v2'); } catch(e) {}
    window._refreshExamsCache && window._refreshExamsCache();
    window.loadAdminExams && window.loadAdminExams();
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'All exams cleared!', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
  } catch(e) { swalError('Error: '+e.message); }
};

window.clearAllExamFiles = async function() {
  if (!(await swalConfirm('Confirm', 'Delete ALL exam files?'))) return;
  try {
    const qs = await getDocs(collection(db,'examFiles'));
    await Promise.all(qs.docs.map(d => deleteDoc(doc(db,'examFiles',d.id))));
    _bumpVersion('examsAt');
    try { localStorage.removeItem('bfcai_examfiles_v2'); } catch(e) {}
    window._refreshExamFilesCache && window._refreshExamFilesCache();
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'All exam files cleared!', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
  } catch(e) { swalError('Error: '+e.message); }
};

window.clearProfInfo = async function() {
  const id = (document.getElementById('adm-sub')||{}).value;
  if (!id) return Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Select a subject first', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
  if (!(await swalConfirm('Confirm', 'Clear professor info for this subject?'))) return;
  try {
    await setDoc(doc(db,'subjects',id), { professor:'', profContact:'' }, { merge:true });
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    const p=document.getElementById('adm-prof'); if(p) p.value='';
    const c=document.getElementById('adm-prof-contact'); if(c) c.value='';
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Professor info cleared!', showConfirmButton:false, timer:1800, background:'#111', color:'#fff' });
  } catch(e) { swalError('Error: '+e.message); }
};

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && _currentUser) {
    setDoc(doc(db, 'users', _currentUser.uid), {
      lastSeen: serverTimestamp()
    }, { merge: true }).catch(e => console.warn('Failed to update last seen:', e));
  }
});

// ========== QUIZ SYSTEM ==========

const SUBJECT_NAMES = {
  arch:'Computer Architecture', algo:'Design & Analysis Algorithms',
  math:'Differential Equations', net:'Intro To Computer Network',
  sad:'System Analysis & Design', eth:'Ethics', ai:'Artificial Intelligence'
};

// ---- Admin: question builder state ----
window._adminQuizQuestions = [];

window.addAdminQuizQuestion = function() {
  const idx = window._adminQuizQuestions.length;
  window._adminQuizQuestions.push({ q:'', qImg:'', opts:['','','',''], optImgs:['','','',''], correct:0 });
  renderAdminQuizQuestions();
};

window.removeAdminQuizQuestion = function(idx) {
  window._adminQuizQuestions.splice(idx, 1);
  renderAdminQuizQuestions();
};

window.setAdminQuizCorrect = function(qIdx, optIdx) {
  window._adminQuizQuestions[qIdx].correct = optIdx;
  renderAdminQuizQuestions();
};

window.readAdminQuizFields = function readAdminQuizFields() {
  window._adminQuizQuestions.forEach((q, qi) => {
    const qEl = document.getElementById(`aqq-${qi}`);
    if (qEl) q.q = qEl.value.trim();
    q.opts.forEach((_, oi) => {
      const oEl = document.getElementById(`aqo-${qi}-${oi}`);
      if (oEl) q.opts[oi] = oEl.value.trim();
    });
  });
}

window.renderAdminQuizQuestions = function renderAdminQuizQuestions() {
  const container = document.getElementById('adm-quiz-questions-list');
if (!container) return;
  if (window._adminQuizQuestions.length === 0) {
    container.innerHTML = `<div style="color:rgba(255,255,255,0.2);font-size:0.78rem;text-align:center;padding:12px 0;border:1px dashed rgba(168,85,247,0.2);border-radius:10px;margin-bottom:10px;">No questions yet. Click "Add Question" below.</div>`;
    return;
  }
  container.innerHTML = window._adminQuizQuestions.map((q, qi) => `
    <div style="background:rgba(168,85,247,0.06);border:1px solid rgba(168,85,247,0.18);border-radius:12px;padding:14px;margin-bottom:10px;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
        <span style="font-size:0.72rem;font-weight:700;color:#a855f7;letter-spacing:1px;">Q${qi+1}</span>
        <button onclick="window.readAdminQuizFields();window.removeAdminQuizQuestion(${qi})" style="background:rgba(255,68,68,0.12);border:1px solid rgba(255,68,68,0.3);color:#ff6666;padding:2px 8px;border-radius:6px;cursor:pointer;font-size:0.68rem;font-family:inherit;">✕ Remove</button>
      </div>
      <textarea id="aqq-${qi}" class="ai" placeholder="Question text..." style="height:62px;resize:vertical;margin-bottom:6px;" oninput="window._adminQuizQuestions[${qi}].q=this.value">${q.q}</textarea>
      <div style="margin-bottom:10px;">
        <div style="font-size:0.65rem;color:rgba(255,255,255,0.3);margin-bottom:4px;"><i class="fas fa-image" style="color:#a855f7;margin-right:4px;"></i>Question Image (optional)</div>
        ${q.qImg ? `<div style="position:relative;display:inline-block;margin-bottom:6px;"><img src="${q.qImg}" style="max-width:100%;max-height:140px;border-radius:8px;border:1px solid rgba(168,85,247,0.3);display:block;"/><button onclick="window._adminQuizQuestions[${qi}].qImg='';window.renderAdminQuizQuestions()" style="position:absolute;top:4px;right:4px;background:rgba(255,0,0,0.7);border:none;color:#fff;border-radius:50%;width:22px;height:22px;cursor:pointer;font-size:0.7rem;">✕</button></div>` : ''}
        <label style="display:inline-flex;align-items:center;gap:6px;padding:5px 11px;background:rgba(168,85,247,0.08);border:1px solid rgba(168,85,247,0.25);border-radius:8px;cursor:pointer;font-size:0.72rem;color:#c084fc;">
          <i class="fas fa-upload"></i> ${q.qImg ? 'Change' : 'Upload'} Image
          <input type="file" accept="image/*" style="display:none;" onchange="window.handleQuizImageUpload(event,${qi},'q')"/>
        </label>
      </div>
      ${q.opts.map((opt, oi) => `
        <div style="display:flex;align-items:flex-start;gap:7px;margin-bottom:8px;">
          <div onclick="window.readAdminQuizFields();window.setAdminQuizCorrect(${qi},${oi})" style="width:18px;height:18px;border-radius:50%;border:2px solid ${q.correct===oi?'#a855f7':'rgba(255,255,255,0.2)'};background:${q.correct===oi?'#a855f7':'transparent'};cursor:pointer;flex-shrink:0;display:flex;align-items:center;justify-content:center;margin-top:10px;">
            ${q.correct===oi?'<div style="width:8px;height:8px;border-radius:50%;background:#fff;"></div>':''}
          </div>
          <div style="flex:1;">
            <input id="aqo-${qi}-${oi}" class="ai" placeholder="Option ${['A','B','C','D'][oi]}" value="${opt}" style="margin-bottom:4px;flex:1;" oninput="window._adminQuizQuestions[${qi}].opts[${oi}]=this.value"/>
            ${q.optImgs && q.optImgs[oi] ? `<div style="position:relative;display:inline-block;margin-bottom:4px;"><img src="${q.optImgs[oi]}" style="max-width:100%;max-height:80px;border-radius:6px;border:1px solid rgba(168,85,247,0.25);display:block;"/><button onclick="window._adminQuizQuestions[${qi}].optImgs[${oi}]='';window.renderAdminQuizQuestions()" style="position:absolute;top:2px;right:2px;background:rgba(255,0,0,0.7);border:none;color:#fff;border-radius:50%;width:18px;height:18px;cursor:pointer;font-size:0.62rem;">✕</button></div>` : ''}
            <label style="display:inline-flex;align-items:center;gap:5px;padding:3px 8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);border-radius:6px;cursor:pointer;font-size:0.62rem;color:rgba(255,255,255,0.4);">
              <i class="fas fa-image"></i> Opt ${['A','B','C','D'][oi]} Img
              <input type="file" accept="image/*" style="display:none;" onchange="window.handleQuizImageUpload(event,${qi},'opt',${oi})"/>
            </label>
          </div>
        </div>
      `).join('')}
    </div>
  `).join('');
}

// Handle quiz image upload — converts to base64 with proper compression
window.handleQuizImageUpload = function(event, qi, type, oi) {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    Swal.fire({ toast:true, position:'top-start', icon:'warning', title:'Image too large (max 5MB)', showConfirmButton:false, timer:2500, background:'#111', color:'#fff' });
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const MAX = 1600;
      let w = img.width, h = img.height;
      if (w > MAX || h > MAX) {
        if (w > h) { h = Math.round(h * MAX / w); w = MAX; }
        else       { w = Math.round(w * MAX / h); h = MAX; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const compressed = canvas.toDataURL('image/jpeg', 0.92);
      if (type === 'q') {
        window._adminQuizQuestions[qi].qImg = compressed;
      } else {
        if (!window._adminQuizQuestions[qi].optImgs) window._adminQuizQuestions[qi].optImgs = ['','','',''];
        window._adminQuizQuestions[qi].optImgs[oi] = compressed;
      }
      window.renderAdminQuizQuestions();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
};

window.saveAdminQuiz = async function() {
  if (!isAdmin()) return;
  readAdminQuizFields();
  const title    = (document.getElementById('adm-quiz-title')||{}).value?.trim();
  const subject  = (document.getElementById('adm-quiz-subject')||{}).value;
  const duration = parseInt((document.getElementById('adm-quiz-duration')||{}).value) || 0;
  const startRaw = (document.getElementById('adm-quiz-start')||{}).value;
  const endRaw   = (document.getElementById('adm-quiz-end')||{}).value;

  if (!title)    return Swal.fire({ toast:true,position:'top-start',icon:'warning',title:'Enter a quiz title',showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
  if (!subject)  return Swal.fire({ toast:true,position:'top-start',icon:'warning',title:'Select a subject',showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
  if (duration < 1) return Swal.fire({ toast:true,position:'top-start',icon:'warning',title:'Set a valid duration',showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
  if (window._adminQuizQuestions.length === 0) return Swal.fire({ toast:true,position:'top-start',icon:'warning',title:'Add at least one question',showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
  
  for (const [qi, q] of window._adminQuizQuestions.entries()) {
    if (!q.q) return Swal.fire({ toast:true,position:'top-start',icon:'warning',title:`Q${qi+1}: Enter question text`,showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
    if (q.opts.some(o => !o)) return Swal.fire({ toast:true,position:'top-start',icon:'warning',title:`Q${qi+1}: Fill all 4 options`,showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
  }

  const quizData = {
    title, subject, duration,
    questions: window._adminQuizQuestions.map(q => ({ q: q.q, qImg: q.qImg||'', opts: q.opts, optImgs: q.optImgs||['','','',''], correct: q.correct })),
    startAt: startRaw ? new Date(startRaw).getTime() : null,
    endAt: endRaw ? new Date(endRaw).getTime() : null,
    createdBy: _currentUser?.username || 'Admin',
  };

  try {
    if (window._editingQuizId) {
      // UPDATE existing quiz
      await setDoc(doc(db,'quizzes', window._editingQuizId), quizData, { merge: true });
      _bumpVersion('quizzesAt');
      Swal.fire({ toast:true,position:'top-start',icon:'success',title:'Quiz updated!',showConfirmButton:false,timer:2200,background:'#111',color:'#fff' });
    } else {
      // CREATE new quiz
      quizData.active = false;
      quizData.createdAt = serverTimestamp();
      await addDoc(collection(db, 'quizzes'), quizData);
      _bumpVersion('quizzesAt');
      Swal.fire({ toast:true,position:'top-start',icon:'success',title:'Quiz saved!',showConfirmButton:false,timer:2200,background:'#111',color:'#fff' });
    }
    // Reset form
    ['adm-quiz-title','adm-quiz-duration','adm-quiz-start','adm-quiz-end'].forEach(id => { const el = document.getElementById(id); if(el) el.value = ''; });
    const subEl = document.getElementById('adm-quiz-subject'); if(subEl) subEl.value = '';
    window._adminQuizQuestions = [];
    window._editingQuizId = null;
    renderAdminQuizQuestions();
    // Reset save button
    const saveBtn = document.getElementById('adm-quiz-save-btn');
    if (saveBtn) { saveBtn.textContent = '💾 Save Quiz'; saveBtn.style.background = ''; saveBtn.style.borderColor = ''; saveBtn.style.color = ''; }
    window.loadAdminQuizList();
  } catch(e) { swalError('Error: '+e.message); }
};

window.loadAdminQuizList = async function() {
  const container = document.getElementById('admin-quiz-list');
  if (!container) return;
  container.innerHTML = '<div style="color:rgba(255,255,255,0.3);font-size:0.8rem;">Loading...</div>';
  try {
    const qs = await getDocs(query(collection(db,'quizzes'), orderBy('createdAt','desc')));
    if (qs.empty) { container.innerHTML = '<div style="color:rgba(255,255,255,0.25);font-size:0.8rem;">No quizzes yet.</div>'; return; }
    container.innerHTML = qs.docs.map(d => {
      const q = d.data();
      const subName = SUBJECT_NAMES[q.subject] || q.subject;
      const now = Date.now();
      const isAutoLive = q.startAt && q.endAt && now >= q.startAt && now <= q.endAt;
      const status = (q.active || isAutoLive)
        ? `<span style="display:inline-flex;align-items:center;gap:5px;background:rgba(0,255,0,0.08);border:1px solid rgba(0,255,0,0.25);color:#00dd44;padding:2px 9px 2px 7px;border-radius:20px;font-size:0.65rem;font-weight:700;"><span style="width:6px;height:6px;border-radius:50%;background:#00dd44;display:inline-block;animation:liveDotBlink 1.4s ease-in-out infinite;"></span>LIVE</span>`
        : `<span style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:rgba(255,255,255,0.35);padding:2px 9px;border-radius:20px;font-size:0.65rem;">Inactive</span>`;
      const fmtTime = (ts) => ts ? new Date(ts).toLocaleString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : null;
      const schedInfo = q.startAt
        ? `<div style="font-size:0.67rem;color:rgba(255,204,0,0.7);margin-top:3px;"><i class="fas fa-calendar-alt" style="margin-right:3px;"></i>Start: ${fmtTime(q.startAt)}${q.endAt ? ' → End: '+fmtTime(q.endAt) : ''}</div>`
        : '';
      return `
        <div style="background:rgba(168,85,247,0.05);border:1px solid rgba(168,85,247,0.15);border-radius:12px;padding:13px;margin-bottom:9px;">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
            <div style="flex:1;min-width:0;">
              <div style="font-weight:800;font-size:1rem;color:#fff;margin-bottom:2px;">${subName}</div>
              <div style="font-size:0.75rem;color:rgba(255,255,255,0.5);font-weight:600;margin-bottom:2px;">${q.title} · ${q.questions?.length||0} Qs · ${q.duration} min</div>
              ${schedInfo}
            </div>
            <div>${status}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">
            ${!q.active
              ? `<button onclick="activateQuiz('${d.id}')" style="background:rgba(0,255,0,0.1);border:1px solid rgba(0,255,0,0.3);color:#00ff00;padding:4px 11px;border-radius:7px;cursor:pointer;font-size:0.68rem;font-family:inherit;font-weight:600;">▶ Activate</button>`
              : `<button onclick="deactivateQuiz('${d.id}')" style="background:rgba(255,68,68,0.1);border:1px solid rgba(255,68,68,0.3);color:#ff6666;padding:4px 11px;border-radius:7px;cursor:pointer;font-size:0.68rem;font-family:inherit;font-weight:600;">⏹ Deactivate</button>`
            }
            <button onclick="viewQuizLeaderboardAdmin('${d.id}','${q.title}')" style="background:rgba(0,255,255,0.07);border:1px solid rgba(0,255,255,0.22);color:#00ffff;padding:4px 11px;border-radius:7px;cursor:pointer;font-size:0.68rem;font-family:inherit;font-weight:600;">🏆 Leaderboard</button>
            <button onclick="editQuiz('${d.id}')" style="background:rgba(255,204,0,0.07);border:1px solid rgba(255,204,0,0.25);color:#ffcc00;padding:4px 11px;border-radius:7px;cursor:pointer;font-size:0.68rem;font-family:inherit;font-weight:600;">✏️ Edit</button>
            <button onclick="deleteQuiz('${d.id}')" style="background:rgba(255,68,68,0.07);border:1px solid rgba(255,68,68,0.18);color:#ff4444;padding:4px 9px;border-radius:7px;cursor:pointer;font-size:0.68rem;font-family:inherit;">🗑 Delete</button>
          </div>
        </div>
      `;
    }).join('');
  } catch(e) { container.innerHTML = `<div style="color:#ff4444;font-size:0.8rem;">${e.message}</div>`; }
};

window.activateQuiz = async function(quizId) {
  try {
    await setDoc(doc(db,'quizzes',quizId), { active:true, activatedAt: serverTimestamp() }, { merge:true });
    _bumpVersion('quizzesAt');
    Swal.fire({ toast:true,position:'top-start',icon:'success',title:'Quiz is now LIVE!',showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
    window.loadAdminQuizList();
  } catch(e) { swalError(e.message); }
};

window.deactivateQuiz = async function(quizId) {
  try {
    await setDoc(doc(db,'quizzes',quizId), { active:false }, { merge:true });
    _bumpVersion('quizzesAt');
    Swal.fire({ toast:true,position:'top-start',icon:'success',title:'Quiz deactivated',showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
    window.loadAdminQuizList();
  } catch(e) { swalError(e.message); }
};

window.deleteQuiz = async function(quizId) {
  if (!(await swalConfirm('Confirm', 'Delete this quiz and all its responses?'))) return;
  try {
    await deleteDoc(doc(db,'quizzes',quizId));
    _bumpVersion('quizzesAt');
    // delete responses
    const rs = await getDocs(query(collection(db,'quizResponses')));
    await Promise.all(rs.docs.filter(d => d.data().quizId === quizId).map(d => deleteDoc(doc(db,'quizResponses',d.id))));
    window.loadAdminQuizList();
    Swal.fire({ toast:true,position:'top-start',icon:'success',title:'Quiz deleted',showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
  } catch(e) { swalError(e.message); }
};

// ---- Edit Quiz: load existing quiz data into the create form ----
window._editingQuizId = null;

window.editQuiz = async function(quizId) {
  if (!isAdmin()) return;
  try {
    const snap = await getDoc(doc(db,'quizzes',quizId));
    if (!snap.exists()) return swalWarn('Quiz not found');
    const q = snap.data();

    // Scroll to create form
    const formEl = document.getElementById('adm-quiz-title');
    if (formEl) formEl.scrollIntoView({ behavior:'smooth', block:'center' });

    // Fill form fields
    const setVal = (id, val) => { const el = document.getElementById(id); if(el) el.value = val ?? ''; };
    setVal('adm-quiz-title', q.title);
    setVal('adm-quiz-subject', q.subject);
    setVal('adm-quiz-duration', q.duration);
    setVal('adm-quiz-start', q.startAt ? new Date(q.startAt).toISOString().slice(0,16) : '');
    setVal('adm-quiz-end',   q.endAt   ? new Date(q.endAt).toISOString().slice(0,16)   : '');

    // Load questions
    window._adminQuizQuestions = (q.questions || []).map(qObj => ({
      q: qObj.q || '',
      qImg: qObj.qImg || '',
      opts: qObj.opts || ['','','',''],
      optImgs: qObj.optImgs || ['','','',''],
      correct: qObj.correct ?? 0,
    }));
    renderAdminQuizQuestions();

    // Mark editing mode
    window._editingQuizId = quizId;

    // Change save button text
    const saveBtn = document.getElementById('adm-quiz-save-btn');
    if (saveBtn) {
      saveBtn.textContent = '💾 Update Quiz';
      saveBtn.style.background = 'linear-gradient(135deg,rgba(255,204,0,0.25),rgba(255,204,0,0.1))';
      saveBtn.style.borderColor = 'rgba(255,204,0,0.4)';
      saveBtn.style.color = '#ffcc00';
    }

    Swal.fire({ toast:true,position:'top-start',icon:'info',title:'Quiz loaded for editing',showConfirmButton:false,timer:2000,background:'#111',color:'#fff' });
  } catch(e) { swalError('Error loading quiz: '+e.message); }
};

// ---- Student: Load Quiz Lobby ----
let _activeQuizFilter = 'all';

window.loadQuizSection = async function() {
  // Always reset to lobby view when this is called
  const _lobby = document.getElementById('quiz-lobby');
  const _takeUI = document.getElementById('quiz-take-ui');
  const _lbUI = document.getElementById('quiz-leaderboard-ui');
  if (_lobby)  _lobby.style.display  = 'block';
  if (_takeUI) _takeUI.style.display = 'none';
  if (_lbUI)   _lbUI.style.display   = 'none';

  const container = document.getElementById('quiz-list-container');
  if (!container) return;

  // ── Cache: only show loading spinner if we have no cached data ──
  const CACHE_TTL = 480 * 1000; // 8 minutes — reduces Firestore reads
  const now = Date.now();
  const hasFreshCache = window._quizCache && (now - window._quizCache.ts < CACHE_TTL);
  if (!hasFreshCache) {
    // PERF: check localStorage prefetch before showing spinner
    try {
      const lsRaw = localStorage.getItem('bfcai_quiz_prefetch');
      const lsCache = lsRaw ? JSON.parse(lsRaw) : null;
      if (lsCache && lsCache.quizzes && (now - lsCache.ts < 15 * 60 * 1000)) {
        // Rebuild window._quizCache from localStorage so the render below uses it
        if (!window._quizCache) {
          window._quizCache = {
            qs: { docs: lsCache.quizzes.map(q => ({ id: q.id, data: () => q })), empty: lsCache.quizzes.length === 0, size: lsCache.quizzes.length },
            doneMap: lsCache.doneMap || {}, // restored: shows correct completed/score state
            ts: lsCache.ts,
          };
        }
        // No spinner - render immediately from cache with correct completion state
      } else {
        container.innerHTML = '<div style="color:rgba(255,255,255,0.3);font-size:0.85rem;text-align:center;padding:40px;grid-column:1/-1;">Loading...</div>';
      }
    } catch(e) {
      container.innerHTML = '<div style="color:rgba(255,255,255,0.3);font-size:0.85rem;text-align:center;padding:40px;grid-column:1/-1;">Loading...</div>';
    }
  }
  try {
    let qs, doneMap = {};
    const uid = _currentUser?.uid;

    // Re-read: localStorage may have rebuilt the cache above
    const hasFreshCache2 = window._quizCache && (now - window._quizCache.ts < CACHE_TTL);
    if (hasFreshCache || hasFreshCache2) {
      qs = window._quizCache.qs;
      doneMap = window._quizCache.doneMap || {};
    } else {
      qs = await getDocs(query(collection(db,'quizzes'), orderBy('createdAt','desc')));
      if (uid) {
        const rs = await getDocs(query(collection(db,'quizResponses'), where('userId','==',uid)));
        rs.docs.forEach(d => { doneMap[d.data().quizId] = d.data(); });
      }
      window._quizCache = { qs, doneMap, ts: now };
      // Update localStorage with fresh doneMap from server
      try {
        const cached = JSON.parse(localStorage.getItem('bfcai_quiz_prefetch') || 'null');
        if (cached && cached.quizzes) {
          cached.doneMap = doneMap;
          cached.ts = now;
          localStorage.setItem('bfcai_quiz_prefetch', JSON.stringify(cached));
        }
      } catch(e) {}
    }

    if (qs.empty) {
      document.getElementById('quiz-subject-tabs').innerHTML = '';
      container.innerHTML = `<div style="text-align:center;padding:60px 20px;grid-column:1/-1;color:rgba(255,255,255,0.25);">
        <i class="fas fa-bolt" style="font-size:2.5rem;color:rgba(168,85,247,0.25);margin-bottom:16px;display:block;"></i>
        <div style="font-size:1rem;font-weight:700;margin-bottom:6px;">No quizzes yet</div>
        <div style="font-size:0.78rem;">Your instructor hasn't published any quizzes yet.</div>
      </div>`;
      return;
    }

    const allQuizzes = qs.docs.map(d => ({ id: d.id, ...d.data() }));

    // Sort: active/upcoming first (soonest startAt), expired last
    allQuizzes.sort((a, b) => {
      const _now = Date.now();
      const aExpired = !!(a.endAt && a.endAt < _now);
      const bExpired = !!(b.endAt && b.endAt < _now);
      if (aExpired && !bExpired) return 1;
      if (!aExpired && bExpired) return -1;
      const aT = a.startAt || Infinity;
      const bT = b.startAt || Infinity;
      return aT - bT;
    });

    // Build subject filter tabs
    const usedSubjects = [...new Set(allQuizzes.map(q => q.subject).filter(Boolean))];
    const tabsEl = document.getElementById('quiz-subject-tabs');
    if (tabsEl) {
      tabsEl.innerHTML = [
        { key:'all', label:'All Quizzes' },
        ...usedSubjects.map(s => ({ key:s, label:(SUBJECT_NAMES[s]||s) }))
      ].map(tab => `
        <button onclick="window.setQuizFilter('${tab.key}')" id="qftab-${tab.key}"
          class="quiz-filter-tab ${_activeQuizFilter===tab.key?'qft-active':''}"
          style="
            padding:7px 16px;border-radius:30px;font-size:0.76rem;font-weight:600;cursor:pointer;
            border:1px solid ${_activeQuizFilter===tab.key?'rgba(168,85,247,0.55)':'rgba(255,255,255,0.1)'};
            background:${_activeQuizFilter===tab.key?'rgba(168,85,247,0.16)':'transparent'};
            color:${_activeQuizFilter===tab.key?'#c084fc':'rgba(255,255,255,0.5)'} !important;
            font-family:Poppins,sans-serif;white-space:nowrap;
            box-shadow:${_activeQuizFilter===tab.key?'0 0 14px rgba(168,85,247,0.2)':'none'};
          ">${tab.label}</button>
      `).join('');
    }

    const filtered = _activeQuizFilter === 'all'
      ? allQuizzes
      : allQuizzes.filter(q => q.subject === _activeQuizFilter);

    if (filtered.length === 0) {
      container.innerHTML = `<div style="text-align:center;padding:40px;grid-column:1/-1;color:rgba(255,255,255,0.25);font-size:0.85rem;">No quizzes for this subject yet.</div>`;
      return;
    }

    const filteredForCountdown = filtered; // keep reference for countdown
    container.innerHTML = filtered.map(q => {
      const done = doneMap[q.id];
      const subName = SUBJECT_NAMES[q.subject] || q.subject || '';
      const now = Date.now();
      const startsAt = q.startAt ? new Date(q.startAt) : null;
      const endsAt   = q.endAt   ? new Date(q.endAt)   : null;
      const notYet   = startsAt && startsAt.getTime() > now;
      const expired  = endsAt && endsAt.getTime() < now;
      const isWithinWindow = (!startsAt || startsAt.getTime() <= now) && (!endsAt || endsAt.getTime() >= now);
      const isAvailable = (q.active || isWithinWindow) && !notYet;
      // Quizzes are ALWAYS shown after expiry — only admin delete removes them
      // expired just changes the status badge, never hides the card
      const fmtTime = (d) => d ? d.toLocaleString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : '';

      // Leaderboard unlocks only AFTER: student submitted AND (no endAt OR quiz has expired)
      const lbUnlocked = done && (!endsAt || expired);
      const lbLocked   = done && endsAt && !expired; // submitted but quiz still running

      let statusBadge, actionBtn, scheduleInfo = '';

      if (startsAt || endsAt) {
        scheduleInfo = `<div style="font-size:0.68rem;color:rgba(255,204,0,0.65);margin-top:4px;">
          <i class="fas fa-clock" style="margin-right:3px;"></i>
          ${startsAt ? 'Opens: '+fmtTime(startsAt) : ''}${startsAt && endsAt ? ' · ' : ''}${endsAt ? 'Closes: '+fmtTime(endsAt) : ''}
        </div>`;
      }

      if (done) {
        const pct = Math.round((done.score / done.total) * 100);
        const scoreColor = pct >= 80 ? '#22c55e' : pct >= 50 ? '#fbbf24' : '#f87171';
        const scoreRgb   = pct >= 80 ? '34,197,94' : pct >= 50 ? '251,191,36' : '248,113,113';
        statusBadge = `<span style="background:rgba(${scoreRgb},0.08);border:1px solid rgba(${scoreRgb},0.22);color:${scoreColor};padding:3px 9px;border-radius:20px;font-size:0.63rem;font-weight:800;white-space:nowrap;">✓ ${done.score}/${done.total}</span>`;
        if (isAdmin()) {
          // Admin: always show leaderboard button (any time)
          actionBtn = `<button onclick="showLeaderboardFromLobby('${q.id}','${q.title.replace(/'/g,"\\'")}');"
            style="width:100%;padding:10px 14px;background:rgba(34,211,238,0.07);border:1px solid rgba(34,211,238,0.2);border-radius:10px;color:#22d3ee;font-weight:700;cursor:pointer;font-size:0.82rem;font-family:inherit;display:flex;align-items:center;justify-content:center;gap:8px;transition:all 0.2s;">
            <i class="fas fa-trophy" style="font-size:0.8rem;"></i> View Leaderboard</button>`;
        } else if (lbUnlocked && !isAdmin()) {
          // Student: show score + rank + review button (no leaderboard)
          const pct2 = Math.round((done.score / done.total) * 100);
          const sc2  = pct2 >= 80 ? '#22c55e' : pct2 >= 50 ? '#fbbf24' : '#f87171';
          const scRgb2 = pct2 >= 80 ? '34,197,94' : pct2 >= 50 ? '251,191,36' : '248,113,113';
          actionBtn = `
            <div style="display:flex;gap:8px;align-items:stretch;">
              <div style="flex:1;background:rgba(${scRgb2},0.06);border:1px solid rgba(${scRgb2},0.18);border-radius:10px;padding:9px 12px;display:flex;align-items:center;gap:8px;">
                <i class="fas fa-check-circle" style="color:${sc2};font-size:0.9rem;flex-shrink:0;"></i>
                <div>
                  <div style="font-size:0.75rem;font-weight:800;color:${sc2};">${done.score}/${done.total} · ${pct2}%</div>
                  <div id="rank-display-${q.id}" style="font-size:0.62rem;color:rgba(255,255,255,0.3);margin-top:1px;">Loading rank...</div>
                </div>
              </div>
              <button onclick="reviewQuizAnswers('${q.id}')" style="padding:9px 13px;background:rgba(167,139,250,0.08);border:1px solid rgba(167,139,250,0.22);border-radius:10px;color:#a78bfa;font-weight:700;cursor:pointer;font-size:0.75rem;font-family:inherit;white-space:nowrap;transition:all 0.2s;display:flex;align-items:center;gap:5px;">
                <i class="fas fa-eye" style="font-size:0.72rem;"></i> Review
              </button>
            </div>`;
        } else {
          // lbLocked: submitted but quiz still running — student sees score only, rank hidden until quiz ends
          const pct3 = Math.round((done.score / done.total) * 100);
          const sc3  = pct3 >= 80 ? '#22c55e' : pct3 >= 50 ? '#fbbf24' : '#f87171';
          const scRgb3 = pct3 >= 80 ? '34,197,94' : pct3 >= 50 ? '251,191,36' : '248,113,113';
          actionBtn = `
            <div style="display:flex;gap:8px;align-items:stretch;">
              <div style="flex:1;background:rgba(${scRgb3},0.06);border:1px solid rgba(${scRgb3},0.18);border-radius:10px;padding:9px 12px;display:flex;align-items:center;gap:8px;">
                <i class="fas fa-check-circle" style="color:${sc3};font-size:0.9rem;flex-shrink:0;"></i>
                <div>
                  <div style="font-size:0.75rem;font-weight:800;color:${sc3};">${done.score}/${done.total} · ${pct3}%</div>
                  <div style="font-size:0.62rem;color:rgba(255,200,0,0.55);margin-top:1px;"><i class='fas fa-lock lock-icon-anim' style='font-size:0.55rem;margin-right:3px;cursor:pointer;'></i>Rank unlocks after quiz ends</div>
                </div>
              </div>
              <button onclick="reviewQuizAnswers('${q.id}')" style="padding:9px 13px;background:rgba(167,139,250,0.08);border:1px solid rgba(167,139,250,0.22);border-radius:10px;color:#a78bfa;font-weight:700;cursor:pointer;font-size:0.75rem;font-family:inherit;white-space:nowrap;transition:all 0.2s;display:flex;align-items:center;gap:5px;">
                <i class="fas fa-eye" style="font-size:0.72rem;"></i> Review
              </button>
            </div>`;
        }
      } else if (expired) {
        statusBadge = `<span style="background:rgba(248,113,113,0.08);border:1px solid rgba(248,113,113,0.2);color:#f87171;padding:3px 9px;border-radius:20px;font-size:0.63rem;font-weight:700;white-space:nowrap;">Ended</span>`;
        actionBtn = `<button disabled style="width:100%;padding:10px;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.06);border-radius:10px;color:rgba(255,255,255,0.18);font-weight:700;font-size:0.82rem;font-family:inherit;letter-spacing:0.3px;">Quiz Closed</button>`;
      } else if (!isAvailable) {
        statusBadge = notYet
          ? `<span style="background:rgba(251,191,36,0.09);border:1px solid rgba(251,191,36,0.25);color:#fbbf24;padding:3px 9px;border-radius:20px;font-size:0.63rem;font-weight:700;white-space:nowrap;">⏳ Soon</span>`
          : `<span style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);color:rgba(255,255,255,0.28);padding:3px 9px;border-radius:20px;font-size:0.63rem;white-space:nowrap;">Inactive</span>`;
        actionBtn = notYet
          ? `<div id="countdown-${q.id}" style="width:100%;padding:11px;background:rgba(251,191,36,0.04);border:1px solid rgba(251,191,36,0.15);border-radius:10px;text-align:center;">
              <div style="font-size:0.62rem;color:rgba(251,191,36,0.55);margin-bottom:8px;font-weight:700;letter-spacing:1.2px;">STARTS IN</div>
              <div style="display:flex;justify-content:center;align-items:baseline;gap:6px;">
                <div style="text-align:center;">
                  <div class="cd-num" id="cd-h-${q.id}" style="font-size:1.5rem;font-weight:900;color:#fbbf24;line-height:1;min-width:36px;font-variant-numeric:tabular-nums;">--</div>
                  <div style="font-size:0.55rem;color:rgba(251,191,36,0.45);margin-top:2px;letter-spacing:1px;">HRS</div>
                </div>
                <div style="font-size:1.2rem;font-weight:800;color:rgba(251,191,36,0.35);margin-bottom:10px;">:</div>
                <div style="text-align:center;">
                  <div class="cd-num" id="cd-m-${q.id}" style="font-size:1.5rem;font-weight:900;color:#fbbf24;line-height:1;min-width:36px;font-variant-numeric:tabular-nums;">--</div>
                  <div style="font-size:0.55rem;color:rgba(251,191,36,0.45);margin-top:2px;letter-spacing:1px;">MIN</div>
                </div>
                <div style="font-size:1.2rem;font-weight:800;color:rgba(251,191,36,0.35);margin-bottom:10px;">:</div>
                <div style="text-align:center;">
                  <div class="cd-num" id="cd-s-${q.id}" style="font-size:1.5rem;font-weight:900;color:#fbbf24;line-height:1;min-width:36px;font-variant-numeric:tabular-nums;">--</div>
                  <div style="font-size:0.58rem;color:rgba(255,204,0,0.5);margin-top:3px;letter-spacing:1px;">SEC</div>
                </div>
              </div>
            </div>`
          : `<button disabled style="width:100%;padding:11px;margin-top:12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:10px;color:rgba(255,255,255,0.2);font-weight:700;font-size:0.84rem;font-family:inherit;">Not Available</button>`;
      } else {
        statusBadge = `<span style="display:inline-flex;align-items:center;gap:5px;background:rgba(168,85,247,0.12);border:1px solid rgba(168,85,247,0.32);color:#c084fc;padding:3px 10px 3px 8px;border-radius:20px;font-size:0.65rem;font-weight:700;white-space:nowrap;"><span style="width:7px;height:7px;border-radius:50%;background:#c084fc;display:inline-block;animation:liveDotBlinkCard 1.4s ease-in-out infinite;flex-shrink:0;"></span>LIVE</span>`;
        actionBtn = `<button onclick="startQuiz('${q.id}')"
          style="width:100%;padding:11px 14px;background:linear-gradient(135deg,rgba(167,139,250,0.22),rgba(167,139,250,0.1));border:1px solid rgba(167,139,250,0.4);border-radius:10px;color:#c4b5fd;font-weight:800;cursor:pointer;font-size:0.88rem;font-family:inherit;display:flex;align-items:center;justify-content:center;gap:9px;transition:all 0.22s;letter-spacing:0.3px;">
          <i class="fas fa-play" style="font-size:0.72rem;"></i> Start Quiz
        </button>`;
      }

      const _ci = filtered.indexOf(q);
      const _delay = (_ci * 0.07).toFixed(2);

      // ── Color palette per state ──
      const palette = done
        ? { ac:'#22c55e', rgb:'34,197,94',   border:'rgba(34,197,94,0.22)',  glow:'rgba(34,197,94,0.07)',  bg:'rgba(34,197,94,0.04)'   }
        : expired
        ? { ac:'#f87171', rgb:'248,113,113',  border:'rgba(248,113,113,0.2)', glow:'rgba(248,113,113,0.05)',bg:'rgba(248,113,113,0.03)' }
        : notYet
        ? { ac:'#fbbf24', rgb:'251,191,36',   border:'rgba(251,191,36,0.22)', glow:'rgba(251,191,36,0.07)', bg:'rgba(251,191,36,0.04)'  }
        : { ac:'#a78bfa', rgb:'167,139,250',  border:'rgba(167,139,250,0.25)',glow:'rgba(167,139,250,0.1)', bg:'rgba(167,139,250,0.05)' };

      // ── Quiz type icon & label ──
      const typeMap = {
        code:     { icon:'fa-laptop-code', label:'Code Challenge', color:'#34d399', rgb:'52,211,153'  },
        terminal: { icon:'fa-terminal',    label:'CLI Task',       color:'#38bdf8', rgb:'56,189,248'  },
        mcq:      { icon:'fa-list-check',  label:`${(q.questions?.length||0)} Questions`, color:'#a78bfa', rgb:'167,139,250' },
      };
      const typeInfo = typeMap[q.quizType] || typeMap.mcq;

      // ── Score ring SVG (shown when done) ──
      const scoreRing = done ? (() => {
        const pct = Math.round((done.score / done.total) * 100);
        const sc = pct>=80?'34,197,94':pct>=50?'251,191,36':'248,113,113';
        const scHex = pct>=80?'#22c55e':pct>=50?'#fbbf24':'#f87171';
        const r = 14, circ = 2*Math.PI*r, dash = (pct/100)*circ, offset = circ - dash;
        return `<div style="position:relative;width:44px;height:44px;flex-shrink:0;">
          <svg width="44" height="44" viewBox="0 0 44 44" style="transform:rotate(-90deg);">
            <circle cx="22" cy="22" r="${r}" fill="none" stroke="rgba(${sc},0.12)" stroke-width="3.5"/>
            <circle cx="22" cy="22" r="${r}" fill="none" stroke="${scHex}" stroke-width="3.5"
              stroke-dasharray="${circ}" stroke-dashoffset="${offset}"
              stroke-linecap="round"
              style="animation:scoreRingFill 1s ${_delay}s cubic-bezier(0.34,1.56,0.64,1) both;"/>
          </svg>
          <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:0.58rem;font-weight:800;color:${scHex};">${pct}%</div>
        </div>`;
      })() : '';

      // ── LIVE scanline effect ──
      const liveScan = (!done && !expired && !notYet) ? `
        <div style="position:absolute;inset:0;overflow:hidden;pointer-events:none;border-radius:16px;">
          <div style="position:absolute;left:0;right:0;height:40%;background:linear-gradient(transparent,rgba(${palette.rgb},0.04),transparent);animation:liveCardScan 3.5s ease-in-out infinite;"></div>
        </div>` : '';

      return `
        <div style="
          background:linear-gradient(145deg,rgba(255,255,255,0.028) 0%,rgba(255,255,255,0.012) 100%);
          border:1px solid ${palette.border};
          border-radius:16px;
          position:relative;overflow:hidden;
          box-shadow:0 2px 16px ${palette.glow};
          animation:quizCardIn 0.45s cubic-bezier(0.34,1.56,0.64,1) both;
          animation-delay:${Math.min(_delay,0.35)}s;
          transition:transform 0.24s cubic-bezier(0.34,1.56,0.64,1),box-shadow 0.24s,border-color 0.24s;
          cursor:default;
        "
        onmouseover="this.style.transform='translateY(-4px)';this.style.boxShadow='0 12px 32px ${palette.glow.replace('0.07','0.18').replace('0.1','0.2').replace('0.05','0.12')}';"
        onmouseout="this.style.transform='';this.style.boxShadow='0 2px 16px ${palette.glow}';">

          ${liveScan}

          <!-- left color stripe -->
          <div style="position:absolute;top:0;left:0;bottom:0;width:3px;background:linear-gradient(180deg,${palette.ac},${palette.ac}44);border-radius:16px 0 0 16px;"></div>

          <!-- content -->
          <div style="padding:16px 16px 16px 20px;">

            <!-- header row: type icon + subject + status badge -->
            <div style="display:flex;align-items:flex-start;gap:12px;margin-bottom:12px;">

              <!-- type icon box -->
              <div style="
                width:42px;height:42px;flex-shrink:0;border-radius:11px;
                background:rgba(${typeInfo.rgb},0.1);border:1px solid rgba(${typeInfo.rgb},0.2);
                display:flex;align-items:center;justify-content:center;
                animation:iconPop 0.5s ${_delay}s cubic-bezier(0.34,1.56,0.64,1) both;
              ">
                <i class="fas ${typeInfo.icon}" style="font-size:1.1rem;color:${typeInfo.color};"></i>
              </div>

              <!-- title area -->
              <div style="flex:1;min-width:0;padding-top:2px;">
                <div style="font-size:0.95rem;font-weight:800;color:#f1f5f9;line-height:1.25;margin-bottom:3px;word-break:break-word;">${subName}</div>
                ${q.title ? `<div style="font-size:0.7rem;color:rgba(255,255,255,0.35);word-break:break-word;">${q.title}</div>` : ''}
              </div>

              <!-- status badge + score ring -->
              <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex-shrink:0;">
                ${statusBadge}
                ${scoreRing}
              </div>
            </div>

            <!-- meta pills row -->
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
              <span style="display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:20px;background:rgba(${typeInfo.rgb},0.08);border:1px solid rgba(${typeInfo.rgb},0.18);font-size:0.65rem;font-weight:600;color:${typeInfo.color};">
                <i class="fas ${typeInfo.icon}" style="font-size:0.55rem;"></i>${typeInfo.label}
              </span>
              <span style="display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:20px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);font-size:0.65rem;font-weight:600;color:rgba(255,255,255,0.45);">
                <i class="fas fa-clock" style="font-size:0.55rem;"></i>${q.duration} min
              </span>
              ${scheduleInfo ? `<span style="display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:20px;background:rgba(251,191,36,0.06);border:1px solid rgba(251,191,36,0.14);font-size:0.63rem;font-weight:500;color:rgba(251,191,36,0.7);">
                <i class="fas fa-calendar-alt" style="font-size:0.55rem;"></i>${(() => {
                  const parts = [];
                  if (startsAt) parts.push(fmtTime(startsAt));
                  if (endsAt)   parts.push(fmtTime(endsAt));
                  return parts.join(' → ');
                })()}
              </span>` : ''}
            </div>

            <!-- divider -->
            <div style="height:1px;background:linear-gradient(90deg,rgba(255,255,255,0.06),transparent);margin-bottom:12px;"></div>

            <!-- action area -->
            ${actionBtn}
          </div>
        </div>
      `;
    }).join('');

    // Start live countdowns for upcoming quizzes
    window._startCountdowns(filteredForCountdown);

    // Update LIVE badge in sidebar
    window._updateQuizLiveBadge(allQuizzes);

    // Load ranks for completed quizzes — fetched ONCE per session, then cached
    if (uid && !isAdmin()) {
      const rankedQuizzes = filtered.filter(q => {
        const done = doneMap[q.id];
        const endsAt = q.endAt ? new Date(q.endAt) : null;
        const expired = endsAt && endsAt.getTime() < Date.now();
        return done && expired && !!document.getElementById('rank-display-' + q.id);
      });
      if (rankedQuizzes.length > 0) {
        (async () => {
          try {
            // ── Only fetch from Firestore once per session ──
            if (!window._rankCache) {
              const [rsAll, usersDocs] = await Promise.all([
                getDocs(collection(db, 'quizResponses')),
                getUsers(),
              ]);
              const adminUids = new Set(usersDocs
                .filter(d => { const r = d.data().role; return r==='owner'||r==='admin'; })
                .map(d => d.id)
              );
              window._rankCache = { rsAll, adminUids };
            }
            const { rsAll, adminUids } = window._rankCache;
            rankedQuizzes.forEach(q => {
              const rankEl2 = document.getElementById('rank-display-' + q.id);
              if (!rankEl2) return;
              const responses = rsAll.docs
                .filter(d => d.data().quizId === q.id && !adminUids.has(d.data().userId))
                .map(d => d.data());
              responses.sort((a, b) => b.score - a.score || a.timeTaken - b.timeTaken);
              const myRank = responses.findIndex(r => r.userId === uid);
              if (myRank >= 0) {
                const suffix = myRank === 0 ? '🥇' : myRank === 1 ? '🥈' : myRank === 2 ? '🥉' : '';
                rankEl2.innerHTML = `${suffix} Rank #${myRank + 1}`;
              } else {
                rankEl2.innerHTML = `<span style="color:rgba(255,68,68,0.7);">⚠️ Removed from leaderboard</span>`;
              }
            });
          } catch(e) { /* silent */ }
        })();
      }
    }
  } catch(e) { container.innerHTML = `<div style="color:#ff4444;font-size:0.8rem;grid-column:1/-1;">${e.message}</div>`; }
};

// ---- Countdown timers for upcoming quizzes ----
window._countdownIntervals = window._countdownIntervals || {};

// ── Quiz LIVE badge ──────────────────────────────
window._quizLiveInterval = window._quizLiveInterval || null;

window._updateQuizLiveBadge = function(quizzes) {
  const badge = document.getElementById('quiz-live-badge');
  if (!badge) return;

  const checkLive = () => {
    const now = Date.now();
    const hasLive = (quizzes || window._quizCache || []).some(q => {
      if (!q.active && !q.startAt && !q.endAt) return false;
      const started = !q.startAt || now >= q.startAt;
      const notEnded = !q.endAt   || now <= q.endAt;
      return q.active && started && notEnded;
    });
    badge.style.display = hasLive ? 'inline-flex' : 'none';
  };

  checkLive(); // immediate check

  // Clear old interval and start fresh
  if (window._quizLiveInterval) clearInterval(window._quizLiveInterval);
  window._quizLiveInterval = setInterval(checkLive, 30_000); // recheck every 30s
};

// ── Startup LIVE check (runs once on login, before user visits quizzes) ──
window._startupQuizLiveCheck = async function() {
  try {
    const qs = await getDocs(query(collection(db,'quizzes'), where('active','==',true)));
    const liveQuizzes = qs.docs.map(d => ({ id:d.id, ...d.data() }));
    window._updateQuizLiveBadge(liveQuizzes);
  } catch(e) { /* silent fail */ }
};


window._startCountdowns = function(quizzes) {
  // Clear old intervals
  Object.values(window._countdownIntervals).forEach(clearInterval);
  window._countdownIntervals = {};

  quizzes.forEach(q => {
    if (!q.startAt) return;
    const now = Date.now();
    if (q.startAt <= now) return; // already started

    const tick = () => {
      const diff = q.startAt - Date.now();
      if (diff <= 0) {
        clearInterval(window._countdownIntervals[q.id]);
        // Reload to show Start Quiz button
        window.loadQuizSection();
        return;
      }
      const hEl = document.getElementById('cd-h-' + q.id);
      const mEl = document.getElementById('cd-m-' + q.id);
      const sEl = document.getElementById('cd-s-' + q.id);
      if (!hEl) { clearInterval(window._countdownIntervals[q.id]); return; }
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      hEl.textContent = String(h).padStart(2,'0');
      mEl.textContent = String(m).padStart(2,'0');
      sEl.textContent = String(s).padStart(2,'0');
    };
    tick();
    window._countdownIntervals[q.id] = setInterval(tick, 1000);
  });
};

window.setQuizFilter = function(key) {
  _activeQuizFilter = key;
  window.loadQuizSection();
};

// ---- Student: Review Quiz Answers ----
window.reviewQuizAnswers = async function(quizId) {
  const uid = getCurrentUser()?.uid;
  if (!uid) return;

  Swal.fire({
    title: '<span style="color:#a855f7;">📋 Reviewing Answers...</span>',
    html: '<div style="text-align:center;padding:20px;color:rgba(255,255,255,0.35);">Loading...</div>',
    background: '#0a0a0a', color: '#fff',
    showConfirmButton: false, showCloseButton: true,
  });

  try {
    // Get quiz questions
    const quizSnap = await getDoc(doc(db, 'quizzes', quizId));
    if (!quizSnap.exists()) return Swal.fire({ title: 'Error', text: 'Quiz not found', background: '#0a0a0a', color: '#fff' });
    const quizData = quizSnap.data();
    const questions = quizData.questions || [];

    // Get this student's response
    const rs = await getDocs(collection(db, 'quizResponses'));
    const myResponse = rs.docs.find(d => d.data().quizId === quizId && d.data().userId === uid);
    if (!myResponse) return Swal.fire({ title: 'Not found', text: 'No submission found for this quiz.', background: '#0a0a0a', color: '#fff' });

    const resp = myResponse.data();
    const savedAnswers = resp.answers || []; // array of {chosen, correct}

    const html = questions.map((q, qi) => {
      const ans = savedAnswers[qi];
      const chosen  = ans ? ans.chosen  : null;
      const correct = ans ? ans.correct : q.correct;
      const isCorrect = chosen === correct;

      const opts = (q.opts || []).map((opt, oi) => {
        const isChosen  = oi === chosen;
        const isCorrectOpt = oi === correct;
        let bg    = 'rgba(255,255,255,0.03)';
        let border = 'rgba(255,255,255,0.08)';
        let color  = 'rgba(255,255,255,0.65)';
        let icon   = '';
        if (isCorrectOpt) { bg = 'rgba(0,255,0,0.06)'; border = 'rgba(0,255,0,0.3)'; color = '#00ff00'; icon = '<i class="fas fa-check" style="color:#00ff00;font-size:0.75rem;flex-shrink:0;"></i>'; }
        if (isChosen && !isCorrectOpt) { bg = 'rgba(255,68,68,0.07)'; border = 'rgba(255,68,68,0.3)'; color = '#ff6666'; icon = '<i class="fas fa-times" style="color:#ff6666;font-size:0.75rem;flex-shrink:0;"></i>'; }

        return `<div style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:9px;border:1px solid ${border};background:${bg};margin-bottom:6px;">
          <span style="font-size:0.78rem;color:${color};font-weight:${isChosen||isCorrectOpt?700:400};">${['A','B','C','D'][oi]}. ${opt}</span>
          <div style="margin-left:auto;">${icon}</div>
        </div>`;
      }).join('');

      const qIcon = isCorrect
        ? '<span style="color:#00ff00;font-size:0.8rem;">✓</span>'
        : chosen === null
          ? '<span style="color:rgba(255,255,255,0.3);font-size:0.8rem;">—</span>'
          : '<span style="color:#ff6666;font-size:0.8rem;">✗</span>';

      return `<div style="background:rgba(255,255,255,0.02);border:1px solid rgba(168,85,247,0.12);border-radius:13px;padding:16px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
          <div style="font-size:0.65rem;font-weight:700;color:#a855f7;letter-spacing:1px;">Q${qi + 1}</div>
          ${qIcon}
          <div style="font-size:0.85rem;font-weight:600;color:#fff;flex:1;line-height:1.45;">${q.q}</div>
        </div>
        ${opts}
        ${chosen === null ? '<div style="font-size:0.7rem;color:rgba(255,204,0,0.6);margin-top:6px;"><i class="fas fa-minus-circle" style="margin-right:4px;"></i>Not answered</div>' : ''}
      </div>`;
    }).join('');

    const pct = Math.round(resp.score / resp.total * 100);
    const sc  = pct >= 80 ? '#00ff00' : pct >= 50 ? '#ffcc00' : '#ff6b6b';

    Swal.fire({
      title: `<span style="color:#a855f7;">📋 ${quizData.title || 'Quiz Review'}</span>`,
      html: `
        <div style="text-align:center;margin-bottom:16px;">
          <span style="font-size:1.6rem;font-weight:800;color:${sc};">${resp.score}/${resp.total}</span>
          <span style="font-size:0.8rem;color:rgba(255,255,255,0.35);margin-left:8px;">${pct}% · ${Math.floor(resp.timeTaken/60)}m ${resp.timeTaken%60}s</span>
        </div>
        <div style="max-height:60vh;overflow-y:auto;text-align:left;margin:0 -16px;padding:0 16px;">
          ${html}
        </div>`,
      background: '#0a0a0a', color: '#fff',
      showConfirmButton: false, showCloseButton: true,
      width: '600px',
    });
  } catch(e) {
    Swal.fire({ title: 'Error', html: `<p style="color:#ff6666;">${e.message}</p>`, background: '#0a0a0a', color: '#fff' });
  }
};

window.showLeaderboardFromLobby = async function(quizId, quizTitle) {
  document.getElementById('quiz-lobby').style.display = 'none';
  document.getElementById('quiz-take-ui').style.display = 'none';
  await showStudentLeaderboard(quizId, quizTitle);
};

// ---- Student: Start Quiz ----
let _activeQuizData = null;
let _activeQuizId   = null;
let _quizTimerInterval = null;
let _quizStartTime  = null;
let _quizAnswers    = {};

window.startQuiz = async function(quizId) {
  const user = getCurrentUser();
  if (!user) return;

  // Run both checks in parallel for speed
  const [rsSnap, snap] = await Promise.all([
    getDocs(query(collection(db,'quizResponses'), where('userId','==',user.uid), where('quizId','==',quizId), limit(1))),
    getDoc(doc(db,'quizzes',quizId))
  ]);

  if (!rsSnap.empty) {
    return Swal.fire({ toast:true,position:'top-start',icon:'info',title:'You already completed this quiz',showConfirmButton:false,timer:2500,background:'#111',color:'#fff' });
  }
  if (!snap.exists()) {
    return Swal.fire({ toast:true,position:'top-start',icon:'warning',title:'Quiz not found',showConfirmButton:false,timer:2500,background:'#111',color:'#fff' });
  }
  const qdata = snap.data();
  const now = Date.now();
  const isWithinWindow = (!qdata.startAt || now >= qdata.startAt) && (!qdata.endAt || now <= qdata.endAt);
  if (!qdata.active && !isWithinWindow) {
    return Swal.fire({ toast:true,position:'top-start',icon:'warning',title:'This quiz is not available right now',showConfirmButton:false,timer:2500,background:'#111',color:'#fff' });
  }
  if (qdata.endAt && now > qdata.endAt) {
    return Swal.fire({ toast:true,position:'top-start',icon:'warning',title:'This quiz has already ended',showConfirmButton:false,timer:2500,background:'#111',color:'#fff' });
  }

  _activeQuizData  = qdata;
  _activeQuizId    = quizId;

  // Restore saved session (if user left mid-quiz)
  const savedSession = (() => {
    try { return JSON.parse(localStorage.getItem('_quizSession_' + quizId)); } catch(e) { return null; }
  })();

  if (savedSession && savedSession.uid === user.uid) {
    _quizAnswers   = savedSession.answers || {};
    _quizStartTime = savedSession.startTime;

    // If time already ran out while user was away, auto-submit right away
    const totalSecs2 = qdata.duration * 60;
    const elapsedSecs2 = Math.floor((Date.now() - _quizStartTime) / 1000);
    if (elapsedSecs2 >= totalSecs2) {
      _activeQuizData = qdata;
      _activeQuizId   = quizId;
      try { localStorage.removeItem('_quizSession_' + quizId); } catch(e) {}
      // Brief notice then auto-submit
      await Swal.fire({
        title: '<span style="color:#ff6666;">⏰ Time\'s Up!</span>',
        html: '<p style="color:rgba(255,255,255,0.6);font-size:0.85rem;">You left and the timer ran out. Your quiz will be submitted with your saved answers.</p>',
        background: '#0a0a0a', color: '#fff',
        confirmButtonText: 'OK', confirmButtonColor: '#a855f7',
        timer: 3500, timerProgressBar: true,
      });
      window.submitQuiz(true);
      return;
    }
  } else {
    _quizAnswers   = {};
    _quizStartTime = Date.now();
    // Save new session
    localStorage.setItem('_quizSession_' + quizId, JSON.stringify({
      uid: user.uid, startTime: _quizStartTime, answers: {}
    }));
  }
  // Render content BEFORE showing UI (no flash of empty screen)
  document.getElementById('quiz-lobby').style.display = 'none';
  document.getElementById('quiz-leaderboard-ui').style.display = 'none';

  // Render header
  document.getElementById('quiz-take-header').innerHTML = `
    <div style="background:rgba(168,85,247,0.07);border:1px solid rgba(168,85,247,0.2);border-radius:14px;padding:16px 20px;margin-bottom:4px;">
      <div style="font-size:1.15rem;font-weight:800;color:#fff;margin-bottom:4px;">${_activeQuizData.title}</div>
      <div style="font-size:0.75rem;color:rgba(255,255,255,0.4);">${SUBJECT_NAMES[_activeQuizData.subject]||_activeQuizData.subject} · ${_activeQuizData.questions.length} Questions · Select one answer per question</div>
    </div>`;

  // Render questions with image support
  document.getElementById('quiz-questions-area').innerHTML = _activeQuizData.questions.map((q, qi) => `
    <div id="qq-block-${qi}" style="background:rgba(255,255,255,0.022);border:1px solid rgba(168,85,247,0.14);border-radius:14px;padding:18px;margin-bottom:14px;">
      <div style="font-size:0.7rem;font-weight:700;color:#a855f7;letter-spacing:1.2px;margin-bottom:8px;">QUESTION ${qi+1} / ${_activeQuizData.questions.length}</div>
      <div style="font-size:0.93rem;font-weight:600;color:#fff;margin-bottom:${q.qImg?'10px':'14px'};line-height:1.5;">${q.q}</div>
      ${q.qImg ? `<img src="${q.qImg}" style="max-width:100%;max-height:220px;border-radius:10px;border:1px solid rgba(168,85,247,0.2);display:block;margin-bottom:14px;object-fit:contain;"/>` : ''}
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${q.opts.map((opt, oi) => {
          const optImg = q.optImgs && q.optImgs[oi];
          return `<div id="qqopt-${qi}-${oi}" onclick="selectAnswer(${qi},${oi})" style="display:flex;align-items:${optImg?'flex-start':'center'};gap:12px;padding:12px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.08);background:rgba(255,255,255,0.02);cursor:pointer;transition:all 0.2s;">
            <div id="qqcirc-${qi}-${oi}" style="width:20px;height:20px;border-radius:50%;border:2px solid rgba(168,85,247,0.35);flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:all 0.2s;${optImg?'margin-top:2px':''}"></div>
            <div style="flex:1;">
              <span style="font-size:0.85rem;color:rgba(255,255,255,0.8);">${['A','B','C','D'][oi]}. ${opt}</span>
              ${optImg ? `<img src="${optImg}" style="max-width:100%;max-height:100px;border-radius:7px;border:1px solid rgba(168,85,247,0.15);display:block;margin-top:7px;object-fit:contain;"/>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>
  `).join('');

  // Restore previously selected answers in UI (if resuming)
  Object.entries(_quizAnswers).forEach(([qi, oi]) => {
    window.selectAnswer(parseInt(qi), oi);
  });

  // NOW show the UI with animation (content is already rendered)
  const _takeUI = document.getElementById('quiz-take-ui');
  _takeUI.style.opacity = '0';
  _takeUI.style.transform = 'translateY(16px)';
  _takeUI.style.display = 'block';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    _takeUI.style.transition = 'opacity 0.22s ease, transform 0.22s cubic-bezier(0.34,1.56,0.64,1)';
    _takeUI.style.opacity = '1';
    _takeUI.style.transform = 'translateY(0)';
  }));

  // Check if time already expired (user was away when timer ran out)
  const totalSecs = _activeQuizData.duration * 60;
  const elapsedSecs = Math.floor((Date.now() - _quizStartTime) / 1000);
  if (elapsedSecs >= totalSecs) {
    // Time's up — auto submit immediately
    window.submitQuiz(true);
    return;
  }

  // Start countdown timer — calculated from actual start time so it's resume-safe
  const totalSeconds = _activeQuizData.duration * 60;
  function getSecondsLeft() {
    const elapsed = Math.floor((Date.now() - _quizStartTime) / 1000);
    return Math.max(0, totalSeconds - elapsed);
  }
  function updateTimer() {
    const secondsLeft = getSecondsLeft();
    const m = Math.floor(secondsLeft / 60).toString().padStart(2,'0');
    const s = (secondsLeft % 60).toString().padStart(2,'0');
    const el = document.getElementById('quiz-timer-text');
    if (el) el.textContent = `${m}:${s}`;
    const timerDiv = document.getElementById('quiz-timer-display');
    if (secondsLeft <= 30) {
      if (timerDiv) { timerDiv.style.borderColor='rgba(255,30,30,0.7)'; timerDiv.style.background='rgba(255,30,30,0.15)'; timerDiv.style.boxShadow='0 0 20px rgba(255,30,30,0.3)'; }
      if (el) { el.style.color='#ff3030'; el.classList.add('timer-urgent'); }
    } else if (secondsLeft <= 120) {
      if (timerDiv) { timerDiv.style.borderColor='rgba(255,68,68,0.5)'; timerDiv.style.background='rgba(255,68,68,0.1)'; timerDiv.style.boxShadow='0 0 10px rgba(255,68,68,0.15)'; }
      if (el) { el.style.color='#ff6666'; el.classList.add('timer-urgent'); }
    } else if (secondsLeft <= 300) {
      if (timerDiv) { timerDiv.style.borderColor='rgba(255,204,0,0.4)'; timerDiv.style.background='rgba(255,204,0,0.06)'; timerDiv.style.boxShadow=''; }
      if (el) { el.style.color='#ffcc00'; el.classList.remove('timer-urgent'); }
    } else {
      if (timerDiv) { timerDiv.style.borderColor=''; timerDiv.style.background=''; timerDiv.style.boxShadow=''; }
      if (el) { el.style.color=''; el.classList.remove('timer-urgent'); }
    }
    if (secondsLeft <= 0) {
      clearInterval(_quizTimerInterval);
      window.submitQuiz(true);
      return;
    }
  }
  updateTimer();
  _quizTimerInterval = setInterval(updateTimer, 1000);
};

window.selectAnswer = function(qi, oi) {
  _quizAnswers[qi] = oi;
  // Persist answers so they survive a page refresh
  if (_activeQuizId) {
    try {
      const sess = JSON.parse(localStorage.getItem('_quizSession_' + _activeQuizId)) || {};
      sess.answers = _quizAnswers;
      localStorage.setItem('_quizSession_' + _activeQuizId, JSON.stringify(sess));
    } catch(e) {}
  }
  // Update UI for this question's options
  const q = _activeQuizData.questions[qi];
  q.opts.forEach((_, optIdx) => {
    const optEl  = document.getElementById(`qqopt-${qi}-${optIdx}`);
    const circEl = document.getElementById(`qqcirc-${qi}-${optIdx}`);
    if (!optEl || !circEl) return;
    const selected = optIdx === oi;
    optEl.style.borderColor  = selected ? 'rgba(168,85,247,0.6)'  : 'rgba(255,255,255,0.08)';
    optEl.style.background   = selected ? 'rgba(168,85,247,0.12)' : 'rgba(255,255,255,0.02)';
    circEl.style.borderColor = selected ? '#a855f7' : 'rgba(168,85,247,0.35)';
    circEl.style.background  = selected ? '#a855f7' : 'transparent';
    circEl.innerHTML         = selected ? '<div style="width:8px;height:8px;border-radius:50%;background:#fff;"></div>' : '';
  });
};

window.exitQuiz = async function() {
  const res = await Swal.fire({
    title: '<span style="color:#ffcc00;">⚠️ Warning</span>',
    html: `<p style="color:rgba(255,255,255,0.65);font-size:0.88rem;line-height:1.6;">
      If you leave now, <strong style="color:#fff;">the timer keeps running</strong> and you'll return to remaining time.<br><br>
      The quiz won't submit until you hit <strong style="color:#a855f7;">Submit</strong> or time runs out.
    </p>`,
    background: '#0a0a0a', color: '#fff',
    showCancelButton: true,
    confirmButtonText: '↩️ Back to Quiz',
    cancelButtonText: '🚪 Leave (timer continues)',
    confirmButtonColor: '#a855f7',
    cancelButtonColor: 'rgba(255,68,68,0.3)',
    reverseButtons: true,
  });

  // If user confirmed "go back" → do nothing, stay in quiz
  if (res.isConfirmed) return;

  // User chose to exit — stop timer display but DON'T clear session
  clearInterval(_quizTimerInterval);
  const savedId = _activeQuizId;
  _activeQuizData = null; _activeQuizId = null;
  // Keep _quizAnswers & session in localStorage so it can be resumed
  document.getElementById('quiz-lobby').style.display = 'block';
  document.getElementById('quiz-take-ui').style.display = 'none';
  document.getElementById('quiz-leaderboard-ui').style.display = 'none';

  // If time has already expired by the time they come back — check on lobby load
  if (savedId) {
    window._pendingAutoSubmitCheck = savedId;
  }
  window.loadQuizSection();
};

window.submitQuiz = async function(autoSubmit = false) {
  if (!_activeQuizData || !_activeQuizId) return;
  clearInterval(_quizTimerInterval);

  if (!autoSubmit) {
    const unanswered = _activeQuizData.questions.filter((_,qi) => _quizAnswers[qi] === undefined).length;
    if (unanswered > 0) {
      const res = await Swal.fire({
        title: `<span style="color:#ffcc00;">${unanswered} Unanswered</span>`,
        html: `<p style="color:rgba(255,255,255,0.6);font-size:0.85rem;">You have ${unanswered} unanswered question${unanswered>1?'s':''}. Submit anyway?</p>`,
        background:'#0a0a0a', color:'#fff',
        showCancelButton:true, confirmButtonText:'Submit Anyway', confirmButtonColor:'#a855f7', cancelButtonText:'Go Back', cancelButtonColor:'rgba(255,255,255,0.08)',
      });
      if (!res.isConfirmed) {
        // Restart timer — re-enter startQuiz which will resume from saved session
        window.startQuiz(_activeQuizId);
        return;
      }
    }
  }

  // Clear saved session — quiz is done
  try { localStorage.removeItem('_quizSession_' + _activeQuizId); } catch(e) {}

  const timeTaken = Math.floor((Date.now() - _quizStartTime) / 1000);
  const total     = _activeQuizData.questions.length;
  let score = 0;
  _activeQuizData.questions.forEach((q, qi) => {
    if (_quizAnswers[qi] === q.correct) score++;
  });

  const user = getCurrentUser();
  if (!user || !user.uid) {
    Swal.fire({ toast:true, position:'top-start', icon:'error', title:'Not logged in — response not saved!', showConfirmButton:false, timer:4000, background:'#111', color:'#fff' });
    return;
  }
  try {
    // Build answers array: [{chosen: index or null, correct: index}]
    const answersArr = _activeQuizData.questions.map((q, qi) => ({
      chosen:  _quizAnswers[qi] !== undefined ? _quizAnswers[qi] : null,
      correct: q.correct,
    }));
    await addDoc(collection(db,'quizResponses'), {
      quizId:    _activeQuizId,
      userId:    user.uid,
      userName:  user.username || user.email || 'Unknown',
      userPhoto: user.photoURL || '',
      score, total, timeTaken,
      answers:   answersArr,
      submittedAt: serverTimestamp(),
    });
    window._quizCache = null; // Invalidate cache so next visit shows updated status
    try { localStorage.removeItem('bfcai_quiz_prefetch'); } catch(e) {} // force fresh fetch with correct doneMap
  } catch(e) {
    console.error('Failed to save response:', e);
    Swal.fire({
      toast:true, position:'top-start', icon:'error',
      title:'⚠️ Failed to save response: ' + e.message,
      showConfirmButton:false, timer:6000, background:'#111', color:'#fff'
    });
  }

  // Show result — students see score only, then return to lobby
  const pctResult = Math.round(score / total * 100);
  const scoreColor = pctResult >= 80 ? '#00ff00' : pctResult >= 50 ? '#ffcc00' : '#ff6b6b';
  await Swal.fire({
    title: score === total
      ? `<span style="color:#00ff00;">🏆 Perfect Score!</span>`
      : score >= total*0.7
        ? `<span style="color:#00ffff;">✅ Great Job!</span>`
        : `<span style="color:#ffcc00;">📝 Quiz Submitted</span>`,
    html: `
      <div style="text-align:center;padding:10px 0;">
        <div style="font-size:3rem;font-weight:800;color:${scoreColor};text-shadow:0 0 30px rgba(168,85,247,0.4);">${score}<span style="font-size:1.5rem;color:rgba(255,255,255,0.4);">/${total}</span></div>
        <div style="font-size:1.1rem;font-weight:700;color:rgba(255,255,255,0.6);margin-top:6px;">${pctResult}%</div>
        <div style="font-size:0.85rem;color:rgba(255,255,255,0.4);margin-top:6px;">⏱ Time: ${Math.floor(timeTaken/60)}m ${timeTaken%60}s</div>
      </div>`,
    background:'#0a0a0a', color:'#fff',
    confirmButtonText:'Done', confirmButtonColor:'#a855f7',
    showConfirmButton: true,
    allowOutsideClick: false,
  });

  // Return to lobby (no leaderboard for students)
  const quizTakeUi = document.getElementById('quiz-take-ui');
  const quizLobby  = document.getElementById('quiz-lobby');
  if (quizTakeUi) quizTakeUi.style.display = 'none';
  if (quizLobby)  quizLobby.style.display = 'block';
  _activeQuizData = null; _activeQuizId = null; _quizAnswers = {};
  window.loadQuizSection();
};

// ---- Leaderboard ----
window.showStudentLeaderboard = async function showStudentLeaderboard(quizId, quizTitle) {
  document.getElementById('quiz-lobby').style.display = 'none';
  document.getElementById('quiz-take-ui').style.display = 'none';
  const lbDiv = document.getElementById('quiz-leaderboard-ui');
  lbDiv.style.display = 'block';
  lbDiv.innerHTML = '<div style="color:rgba(255,255,255,0.35);text-align:center;padding:40px;">Loading leaderboard...</div>';

  try {
    // ── PERF: filter server-side + parallel fetch ──
    const [rs, usersDocs] = await Promise.all([
      getDocs(query(collection(db,'quizResponses'), where('quizId','==',quizId))),
      getUsers(),
    ]);
    const allResponses = rs.docs.map(d => d.data());
    const adminUids = new Set(usersDocs
      .filter(d => { const r = d.data().role; return r==='owner'||r==='admin'; })
      .map(d => d.id)
    );

    // Remove admin responses from displayed leaderboard
    const responses = allResponses.filter(r => !adminUids.has(r.userId));
    responses.sort((a,b) => b.score - a.score || a.timeTaken - b.timeTaken);

    const myUid = getCurrentUser()?.uid;
    const myIsAdmin = adminUids.has(myUid);
    // For rank display: admins see their rank in the full list, students see rank in filtered list
    const rankSource = myIsAdmin ? [...allResponses].sort((a,b) => b.score - a.score || a.timeTaken - b.timeTaken) : responses;
    const myRank = rankSource.findIndex(r => r.userId === myUid);

    const medals = ['🥇','🥈','🥉'];
    lbDiv.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:22px;flex-wrap:wrap;">
        <button class="back-btn" onclick="exitLeaderboard()"><i class="fas fa-arrow-left"></i> Back</button>
        <div style="flex:1;">
          <div style="font-size:1.2rem;font-weight:800;color:#fff;">🏆 Leaderboard</div>
          <div style="font-size:0.75rem;color:rgba(255,255,255,0.35);margin-top:2px;">${quizTitle}</div>
        </div>
        <div style="background:rgba(168,85,247,0.12);border:1px solid rgba(168,85,247,0.28);border-radius:20px;padding:5px 14px;font-size:0.75rem;color:#c084fc;font-weight:700;">${responses.length} Participants</div>
      </div>
      ${myRank >= 0 ? `<div style="background:rgba(168,85,247,0.09);border:1px solid rgba(168,85,247,0.25);border-radius:13px;padding:13px 16px;margin-bottom:16px;display:flex;align-items:center;gap:12px;">
        <div style="font-size:1.3rem;font-weight:800;color:#a855f7;">#${myRank+1}</div>
        <div><div style="font-size:0.8rem;font-weight:700;color:#fff;">Your Rank</div><div style="font-size:0.72rem;color:rgba(255,255,255,0.42);">${rankSource[myRank].score}/${rankSource[myRank].total} correct · ${Math.floor(rankSource[myRank].timeTaken/60)}m ${rankSource[myRank].timeTaken%60}s</div></div>
      </div>` : ''}
      <div style="background:rgba(255,255,255,0.018);border:1px solid rgba(255,255,255,0.065);border-radius:16px;overflow:hidden;">
        <div style="display:grid;grid-template-columns:44px 1fr auto auto;gap:10px;padding:10px 16px;background:rgba(168,85,247,0.08);border-bottom:1px solid rgba(168,85,247,0.15);">
          <div style="font-size:0.65rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.3);">#</div>
          <div style="font-size:0.65rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.3);">Student</div>
          <div style="font-size:0.65rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.3);text-align:center;">Score</div>
          <div style="font-size:0.65rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.3);text-align:right;">Time</div>
        </div>
        ${responses.length === 0
          ? '<div style="text-align:center;color:rgba(255,255,255,0.25);padding:30px;font-size:0.82rem;">No submissions yet.</div>'
          : responses.map((r, i) => {
            const isMe = r.userId === myUid;
            const medal = medals[i] || '';
            const pct = Math.round(r.score / r.total * 100);
            const timeStr = `${Math.floor(r.timeTaken/60)}m ${r.timeTaken%60}s`;
            const rankColors = ['#FFD700','#C0C0C0','#CD7F32'];
            const rd = (i * 0.05).toFixed(2);
            return `
              <div style="
                display:grid;grid-template-columns:44px 1fr auto auto;
                gap:10px;align-items:center;padding:12px 16px;
                border-bottom:1px solid rgba(255,255,255,0.04);
                background:${isMe?'rgba(168,85,247,0.09)':'transparent'};
                border-left:3px solid ${isMe?'#a855f7':'transparent'};
                animation:lbRowIn 0.4s ease both;
                animation-delay:${Math.min(rd,0.25)}s;
                transition:background 0.2s;
              "
              onmouseover="this.style.background='${isMe?'rgba(168,85,247,0.14)':'rgba(255,255,255,0.03)'}'"
              onmouseout="this.style.background='${isMe?'rgba(168,85,247,0.09)':'transparent'}'">
                <div style="font-size:${i<3?'1.2':'0.9'}rem;font-weight:800;color:${i<3?rankColors[i]:'rgba(255,255,255,0.3)'};${i===0?'text-shadow:0 0 12px rgba(255,215,0,0.5);':''}">${medal||'#'+(i+1)}</div>
                <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                  ${r.userPhoto
                    ? `<img src="${r.userPhoto}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;flex-shrink:0;border:2px solid ${isMe?'rgba(168,85,247,0.5)':'rgba(255,255,255,0.1)'};" onerror="this.outerHTML='<div style=\'width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#a855f7,#00ffff);color:#fff;font-weight:800;font-size:0.75rem;display:flex;align-items:center;justify-content:center;flex-shrink:0;\'>${r.userName?.charAt(0)||'?'}</div>'">`
                    : `<div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#a855f7,#00ffff);color:#fff;font-weight:800;font-size:0.75rem;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${r.userName?.charAt(0)||'?'}</div>`
                  }
                  <div style="min-width:0;">
                    <div style="font-size:0.83rem;font-weight:${isMe?'800':'600'};color:${isMe?'#c084fc':'#fff'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${r.userName}${isMe?` <span style="font-size:0.62rem;opacity:0.6;">(You)</span>`:''}</div>
                  </div>
                </div>
                <div style="text-align:center;">
                  <div style="font-size:0.9rem;font-weight:800;color:${pct>=80?'#00ff00':pct>=50?'#ffcc00':'#ff6666'};">${r.score}<span style="font-size:0.62rem;color:rgba(255,255,255,0.25);">/${r.total}</span></div>
                  <div style="font-size:0.6rem;color:rgba(255,255,255,0.3);">${pct}%</div>
                </div>
                <div style="text-align:right;font-size:0.72rem;color:rgba(255,255,255,0.35);white-space:nowrap;">${timeStr}</div>
              </div>
            `;
          }).join('')
        }
      </div>`;
  } catch(e) { lbDiv.innerHTML = `<div style="color:#ff4444;font-size:0.8rem;">Error: ${e.message}</div>`; }
}

window.exitLeaderboard = function() {
  document.getElementById('quiz-lobby').style.display = 'block';
  document.getElementById('quiz-leaderboard-ui').style.display = 'none';
  window.loadQuizSection();
};

// Admin view leaderboard in modal
window.viewQuizLeaderboardAdmin = async function(quizId, quizTitle) {
  Swal.fire({
    title: `<span style="color:#a855f7;">🏆 ${quizTitle}</span>`,
    html: '<div style="text-align:center;padding:30px;color:rgba(255,255,255,0.35);">Loading submissions...</div>',
    background:'#0a0a0a', color:'#fff', showConfirmButton:false, showCloseButton:true,
  });

  try {
    const [rs, usersDocs] = await Promise.all([
      getDocs(query(collection(db,'quizResponses'), where('quizId','==',quizId))),
      getUsers()
    ]);

    // Exclude owner & admin from the list (moderators are included)
    const excludedUids = new Set(usersDocs
      .filter(d => { const r = d.data().role; return r==='owner' || r==='admin'; })
      .map(d => d.id)
    );

    const responses = rs.docs
      .filter(d => !excludedUids.has(d.data().userId))
      .map(d => ({ id: d.id, ...d.data() }));

    responses.sort((a,b) => b.score - a.score || a.timeTaken - b.timeTaken);

    const medals = ['🥇','🥈','🥉'];
    const fmtDate = (ts) => {
      if (!ts) return '';
      const d = ts.toDate ? ts.toDate() : new Date(ts);
      return d.toLocaleString('en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
    };

    const renderAdminLeaderboard = (resArr) => {
      const countBadge = `<div style="text-align:center;margin-bottom:12px;">
        <span style="background:rgba(168,85,247,0.15);border:1px solid rgba(168,85,247,0.3);color:#c084fc;padding:4px 14px;border-radius:20px;font-size:0.72rem;font-weight:700;">
          ${resArr.length} Submission${resArr.length!==1?'s':''}
        </span>
      </div>`;

      if (resArr.length === 0) return countBadge + '<p style="text-align:center;color:rgba(255,255,255,0.3);padding:20px;">No submissions yet.</p>';

      return countBadge + resArr.map((r, i) => {
        const pct = Math.round(r.score / r.total * 100);
        const medalColor = i < 3 ? ['#FFD700','#C0C0C0','#CD7F32'][i] : 'rgba(255,255,255,0.3)';
        return `<div id="lb-row-${r.id}" style="display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,0.05);">
          <div style="font-size:0.9rem;font-weight:800;color:${medalColor};min-width:28px;">${medals[i]||'#'+(i+1)}</div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:0.83rem;font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${r.userName || 'Unknown'}</div>
            <div style="font-size:0.65rem;color:rgba(255,255,255,0.25);margin-top:1px;">${fmtDate(r.submittedAt)}</div>
          </div>
          <div style="font-size:0.83rem;font-weight:800;color:${pct>=80?'#00ff00':pct>=50?'#ffcc00':'#ff6666'};">${r.score}/${r.total}</div>
          <div style="font-size:0.73rem;color:rgba(255,255,255,0.35);min-width:44px;text-align:right;">${Math.floor(r.timeTaken/60)}m ${r.timeTaken%60}s</div>
          <button onclick="adminViewStudentAnswers('${r.id}','${quizId}')" title="View answers" style="background:rgba(0,255,255,0.08);border:1px solid rgba(0,255,255,0.2);color:#00ffff;border-radius:7px;padding:4px 8px;cursor:pointer;font-size:0.75rem;flex-shrink:0;transition:all 0.2s;" onmouseover="this.style.background='rgba(0,255,255,0.18)'" onmouseout="this.style.background='rgba(0,255,255,0.08)'">
            <i class="fas fa-eye"></i>
          </button>
          <button onclick="removeFromLeaderboard('${r.id}','${quizId}','${quizTitle}')" title="Remove from leaderboard" style="background:rgba(255,68,68,0.1);border:1px solid rgba(255,68,68,0.25);color:#ff6666;border-radius:7px;padding:4px 8px;cursor:pointer;font-size:0.75rem;flex-shrink:0;transition:all 0.2s;" onmouseover="this.style.background='rgba(255,68,68,0.22)'" onmouseout="this.style.background='rgba(255,68,68,0.1)'">
            <i class="fas fa-trash"></i>
          </button>
        </div>`;
      }).join('');
    };

    Swal.fire({
      title: `<span style="color:#a855f7;">🏆 ${quizTitle}</span>`,
      html: `<div id="admin-lb-list" style="max-height:60vh;overflow-y:auto;margin:0 -16px;">${renderAdminLeaderboard(responses)}</div>`,
      background:'#0a0a0a', color:'#fff', showConfirmButton:false, showCloseButton:true,
    });
  } catch(e) {
    console.error('viewQuizLeaderboardAdmin error:', e);
    Swal.fire({
      title: 'Error',
      html: `<p style="color:#ff6666;">Failed to load: ${e.message}</p>`,
      background:'#0a0a0a', color:'#fff', showConfirmButton:true, confirmButtonColor:'#a855f7',
    });
  }
};

// ---- Admin: View a student's answers ----
window.adminViewStudentAnswers = async function(responseId, quizId) {
  if (!isAdmin()) return;

  Swal.fire({
    title: '<span style="color:#00ffff;">👁 Loading Answers...</span>',
    html: '<div style="text-align:center;padding:30px;color:rgba(255,255,255,0.35);">Fetching submission...</div>',
    background: '#0a0a0a', color: '#fff',
    showConfirmButton: false, showCloseButton: true,
  });

  try {
    // Get the specific response doc
    const respSnap = await getDoc(doc(db, 'quizResponses', responseId));
    if (!respSnap.exists()) return Swal.fire({ title: 'Not found', text: 'Response not found.', background: '#0a0a0a', color: '#fff' });
    const resp = respSnap.data();

    // Get the quiz questions
    const quizSnap = await getDoc(doc(db, 'quizzes', quizId));
    if (!quizSnap.exists()) return Swal.fire({ title: 'Not found', text: 'Quiz not found.', background: '#0a0a0a', color: '#fff' });
    const quizData = quizSnap.data();
    const questions = quizData.questions || [];
    const savedAnswers = resp.answers || [];

    // ── Handle Code Challenge submissions ──
    if (resp.quizType === 'code') {
      const c = resp.score>=80?'0,200,100':resp.score>=50?'245,158,11':'255,68,68';
      const gd = resp.gradeDetails || {};
      const codeHtml = (resp.code || 'No code submitted').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      Swal.fire({
        title: `<span style="color:#00ffff;">👁 ${resp.userName || 'Student'}'s Code</span>`,
        html: `
          <div style="text-align:center;margin-bottom:14px;display:flex;align-items:center;justify-content:center;gap:16px;flex-wrap:wrap;">
            <div style="font-size:1.5rem;font-weight:800;color:rgb(${c});">${resp.score}<span style="font-size:0.9rem;color:rgba(255,255,255,0.3);">/100</span></div>
            <div style="font-size:0.82rem;color:rgba(255,255,255,0.4);">${gd.summary || ''}</div>
          </div>
          <pre style="background:#1e1e1e;border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:16px;text-align:left;overflow-x:auto;font-family:'Consolas','Courier New',monospace;font-size:0.78rem;color:#d4d4d4;white-space:pre-wrap;max-height:55vh;overflow-y:auto;">${codeHtml}</pre>
          ${gd.correctness||gd.efficiency||gd.style ? `
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-top:10px;text-align:left;">
            ${gd.correctness ? `<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:8px;"><div style="font-size:0.6rem;color:rgba(255,255,255,0.3);margin-bottom:3px;">⚙️ CORRECTNESS</div><div style="font-size:0.72rem;color:rgba(255,255,255,0.7);">${gd.correctness}</div></div>` : ''}
            ${gd.efficiency ? `<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:8px;"><div style="font-size:0.6rem;color:rgba(255,255,255,0.3);margin-bottom:3px;">⚡ EFFICIENCY</div><div style="font-size:0.72rem;color:rgba(255,255,255,0.7);">${gd.efficiency}</div></div>` : ''}
            ${gd.style ? `<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:8px;"><div style="font-size:0.6rem;color:rgba(255,255,255,0.3);margin-bottom:3px;">🎨 CODE STYLE</div><div style="font-size:0.72rem;color:rgba(255,255,255,0.7);">${gd.style}</div></div>` : ''}
          </div>` : ''}
        `,
        background: '#0a0a0a', color: '#fff',
        showConfirmButton: false, showCloseButton: true,
        width: '720px',
      });
      return;
    }

    // ── Handle Network CLI / Terminal submissions ──
    if (resp.quizType === 'terminal') {
      const c = resp.score>=80?'0,200,100':resp.score>=50?'245,158,11':'255,68,68';
      const logHtml = (resp.sessionLog || 'No session log').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      Swal.fire({
        title: `<span style="color:#00b4ff;">🖥 ${resp.userName || 'Student'}'s Terminal Session</span>`,
        html: `
          <div style="text-align:center;margin-bottom:14px;display:flex;align-items:center;justify-content:center;gap:16px;flex-wrap:wrap;">
            <div style="font-size:1.5rem;font-weight:800;color:rgb(${c});">${resp.score}<span style="font-size:0.9rem;color:rgba(255,255,255,0.3);">/100</span></div>
            <div style="font-size:0.82rem;color:rgba(255,255,255,0.4);">Network CLI Session Log</div>
          </div>
          <pre style="background:#0a0f0a;border:1px solid rgba(0,180,255,0.2);border-radius:10px;padding:16px;text-align:left;overflow-x:auto;font-family:'Courier New',monospace;font-size:0.78rem;color:#00e676;white-space:pre-wrap;max-height:55vh;overflow-y:auto;line-height:1.7;">${logHtml}</pre>
        `,
        background: '#0a0a0a', color: '#fff',
        showConfirmButton: false, showCloseButton: true,
        width: '720px',
      });
      return;
    }

    const pct = Math.round(resp.score / resp.total * 100);
    const scoreColor = pct >= 80 ? '#00ff00' : pct >= 50 ? '#ffcc00' : '#ff6b6b';

    const questionsHtml = questions.map((q, qi) => {
      const ans = savedAnswers[qi];
      const chosen  = ans ? ans.chosen  : null;
      const correct = ans ? ans.correct : q.correct;
      const isCorrect = chosen === correct;

      const opts = (q.opts || []).map((opt, oi) => {
        const isChosen     = oi === chosen;
        const isCorrectOpt = oi === correct;
        let bg     = 'rgba(255,255,255,0.03)';
        let border = 'rgba(255,255,255,0.08)';
        let color  = 'rgba(255,255,255,0.6)';
        let icon   = '';
        if (isCorrectOpt)              { bg = 'rgba(0,255,0,0.06)';   border = 'rgba(0,255,0,0.3)';   color = '#00ff00'; icon = '<i class="fas fa-check" style="color:#00ff00;font-size:0.72rem;flex-shrink:0;margin-left:auto;"></i>'; }
        if (isChosen && !isCorrectOpt) { bg = 'rgba(255,68,68,0.07)'; border = 'rgba(255,68,68,0.3)'; color = '#ff6666'; icon = '<i class="fas fa-times" style="color:#ff6666;font-size:0.72rem;flex-shrink:0;margin-left:auto;"></i>'; }
        return `<div style="display:flex;align-items:center;gap:8px;padding:8px 11px;border-radius:8px;border:1px solid ${border};background:${bg};margin-bottom:5px;">
          <span style="font-size:0.78rem;color:${color};font-weight:${isChosen||isCorrectOpt?700:400};flex:1;">${['A','B','C','D'][oi]}. ${opt}</span>
          ${icon}
        </div>`;
      }).join('');

      const qIcon = isCorrect
        ? '<span style="color:#00ff00;">✓</span>'
        : chosen === null
          ? '<span style="color:rgba(255,255,255,0.3);">—</span>'
          : '<span style="color:#ff6666;">✗</span>';

      return `<div style="background:rgba(255,255,255,0.02);border:1px solid rgba(168,85,247,0.12);border-radius:12px;padding:14px;margin-bottom:12px;">
        <div style="display:flex;align-items:center;gap:7px;margin-bottom:9px;">
          <span style="font-size:0.65rem;font-weight:700;color:#a855f7;letter-spacing:1px;">Q${qi+1}</span>
          <span style="font-size:0.8rem;">${qIcon}</span>
          <span style="font-size:0.84rem;font-weight:600;color:#fff;flex:1;line-height:1.45;">${q.q}</span>
        </div>
        ${q.qImg ? `<img src="${q.qImg}" style="max-width:100%;max-height:160px;border-radius:8px;border:1px solid rgba(168,85,247,0.2);display:block;margin-bottom:9px;object-fit:contain;"/>` : ''}
        ${opts}
        ${chosen === null ? '<div style="font-size:0.7rem;color:rgba(255,204,0,0.6);margin-top:4px;"><i class="fas fa-minus-circle" style="margin-right:3px;"></i>Not answered</div>' : ''}
      </div>`;
    }).join('');

    Swal.fire({
      title: `<span style="color:#00ffff;">👁 ${resp.userName || 'Student'}'s Answers</span>`,
      html: `
        <div style="text-align:center;margin-bottom:14px;display:flex;align-items:center;justify-content:center;gap:16px;flex-wrap:wrap;">
          <div style="font-size:1.5rem;font-weight:800;color:${scoreColor};">${resp.score}<span style="font-size:0.9rem;color:rgba(255,255,255,0.3);">/${resp.total}</span></div>
          <div style="font-size:0.82rem;color:rgba(255,255,255,0.4);">${pct}% · ⏱ ${Math.floor(resp.timeTaken/60)}m ${resp.timeTaken%60}s</div>
        </div>
        <div style="max-height:62vh;overflow-y:auto;text-align:left;margin:0 -16px;padding:0 16px;">
          ${questionsHtml}
        </div>`,
      background: '#0a0a0a', color: '#fff',
      showConfirmButton: false, showCloseButton: true,
      width: '600px',
    });
  } catch(e) {
    Swal.fire({ title: 'Error', html: `<p style="color:#ff6666;">${e.message}</p>`, background: '#0a0a0a', color: '#fff' });
  }
};
window.removeFromLeaderboard = async function(responseId, quizId, quizTitle) {
  const result = await Swal.fire({
    title: '<span style="color:#ff4444;">Remove from Leaderboard?</span>',
    html: '<p style="color:rgba(255,255,255,0.55);font-size:0.85rem;">This will delete their submission. They will see a notice that they have been removed.</p>',
    background:'#0a0a0a', color:'#fff',
    showCancelButton:true,
    confirmButtonText:'Remove', confirmButtonColor:'#ff4444',
    cancelButtonText:'Cancel', cancelButtonColor:'rgba(255,255,255,0.08)',
  });
  if (!result.isConfirmed) return;

  try {
    await deleteDoc(doc(db, 'quizResponses', responseId));
    // Remove the row from UI instantly
    const row = document.getElementById('lb-row-' + responseId);
    if (row) row.remove();
    // Update count badge
    const listEl = document.getElementById('admin-lb-list');
    if (listEl) {
      const remaining = listEl.querySelectorAll('[id^="lb-row-"]').length;
      const badge = listEl.querySelector('span');
      if (badge) badge.textContent = remaining + ' Submission' + (remaining !== 1 ? 's' : '');
    }
    Swal.showValidationMessage && Swal.showValidationMessage('');
    // Toast
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Removed successfully', showConfirmButton:false, timer:2500, background:'#111', color:'#fff' });
  } catch(e) {
    Swal.fire({ toast:true, position:'top-start', icon:'error', title:'Error: ' + e.message, showConfirmButton:false, timer:4000, background:'#111', color:'#fff' });
  }
};
// ========== NOTIFICATION REPLIES (Admin) ==========
window.loadNotifReplies = async function() {
  const container = document.getElementById('notif-replies-container');
  if (!container) return;
  container.innerHTML = '<div style="color:rgba(255,255,255,0.3);font-size:0.8rem;text-align:center;padding:20px;">Loading replies...</div>';
  try {
    // Load both: notifications (for view counts) and replies
    const [notifsSnap, repliesSnap] = await Promise.all([
      getDocs(query(collection(db, 'notifications'), orderBy('timestamp', 'desc'), limit(20))),
      getDocs(query(collection(db, 'notif_replies'), orderBy('timestamp', 'desc'), limit(50))),
    ]);

    // Build notification stats map
    const notifStats = {};
    notifsSnap.forEach(d => {
      notifStats[d.id] = {
        message:    d.data().message || '',
        viewCount:  d.data().viewCount || 0,
        allowReply: d.data().allowReply || false,
      };
    });

    // ---- Stats section ----
    // Fetch user info for all viewers
    // Auto-remove admin from views (admin shouldn't count as viewer)
    const adminUid = getCurrentUser()?.uid;
    if (adminUid) {
      notifsSnap.docs.forEach(d => {
        const views = d.data().views || [];
        if (views.includes(adminUid)) {
          updateDoc(doc(db, 'notifications', d.id), {
            views: arrayRemove(adminUid),
            viewCount: increment(-1),
          }).catch(()=>{});
        }
      });
    }

    const allViewUids = new Set();
    notifsSnap.forEach(d => {
      (d.data().views || []).forEach(uid => allViewUids.add(uid));
    });
    // ── PERF: if few viewers use individual parallel getDoc; if many use a single collection read ──
    const usersMap = {};
    if (allViewUids.size > 0) {
      if (allViewUids.size <= 10) {
        // small set → parallel individual reads (avoids pulling entire users collection)
        await Promise.all([...allViewUids].map(async uid => {
          try {
            const uSnap = await getDoc(doc(db, 'users', uid));
            if (uSnap.exists()) usersMap[uid] = uSnap.data();
          } catch(e) {}
        }));
      } else {
        // large set → use shared users cache (avoids redundant collection read)
        try {
          const usersDocs = await getUsers();
          usersDocs.forEach(d => {
            if (allViewUids.has(d.id)) usersMap[d.id] = d.data();
          });
        } catch(e) {}
      }
    }

    let statsHtml = '';
    const statsNotifs = notifsSnap.docs.filter(d => d.data().viewCount > 0 || d.data().allowReply);
    if (statsNotifs.length) {
      statsHtml = `
        <div style="margin-bottom:14px;">
          <div style="font-size:0.65rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.3);margin-bottom:8px;padding:0 4px;">
            <i class="fas fa-chart-bar" style="color:#00ffff;margin-right:5px;"></i>Notification Stats
          </div>
          ${statsNotifs.map(d => {
            const nd = d.data();
            const docId = d.id;
            const replies = repliesSnap.docs.filter(r => r.data().notifId === docId).length;
            const viewers = nd.views || [];
            return `<div style="margin-bottom:8px;">
              <div style="display:flex;align-items:center;gap:8px;padding:9px 12px;background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.07);border-radius:10px;">
                <div style="flex:1;min-width:0;font-size:0.78rem;color:rgba(255,255,255,0.8);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${nd.message}</div>
                <div style="display:flex;gap:5px;flex-shrink:0;align-items:center;">
                  <button onclick="window.toggleViewers('${docId}')" style="
                    font-size:0.68rem;color:rgba(0,255,255,0.9);background:rgba(0,255,255,0.07);
                    border:1px solid rgba(0,255,255,0.2);padding:3px 9px;border-radius:20px;
                    cursor:pointer;font-family:inherit;white-space:nowrap;
                    display:inline-flex;align-items:center;gap:4px;
                    touch-action:manipulation;
                  ">
                    <i class="fas fa-eye"></i> ${nd.viewCount || 0}
                  </button>
                  ${nd.allowReply ? `<span style="font-size:0.68rem;color:rgba(0,255,0,0.8);background:rgba(0,255,0,0.07);border:1px solid rgba(0,255,0,0.18);padding:3px 9px;border-radius:20px;white-space:nowrap;">
                    <i class="fas fa-reply" style="margin-right:2px;"></i>${replies}
                  </span>` : ''}
                </div>
              </div>
              <div id="viewers-${docId}" style="display:none;padding:10px 12px;background:rgba(0,255,255,0.02);border:1px solid rgba(0,255,255,0.08);border-top:none;border-radius:0 0 10px 10px;">
                ${viewers.length === 0
                  ? '<span style="font-size:0.72rem;color:rgba(255,255,255,0.3);">No views yet</span>'
                  : [...viewers].reverse().map(uid => {
                      const u = usersMap[uid] || {};
                      const name  = u.username || u.displayName || u.email?.split('@')[0] || uid.slice(0,8)+'...';
                      const email = u.email || '';
                      const photo = u.photoURL || '';
                      const init  = name.charAt(0).toUpperCase();
                      return `<div style="display:flex;align-items:center;gap:9px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,0.04);">
                        ${photo
                          ? `<img src="${photo}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;flex-shrink:0;border:1px solid rgba(0,255,255,0.2);" onerror="this.style.display='none'">`
                          : `<div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#00ffff,#00ff00);color:#000;font-weight:800;font-size:0.8rem;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${init}</div>`
                        }
                        <div style="min-width:0;">
                          <div style="font-size:0.78rem;color:#fff;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${name}</div>
                          ${email ? `<div style="font-size:0.62rem;color:rgba(255,255,255,0.3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${email}</div>` : ''}
                        </div>
                      </div>`;
                    }).join('')
                }
              </div>
            </div>`;
          }).join('')}
        </div>
        <hr style="border:none;border-top:1px solid rgba(255,255,255,0.06);margin-bottom:12px;">`;
    }

    window.toggleViewers = function(docId) {
      const el = document.getElementById('viewers-' + docId);
      if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
    };

    // ---- Replies section ----
    if (repliesSnap.empty && !statsHtml) {
      container.innerHTML = '<div style="color:rgba(255,255,255,0.25);font-size:0.82rem;text-align:center;padding:30px;border:1px dashed rgba(255,255,255,0.08);border-radius:12px;"><i class="fas fa-comment-slash" style="font-size:1.5rem;display:block;margin-bottom:10px;opacity:0.3;"></i>No replies yet</div>';
      return;
    }

    const timeAgo = ts => {
      if (!ts) return '';
      const ms = ts.toMillis ? ts.toMillis() : Number(ts);
      const s = Math.floor((Date.now() - ms) / 1000);
      if (s < 60) return 'Just now';
      const m = Math.floor(s / 60); if (m < 60) return m + 'm ago';
      const h = Math.floor(m / 60); if (h < 24) return h + 'h ago';
      return new Date(ms).toLocaleDateString();
    };

    let repliesHtml = '';
    if (!repliesSnap.empty) {
      repliesHtml = `<div style="font-size:0.65rem;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.3);margin-bottom:8px;padding:0 4px;">
        <i class="fas fa-comments" style="color:#00ffff;margin-right:5px;"></i>Student Replies
      </div>` + repliesSnap.docs.map(d => {
        const r = d.data();
        const docId = d.id;
        const initial = (r.userName || '?').charAt(0).toUpperCase();
        const notifMsg = notifStats[r.notifId]?.message || '';
        const avatarHtml = r.userPhoto
          ? `<img src="${r.userPhoto}" style="width:34px;height:34px;border-radius:50%;object-fit:cover;flex-shrink:0;border:1px solid rgba(0,255,255,0.2);" onerror="this.outerHTML='<div style=\'width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,#00ffff,#00ff00);color:#000;font-weight:800;font-size:0.82rem;display:flex;align-items:center;justify-content:center;flex-shrink:0;\'>${initial}</div>'">`
          : `<div style="width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,#00ffff,#00ff00);color:#000;font-weight:800;font-size:0.82rem;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${initial}</div>`;

        return `
          <div id="reply-row-${docId}" style="display:flex;align-items:flex-start;gap:11px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.04);${!r.read?'background:rgba(0,255,255,0.03);border-left:3px solid #00ffff;':'border-left:3px solid transparent;'}">
            ${avatarHtml}
            <div style="flex:1;min-width:0;">
              <div style="display:flex;align-items:center;gap:7px;margin-bottom:4px;flex-wrap:wrap;">
                <span style="font-size:0.83rem;font-weight:700;color:#fff;">${r.userName || 'Unknown'}</span>
                ${r.userEmail ? `<span style="font-size:0.63rem;color:rgba(255,255,255,0.3);">${r.userEmail}</span>` : ''}
                <span style="font-size:0.67rem;color:#00ff00;margin-left:auto;">${timeAgo(r.timestamp)}</span>
              </div>
              ${notifMsg ? `<div style="font-size:0.63rem;color:rgba(0,255,255,0.45);margin-bottom:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px;"><i class="fas fa-reply" style="margin-right:3px;transform:scaleX(-1);display:inline-block;"></i>${notifMsg}</div>` : ''}
              <div style="font-size:0.83rem;color:rgba(255,255,255,0.85);line-height:1.5;background:rgba(255,255,255,0.04);padding:8px 11px;border-radius:10px;">${r.message}</div>
            </div>
            <i class="fas fa-times" onclick="window.deleteReply('${docId}')" style="color:#ff4444;cursor:pointer;font-size:0.78rem;flex-shrink:0;padding:4px;" title="Delete"></i>
          </div>`;
      }).join('');
    } else {
      repliesHtml = '<div style="color:rgba(255,255,255,0.25);font-size:0.78rem;text-align:center;padding:20px;">No replies yet</div>';
    }

    container.innerHTML = statsHtml + repliesHtml;

    // Mark all as read
    repliesSnap.docs.filter(d => !d.data().read).forEach(d => {
      updateDoc(doc(db, 'notif_replies', d.id), { read: true }).catch(()=>{});
    });
    updateRepliesBadge();
  } catch(e) {
    container.innerHTML = `<div style="color:#ff4444;font-size:0.8rem;padding:15px;">Error: ${e.message}</div>`;
  }
};
window.deleteReply = async function(docId) {
  if (!(await swalConfirm('Confirm', 'Delete this reply?'))) return;
  try {
    await deleteDoc(doc(db, 'notif_replies', docId));
    const row = document.getElementById('reply-row-' + docId);
    if (row) row.remove();
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'Reply deleted', showConfirmButton:false, timer:1500, background:'#111', color:'#fff' });
    updateRepliesBadge();
  } catch(e) { swalError('Error: '+e.message); }
};

window.clearAllReplies = async function() {
  if (!(await swalConfirm('Confirm', 'Delete ALL student replies?'))) return;
  try {
    const qs2 = await getDocs(collection(db, 'notif_replies'));
    await Promise.all(qs2.docs.map(d => deleteDoc(doc(db, 'notif_replies', d.id))));
    window.loadNotifReplies();
    Swal.fire({ toast:true, position:'top-start', icon:'success', title:'All replies cleared!', showConfirmButton:false, timer:2000, background:'#111', color:'#fff' });
  } catch(e) { swalError('Error: '+e.message); }
};

// Live badge for unread replies — counter is maintained by onSnapshot, no extra getDocs needed
let _unreadRepliesCount = 0;
function updateRepliesBadge(count) {
  const badge = document.getElementById('replies-unread-badge');
  if (!badge || !isAdmin()) return;
  if (typeof count === 'number') _unreadRepliesCount = count;
  badge.textContent = _unreadRepliesCount > 0 ? _unreadRepliesCount : '';
  badge.style.display = _unreadRepliesCount > 0 ? 'inline-flex' : 'none';
}

// Start live listener for replies badge (admin only)
function listenToReplies() {
  if (!isAdmin()) return;
  // PERF FIX: only watch UNREAD replies (where read==false) with limit(50)
  // Previously this scanned the entire notif_replies collection on every change.
  // Now it only keeps the unread subset → far less data transfer on mobile.
  onSnapshot(
    query(collection(db, 'notif_replies'), where('read', '==', false), limit(50)),
    snap => {
      updateRepliesBadge(snap.size); // size = number of unread replies directly
    }
  );
}
// ========== VIDEO & PDF MODAL SYSTEM ==========
(function() {
  if (document.getElementById('__modal-styles')) return;
  var st = document.createElement('style');
  st.id = '__modal-styles';
  st.textContent =
    '@keyframes _mIn{from{opacity:0;transform:scale(0.93) translateY(14px)}to{opacity:1;transform:scale(1) translateY(0)}}' +
    '@keyframes _mOut{from{opacity:1;transform:scale(1)}to{opacity:0;transform:scale(0.94) translateY(8px)}}' +
    '@keyframes _bgIn{from{background:rgba(0,0,0,0)}to{background:rgba(0,0,0,0.88)}}' +
    '@keyframes _bgOut{from{background:rgba(0,0,0,0.88)}to{background:rgba(0,0,0,0)}}' +
    '.__modal-overlay{animation:_bgIn 0.12s ease both}' +
    '.__modal-overlay.__closing{animation:_bgOut 0.1s ease both;pointer-events:none}' +
    '.__modal-overlay.__closing .__modal-card{animation:_mOut 0.1s ease both}' +
    '.__modal-card{animation:_mIn 0.18s cubic-bezier(0.34,1.45,0.64,1) both}' +
    '@keyframes _rowIn{from{opacity:0;transform:translateX(-8px)}to{opacity:1;transform:translateX(0)}}' +
    '.__list-row{animation:_rowIn 0.13s ease both}' +
    '@keyframes _lockShake{0%,100%{transform:rotate(0)}20%{transform:rotate(-12deg)}40%{transform:rotate(10deg)}60%{transform:rotate(-7deg)}80%{transform:rotate(5deg)}}' +
    '.lock-icon-anim:hover{animation:_lockShake 0.4s ease}' +
    '@keyframes _iframeIn{from{opacity:0}to{opacity:1}}' +
    '.__viewer-iframe{animation:_iframeIn 0.18s ease 0s both}' +
    '.__modal-scroll::-webkit-scrollbar{width:4px}' +
    '.__modal-scroll::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.12);border-radius:4px}' +
    '.__modal-scroll::-webkit-scrollbar-track{background:transparent}' +
    '@keyframes spin{to{transform:rotate(360deg)}}';
  document.head.appendChild(st);
})();

function _closeModal(id) {
  var el = document.getElementById(id);
  if (!el) return;
  el.classList.add('__closing');
  el.addEventListener('animationend', function(){ el.remove(); }, { once:true });
}

function getEmbedUrl(url) {
  if (!url) return null;
  var u = url.trim();
  var yt = u.match(/(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/);
  if (yt) return 'https://www.youtube.com/embed/' + yt[1] + '?rel=0&autoplay=1&iv_load_policy=3&modestbranding=1';
  var yts = u.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/);
  if (yts) return 'https://www.youtube.com/embed/' + yts[1] + '?rel=0&autoplay=1&iv_load_policy=3&modestbranding=1';
  var gd = u.match(/drive\.google\.com\/file\/d\/([^/?]+)/);
  if (gd) return 'https://drive.google.com/file/d/' + gd[1] + '/preview';
  var gd2 = u.match(/drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([^&]+)/);
  if (gd2) return 'https://drive.google.com/file/d/' + gd2[1] + '/preview';
  var vi = u.match(/vimeo\.com\/(\d+)/);
  if (vi) return 'https://player.vimeo.com/video/' + vi[1] + '?autoplay=1';
  var dm = u.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/);
  if (dm) return 'https://www.dailymotion.com/embed/video/' + dm[1] + '?autoplay=1';
  if (u.includes('facebook.com') && u.includes('/videos/'))
    return 'https://www.facebook.com/plugins/video.php?href=' + encodeURIComponent(u) + '&autoplay=true';
  if (u.includes('onedrive.live.com') || u.includes('1drv.ms') || u.includes('sharepoint.com')) {
    if (u.includes('embed?') || u.includes('/embed')) return u;
    if (u.includes('onedrive.live.com/redir')) return u.replace('/redir?', '/embed?');
    return null;
  }
  if (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(u)) return null;
  return null;
}

var _preconnectDone=false;
function _ensurePreconnect(){
  if(_preconnectDone)return; _preconnectDone=true;
  [
    'https://www.youtube.com',
    'https://drive.google.com',
    'https://docs.google.com',
    'https://i.ytimg.com',
    'https://lh3.googleusercontent.com',
    'https://ssl.gstatic.com',
    'https://video.google.com'
  ].forEach(function(h){
    var l=document.createElement('link'); l.rel='preconnect'; l.href=h; l.crossOrigin='anonymous';
    document.head.appendChild(l);
    var d=document.createElement('link'); d.rel='dns-prefetch'; d.href=h;
    document.head.appendChild(d);
  });
}
// PERF: fire immediately on load — don't wait for first modal open
if (document.readyState==='loading') {
  document.addEventListener('DOMContentLoaded', _ensurePreconnect);
} else {
  _ensurePreconnect();
}
function _makeModalShell(id, title, iconHtml, url) {
  _ensurePreconnect();
  var ex = document.getElementById(id); if (ex) ex.remove();
  var overlay = document.createElement('div');
  overlay.id = id; overlay.className = '__modal-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.88);padding:16px;box-sizing:border-box;';
  var card = document.createElement('div');
  card.className = '__modal-card';
  card.style.cssText = 'width:100%;max-width:920px;background:#111;border:1px solid rgba(255,255,255,0.09);border-radius:16px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.7);display:flex;flex-direction:column;max-height:90vh;';
  var hdr = document.createElement('div');
  hdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-bottom:1px solid rgba(255,255,255,0.06);background:rgba(0,0,0,0.3);flex-shrink:0;';
  var hL = document.createElement('div');
  hL.style.cssText = 'display:flex;align-items:center;gap:9px;min-width:0;';
  hL.innerHTML = iconHtml + '<span style="font-size:0.87rem;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:calc(100vw - 160px);">' + title + '</span>';
  var hR = document.createElement('div');
  hR.style.cssText = 'display:flex;gap:7px;flex-shrink:0;';
  if (url) {
    var btnO = document.createElement('a');
    btnO.href = url; btnO.target = '_blank'; btnO.rel = 'noopener';
    var _isYt = url && (url.includes('youtube.com/playlist') || url.includes('list='));
    btnO.style.cssText = 'display:flex;align-items:center;gap:5px;padding:0 10px;height:30px;background:'+(_isYt?'rgba(255,0,0,0.12)':'rgba(255,255,255,0.06)')+';border:1px solid '+(_isYt?'rgba(255,0,0,0.3)':'rgba(255,255,255,0.1)')+';border-radius:8px;color:'+(_isYt?'#ff4444':'rgba(255,255,255,0.4)')+';font-size:0.72rem;font-weight:700;text-decoration:none;transition:background 0.1s;white-space:nowrap;flex-shrink:0;';
    btnO.innerHTML = _isYt
      ? '<i class="fab fa-youtube" style="font-size:0.82rem;"></i><span style="font-size:0.72rem;">Playlist</span>'
      : '<i class="fas fa-external-link-alt"></i>';
    btnO.onmouseenter = function(){ this.style.background=_isYt?'rgba(255,0,0,0.22)':'rgba(255,255,255,0.13)'; };
    btnO.onmouseleave = function(){ this.style.background=_isYt?'rgba(255,0,0,0.12)':'rgba(255,255,255,0.06)'; };
    hR.appendChild(btnO);
  }
  var btnX = document.createElement('button');
  btnX.style.cssText = 'width:30px;height:30px;display:flex;align-items:center;justify-content:center;background:rgba(255,68,68,0.1);border:1px solid rgba(255,68,68,0.22);border-radius:8px;color:#ff6666;font-size:0.78rem;cursor:pointer;transition:background 0.1s;';
  btnX.innerHTML = '<i class="fas fa-times"></i>';
  btnX.onmouseenter = function(){ this.style.background='rgba(255,68,68,0.22)'; };
  btnX.onmouseleave = function(){ this.style.background='rgba(255,68,68,0.1)'; };
  btnX.onclick = function(){ _closeModal(id); };
  hR.appendChild(btnX); hdr.appendChild(hL); hdr.appendChild(hR); card.appendChild(hdr); overlay.appendChild(card);
  overlay.addEventListener('click', function(e){ if(e.target===overlay) _closeModal(id); });
  var _esc = function(e){ if(e.key==='Escape'){ _closeModal(id); document.removeEventListener('keydown',_esc); } };
  document.addEventListener('keydown', _esc);
  document.body.appendChild(overlay);
  return { overlay, card };
}

window.openVideoPlayer = function(url, title, _backLD, _backMeta) {
  // FIX: Mark user as online + show what they're watching
  trackCurrentSection('video-player', title || 'Video');
  var embedUrl = getEmbedUrl(url);
  var isDirectVideo = /\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url);
  var isOD = /onedrive|1drv\.ms|sharepoint\.com/i.test(url);
  if (isOD && !embedUrl) { window.open(url,'_blank','noopener,noreferrer'); return; }


  var icon = '<div style="width:28px;height:28px;border-radius:8px;background:rgba(0,255,0,0.1);border:1.5px solid rgba(0,255,0,0.3);display:flex;align-items:center;justify-content:center;flex-shrink:0;"><i class="fas fa-play" style="color:#00ff00;font-size:0.6rem;margin-left:1px;"></i></div>';
  /* If opened from a list with a playlist URL, header button → playlist; otherwise no button */
  var _headerUrl = (_backLD && _backLD.playlistUrl) ? _backLD.playlistUrl : null;
  var s = _makeModalShell('__video-modal', title || 'Video', icon, _headerUrl);

  /* ── List pill — only when opened from a list ── */
  if (_backLD && _backMeta) {
    var hdrRight = s.card.querySelector('div > div:last-child');
    var pill = document.createElement('button');
    pill.style.cssText = 'display:flex;align-items:center;gap:5px;padding:0 10px;height:30px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:rgba(255,255,255,0.55);font-size:0.72rem;font-weight:700;cursor:pointer;transition:background 0.1s;flex-shrink:0;font-family:inherit;';
    pill.innerHTML = '<i class="fas fa-list" style="font-size:0.62rem;"></i> List';
    pill.onmouseenter = function(){ pill.style.background='rgba(255,255,255,0.13)'; };
    pill.onmouseleave = function(){ pill.style.background='rgba(255,255,255,0.06)'; };
    pill.onclick = function(){
      var ov=document.getElementById('__video-modal'); if(ov) ov.remove();
      window.openVideoList(_backLD, _backMeta);
    };
    if (hdrRight) hdrRight.insertBefore(pill, hdrRight.firstChild);
  }

  var wrap = document.createElement('div');
  wrap.style.cssText = 'width:100%;background:#000;flex-shrink:0;position:relative;';
  if (embedUrl) {
    var _isDriveVid = embedUrl.includes('drive.google.com');
    var _vw=Math.min(window.innerWidth,920),_vh=Math.round(_vw*9/16),_maxVh=Math.round(window.innerHeight*0.55);
    wrap.style.height=Math.min(_vh,_maxVh)+'px';
    var shimmer = document.createElement('div');
    shimmer.style.cssText =
      'position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;' +
      'background:linear-gradient(160deg,#0d0d0d 0%,#0a0f0a 100%);' +
      'transition:opacity 0.4s ease;';
    shimmer.innerHTML =
      // Pulsing play icon
      '<div style="position:relative;width:68px;height:68px;">' +
        '<div style="position:absolute;inset:0;border-radius:50%;background:rgba(0,255,80,0.06);animation:vidPulse 1.8s ease-in-out infinite;"></div>' +
        '<div style="position:absolute;inset:6px;border-radius:50%;background:rgba(0,255,80,0.08);animation:vidPulse 1.8s ease-in-out infinite 0.3s;"></div>' +
        '<div style="position:absolute;inset:0;border-radius:50%;border:2px solid rgba(0,255,100,0.22);display:flex;align-items:center;justify-content:center;">' +
          '<i class="fas fa-play" style="color:#00ff55;font-size:1.3rem;margin-left:4px;filter:drop-shadow(0 0 10px rgba(0,255,80,0.7));"></i>' +
        '</div>' +
      '</div>' +
      // Loading text with animated dots
      '<div style="display:flex;flex-direction:column;align-items:center;gap:6px;">' +
        '<span id="__vid-load-txt" style="color:rgba(255,255,255,0.75);font-size:0.88rem;font-weight:600;letter-spacing:0.3px;">' +
          (_isDriveVid ? 'جاري فتح الفيديو…' : 'جاري تحميل الفيديو…') +
        '</span>' +
        '<span style="color:rgba(255,255,255,0.3);font-size:0.72rem;">' +
          (_isDriveVid ? 'يفتح من Google Drive' : 'YouTube') +
        '</span>' +
      '</div>' +
      // Animated progress bar
      '<div style="width:140px;height:2px;background:rgba(255,255,255,0.07);border-radius:2px;overflow:hidden;">' +
        '<div style="height:100%;background:linear-gradient(90deg,transparent,#00ff55,transparent);border-radius:2px;animation:vidBar 1.4s ease-in-out infinite;"></div>' +
      '</div>';
    wrap.appendChild(shimmer);
    // Inject keyframes once
    if (!document.getElementById('__vid-shimmer-kf')) {
      var kfSt = document.createElement('style'); kfSt.id='__vid-shimmer-kf';
      kfSt.textContent =
        '@keyframes vidPulse{0%,100%{transform:scale(1);opacity:0.5}50%{transform:scale(1.18);opacity:1}}' +
        '@keyframes vidBar{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}';
      document.head.appendChild(kfSt);
    }
    var iframe = document.createElement('iframe');
    iframe.setAttribute('frameborder','0');
    iframe.setAttribute('allowfullscreen','');
    iframe.setAttribute('allow','autoplay; encrypted-media; picture-in-picture');
    iframe.setAttribute('loading','eager');
    iframe.setAttribute('importance','high');
    iframe.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;display:block;border:none;';
    iframe.onload = function(){ shimmer.style.opacity='0'; setTimeout(function(){ shimmer.remove(); },300); };
    wrap.appendChild(iframe);
    s.card.appendChild(wrap);
    // PERF: append modal to DOM first so browser paints it instantly,
    // THEN set iframe src — this starts network fetch on next paint tick
    // instead of blocking the modal render.
    requestAnimationFrame(function(){ iframe.src = embedUrl; });
    return; // early return — card already appended above
  } else if (isDirectVideo) {
    var vid = document.createElement('video');
    vid.src = url; vid.controls = true; vid.autoplay = true;
    vid.style.cssText = 'width:100%;display:block;max-height:75vh;background:#000;';
    wrap.appendChild(vid);
  } else {
    wrap.style.paddingBottom = '0';
    wrap.style.cssText += ';display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:40px 32px;box-sizing:border-box;';
    wrap.innerHTML =
      '<div style="width:52px;height:52px;border-radius:14px;background:rgba(0,255,0,0.07);border:1.5px solid rgba(0,255,0,0.2);display:flex;align-items:center;justify-content:center;">' +
        '<i class="fas fa-play-circle" style="font-size:1.6rem;color:rgba(255,255,255,0.2);"></i>' +
      '</div>' +
      '<div style="text-align:center;max-width:280px;line-height:1.7;">' +
        '<div style="color:#fff;font-size:0.88rem;font-weight:700;margin-bottom:4px;">Can\'t embed this video</div>' +
        '<div style="color:rgba(255,255,255,0.35);font-size:0.76rem;">This platform blocks direct embedding.</div>' +
      '</div>';
  }
  s.card.appendChild(wrap);
  /* clear on X */
};

window.openVideoList = function(linkData, meta) {
  var videos=linkData.videos||[], from=linkData.from, to=linkData.to, title=linkData.title||'Videos', c=meta.color;
  var icon = '<div style="width:28px;height:28px;border-radius:8px;background:' + c + '18;border:1.5px solid ' + c + '40;display:flex;align-items:center;justify-content:center;flex-shrink:0;"><i class="' + meta.icon + '" style="color:' + c + ';font-size:0.72rem;"></i></div>';
  var s = _makeModalShell('__vlist-modal', title, icon, linkData.playlistUrl||null);
  s.card.style.maxWidth = '400px';
  var body = document.createElement('div');
  body.className='__modal-scroll';
  body.style.cssText='padding:10px;max-height:62vh;overflow-y:auto;overscroll-behavior:contain;';
  var frag = document.createDocumentFragment();
  for (var n = from; n <= to; n++) {
    (function(num){
      var vid=videos.find(function(v){return v.num===num;}), vUrl=vid?vid.url:(linkData.url||null), hasUrl=!!vUrl;
      var _delay=((num-from)*0.03).toFixed(2);
      var row=document.createElement('div');
      row.className='__list-row';
      row.style.cssText='display:flex;align-items:center;gap:12px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:10px;margin-bottom:6px;cursor:'+(hasUrl?'pointer':'default')+';transition:background 0.12s ease,border-color 0.12s ease,transform 0.12s ease;animation-delay:'+_delay+'s';
      if (hasUrl) {
        row.onmouseenter=function(){row.style.background=c+'15';row.style.borderColor=c+'55';row.style.transform='translateX(4px)';};
        row.onmouseleave=function(){row.style.background='rgba(255,255,255,0.03)';row.style.borderColor='rgba(255,255,255,0.07)';row.style.transform='translateX(0)';};
        row.onclick=function(){
          if (/onedrive|1drv\.ms|sharepoint\.com/i.test(vUrl) && !(/embed[/?]/i.test(vUrl))) {
            window.open(vUrl,'_blank','noopener,noreferrer');
          } else {
            var lo=document.getElementById('__vlist-modal'); if(lo) lo.remove();
            window.openVideoPlayer(vUrl, title+' \u2014 Video '+num, linkData, meta);
          }
        };
      }
      row.innerHTML='<div style="width:34px;height:34px;border-radius:9px;background:'+(hasUrl?c+'18':'rgba(255,255,255,0.05)')+';border:1.5px solid '+(hasUrl?c+'40':'rgba(255,255,255,0.1)')+';display:flex;align-items:center;justify-content:center;flex-shrink:0;"><span style="font-size:0.82rem;font-weight:900;color:'+(hasUrl?c:'rgba(255,255,255,0.2)')+';">'+num+'</span></div><div style="flex:1;"><div style="font-size:0.86rem;font-weight:700;color:'+(hasUrl?'#fff':'rgba(255,255,255,0.3)')+';">Video '+num+'</div>'+(!hasUrl?'<div style="font-size:0.68rem;color:rgba(255,90,90,0.5);">No URL</div>':'')+'</div>'+(hasUrl?'<div style="width:26px;height:26px;border-radius:7px;background:'+c+'18;border:1px solid '+c+'30;display:flex;align-items:center;justify-content:center;"><i class="fas fa-play" style="color:'+c+';font-size:0.58rem;margin-left:1px;"></i></div>':'');
      frag.appendChild(row);
    })(n);
  }
  body.appendChild(frag); s.card.appendChild(body);
};


// ── Convert any Google Drive / Docs URL to an embeddable preview link ──
function _getPdfEmbedUrl(url) {
  if (!url) return null;
  var u = url.trim();

  // drive.google.com/file/d/ID/view  →  /preview
  var m1 = u.match(/drive\.google\.com\/file\/d\/([^/?#]+)/);
  if (m1) return 'https://drive.google.com/file/d/' + m1[1] + '/preview';

  // drive.google.com/open?id=ID  or  /uc?id=ID
  var m2 = u.match(/drive\.google\.com\/(?:open|uc)\?(?:.*&)?id=([^&#]+)/);
  if (m2) return 'https://drive.google.com/file/d/' + m2[1] + '/preview';

  // docs.google.com/document|spreadsheets|presentation  →  /preview
  if (/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/[^/?#]+/.test(u)) {
    return u.replace(/\/edit.*$|\/view.*$/, '/preview');
  }

  // Already a /preview link
  if (u.includes('/preview')) return u;

  // Direct PDF URL — can be shown in iframe on most browsers
  if (/\.pdf(\?|#|$)/i.test(u) || u.includes('/pdf')) return u;

  // Fallback: return as-is, browser will decide
  return u;
}

window.openPdfViewer = function(url, name) {
  // FIX: Mark user as online + show what they're reading
  trackCurrentSection('pdf-viewer', name || 'PDF');
  var embedUrl = _getPdfEmbedUrl(url);
  var isDrive  = url && url.includes('drive.google.com');
  var icon =
    '<div style="width:28px;height:28px;border-radius:8px;background:rgba(255,102,102,0.12);border:1.5px solid rgba(255,102,102,0.35);display:flex;align-items:center;justify-content:center;flex-shrink:0;">' +
    '<i class="fas fa-file-pdf" style="color:#ff6666;font-size:0.72rem;"></i></div>';

  var s = _makeModalShell('__pdf-modal', name || 'PDF Viewer', icon, url);
  s.card.style.maxWidth = '960px';
  s.card.style.width    = '95vw';

  var wrap = document.createElement('div');
  wrap.style.cssText = 'width:100%;flex:1;position:relative;background:#1a1a1a;min-height:70vh;';

  // Beautiful Loading Screen
  var shimmer = document.createElement('div');
  shimmer.style.cssText =
    'position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;' +
    'background:linear-gradient(160deg,#0f0a0a 0%,#0d0d0d 100%);' +
    'transition:opacity 0.4s ease;';
  shimmer.innerHTML =
    // Pulsing PDF icon
    '<div style="position:relative;width:72px;height:72px;">' +
      '<div style="position:absolute;inset:0;border-radius:16px;background:rgba(255,80,80,0.06);animation:pdfPulse 1.8s ease-in-out infinite;"></div>' +
      '<div style="position:absolute;inset:6px;border-radius:12px;background:rgba(255,80,80,0.08);animation:pdfPulse 1.8s ease-in-out infinite 0.3s;"></div>' +
      '<div style="position:absolute;inset:0;border-radius:16px;border:1.5px solid rgba(255,102,102,0.25);' +
           'background:rgba(255,80,80,0.06);display:flex;align-items:center;justify-content:center;">' +
        '<i class="fas fa-file-pdf" style="color:#ff6666;font-size:1.6rem;filter:drop-shadow(0 0 10px rgba(255,80,80,0.6));"></i>' +
      '</div>' +
    '</div>' +
    // Page lines skeleton — feels like the PDF is "forming"
    '<div style="width:160px;display:flex;flex-direction:column;gap:7px;">' +
      '<div style="height:8px;background:rgba(255,255,255,0.07);border-radius:4px;animation:pdfSkel 1.6s ease-in-out infinite;width:100%;"></div>' +
      '<div style="height:8px;background:rgba(255,255,255,0.05);border-radius:4px;animation:pdfSkel 1.6s ease-in-out infinite 0.15s;width:85%;"></div>' +
      '<div style="height:8px;background:rgba(255,255,255,0.05);border-radius:4px;animation:pdfSkel 1.6s ease-in-out infinite 0.3s;width:92%;"></div>' +
      '<div style="height:8px;background:rgba(255,255,255,0.04);border-radius:4px;animation:pdfSkel 1.6s ease-in-out infinite 0.45s;width:70%;"></div>' +
    '</div>' +
    '<span style="color:rgba(255,255,255,0.4);font-size:0.75rem;letter-spacing:0.5px;">جاري فتح الملف…</span>' +
    // Progress bar
    '<div style="width:140px;height:2px;background:rgba(255,255,255,0.07);border-radius:2px;overflow:hidden;">' +
      '<div style="height:100%;background:linear-gradient(90deg,transparent,#ff6666,transparent);border-radius:2px;animation:pdfBar 1.4s ease-in-out infinite;"></div>' +
    '</div>';
  wrap.appendChild(shimmer);
  // Inject keyframes once
  if (!document.getElementById('__pdf-shimmer-kf')) {
    var kfStP = document.createElement('style'); kfStP.id='__pdf-shimmer-kf';
    kfStP.textContent =
      '@keyframes pdfPulse{0%,100%{transform:scale(1);opacity:0.5}50%{transform:scale(1.12);opacity:1}}' +
      '@keyframes pdfSkel{0%,100%{opacity:0.4}50%{opacity:1}}' +
      '@keyframes pdfBar{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}';
    document.head.appendChild(kfStP);
  }

  if (embedUrl) {
    var iframe = document.createElement('iframe');
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('loading', 'eager');
    iframe.setAttribute('importance', 'high');
    iframe.style.cssText =
      'position:absolute;top:0;left:0;width:100%;height:100%;border:none;display:block;';
    iframe.onload = function () {
      shimmer.style.opacity = '0';
      setTimeout(function () { shimmer.remove(); }, 300);
    };
    wrap.appendChild(iframe);
    s.card.style.height   = '90vh';
    s.card.style.display  = 'flex';
    s.card.style.flexDirection = 'column';
    wrap.style.flex = '1';
    s.card.appendChild(wrap);
    // PERF: paint modal shell first, then set src on next frame
    requestAnimationFrame(function(){ iframe.src = embedUrl; });
    return; // early return — card already appended
  } else {
    // No embeddable URL — show fallback with open-in-new-tab button
    shimmer.style.gap = '12px';
    shimmer.innerHTML =
      '<i class="fas fa-file-pdf" style="font-size:2.5rem;color:rgba(255,102,102,0.35);"></i>' +
      '<div style="font-size:0.9rem;color:rgba(255,255,255,0.5);">Can\'t preview this file here.</div>' +
      '<a href="' + url + '" target="_blank" style="' +
        'display:inline-flex;align-items:center;gap:7px;padding:10px 20px;' +
        'background:rgba(255,102,102,0.12);border:1px solid rgba(255,102,102,0.35);' +
        'color:#ff6666;border-radius:10px;text-decoration:none;font-size:0.82rem;font-weight:700;">' +
        '<i class="fas fa-external-link-alt"></i> Open in new tab' +
      '</a>';
    s.card.style.height   = '90vh';
    s.card.style.display  = 'flex';
    s.card.style.flexDirection = 'column';
    wrap.style.flex = '1';
    s.card.appendChild(wrap);
  }
};

window.editPlaylistLink = async function(subId, linkId) {
  const ref=doc(db,'subjects',subId), snap=await getDoc(ref);
  if (!snap.exists()) return;
  const links=snap.data().playlistLinks||[], link=links.find(l=>l.id===linkId);
  if (!link) return;
  const isRange=!!(link.from&&link.to), videos=link.videos||[];
  var icon='<div style="width:28px;height:28px;border-radius:8px;background:rgba(0,204,255,0.1);border:1.5px solid rgba(0,204,255,0.3);display:flex;align-items:center;justify-content:center;flex-shrink:0;"><i class="fas fa-pen" style="color:#00ccff;font-size:0.65rem;"></i></div>';
  var s=_makeModalShell('__edit-pl-modal','Edit Video Link',icon,null);
  s.card.style.maxWidth='460px';
  var body=document.createElement('div'); body.className='__modal-scroll'; body.style.cssText='padding:16px;max-height:72vh;overflow-y:auto;overscroll-behavior:contain;';
  var l1=document.createElement('div'); l1.style.cssText='font-size:0.68rem;color:rgba(255,255,255,0.3);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;font-weight:700;'; l1.textContent='Title';
  var i1=document.createElement('input'); i1.id='epl-title'; i1.type='text'; i1.value=link.title||''; i1.placeholder='e.g. Chapter 1';
  i1.style.cssText='width:100%;padding:9px 12px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:9px;color:#fff;font-size:0.85rem;outline:none;margin-bottom:12px;box-sizing:border-box;';
  body.appendChild(l1); body.appendChild(i1);
  if (isRange) {
    var rh=document.createElement('div'); rh.style.cssText='font-size:0.7rem;color:rgba(255,107,53,0.7);font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;'; rh.textContent='Video URLs ('+link.from+' \u2192 '+link.to+')';
    body.appendChild(rh);
    for (let n=link.from;n<=link.to;n++){
      const vid=videos.find(v=>v.num===n), row=document.createElement('div'); row.style.cssText='display:flex;align-items:center;gap:8px;margin-bottom:5px;';
      row.innerHTML='<div style="width:28px;height:28px;border-radius:7px;background:rgba(255,107,53,0.12);border:1px solid rgba(255,107,53,0.3);display:flex;align-items:center;justify-content:center;flex-shrink:0;"><span style="font-size:0.72rem;font-weight:800;color:#ff8a5b;">'+n+'</span></div>';
      const inp=document.createElement('input'); inp.id='epl-vid-'+n; inp.type='url'; inp.value=vid?(vid.url||''):''; inp.placeholder='URL for video '+n;
      inp.style.cssText='flex:1;padding:7px 10px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:#fff;font-size:0.8rem;outline:none;';
      row.appendChild(inp); body.appendChild(row);
    }
  } else {
    var l2=document.createElement('div'); l2.style.cssText='font-size:0.68rem;color:rgba(255,255,255,0.3);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;font-weight:700;'; l2.textContent='URL';
    var i2=document.createElement('input'); i2.id='epl-url'; i2.type='url'; i2.value=link.url||''; i2.placeholder='Video URL';
    i2.style.cssText='width:100%;padding:9px 12px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:9px;color:#fff;font-size:0.85rem;outline:none;margin-bottom:12px;box-sizing:border-box;';
    body.appendChild(l2); body.appendChild(i2);
  }
  /* ── Playlist URL field ── */
  var lPl=document.createElement('div'); lPl.style.cssText='font-size:0.68rem;color:rgba(255,255,255,0.3);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;font-weight:700;margin-top:4px;'; lPl.textContent='Playlist URL (optional)';
  var iPl=document.createElement('input'); iPl.id='epl-playlist-url'; iPl.type='url'; iPl.value=link.playlistUrl||''; iPl.placeholder='e.g. YouTube playlist link';
  iPl.style.cssText='width:100%;padding:9px 12px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:9px;color:#fff;font-size:0.85rem;outline:none;margin-bottom:12px;box-sizing:border-box;';
  body.appendChild(lPl); body.appendChild(iPl);
  var sb=document.createElement('button'); sb.style.cssText='width:100%;padding:11px;background:rgba(0,204,255,0.12);border:1px solid rgba(0,204,255,0.35);color:#00ccff;border-radius:10px;font-size:0.88rem;font-weight:800;cursor:pointer;margin-top:8px;transition:background 0.1s;';
  sb.innerHTML='<i class="fas fa-save"></i> Save Changes';
  sb.onmouseenter=function(){this.style.background='rgba(0,204,255,0.22)';};
  sb.onmouseleave=function(){this.style.background='rgba(0,204,255,0.12)';};
  sb.onclick=function(){window._saveEditPlaylistLink(subId,linkId);};
  body.appendChild(sb); s.card.appendChild(body);
};

window._saveEditPlaylistLink = async function(subId, linkId) {
  const ref=doc(db,'subjects',subId), snap=await getDoc(ref);
  if (!snap.exists()) return;
  const links=snap.data().playlistLinks||[], idx=links.findIndex(l=>l.id===linkId);
  if (idx===-1) return;
  const link=links[idx], newTitle=(document.getElementById('epl-title')||{}).value||link.title, isRange=!!(link.from&&link.to);
  if (isRange) {
    const nv=[];
    for (let n=link.from;n<=link.to;n++){const el=document.getElementById('epl-vid-'+n),u=el?el.value.trim():'';if(u)nv.push({num:n,url:u.startsWith('http')?u:'https://'+u});}
    const _eplu=(document.getElementById('epl-playlist-url')||{}).value||'';
    const _eplUrl=_eplu?(_eplu.startsWith('http')?_eplu:'https://'+_eplu):'';
    links[idx]=Object.assign({},link,{title:newTitle,videos:nv,url:nv[0]?nv[0].url:link.url});
    if(_eplUrl)links[idx].playlistUrl=_eplUrl; else delete links[idx].playlistUrl;
  } else {
    const el=document.getElementById('epl-url'),raw=el?el.value.trim():'';
    const _eplu2=(document.getElementById('epl-playlist-url')||{}).value||'';
    const _eplUrl2=_eplu2?(_eplu2.startsWith('http')?_eplu2:'https://'+_eplu2):'';
    links[idx]=Object.assign({},link,{title:newTitle,url:raw?(raw.startsWith('http')?raw:'https://'+raw):link.url});
    if(_eplUrl2)links[idx].playlistUrl=_eplUrl2; else delete links[idx].playlistUrl;
  }
  try {
    await setDoc(ref,{playlistLinks:links},{merge:true});
    window._invalidateSubjectsCache && window._invalidateSubjectsCache();
    _bumpVersion('subjectsAt');
    _closeModal('__edit-pl-modal');
    Swal.fire({toast:true,position:'top-start',icon:'success',title:'Updated!',showConfirmButton:false,timer:1600,background:'#111',color:'#0cf'});
    window.loadAdminPlaylist&&window.loadAdminPlaylist();
  } catch(e){ Swal.fire({toast:true,position:'top-start',icon:'error',title:'Error: '+e.message,showConfirmButton:false,timer:2800,background:'#111',color:'#fff'}); }
};

window.renderVideoUrlFields = function() {
  var from=parseInt((document.getElementById('adm-pl-from')||{}).value,10), to=parseInt((document.getElementById('adm-pl-to')||{}).value,10);
  var container=document.getElementById('adm-pl-video-fields');
  if (!container) return;
  if (!from||!to||from<1||to<1||from>to||(to-from)>49){container.innerHTML='';return;}
  var html='<div style="font-size:0.7rem;color:rgba(255,107,53,0.7);font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;">Video URLs ('+from+' \u2192 '+to+')</div>';
  for (var n=from;n<=to;n++){html+='<div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;"><div style="width:28px;height:28px;border-radius:7px;background:rgba(255,107,53,0.12);border:1px solid rgba(255,107,53,0.3);display:flex;align-items:center;justify-content:center;flex-shrink:0;"><span style="font-size:0.72rem;font-weight:800;color:#ff8a5b;">'+n+'</span></div><input id="adm-pl-vid-'+n+'" type="url" placeholder="URL for video '+n+'" style="flex:1;padding:7px 10px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:#fff;font-size:0.8rem;outline:none;"/></div>';}
  container.innerHTML=html;
};
// ============================================================
//   COMMUNITY ANNOUNCEMENTS
// ============================================================

function _annTimeAgo(date) {
  const diff = Date.now() - date.getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return date.toLocaleDateString('en-GB', { day:'numeric', month:'short' });
}

function _annEsc(str) {
  return String(str)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Render announcements feed from cache (no network call) ──
window._renderAnnFeed = function() {
  const feedEl = document.getElementById('ann-feed-list');
  if (!feedEl || !_annCache) return;
  // PERF: hint browser to keep this layer composited during scroll
  feedEl.style.contentVisibility = 'auto';
  const user = getCurrentUser();
  if (!user) return;

  if (_annCache.empty) {
    feedEl.innerHTML = `<div class="ann-empty"><i class="fas fa-bullhorn"></i><div style="font-size:0.9rem;font-weight:600;margin-bottom:6px;">No announcements yet</div><div style="font-size:0.78rem;">Check back soon</div></div>`;
    return;
  }

  const repliesMap = _annRepliesCache;

  // ── Smart render: skip full re-render if only counts changed (prevents like/view flicker) ──
  const _rKey = user.uid + '§' + _annCache.docs.map(d => {
    const dt = d.data();
    return d.id + '|' + (dt.message||'').substring(0,80) + '|' + (dt.imageUrl||dt.fileUrl||'') + '|' + (dt.allowReply?1:0);
  }).join('⊕') + '‖' + Object.entries(repliesMap).map(([k,v])=>{
    // For non-admins, count only their own replies
    const visible = isAdmin() ? v : v.filter(r => r.userId === user.uid);
    return k + ':' + visible.length;
  }).join(',');

  if (window._annRenderKey === _rKey && feedEl.querySelector('.ann-card')) {
    // Only counts changed (likes/views) — update inline, skip expensive full re-render
    _annCache.docs.forEach(d => {
      const data = d.data();
      const nid  = d.id;
      // Update like button state
      const btn = document.getElementById('ann-like-btn-' + nid);
      if (btn) btn.classList.toggle('liked', Array.isArray(data.likes) && data.likes.includes(user.uid));
      // PERF: update view/like counts inline so Firestore snapshots don't trigger full re-render
      const vcEl = document.getElementById('ann-vc-' + nid);
      const lcEl = document.getElementById('ann-lc-' + nid);
      if (vcEl) vcEl.textContent = data.viewCount || (data.views||[]).length || 0;
      if (lcEl) lcEl.textContent = data.likeCount || (data.likes||[]).length || 0;
    });
    return;
  }
  window._annRenderKey = _rKey;

  // ── Preserve open reply sections & scroll before re-render ──
  const _openWraps = [...feedEl.querySelectorAll('.ann-replies-wrap.open')].map(el => el.id);
  const _mainEl    = document.getElementById('main-content') || document.getElementById('content-area');
  const _savedScroll = _mainEl ? _mainEl.scrollTop : window.scrollY;

  // ── Mark all unseen as viewed — skip for owner/admin only (moderators do get marked) ──
  // FIX: use _sessionViewedIds guard to prevent duplicate increment(1) on rapid re-renders
  // arrayUnion is idempotent but increment(1) is NOT — without the guard, a race between
  // the ann_replies listener and the announcements snapshot causes double-counting.
  if (!isOwnerOrAdmin()) {
    const toView = _annCache.docs.filter(d => {
      const sessionKey = user.uid + '_ann_' + d.id;
      if (_sessionViewedIds.has(sessionKey)) return false; // already written this session
      return !(d.data().views||[]).includes(user.uid);
    });
    if (toView.length) {
      // Mark in session cache BEFORE the async write to block any concurrent re-render
      toView.forEach(d => _sessionViewedIds.add(user.uid + '_ann_' + d.id));
      Promise.all(toView.map(d =>
        updateDoc(doc(db,'announcements',d.id), {
          views: arrayUnion(user.uid),
          viewCount: increment(1)
        })
      )).catch(()=>{});
    }
  }

  feedEl.innerHTML = _annCache.docs.map((d, idx) => {
    const data      = d.data();
    const nid       = d.id;
    const isLiked   = Array.isArray(data.likes) && data.likes.includes(user.uid);
    const likeCount = data.likeCount || (data.likes||[]).length || 0;
    const likeFmt   = likeCount >= 1000 ? (likeCount/1000).toFixed(likeCount>=10000?0:1).replace(/\.0$/,'')+'K' : (likeCount > 0 ? String(likeCount) : '');
    const replies   = repliesMap[nid] || [];
    const _tsDate   = data.timestamp?.toDate ? data.timestamp.toDate() : null;
    const ts        = _tsDate ? _annTimeAgo(_tsDate) : '';
    const allowReply = data.allowReply !== false;

    // Content body (text + optional image/file)
    let contentHtml = data.message ? `<div class="ann-body">${_annEsc(data.message)}</div>` : '';
    if (data.imageUrl) {
      // Use data-nid to avoid embedding giant base64 in onclick — handler reads from _annCache
      contentHtml += `<div style="padding:0 16px 12px;"><img src="${data.imageUrl}" alt="announcement image" data-nid="${nid}" style="width:100%;max-height:360px;object-fit:cover;border-radius:12px;cursor:pointer;" onclick="window._openAnnImg(this)"/></div>`;
    } else if (data.fileUrl) {
      contentHtml += `<div style="padding:0 16px 12px;"><a href="${data.fileUrl}" target="_blank" style="display:inline-flex;align-items:center;gap:8px;background:rgba(0,255,200,0.08);border:1px solid rgba(0,255,200,0.2);border-radius:10px;padding:8px 14px;color:#00ffcc;font-size:0.8rem;text-decoration:none;"><i class="fas fa-file-alt"></i> ${_annEsc(data.fileName||'File')}</a></div>`;
    }

    // Non-admins: show only their own replies; admins: show all
    const visibleReplies = isAdmin()
      ? replies
      : replies.filter(r => r.userId === user.uid);

    const repliesHtml = visibleReplies.map(r => {
      const rName    = _annEsc(r.userName || r.userEmail?.split('@')[0] || 'You');
      const initial  = (rName||'Y')[0].toUpperCase();
      const rTsDate  = r.timestamp?.toDate ? r.timestamp.toDate() : null;
      const rTime    = rTsDate ? _annTimeAgo(rTsDate) : '';
      const photoHtml = r.userPhoto
        ? `<img src="${r.userPhoto}" alt="" onerror="this.style.display='none';this.parentElement.textContent='${initial}'"/>`
        : initial;
      return `<div class="ann-reply-item">
        <div class="ann-reply-avatar">${photoHtml}</div>
        <div class="ann-reply-content">
          <div class="ann-reply-name">${rName}</div>
          <div class="ann-reply-text">${_annEsc(r.message||'')}</div>
          <div class="ann-reply-time" data-ann-ts="${rTsDate ? rTsDate.getTime() : ''}">${rTime}</div>
        </div>
      </div>`;
    }).join('');

    return `<div class="ann-card" id="ann-card-${nid}" style="animation:notifItemIn 0.2s ease both;animation-delay:${idx*0.05}s;">
      <div class="ann-card-head">
        <div class="ann-avatar"><i class="fas fa-graduation-cap"></i></div>
        <div class="ann-meta">
          <div class="ann-author">BFCAI HUB <i class="fas fa-check-circle" style="color:#1d9bf0;font-size:0.85rem;margin-left:2px;"></i></div>
          <div class="ann-time" data-ann-ts="${_tsDate ? _tsDate.getTime() : ''}">${ts}</div>
        </div>
      </div>
      ${contentHtml}
      <div class="ann-footer">
        <button class="ann-action-btn ann-like-btn ${isLiked?'liked':''}" id="ann-like-btn-${nid}" onclick="window.toggleAnnLike('${nid}')">
          <i class="${isLiked?'fas':'far'} fa-heart ann-heart-icon"></i><span class="ann-lc" id="ann-lc-${nid}">${likeFmt}</span>
        </button>
        ${allowReply ? `<button class="ann-action-btn ann-reply-btn" onclick="window.toggleAnnReplies('${nid}')">
          <i class="fas fa-comment-dots"></i><span>Reply</span>
        </button>` : ''}
      </div>
      ${(allowReply||visibleReplies.length) ? `<div class="ann-replies-wrap" id="ann-replies-wrap-${nid}">
        <div id="ann-replies-list-${nid}">${repliesHtml}</div>
        ${allowReply ? `<div class="ann-reply-form">
          <textarea class="ann-reply-input" id="ann-reply-input-${nid}"
            placeholder="Write a reply to the community team…" rows="1"
            onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();window.submitAnnReply('${nid}');}"></textarea>
          <button class="ann-reply-submit" onclick="window.submitAnnReply('${nid}')"><i class="fas fa-paper-plane"></i></button>
        </div>` : ''}
      </div>` : ''}
    </div>`;
  }).join('');

  // ── Restore open reply sections & scroll after re-render ──
  _openWraps.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  });
  if (_mainEl) _mainEl.scrollTop = _savedScroll;
  else window.scrollTo(0, _savedScroll);
};

// Beautiful in-app lightbox for announcement images
window._openAnnImg = function(imgEl) {
  const src = imgEl?.src;
  if (!src) return;

  // Remove any existing lightbox
  const old = document.getElementById('_ann-lightbox');
  if (old) old.remove();

  // Build lightbox overlay
  const overlay = document.createElement('div');
  overlay.id = '_ann-lightbox';
  overlay.style.cssText = `
    position:fixed;top:0;left:0;width:100%;height:100%;
    background:rgba(0,0,0,0);z-index:99999;
    display:flex;align-items:center;justify-content:center;
    backdrop-filter:blur(0px);-webkit-backdrop-filter:blur(0px);
    transition:background 0.3s ease, backdrop-filter 0.3s ease;
    cursor:zoom-out;
  `;

  const img = document.createElement('img');
  img.src = src;
  img.style.cssText = `
    max-width:92vw;max-height:88vh;
    border-radius:16px;
    box-shadow:0 30px 80px rgba(0,0,0,0.8), 0 0 0 1px rgba(255,255,255,0.08);
    object-fit:contain;cursor:default;
    opacity:0;transform:scale(0.88) translateY(18px);
    transition:opacity 0.32s cubic-bezier(0.34,1.2,0.64,1), transform 0.32s cubic-bezier(0.34,1.2,0.64,1);
  `;
  img.onclick = e => e.stopPropagation();

  // Close button
  const closeBtn = document.createElement('button');
  closeBtn.innerHTML = '<i class="fas fa-times"></i>';
  closeBtn.style.cssText = `
    position:fixed;top:18px;right:18px;
    width:40px;height:40px;border-radius:50%;
    background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.2);
    color:#fff;font-size:1rem;cursor:pointer;
    display:flex;align-items:center;justify-content:center;
    opacity:0;transform:scale(0.7);
    transition:opacity 0.25s ease 0.1s, transform 0.25s cubic-bezier(0.34,1.56,0.64,1) 0.1s,
               background 0.2s;
    z-index:100000;
  `;
  closeBtn.onmouseenter = () => closeBtn.style.background = 'rgba(255,255,255,0.22)';
  closeBtn.onmouseleave = () => closeBtn.style.background = 'rgba(255,255,255,0.1)';

  const closeLightbox = () => {
    overlay.style.background = 'rgba(0,0,0,0)';
    overlay.style.backdropFilter = 'blur(0px)';
    img.style.opacity = '0';
    img.style.transform = 'scale(0.88) translateY(18px)';
    closeBtn.style.opacity = '0';
    closeBtn.style.transform = 'scale(0.7)';
    setTimeout(() => overlay.remove(), 320);
  };

  overlay.onclick = closeLightbox;
  closeBtn.onclick = closeLightbox;

  // ESC key
  const onKey = e => { if (e.key === 'Escape') { closeLightbox(); document.removeEventListener('keydown', onKey); } };
  document.addEventListener('keydown', onKey);

  overlay.appendChild(img);
  document.body.appendChild(overlay);
  document.body.appendChild(closeBtn);

  // Trigger animation after paint
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      overlay.style.background = 'rgba(0,0,0,0.82)';
      overlay.style.backdropFilter = 'blur(12px)';
      overlay.style.webkitBackdropFilter = 'blur(12px)';
      img.style.opacity = '1';
      img.style.transform = 'scale(1) translateY(0)';
      closeBtn.style.opacity = '1';
      closeBtn.style.transform = 'scale(1)';
    });
  });
};

window.loadAnnouncements = function() {
  const feedEl = document.getElementById('ann-feed-list');
  if (!feedEl) return;

  // If listener not started yet, start it now (first open)
  if (!_annListenerStarted) {
    window._preloadAnnouncements();
    // Show minimal loading only if no cache yet
    if (!_annCache) {
      feedEl.innerHTML = `<div style="text-align:center;padding:50px;color:rgba(255,255,255,0.25);"><i class="fas fa-spinner fa-spin" style="font-size:1.8rem;display:block;margin-bottom:12px;"></i></div>`;
    }
    return; // listener will call _renderAnnFeed when data arrives
  }

  // Cache available → render immediately (no spinner, no flicker)
  if (_annCache) {
    window._renderAnnFeed();
  }
};

window.toggleAnnLike = async function(notifId) {
  const user = getCurrentUser();
  if (!user) return;
  const ref     = doc(db, 'announcements', notifId);
  const btn     = document.getElementById(`ann-like-btn-${notifId}`);
  const isLiked = btn?.classList.contains('liked');

  // Optimistic UI — toggle liked class, swap icon solid/regular, update count
  if (btn) {
    btn.classList.toggle('liked', !isLiked);
    const icon = btn.querySelector('.ann-heart-icon');
    if (icon) { icon.classList.toggle('fas', !isLiked); icon.classList.toggle('far', isLiked); }
    const lcEl = document.getElementById(`ann-lc-${notifId}`);
    if (lcEl) {
      const cur = parseInt(lcEl.dataset.count || lcEl.textContent.replace('K','000').replace(/[^\d]/g,'')) || 0;
      const next = Math.max(0, cur + (isLiked ? -1 : 1));
      lcEl.dataset.count = next;
      lcEl.textContent = next >= 1000 ? (next/1000).toFixed(next>=10000?0:1).replace(/\.0$/,'')+'K' : (next > 0 ? String(next) : '');
    }
  }

  try {
    if (isLiked) {
      await updateDoc(ref, { likes: arrayRemove(user.uid), likeCount: increment(-1) });
    } else {
      await updateDoc(ref, { likes: arrayUnion(user.uid), likeCount: increment(1) });
    }
  } catch(e) {
    // Revert on failure
    if (btn) btn.classList.toggle('liked', isLiked);
    swalError('Could not update like');
  }
};

window.toggleAnnReplies = function(notifId) {
  const wrap = document.getElementById(`ann-replies-wrap-${notifId}`);
  if (!wrap) return;
  wrap.classList.toggle('open');
  if (wrap.classList.contains('open')) {
    setTimeout(() => {
      const input = document.getElementById(`ann-reply-input-${notifId}`);
      if (input) input.focus();
    }, 100);
  }
};

window.submitAnnReply = async function(notifId) {
  const user = getCurrentUser();
  if (!user) { swalWarn('Please sign in first'); return; }
  const input = document.getElementById(`ann-reply-input-${notifId}`);
  if (!input) return;
  const text = input.value.trim();
  if (!text) { swalWarn('Write something first!'); return; }

  const submitBtn = input.parentElement?.querySelector('.ann-reply-submit');
  if (submitBtn) { submitBtn.disabled=true; submitBtn.innerHTML='<i class="fas fa-spinner fa-spin"></i>'; }
  input.disabled = true;

  try {
    await addDoc(collection(db,'ann_replies'), {
      notifId,
      message:   text,
      userName:  user.username || user.displayName || user.email?.split('@')[0] || user.email || 'Anonymous',
      userEmail: user.email || '',
      userPhoto: user.photoURL || '',
      userId:    user.uid,
      timestamp: serverTimestamp(),
      read:      false,
    });
    input.value = '';
    // Real-time listener will auto-update the feed — keep replies section open
    setTimeout(() => {
      const wrap = document.getElementById(`ann-replies-wrap-${notifId}`);
      if (wrap) wrap.classList.add('open');
    }, 300);
  } catch(e) {
    swalError('Reply failed: '+e.message);
  } finally {
    if (submitBtn) { submitBtn.disabled=false; submitBtn.innerHTML='<i class="fas fa-paper-plane"></i>'; }
    input.disabled = false;
  }
};


// Admin: Announcement Stats panel
window.loadAnnStats = async function() {
  const container = document.getElementById('ann-stats-container');
  if (!container) return;
  container.innerHTML = '<div style="text-align:center;padding:24px;color:rgba(255,255,255,0.3);"><i class="fas fa-spinner fa-spin"></i> Loading...</div>';
  try {
    const [notifsSnap, repliesSnap, userDocs] = await Promise.all([
      getDocs(query(collection(db,'announcements'), orderBy('timestamp','desc'), limit(30))),
      getDocs(query(collection(db,'ann_replies'), orderBy('timestamp','desc'), limit(500))),
      getUsers(),
    ]);

    const usersMap = {};
    userDocs.forEach(u => { usersMap[u.id] = u.data().displayName || u.data().email || u.id; });

    const repliesMap = {};
    repliesSnap.forEach(r => {
      const nid = r.data().notifId;
      if (!repliesMap[nid]) repliesMap[nid] = [];
      repliesMap[nid].push(r.data());
    });

    if (notifsSnap.empty) {
      container.innerHTML = '<div style="text-align:center;padding:20px;color:rgba(255,255,255,0.25);">No announcements yet</div>';
      return;
    }

    container.innerHTML = notifsSnap.docs.map(d => {
      const data  = d.data();
      const nid   = d.id;
      const views = data.views || [];
      const likes = data.likes || [];
      const reps  = repliesMap[nid] || [];
      const ts    = data.timestamp?.toDate
        ? data.timestamp.toDate().toLocaleDateString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
        : '—';
      const msg   = (data.message||'').substring(0,70) + (data.message?.length>70?'…':'');

      const viewNames  = views.map(uid=>usersMap[uid]||'User').join(', ') || 'No views yet';
      const likeNames  = likes.map(uid=>usersMap[uid]||'User').join(', ') || 'No likes yet';
      const replyLines = reps.map(r=>`<b>${_annEsc(r.userName||'?')}:</b> ${_annEsc((r.message||'').substring(0,80))}`).join('<br>') || 'No replies yet';

      const toggle = (id) => `var el=document.getElementById('${id}');el.style.display=el.style.display==='none'?'block':'none'`;

      return `<div style="background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.07);border-radius:14px;padding:14px;margin-bottom:12px;">
        <div style="font-size:0.78rem;color:rgba(255,255,255,0.6);margin-bottom:4px;font-style:italic;">"${_annEsc(msg)}"</div>
        <div style="font-size:0.62rem;color:rgba(255,255,255,0.22);margin-bottom:12px;">${ts}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div onclick="${toggle('ann-vs-'+nid)}" style="cursor:pointer;display:flex;align-items:center;gap:5px;background:rgba(0,255,200,0.08);border:1px solid rgba(0,255,200,0.2);border-radius:20px;padding:4px 11px;font-size:0.73rem;color:#00ffcc;">
            <i class="fas fa-eye"></i> ${data.viewCount||views.length} views
          </div>
          <div onclick="${toggle('ann-ls-'+nid)}" style="cursor:pointer;display:flex;align-items:center;gap:5px;background:rgba(255,80,120,0.08);border:1px solid rgba(255,80,120,0.2);border-radius:20px;padding:4px 11px;font-size:0.73rem;color:#ff5080;">
            <i class="fas fa-heart"></i> ${data.likeCount||likes.length} likes
          </div>
          <div onclick="${toggle('ann-rs-'+nid)}" style="cursor:pointer;display:flex;align-items:center;gap:5px;background:rgba(116,185,255,0.08);border:1px solid rgba(116,185,255,0.2);border-radius:20px;padding:4px 11px;font-size:0.73rem;color:#74b9ff;">
            <i class="fas fa-comment"></i> ${reps.length} replies
          </div>
        </div>
        <div id="ann-vs-${nid}" style="display:none;font-size:0.71rem;color:rgba(0,255,200,0.75);background:rgba(0,255,200,0.04);border-radius:8px;padding:8px 10px;margin-bottom:5px;line-height:1.7;"><i class="fas fa-eye" style="margin-right:4px;"></i><b>Viewers:</b> ${viewNames}</div>
        <div id="ann-ls-${nid}" style="display:none;font-size:0.71rem;color:rgba(255,80,120,0.85);background:rgba(255,80,120,0.04);border-radius:8px;padding:8px 10px;margin-bottom:5px;line-height:1.7;"><i class="fas fa-heart" style="margin-right:4px;"></i><b>Liked by:</b> ${likeNames}</div>
        <div id="ann-rs-${nid}" style="display:none;font-size:0.71rem;color:rgba(116,185,255,0.85);background:rgba(116,185,255,0.04);border-radius:8px;padding:8px 10px;line-height:1.8;"><i class="fas fa-comment" style="margin-right:4px;"></i><b>Replies:</b><br>${replyLines}</div>
      </div>`;
    }).join('');
  } catch(e) {
    container.innerHTML = `<div style="color:#ff6666;text-align:center;padding:20px;">${e.message}</div>`;
  }
};
// ========== ADMIN: Announcements Tab ==========

window.publishAnnouncement = async function() {
  if (!isAdmin()) return;
  const msgEl    = document.getElementById('adm-ann-msg');
  const typeEl   = document.getElementById('adm-ann-type');
  const urlEl    = document.getElementById('adm-ann-url');
  const nameEl   = document.getElementById('adm-ann-fname');
  const replyEl  = document.getElementById('adm-ann-allow-reply');
  const fileInput = document.getElementById('adm-ann-img-file');

  const msg      = (msgEl?.value || '').trim();
  const cType    = typeEl?.value || 'text';
  const url      = (urlEl?.value || '').trim();
  const fname    = (nameEl?.value || '').trim() || 'File';
  const allowReply = replyEl?.checked || false;

  if (!msg && !url && !(fileInput?.files?.length)) { swalWarn('Write a message or provide a URL/image'); return; }

  const btn = document.getElementById('adm-ann-publish-btn');
  if (btn) { btn.disabled=true; btn.innerHTML='<i class="fas fa-spinner fa-spin"></i> Publishing...'; }

  try {
    const payload = {
      message:     msg,
      contentType: cType,
      allowReply:  allowReply,
      likes:       [],
      likeCount:   0,
      views:       [],
      viewCount:   0,
      timestamp:   serverTimestamp(),
    };

    // Handle image: either from file upload or URL
    if (cType === 'image') {
      const localFile = fileInput?.files?.[0];
      if (localFile) {
        // Compress & convert to base64 (same approach as exam files)
        const base64url = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = e => {
            const img = new Image();
            img.onload = () => {
              const MAX = 1920;
              let w = img.width, h = img.height;
              if (w > MAX || h > MAX) {
                if (w > h) { h = Math.round(h * MAX / w); w = MAX; }
                else       { w = Math.round(w * MAX / h); h = MAX; }
              }
              const canvas = document.createElement('canvas');
              canvas.width = w; canvas.height = h;
              canvas.getContext('2d').drawImage(img, 0, 0, w, h);
              resolve(canvas.toDataURL('image/jpeg', 0.92));
            };
            img.onerror = reject;
            img.src = e.target.result;
          };
          reader.onerror = reject;
          reader.readAsDataURL(localFile);
        });
        payload.imageUrl = base64url;
      } else if (url) {
        payload.imageUrl = url;
      }
    }
    if (cType === 'file' && url) { payload.fileUrl = url; payload.fileName = fname; }

    await addDoc(collection(db, 'announcements'), payload);

    if (msgEl)    msgEl.value   = '';
    if (urlEl)    urlEl.value   = '';
    if (nameEl)   nameEl.value  = '';
    if (typeEl)   typeEl.value  = 'text';
    if (replyEl)  replyEl.checked = false;
    if (fileInput) fileInput.value = '';
    const prevEl = document.getElementById('adm-ann-img-preview');
    if (prevEl) prevEl.style.display = 'none';
    window._annToggleUrlField && window._annToggleUrlField('text');

    Swal.fire({ toast:true, position:'top-end', icon:'success', title:'Announcement published!',
      showConfirmButton:false, timer:2500, background:'rgba(0,20,0,0.97)', color:'#00ff88' });
    window.loadAdminAnnouncements && window.loadAdminAnnouncements();
  } catch(e) {
    swalError('Failed: ' + e.message);
  } finally {
    if (btn) { btn.disabled=false; btn.innerHTML='<i class="fas fa-paper-plane"></i> Publish Announcement'; }
  }
};

window._annToggleUrlField = function(type) {
  const urlRow    = document.getElementById('adm-ann-url-row');
  const nameRow   = document.getElementById('adm-ann-fname-row');
  const uploadRow = document.getElementById('adm-ann-upload-row');
  const urlEl     = document.getElementById('adm-ann-url');
  if (!urlRow || !nameRow) return;
  if (type === 'text') {
    urlRow.style.display    = 'none';
    nameRow.style.display   = 'none';
    if (uploadRow) uploadRow.style.display = 'none';
  } else if (type === 'image') {
    urlRow.style.display    = 'block';
    nameRow.style.display   = 'none';
    if (uploadRow) uploadRow.style.display = 'block';
    if (urlEl) urlEl.placeholder = 'Or paste Image URL (https://...)';
  } else if (type === 'file') {
    urlRow.style.display    = 'block';
    nameRow.style.display   = 'block';
    if (uploadRow) uploadRow.style.display = 'none';
    if (urlEl) urlEl.placeholder = 'File URL (Google Drive, etc.)';
  }
};

// Preview selected announcement image
window.previewAnnImg = function(input) {
  const file = input.files[0];
  if (!file) return;
  const prev = document.getElementById('adm-ann-img-preview');
  const img  = document.getElementById('adm-ann-img-preview-img');
  if (!prev || !img) return;
  const reader = new FileReader();
  reader.onload = e => { img.src = e.target.result; prev.style.display = 'block'; };
  reader.readAsDataURL(file);
};

window.deleteAnnouncement = async function(id) {
  if (!isAdmin()) return;
  const ok = await swalConfirm('Delete Announcement?', 'This cannot be undone.', 'Yes, Delete', '#ff4444');
  if (!ok) return;
  try {
    await deleteDoc(doc(db,'announcements',id));
    window.loadAdminAnnouncements && window.loadAdminAnnouncements();
    Swal.fire({ toast:true, position:'top-end', icon:'success', title:'Deleted',
      showConfirmButton:false, timer:1800, background:'rgba(20,0,0,0.97)', color:'#ff8888' });
  } catch(e) { swalError(e.message); }
};

window.loadAdminAnnouncements = async function() {
  const listEl = document.getElementById('adm-ann-list');
  if (!listEl) return;
  const _curRole = getCurrentUser()?.role;
  const _isModerator = _curRole === 'moderator';
  listEl.innerHTML = '<div style="text-align:center;padding:20px;color:rgba(255,255,255,0.3);"><i class="fas fa-spinner fa-spin"></i></div>';
  try {
    const [notifsSnap, repliesSnap, userDocs] = await Promise.all([
      getDocs(query(collection(db,'announcements'), orderBy('timestamp','desc'), limit(40))),
      getDocs(query(collection(db,'ann_replies'), orderBy('timestamp','desc'), limit(500))),
      getUsers(),
    ]);

    // usersData: uid → { name, email, photo }
    const usersData = {};
    userDocs.forEach(u => {
      const d = u.data();
      usersData[u.id] = {
        name:  d.displayName || d.username || d.email || u.id,
        email: d.email || '',
        photo: d.photoURL || d.photo || '',
      };
    });

    const repliesMap = {};
    repliesSnap.forEach(r => {
      const nid = r.data().notifId;
      if (!repliesMap[nid]) repliesMap[nid] = [];
      repliesMap[nid].push(r.data());
    });

    if (notifsSnap.empty) {
      listEl.innerHTML = '<div style="text-align:center;padding:30px;color:rgba(255,255,255,0.25);">No announcements yet</div>';
      return;
    }

    // ── AUTO-REPAIR: silently fix any viewCount that drifted above views.length ──
    // This corrects data already corrupted before the session-guard fix was applied.
    // Runs every time the admin opens the tab — cheap because it only writes on mismatch.
    notifsSnap.docs.forEach(d => {
      const views     = d.data().views || [];
      const stored    = d.data().viewCount ?? views.length;
      if (stored !== views.length) {
        updateDoc(doc(db, 'announcements', d.id), { viewCount: views.length }).catch(() => {});
      }
    });

    // Build a user card (photo + name + email) for views/likes
    function userCard(uid) {
      const u = usersData[uid] || { name: 'User', email: '', photo: '' };
      const initial = (u.name||'U')[0].toUpperCase();
      const avatar  = u.photo
        ? `<img src="${u.photo}" style="width:28px;height:28px;border-radius:8px;object-fit:cover;flex-shrink:0;" onerror="this.style.display='none';this.nextSibling.style.display='flex';"/><div style="display:none;width:28px;height:28px;border-radius:8px;background:rgba(0,255,200,0.12);align-items:center;justify-content:center;font-size:0.72rem;font-weight:700;color:#00ffcc;flex-shrink:0;">${initial}</div>`
        : `<div style="width:28px;height:28px;border-radius:8px;background:rgba(0,255,200,0.12);display:flex;align-items:center;justify-content:center;font-size:0.72rem;font-weight:700;color:#00ffcc;flex-shrink:0;">${initial}</div>`;
      return `<div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid rgba(255,255,255,0.04);">${avatar}<div style="min-width:0;"><div style="font-size:0.73rem;font-weight:600;color:rgba(255,255,255,0.85);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${_annEsc(u.name)}</div><div style="font-size:0.6rem;color:rgba(255,255,255,0.3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${_annEsc(u.email)}</div></div></div>`;
    }

    // Reply card with photo + name + email
    function replyCard(r) {
      const rName    = _annEsc(r.userName || 'Student');
      const rEmail   = _annEsc(r.userEmail || '');
      const initial  = (r.userName||'S')[0].toUpperCase();
      const avatar   = r.userPhoto
        ? `<img src="${r.userPhoto}" style="width:28px;height:28px;border-radius:8px;object-fit:cover;flex-shrink:0;" onerror="this.style.display='none';this.nextSibling.style.display='flex';"/><div style="display:none;width:28px;height:28px;border-radius:8px;background:rgba(116,185,255,0.12);align-items:center;justify-content:center;font-size:0.72rem;font-weight:700;color:#74b9ff;flex-shrink:0;">${initial}</div>`
        : `<div style="width:28px;height:28px;border-radius:8px;background:rgba(116,185,255,0.12);display:flex;align-items:center;justify-content:center;font-size:0.72rem;font-weight:700;color:#74b9ff;flex-shrink:0;">${initial}</div>`;
      const rMsg = _annEsc((r.message||'').substring(0,100));
      return `<div style="display:flex;align-items:flex-start;gap:8px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.04);">${avatar}<div style="min-width:0;flex:1;"><div style="font-size:0.73rem;font-weight:600;color:rgba(255,255,255,0.85);">${rName}</div><div style="font-size:0.6rem;color:rgba(255,255,255,0.3);margin-bottom:3px;">${rEmail}</div><div style="font-size:0.75rem;color:rgba(255,255,255,0.65);">${rMsg}</div></div></div>`;
    }

    const toggle = (id) => `var el=document.getElementById('${id}');el.style.display=el.style.display==='none'?'block':'none'`;

    listEl.innerHTML = notifsSnap.docs.map(d => {
      const data  = d.data();
      const nid   = d.id;
      const views = data.views || [];
      const likes = data.likes || [];
      const reps  = repliesMap[nid] || [];
      const ts    = data.timestamp?.toDate
        ? data.timestamp.toDate().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
        : '—';

      let preview = '';
      if (data.imageUrl)
        preview = `<img src="${data.imageUrl}" style="max-height:70px;border-radius:8px;margin-bottom:6px;opacity:0.85;cursor:pointer;" onclick="window.open('${data.imageUrl}','_blank')"/>`;
      else if (data.fileUrl)
        preview = `<div style="font-size:0.72rem;color:rgba(0,255,200,0.7);margin-bottom:4px;"><i class="fas fa-file"></i> ${_annEsc(data.fileName||'File')}</div>`;

      const msgPreview  = (data.message||'').substring(0,80) + ((data.message||'').length>80?'…':'');
      const viewCards   = views.length ? [...views].reverse().map(uid => userCard(uid)).join('') : '<div style="font-size:0.72rem;color:rgba(255,255,255,0.25);padding:6px 0;">No views yet</div>';
      const likeCards   = likes.length ? likes.map(uid => userCard(uid)).join('') : '<div style="font-size:0.72rem;color:rgba(255,255,255,0.25);padding:6px 0;">No likes yet</div>';
      const replyCards  = reps.length  ? reps.map(r => replyCard(r)).join('')   : '<div style="font-size:0.72rem;color:rgba(255,255,255,0.25);padding:6px 0;">No replies yet</div>';

      return `<div style="background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:14px;margin-bottom:12px;">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:8px;">
          <div style="flex:1;min-width:0;">
            ${preview}
            ${msgPreview ? `<div style="font-size:0.8rem;color:rgba(255,255,255,0.75);font-style:italic;">"${_annEsc(msgPreview)}"</div>` : ''}
            <div style="font-size:0.62rem;color:rgba(255,255,255,0.22);margin-top:4px;">${ts} &middot; ${data.allowReply?'<span style="color:rgba(0,255,150,0.7);">Replies ON</span>':'Replies OFF'}</div>
          </div>
          <button onclick="window.deleteAnnouncement('${nid}')" style="background:rgba(255,68,68,0.1);border:1px solid rgba(255,68,68,0.25);color:#ff6666;padding:5px 10px;border-radius:8px;cursor:pointer;font-size:0.72rem;flex-shrink:0;"><i class="fas fa-trash"></i></button>
        </div>
        ${!_isModerator ? `<div style="display:flex;gap:7px;flex-wrap:wrap;">
          <div onclick="${toggle('adm-ann-vs-'+nid)}" style="cursor:pointer;display:flex;align-items:center;gap:5px;background:rgba(0,255,200,0.07);border:1px solid rgba(0,255,200,0.18);border-radius:20px;padding:4px 11px;font-size:0.72rem;color:#00ffcc;">
            <i class="fas fa-eye"></i> ${data.viewCount||views.length}
          </div>
          <div onclick="${toggle('adm-ann-ls-'+nid)}" style="cursor:pointer;display:flex;align-items:center;gap:5px;background:rgba(255,80,120,0.07);border:1px solid rgba(255,80,120,0.18);border-radius:20px;padding:4px 11px;font-size:0.72rem;color:#ff5080;">
            <i class="fas fa-heart"></i> ${data.likeCount||likes.length}
          </div>
          <div onclick="${toggle('adm-ann-rs-'+nid)}" style="cursor:pointer;display:flex;align-items:center;gap:5px;background:rgba(116,185,255,0.07);border:1px solid rgba(116,185,255,0.18);border-radius:20px;padding:4px 11px;font-size:0.72rem;color:#74b9ff;">
            <i class="fas fa-comment"></i> ${reps.length}
          </div>
        </div>
        <div id="adm-ann-vs-${nid}" style="display:none;margin-top:8px;background:rgba(0,255,200,0.04);border-radius:8px;padding:8px 10px;"><div style="font-size:0.65rem;color:#00ffcc;font-weight:700;margin-bottom:6px;"><i class="fas fa-eye" style="margin-right:4px;"></i>Viewers (${views.length})</div>${viewCards}</div>
        <div id="adm-ann-ls-${nid}" style="display:none;margin-top:8px;background:rgba(255,80,120,0.04);border-radius:8px;padding:8px 10px;"><div style="font-size:0.65rem;color:#ff5080;font-weight:700;margin-bottom:6px;"><i class="fas fa-heart" style="margin-right:4px;"></i>Liked by (${likes.length})</div>${likeCards}</div>
        <div id="adm-ann-rs-${nid}" style="display:none;margin-top:8px;background:rgba(116,185,255,0.04);border-radius:8px;padding:8px 10px;"><div style="font-size:0.65rem;color:#74b9ff;font-weight:700;margin-bottom:6px;"><i class="fas fa-comment" style="margin-right:4px;"></i>Replies (${reps.length})</div>${replyCards}</div>` : ''}
      </div>`;
    }).join('');
  } catch(e) {
    listEl.innerHTML = `<div style="color:#ff6666;text-align:center;padding:20px;">${e.message}</div>`;
  }
};

// ── Module-level cache for announcements real-time listener ──
let _annCache = null;       // latest QuerySnapshot from announcements
let _annRepliesCache = {};  // notifId → array of reply objects
let _annListenerStarted = false;
let _annRepliesListenerStarted = false;

window._preloadAnnouncements = function() {
  if (_annListenerStarted) return;
  _annListenerStarted = true;

  // ── Auto-refresh "Xm ago" timestamps every 60s — zero Firestore cost ──
  if (!window._annTimeTicker) {
    window._annTimeTicker = setInterval(() => {
      document.querySelectorAll('[data-ann-ts]').forEach(el => {
        const ms = parseInt(el.dataset.annTs, 10);
        if (ms) el.textContent = _annTimeAgo(new Date(ms));
      });
    }, 60_000);
  }

  // Real-time listener on announcements collection
  const q = query(collection(db, 'announcements'), orderBy('timestamp', 'desc'), limit(30));
  let _viewCountRepairDone = false; // run once per session
  onSnapshot(q, (snapshot) => {
    _annCache = snapshot;

    // ── ONE-TIME REPAIR: fix viewCount drift vs views.length ──
    // Runs once per session for owner/admin only (cheapest time — data just arrived).
    // Corrects any docs where viewCount != views.length (caused by the pre-fix race condition).
    if (!_viewCountRepairDone && isOwnerOrAdmin()) {
      _viewCountRepairDone = true;
      snapshot.docs.forEach(d => {
        const views  = d.data().views || [];
        const stored = d.data().viewCount ?? views.length;
        if (stored !== views.length) {
          updateDoc(doc(db, 'announcements', d.id), { viewCount: views.length }).catch(() => {});
        }
      });
    }

    // If the announcements page is currently visible → re-render without spinner
    const section = document.getElementById('announcements-section');
    if (section && section.classList.contains('active')) {
      window._renderAnnFeed();
    }
    // ── Update unread badge (non owner/admin — moderators included) ──
    if (!isOwnerOrAdmin()) {
      window._updateAnnUnreadBadge(snapshot);
    }
  }, () => {});

  // Real-time listener on ann_replies
  const rq = query(collection(db, 'ann_replies'), orderBy('timestamp', 'desc'), limit(200));
  onSnapshot(rq, (snapshot) => {
    _annRepliesCache = {};
    snapshot.forEach(r => {
      const nid = r.data().notifId;
      if (!_annRepliesCache[nid]) _annRepliesCache[nid] = [];
      _annRepliesCache[nid].push({ id: r.id, ...r.data() });
    });
    const section = document.getElementById('announcements-section');
    if (section && section.classList.contains('active')) {
      window._renderAnnFeed();
    }
  }, () => {});
};

// ── Unread announcements badge & shake logic ──
window._updateAnnUnreadBadge = function(snapshot) {
  const user = getCurrentUser();
  if (!user || isOwnerOrAdmin()) return;

  let unread = 0;
  if (snapshot) {
    snapshot.forEach(d => {
      const views = d.data().views || [];
      if (!views.includes(user.uid)) unread++;
    });
  }

  const badgeIds  = ['ann-badge-sb','ann-badge-ssb','ann-badge-tn','ann-badge-mbn'];
  const iconIds   = ['ann-nav-icon-sb','ann-nav-icon-ssb','ann-nav-icon-tn','ann-nav-icon-mbn'];

  badgeIds.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (unread > 0) {
      el.textContent = unread > 99 ? '99+' : unread;
      el.classList.add('visible');
    } else {
      el.textContent = '';
      el.classList.remove('visible');
    }
  });

  iconIds.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (unread > 0) {
      el.classList.add('ann-icon-shake');
    } else {
      el.classList.remove('ann-icon-shake');
    }
  });
};

// ========== GIFT FEATURE — End of Year ==========

const GIFT_OPENED_KEY = 'bfcai_gift_2025_opened';

// Session guard — avoids duplicate write if user opens gift twice in same session
let _giftViewTracked = false;

// Records the current user's first-ever view of the gift.
// Stored as a doc in 'gift_feedback' with type:'view' — students have 'create' permission there.
// localStorage guards against repeat writes across sessions.
async function _trackGiftView() {
  const user = getCurrentUser();
  if (!user || isAdmin() || _giftViewTracked) return;
  // localStorage: prevents duplicate writes across sessions without needing a Firestore read
  // (students don't have read permission on gift_feedback)
  const lsKey = 'bfcai_gift_view_' + user.uid;
  if (localStorage.getItem(lsKey)) return;
  _giftViewTracked = true;
  try {
    await addDoc(collection(db, 'gift_feedback'), {
      type:      'view',
      userName:  user.username || user.displayName || user.email?.split('@')[0] || 'Unknown',
      userEmail: user.email    || '',
      userPhoto: user.photoURL || '',
      userId:    user.uid      || '',
      timestamp: serverTimestamp(),
    });
    localStorage.setItem(lsKey, '1');
  } catch(e) {
    _giftViewTracked = false;
    console.warn('[gift views] failed:', e.message);
  }
}

window._initGiftBtn = function() {
  const opened = localStorage.getItem(GIFT_OPENED_KEY);
  if (opened) {
    // Already opened — hide the button completely
    const btn = document.getElementById('giftBtn');
    if (btn) btn.closest('.gift-btn-wrap') ? btn.closest('.gift-btn-wrap').style.display = 'none' : btn.style.display = 'none';
  } else {
    const dot = document.getElementById('giftNewDot');
    if (dot) dot.style.display = 'block';
  }
};

window.openGiftModal = function() {
  const overlay = document.getElementById('gift-modal-overlay');
  if (!overlay) return;
  localStorage.setItem(GIFT_OPENED_KEY, '1');
  const dot = document.getElementById('giftNewDot');
  if (dot) dot.style.display = 'none';
  overlay.classList.add('open');
  // Hide the gift button after first open
  const giftBtnEl = document.getElementById('giftBtn');
  if (giftBtnEl) {
    const wrap = giftBtnEl.closest('.gift-btn-wrap');
    setTimeout(() => { if (wrap) wrap.style.display = 'none'; else giftBtnEl.style.display = 'none'; }, 400);
  }

  // Track this view (non-blocking — never delays the modal)
  _trackGiftView();

  const emoji = document.getElementById('giftModalEmoji');
  if (emoji) {
    emoji.textContent = '🎁';
    setTimeout(() => { emoji.textContent = '🎉'; }, 500);
    setTimeout(() => { emoji.textContent = '🎊'; }, 900);
    setTimeout(() => { emoji.textContent = '🎁'; }, 1300);
  }

  const txt    = document.getElementById('giftFeedbackText');
  const status = document.getElementById('giftFeedbackStatus');
  const btn    = document.getElementById('giftSendBtn');
  if (txt)    txt.value = '';
  if (status) status.innerHTML = '';
  if (btn)    { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane" style="margin-right:6px;"></i> Send Feedback'; }

  _launchGiftConfetti();
};

window.closeGiftModal = function(event, force) {
  if (!force && event && event.target !== document.getElementById('gift-modal-overlay')) return;
  const overlay = document.getElementById('gift-modal-overlay');
  if (overlay) overlay.classList.remove('open');
};

window.sendGiftFeedback = async function() {
  const txt    = document.getElementById('giftFeedbackText');
  const status = document.getElementById('giftFeedbackStatus');
  const btn    = document.getElementById('giftSendBtn');
  const text   = txt ? txt.value.trim() : '';

  if (!text) {
    if (status) status.innerHTML = '<div class="gift-feedback-sent" style="color:#ff8888;">Please write something first 😊</div>';
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin" style="margin-right:6px;"></i> Sending...';

  try {
    const u = getCurrentUser();
    await addDoc(collection(db, 'gift_feedback'), {
      message:   text,
      userName:  u ? (u.username || u.displayName || u.email?.split('@')[0] || 'Unknown') : 'Unknown',
      userEmail: u ? (u.email || '') : '',
      userPhoto: u ? (u.photoURL || '') : '',
      userId:    u ? (u.uid   || '') : '',
      timestamp: serverTimestamp(),
      read: false,
    });
    btn.innerHTML = '<i class="fas fa-check" style="margin-right:6px;"></i> Sent!';
    txt.value = '';
    if (status) status.innerHTML = '<div class="gift-feedback-sent">Thank you for your feedback! 💚</div>';
  } catch(e) {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-paper-plane" style="margin-right:6px;"></i> Send Feedback';
    if (status) status.innerHTML = '<div class="gift-feedback-sent" style="color:#ff8888;">Something went wrong. Please try again.</div>';
  }
};

function _launchGiftConfetti() {
  const canvas = document.getElementById('gift-confetti-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  canvas.width  = canvas.offsetWidth  || 480;
  canvas.height = canvas.offsetHeight || 500;
  const COLORS = ['#00ff88','#ffcc00','#00ccff','#ff66cc','#ffffff','#ff8844'];
  const particles = Array.from({ length: 80 }, () => ({
    x: Math.random() * canvas.width,
    y: Math.random() * canvas.height * 0.4,
    vx: (Math.random() - 0.5) * 2,
    vy: Math.random() * 2 + 0.5,
    r: Math.random() * 4 + 2,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
    alpha: 1, rot: Math.random() * 360, rotV: (Math.random() - 0.5) * 6,
  }));
  let frame = 0;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    for (const p of particles) {
      if (p.alpha <= 0) continue;
      alive = true;
      ctx.save(); ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y); ctx.rotate(p.rot * Math.PI / 180);
      ctx.fillStyle = p.color; ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r);
      ctx.restore();
      p.x += p.vx; p.y += p.vy; p.vy += 0.04; p.rot += p.rotV;
      if (p.y > canvas.height * 0.7) p.alpha -= 0.02;
    }
    frame++;
    if (alive && frame < 300) requestAnimationFrame(draw);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  draw();
}

window.loadGiftFeedback = async function(container) {
  if (!container) return;
  container.innerHTML = '<p style="padding:20px;text-align:center;color:rgba(255,255,255,0.3);">Loading...</p>';
  try {
    const snap = await getDocs(query(collection(db, 'gift_feedback'), orderBy('timestamp', 'desc'), limit(200)));

    // Separate views (type:'view') from feedback messages
    const viewDocs    = [];
    const feedbackDocs = [];
    snap.forEach(d => {
      if (d.data().type === 'view') viewDocs.push(d);
      else feedbackDocs.push(d);
    });

    // Stats header
    let html = `<div style="display:flex;gap:10px;flex-wrap:wrap;padding:12px 16px 0;margin-bottom:8px;">
      <div style="display:flex;align-items:center;gap:6px;background:rgba(0,255,200,0.07);border:1px solid rgba(0,255,200,0.18);border-radius:20px;padding:5px 14px;font-size:0.78rem;color:#00ffcc;">
        <i class="fas fa-eye"></i> <span>${viewDocs.length}</span>&nbsp;<span style="opacity:0.7;">opened gift</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;background:rgba(116,185,255,0.07);border:1px solid rgba(116,185,255,0.18);border-radius:20px;padding:5px 14px;font-size:0.78rem;color:#74b9ff;">
        <i class="fas fa-comment"></i> <span>${feedbackDocs.length}</span>&nbsp;<span style="opacity:0.7;">left feedback</span>
      </div>
    </div>`;

    // Viewers list (collapsible)
    if (viewDocs.length > 0) {
      const viewerCards = viewDocs.map(d => {
        const vd = d.data();
        const ini = (vd.userName||'?').split(' ').map(w=>w[0]).join('').substring(0,2).toUpperCase();
        const ava = vd.userPhoto
          ? `<img class="gr-avatar" src="${vd.userPhoto}" style="width:28px;height:28px;border-radius:50%;object-fit:cover;" onerror="this.style.display='none'">`
          : `<div class="gr-avatar-fallback" style="width:28px;height:28px;font-size:0.65rem;">${ini}</div>`;
        return `<div style="display:flex;align-items:center;gap:7px;padding:5px 0;border-bottom:1px solid rgba(255,255,255,0.04);">
          ${ava}
          <div style="min-width:0;">
            <div style="font-size:0.75rem;color:rgba(255,255,255,0.85);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${vd.userName||'Unknown'}</div>
            <div style="font-size:0.65rem;color:rgba(255,255,255,0.3);">${vd.userEmail||''}</div>
          </div>
        </div>`;
      }).join('');
      html += `<details style="margin:0 16px 10px;background:rgba(0,255,200,0.04);border:1px solid rgba(0,255,200,0.12);border-radius:10px;padding:8px 12px;">
        <summary style="cursor:pointer;font-size:0.75rem;color:#00ffcc;font-weight:700;list-style:none;">
          <i class="fas fa-eye" style="margin-right:5px;"></i>Viewers (${viewDocs.length})
        </summary>
        <div style="margin-top:8px;">${viewerCards}</div>
      </details>`;
    }

    if (feedbackDocs.length === 0) {
      html += '<div class="gift-replies-empty">🎁 No feedback yet — check back later!</div>';
      container.innerHTML = html;
      return;
    }

    // Feedback set (userIds who viewed, for eye icon)
    const viewerIds = new Set(viewDocs.map(d => d.data().userId));

    html += '<div class="gift-replies-list">';
    feedbackDocs.forEach(d => {
      const data = d.data();
      const ts = data.timestamp?.toDate
        ? data.timestamp.toDate().toLocaleString('en-EG', { dateStyle:'medium', timeStyle:'short' }) : '';
      const initials = (data.userName || '?').split(' ').map(w => w[0]).join('').substring(0,2).toUpperCase();
      const avatar = data.userPhoto
        ? `<img class="gr-avatar" src="${data.userPhoto}" onerror="this.style.display='none'">`
        : `<div class="gr-avatar-fallback">${initials}</div>`;
      const didView = viewerIds.has(data.userId)
        ? `<span title="Opened gift" style="font-size:0.65rem;color:rgba(0,255,200,0.7);margin-left:4px;"><i class="fas fa-eye"></i></span>` : '';
      html += `<div class="gr-item" id="gr-${d.id}">
        ${avatar}
        <div style="flex:1;min-width:0;">
          <span class="gr-name">${data.userName||'Unknown'}</span>${didView}
          <span class="gr-email">${data.userEmail||''}</span>
          <div class="gr-text">${data.message||''}</div>
          <div class="gr-time">${ts}</div>
        </div>
        <button class="gr-del" onclick="deleteGiftFeedback('${d.id}')" title="Delete"><i class="fas fa-trash-alt"></i></button>
      </div>`;
    });
    html += `</div><div style="padding:12px 16px;font-size:0.75rem;color:rgba(255,255,255,0.2);border-top:1px solid rgba(255,255,255,0.05);">Feedback: ${feedbackDocs.length}</div>`;
    container.innerHTML = html;
  } catch(e) {
    container.innerHTML = '<div class="gift-replies-empty" style="color:#ff8888;">Failed to load. Please try again.</div>';
  }
};

window.deleteGiftFeedback = async function(docId) {
  try {
    await deleteDoc(doc(db, 'gift_feedback', docId));
    const el = document.getElementById('gr-' + docId);
    if (el) { el.style.opacity = '0'; el.style.transition = 'opacity 0.3s'; setTimeout(() => el.remove(), 300); }
  } catch(e) {}
};

// Show red dot after login
setTimeout(() => window._initGiftBtn && window._initGiftBtn(), 1500);