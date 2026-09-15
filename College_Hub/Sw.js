// ========== BFCAI HUB Service Worker ==========
// Handles background push notifications with reply action

importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore-compat.js');

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCE7H7gMnBWj-H39jbYHoy3c-TKMu5Zl1o",
  authDomain: "collegehub-d7c06.firebaseapp.com",
  projectId: "collegehub-d7c06",
  storageBucket: "collegehub-d7c06.firebasestorage.app",
  messagingSenderId: "889022156949",
  appId: "1:889022156949:web:d779bd1e63f55e11f2cb9c",
};

firebase.initializeApp(FIREBASE_CONFIG);
const db = firebase.firestore();

self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// ── PERF: Keep SW alive during long async ops (prevents background cut-off) ──
function keepAlive() {
  const mc = new MessageChannel();
  self.clients.matchAll().then(clients => {
    clients.forEach(c => c.postMessage({ type: 'SW_KEEPALIVE' }, [mc.port2]));
  });
}

// ========== Show notification with Reply action ==========
self.addEventListener('push', event => {
  keepAlive();
  const data = event.data ? event.data.json() : {};
  const title   = data.title   || 'BFCAI HUB';
  const body    = data.body    || 'New update!';
  const notifId = data.notifId || '';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/assets/favicon.png',
      badge: '/assets/favicon.png',
      tag: 'bfcai-notif-' + notifId,
      data: { notifId, body },
      actions: [
        { action: 'reply', title: '💬 Reply', type: 'text', placeholder: 'Type your reply...' },
        { action: 'dismiss', title: '✓ Got it' }
      ],
      requireInteraction: true,
    })
  );
});

// ========== Handle notification action clicks ==========
self.addEventListener('notificationclick', event => {
  const action  = event.action;
  const notif   = event.notification;
  const notifId = notif.data?.notifId || '';
  const replyText = event.reply?.trim() || '';

  notif.close();

  if (action === 'reply' && replyText) {
    // Save reply to Firestore with keepalive to prevent SW termination
    event.waitUntil(
      (async () => {
        keepAlive();
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const userInfo = await getUserInfoFromIDB();
            await db.collection('notif_replies').add({
              notifId:   notifId,
              message:   replyText,
              userName:  userInfo.name  || 'Unknown Student',
              userEmail: userInfo.email || '',
              userPhoto: userInfo.photo || '',
              userId:    userInfo.uid   || '',
              timestamp: firebase.firestore.FieldValue.serverTimestamp(),
              read:      false,
            });
            break; // success
          } catch(e) {
            console.error('[SW] Failed to save reply (attempt ' + attempt + '):', e);
            if (attempt < 3) await new Promise(r => setTimeout(r, 800 * attempt));
          }
        }
      })()
    );
  } else if (action === 'dismiss') {
    // Nothing to do
  } else {
    // Default click — open the app
    event.waitUntil(
      self.clients.matchAll({ type: 'window' }).then(clients => {
        for (const client of clients) {
          if ('focus' in client) return client.focus();
        }
        return self.clients.openWindow('/');
      })
    );
  }
});

// ========== Get user info stored by main app in IndexedDB ==========
async function getUserInfoFromIDB() {
  return new Promise(resolve => {
    try {
      const req = indexedDB.open('bfcai_user', 1);
      req.onsuccess = e => {
        const db2 = e.target.result;
        if (!db2.objectStoreNames.contains('user')) return resolve({});
        const tx = db2.transaction('user', 'readonly');
        const store = tx.objectStore('user');
        const get = store.get('current');
        get.onsuccess = () => resolve(get.result || {});
        get.onerror   = () => resolve({});
      };
      req.onerror = () => resolve({});
    } catch(e) { resolve({}); }
  });
}

// ========== Listen for messages from main thread ==========
// Main app sends user info so SW can attach it to replies
self.addEventListener('message', event => {
  if (event.data?.type === 'STORE_USER') {
    const user = event.data.user;
    try {
      const req = indexedDB.open('bfcai_user', 1);
      req.onupgradeneeded = e => {
        e.target.result.createObjectStore('user');
      };
      req.onsuccess = e => {
        const db2 = e.target.result;
        const tx = db2.transaction('user', 'readwrite');
        tx.objectStore('user').put(user, 'current');
      };
    } catch(e) {}
  }

  // Main app can also trigger a notification directly (no push server needed)
  if (event.data?.type === 'SHOW_NOTIFICATION') {
    const { title, body, notifId } = event.data;
    self.registration.showNotification(title || 'BFCAI HUB', {
      body:    body    || 'New update!',
      icon:    '/assets/favicon.png',
      badge:   '/assets/favicon.png',
      tag:     'bfcai-notif-' + (notifId || Date.now()),
      data:    { notifId: notifId || '', body },
      actions: [
        { action: 'reply', title: '💬 Reply', type: 'text', placeholder: 'Type your reply...' },
        { action: 'dismiss', title: '✓ Got it' }
      ],
      requireInteraction: true,
    });
  }
});