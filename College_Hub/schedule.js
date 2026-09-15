// ========== STUDY SCHEDULE PLANNER ==========
// Firestore: study_schedules/{userId}/tasks/{taskId}

import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getFirestore, doc, setDoc, addDoc, getDocs, getDoc,
  collection, deleteDoc, updateDoc, onSnapshot,
  serverTimestamp, query, orderBy,
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCE7H7gMnBWj-H39jbYHoy3c-TKMu5Zl1o",
  authDomain: "collegehub-d7c06.firebaseapp.com",
  projectId: "collegehub-d7c06",
  storageBucket: "collegehub-d7c06.firebasestorage.app",
  messagingSenderId: "889022156949",
  appId: "1:889022156949:web:d779bd1e63f55e11f2cb9c",
};

const _app  = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const _db   = getFirestore(_app);
const _auth = getAuth(_app);

// ─── Constants ─────────────────────────────────────────────────────────────
const DAYS = ['Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday','Friday'];
const DAY_COLORS = {
  Saturday:'#00ffcc', Sunday:'#a855f7', Monday:'#f39c12',
  Tuesday:'#00ff88', Wednesday:'#38bdf8', Thursday:'#ff6b6b', Friday:'#ffcc00',
};
const DAY_JS = { Sunday:0, Monday:1, Tuesday:2, Wednesday:3, Thursday:4, Friday:5, Saturday:6 };
const SUBJECTS = [
  { key:'arch',  name:'Computer Architecture',        short:'Arch',    icon:'fas fa-microchip',       color:'#00ffff' },
  { key:'algo',  name:'Design & Analysis Algorithms', short:'Algo',    icon:'fas fa-project-diagram', color:'#00ff88' },
  { key:'math',  name:'Differential Equations',       short:'Math',    icon:'sym:∫',             color:'#ff6b6b' },
  { key:'net',   name:'Intro to Computer Network',    short:'Network', icon:'fas fa-globe',        color:'#a855f7' },
  { key:'sad',   name:'System Analysis & Design',     short:'SAD',     icon:'fas fa-chart-bar',           color:'#f39c12' },
  { key:'eth',   name:'Ethics',                       short:'Ethics',  icon:'fas fa-balance-scale',   color:'#1abc9c' },
  { key:'ai',    name:'Artificial Intelligence',      short:'AI',      icon:'fas fa-brain',           color:'#ff9f43' },
  { key:'other', name:'Other / General',              short:'Other',   icon:'fas fa-book-open',       color:'#64748b' },
];
// ── Icon renderer (FA classes + sym: symbols) ──────────────────────────────
function _subIcon(icon, color, size) {
  const s = size||'1rem';
  if(!icon) return '';
  if(icon.startsWith('sym:'))
    return '<span style="font-family:Georgia,serif;font-weight:700;font-size:'+s+';color:'+color+';line-height:1;">'+icon.slice(4)+'</span>';
  return '<i class="'+icon+'" style="color:'+color+';font-size:'+s+';"></i>';
}


let _uid = null, _unsubSchedule = null, _scheduleData = {}, _subscribedUid = null;
let _isAdminView = false, _adminViewUid = null, _adminViewName = null;
let _currentView = 'week';

// ─── Inject styles once ────────────────────────────────────────────────────
function _injectStyles() {
  if (document.getElementById('sched-gl')) return;
  const s = document.createElement('style');
  s.id = 'sched-gl';
  s.textContent = `
  /* ── Keyframes ── */
  @keyframes sg-up     { from{opacity:0;transform:translateY(16px)} to{opacity:1;transform:none} }
  @keyframes sg-row    { from{opacity:0;transform:translateY(7px) scale(.98)} to{opacity:1;transform:none} }
  @keyframes sg-stat   { from{opacity:0;transform:translateY(9px) scale(.96)} to{opacity:1;transform:scale(1)} }
  @keyframes sg-check  { 0%{transform:scale(0)} 60%{transform:scale(1.35)} 100%{transform:scale(1)} }
  @keyframes sg-pulse  { 0%,100%{box-shadow:0 0 5px currentColor} 50%{box-shadow:0 0 13px currentColor} }
  @keyframes sg-missed { 0%,100%{opacity:1} 50%{opacity:.52} }
  @keyframes sg-shimmer{ from{opacity:.3} to{opacity:.65} }
  @keyframes sg-shake  {
    0%,100%{transform:translateX(0)} 20%{transform:translateX(-5px)}
    40%{transform:translateX(5px)}   60%{transform:translateX(-3px)} 80%{transform:translateX(3px)}
  }

  /* ── Stat cards ── */
  .sg-stat {
    opacity:1;
    transition: transform .2s ease, box-shadow .2s ease;
  }
  .sg-stat:hover { transform:translateY(-3px) scale(1.02); }

  /* ── Day cards ── */
  .sg-day-card {
    transition: box-shadow .2s ease, transform .2s ease;
    border-radius:16px; overflow:hidden;
  }
  .sg-day-card:hover { transform:translateY(-1px); }

  .sg-day-hdr {
    cursor:pointer; user-select:none;
    transition: background .18s ease;
  }
  .sg-day-hdr:active { opacity:.9; }

  .sg-day-body {
    overflow:hidden;
    transition: max-height .18s cubic-bezier(.4,0,.2,1), padding .12s ease, opacity .14s ease;
  }

  .sg-arr { transition:transform .16s cubic-bezier(.4,0,.2,1); }

  /* ── Task rows ── */
  .sg-task-row {
    transition: background .16s ease, border-color .16s ease,
                transform .2s cubic-bezier(.34,1.4,.64,1), box-shadow .2s ease;
  }
  .sg-task-row:hover { transform:translateX(4px); box-shadow:0 4px 18px rgba(0,0,0,.13); }
  @media(max-width:600px){ .sg-task-row:hover{ transform:none; box-shadow:none; } }

  .sg-chk {
    transition: transform .2s cubic-bezier(.34,1.6,.64,1),
                background .15s ease, border-color .15s ease;
    touch-action: manipulation;
  }
  .sg-chk:hover  { transform:scale(1.22); }
  .sg-chk:active { transform:scale(.86); }
  .sg-chk.done i { animation:sg-check .28s cubic-bezier(.34,1.6,.64,1) both; }

  /* ── Missed badge ── */
  .sg-missed {
    display:inline-flex; align-items:center; gap:3px;
    padding:1px 7px; border-radius:20px;
    font-size:.58rem; font-weight:800; letter-spacing:.4px;
    background:rgba(255,100,100,.12); border:1px solid rgba(255,100,100,.28);
    color:#ff6b6b; animation:sg-missed 2.2s ease infinite; flex-shrink:0;
  }
  .light-mode .sg-missed { background:rgba(220,38,38,.08); border-color:rgba(220,38,38,.22); color:#dc2626; }

  /* ── Day add btn (revealed on hover) ── */
  .sg-day-add {
    opacity:0;
    transition: opacity .16s ease, transform .18s cubic-bezier(.34,1.5,.64,1), background .15s ease;
  }
  .sg-day-hdr:hover .sg-day-add { opacity:1; }
  .sg-day-add:hover  { transform:scale(1.15) rotate(90deg) !important; }
  .sg-day-add:active { transform:scale(.9) !important; }

  /* ── Add task button ── */
  .sg-add-btn {
    transition: transform .2s cubic-bezier(.34,1.4,.64,1), box-shadow .2s ease;
  }
  .sg-add-btn:hover  { transform:translateY(-2px); box-shadow:0 6px 22px rgba(0,255,200,.18); }
  .sg-add-btn:active { transform:scale(.96); }

  /* ── View toggle buttons ── */
  .sg-view-btn { transition:background .15s, border-color .15s, color .15s, transform .15s; }
  .sg-view-btn:hover  { transform:translateY(-1px); }
  .sg-view-btn:active { transform:scale(.95); }

  /* ── Skeleton ── */
  .sg-skel { animation:sg-shimmer 1.3s ease infinite alternate; }

  /* ══════════════════════════════════════════════
     MODAL
  ══════════════════════════════════════════════ */
  #sg-modal {
    position:fixed; inset:0; z-index:9999;
    display:flex; align-items:center; justify-content:center; padding:14px;
    background:rgba(0,0,0,0); visibility:hidden; pointer-events:none;
    transition: background .14s ease, visibility 0s .18s;
  }
  #sg-modal.open {
    background:rgba(0,0,0,.72); visibility:visible; pointer-events:auto;
    transition: background .14s ease, visibility 0s 0s;
  }
  #sg-modal-box {
    width:100%; max-width:540px;
    max-height:calc(100svh - 28px);
    overflow-y:auto; overflow-x:hidden;
    -webkit-overflow-scrolling:touch;
    border-radius:22px;
    transform:translateY(20px) scale(.95); opacity:0;
    transition: transform .18s cubic-bezier(.34,1.28,.64,1), opacity .14s ease;
    contain: layout style;
    scrollbar-width:thin; scrollbar-color:rgba(0,255,200,.2) transparent;
  }
  #sg-modal-box::-webkit-scrollbar { width:3px; }
  #sg-modal-box::-webkit-scrollbar-thumb { background:rgba(0,255,200,.18); border-radius:4px; }
  #sg-modal.open #sg-modal-box { transform:none; opacity:1; }

  @media(max-width:600px){
    #sg-modal { align-items:flex-end; padding:6px; }
    #sg-modal-box { max-width:100%; border-radius:20px 20px 14px 14px;
      max-height:91svh; transform:translateY(38px) scale(.97); }
  }

  /* ══════════════════════════════════════════════
     SUBJECT CHIPS (horizontal wrapping)
  ══════════════════════════════════════════════ */
  .sg-subj-wrap { display:flex; flex-wrap:wrap; gap:6px; padding:2px 0 2px; }
  .sg-subj-chip {
    display:flex; align-items:center; gap:6px;
    padding:7px 11px; border-radius:10px; border:1.5px solid transparent;
    cursor:pointer; flex-shrink:0; user-select:none;
    -webkit-tap-highlight-color:transparent;
    transition: background .08s ease, border-color .08s ease,
                transform .14s cubic-bezier(.34,1.5,.64,1), box-shadow .14s ease;
  }
  .sg-subj-chip:hover  { transform:translateY(-1px) scale(1.04); }
  .sg-subj-chip:active { transform:scale(.94); }
  .sg-subj-chip.sel {
    transform:scale(1.03);
    box-shadow:0 3px 14px rgba(0,0,0,.16);
  }
  .sg-subj-chip .sc-icon  { font-size:1rem; flex-shrink:0; }
  .sg-subj-chip .sc-label { font-size:.78rem; font-weight:700; white-space:nowrap; }
  .sg-subj-chip .sc-chk   {
    font-size:.58rem; flex-shrink:0; margin-left:1px;
    animation:sg-check .24s cubic-bezier(.34,1.6,.64,1) both;
  }

  /* ══════════════════════════════════════════════
     DAY CHIPS (horizontal pills)
  ══════════════════════════════════════════════ */
  .sg-day-wrap { display:flex; flex-wrap:wrap; gap:6px; padding:2px 0 2px; }
  .sg-day-chip {
    display:flex; align-items:center; gap:6px;
    padding:7px 13px; border-radius:20px; border:1.5px solid transparent;
    cursor:pointer; flex-shrink:0; user-select:none;
    -webkit-tap-highlight-color:transparent;
    transition: background .08s ease, border-color .08s ease,
                transform .14s cubic-bezier(.34,1.5,.64,1), box-shadow .14s ease;
  }
  .sg-day-chip:hover  { transform:translateY(-1px) scale(1.05); }
  .sg-day-chip:active { transform:scale(.93); }
  .sg-day-chip.sel    { transform:scale(1.04); box-shadow:0 2px 14px rgba(0,0,0,.2); }
  .sg-day-dot { width:7px; height:7px; border-radius:50%; flex-shrink:0; }
  .sg-day-chip .dc-name { font-size:.8rem; font-weight:700; }
  .sg-day-chip .dc-chk  {
    font-size:.58rem; flex-shrink:0; margin-left:1px;
    animation:sg-check .24s cubic-bezier(.34,1.6,.64,1) both;
  }

  /* ── Inputs ── */
  .sg-input {
    width:100%; border-radius:11px; padding:10px 13px;
    font-size:.83rem; outline:none;
    font-family:Poppins,sans-serif; box-sizing:border-box;
    /* No transition on focus — avoids repaints during typing */
  }
  .sg-input:focus {
    border-color:rgba(0,255,200,.44) !important;
    box-shadow:0 0 0 3px rgba(0,255,200,.07);
  }
  .light-mode .sg-input:focus {
    border-color:rgba(14,116,144,.44) !important;
    box-shadow:0 0 0 3px rgba(14,116,144,.07);
  }
  .sg-input.shake { animation:sg-shake .4s ease; border-color:#ff4444 !important; }

  /* ── Time toggle ── */
  #sg-time-wrap {
    overflow:hidden; max-height:0; opacity:0;
    transition:max-height .16s cubic-bezier(.4,0,.2,1), opacity .14s ease;
  }
  #sg-time-wrap.open { max-height:130px; opacity:1; }
  .sg-time-toggle {
    display:flex; align-items:center; gap:6px;
    background:none; border:none; cursor:pointer;
    font-family:Poppins,sans-serif; font-size:.74rem; font-weight:600;
    padding:5px 0; transition:opacity .1s; -webkit-tap-highlight-color:transparent;
  }
  .sg-time-toggle:hover { opacity:.7; }
  .sg-tarr { transition:transform .15s ease; }
  .sg-tarr.open { transform:rotate(180deg); }

  /* ── Submit btn ── */
  .sg-submit {
    transition:transform .18s cubic-bezier(.34,1.4,.64,1), box-shadow .18s ease;
  }
  .sg-submit:hover  { transform:translateY(-2px); box-shadow:0 6px 22px rgba(0,255,200,.17); }
  .sg-submit:active { transform:scale(.97); box-shadow:none; }

  /* ── today dot pulse ── */
  .today-pulse { animation:sg-pulse 1.8s ease infinite; }

  /* ══════════════════════════════════════════════
     WEEKLY GRID — upgraded card design
  ══════════════════════════════════════════════ */
  .sg-wk-wrap {
    display:grid;
    grid-template-columns: repeat(7,1fr);
    gap:8px;
    min-width:620px;
  }
  .sg-wk-col {
    border-radius:16px;
    overflow:hidden;
    display:flex;
    flex-direction:column;
    transition:box-shadow .22s ease, transform .2s ease;
    animation: sg-up .32s cubic-bezier(.34,1.2,.64,1) both;
  }
  .sg-wk-col:hover { transform:translateY(-3px); box-shadow:0 12px 32px rgba(0,0,0,.18); }
  .sg-wk-head {
    padding:13px 10px 11px;
    text-align:center;
    position:relative;
    flex-shrink:0;
  }
  .sg-wk-day-name {
    font-size:.82rem;
    font-weight:900;
    letter-spacing:.8px;
    text-transform:uppercase;
  }
  .sg-wk-count {
    font-size:.62rem;
    margin-top:4px;
    font-weight:600;
    min-height:14px;
    display:flex;
    align-items:center;
    justify-content:center;
    gap:4px;
    flex-wrap:wrap;
  }
  .sg-wk-body {
    flex:1;
    padding:8px 7px;
    display:flex;
    flex-direction:column;
    gap:6px;
    min-height:100px;
  }
  .sg-wk-add {
    display:flex; align-items:center; justify-content:center;
    width:100%; padding:7px 4px; border-radius:9px;
    border:1.5px dashed rgba(255,255,255,.1);
    background:transparent; cursor:pointer;
    color:rgba(255,255,255,.2); font-size:.7rem;
    transition:all .16s ease; margin-top:3px;
    font-family:inherit; font-weight:600; gap:4px;
  }
  .light-mode .sg-wk-add { border-color:rgba(0,0,0,.1); color:rgba(0,0,0,.25); }
  .sg-wk-add:hover { border-color:rgba(0,255,200,.4); color:rgba(0,255,200,.8); background:rgba(0,255,200,.05); }
  .light-mode .sg-wk-add:hover { border-color:rgba(14,116,144,.4); color:rgba(14,116,144,.9); background:rgba(14,116,144,.05); }

  /* ── Task Card ── */
  .sg-wk-card {
    border-radius:11px;
    border:1px solid transparent;
    transition: transform .18s cubic-bezier(.34,1.4,.64,1),
                box-shadow .18s ease, opacity .2s ease,
                background .15s ease;
    position:relative;
    overflow:visible;
    cursor:pointer;
  }
  .sg-wk-card:hover { transform:translateY(-2px) scale(1.025); box-shadow:0 8px 24px rgba(0,0,0,.22); }

  /* Card top accent bar */
  .sg-wk-card-bar {
    height:3px;
    border-radius:11px 11px 0 0;
    margin:-1px -1px 0;
  }

  /* Card content area */
  .sg-wk-card-body {
    padding:9px 10px 7px;
  }
  .sg-wk-topic {
    font-size:.8rem;
    font-weight:700;
    line-height:1.35;
    margin-bottom:4px;
    overflow:hidden;
    display:-webkit-box;
    -webkit-line-clamp:2;
    -webkit-box-orient:vertical;
  }
  .sg-wk-subj {
    font-size:.68rem;
    font-weight:600;
    display:flex;
    align-items:center;
    gap:4px;
    margin-bottom:2px;
  }
  .sg-wk-time {
    font-size:.62rem;
    display:flex;
    align-items:center;
    gap:3px;
    opacity:.6;
    margin-top:2px;
  }

  /* Card action bar (bottom, always visible on hover) */
  .sg-wk-card-actions {
    display:flex;
    align-items:center;
    gap:0;
    padding:4px 6px 6px;
    opacity:0;
    transform:translateY(2px);
    transition:opacity .15s ease, transform .15s ease;
    pointer-events:none;
  }
  .sg-wk-card:hover .sg-wk-card-actions {
    opacity:1;
    transform:translateY(0);
    pointer-events:auto;
  }
  .sg-wk-act-btn {
    flex:1;
    display:flex; align-items:center; justify-content:center; gap:4px;
    padding:5px 3px;
    border-radius:7px;
    border:none;
    background:transparent;
    cursor:pointer;
    font-family:inherit;
    font-size:.6rem;
    font-weight:700;
    transition:background .13s ease, transform .12s ease;
  }
  .sg-wk-act-btn:hover { transform:scale(1.06); }
  .sg-wk-act-btn:active { transform:scale(.94); }

  /* done badge */
  .sg-done-badge {
    display:inline-flex; align-items:center; gap:3px;
    padding:2px 7px; border-radius:20px;
    font-size:.57rem; font-weight:800;
    background:rgba(0,200,100,.14);
    border:1px solid rgba(0,200,100,.28);
    color:#00cc66;
    margin-top:3px;
  }

  /* missed dot */
  .sg-missed-dot {
    display:inline-block;
    width:6px; height:6px; border-radius:50%;
    background:#ff5555;
    box-shadow:0 0 6px #ff5555;
    flex-shrink:0;
  }

  /* today badge */
  .sg-wk-today-badge {
    display:inline-block;
    padding:1px 6px;
    border-radius:20px;
    font-size:.52rem;
    font-weight:800;
    letter-spacing:.4px;
  }

  /* empty state */
  .sg-wk-empty {
    flex:1;
    display:flex;
    flex-direction:column;
    align-items:center;
    justify-content:center;
    gap:6px;
    padding:14px 4px;
    font-size:.65rem;
    font-weight:600;
    text-align:center;
    opacity:.4;
  }

  @media(max-width:700px){
    .sg-wk-wrap { grid-template-columns:repeat(4,1fr); }
  }
  @media(max-width:460px){
    .sg-wk-wrap { grid-template-columns:repeat(3,1fr); }
  }
  `;
  s.textContent += `
  /* ── Weekly Grid ── */
  .sg-wk-wrap{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;min-width:700px;}
  .sg-wk-col{border-radius:16px;overflow:hidden;display:flex;flex-direction:column;opacity:1;transition:box-shadow .22s,transform .2s;}
  .sg-wk-col:hover{transform:translateY(-3px);box-shadow:0 12px 32px rgba(0,0,0,.18);}
  .sg-wk-head{padding:13px 10px 11px;text-align:center;position:relative;flex-shrink:0;}
  .sg-wk-day-name{font-size:.82rem;font-weight:900;letter-spacing:.8px;text-transform:uppercase;}
  .sg-wk-count{font-size:.62rem;margin-top:4px;font-weight:600;min-height:16px;display:flex;align-items:center;justify-content:center;gap:4px;flex-wrap:wrap;}
  .sg-wk-body{flex:1;padding:8px 7px;display:flex;flex-direction:column;gap:6px;min-height:120px;}
  .sg-wk-add{display:flex;align-items:center;justify-content:center;gap:4px;width:100%;padding:7px 4px;border-radius:9px;border:1.5px dashed rgba(255,255,255,.12);background:transparent;cursor:pointer;color:rgba(255,255,255,.25);font-size:.7rem;font-weight:600;transition:all .16s;margin-top:3px;font-family:inherit;}
  body.light-mode .sg-wk-add{border-color:rgba(0,0,0,.14);color:rgba(0,0,0,.32);}
  .sg-wk-add:hover{border-color:rgba(0,255,200,.4);color:rgba(0,255,200,.85);background:rgba(0,255,200,.05);}
  body.light-mode .sg-wk-add:hover{border-color:rgba(14,116,144,.5);color:rgba(14,116,144,.9);background:rgba(14,116,144,.06);}
  .sg-wk-card{border-radius:11px;border:1px solid transparent;opacity:1;transition:transform .18s cubic-bezier(.34,1.4,.64,1),box-shadow .18s,opacity .2s,background .15s;position:relative;overflow:visible;cursor:pointer;}
  .sg-wk-card:hover{transform:translateY(-2px) scale(1.025);box-shadow:0 8px 24px rgba(0,0,0,.22);}
  .sg-wk-card-bar{height:3px;border-radius:11px 11px 0 0;margin:-1px -1px 0;}
  .sg-wk-card-body{padding:9px 10px 7px;}
  .sg-wk-topic{font-size:.8rem;font-weight:700;line-height:1.35;margin-bottom:4px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}
  .sg-wk-subj{font-size:.68rem;font-weight:600;display:flex;align-items:center;gap:4px;margin-bottom:2px;}
  .sg-wk-time{font-size:.62rem;display:flex;align-items:center;gap:3px;opacity:.7;margin-top:3px;}
  .sg-wk-notes{font-size:.62rem;line-height:1.5;margin-top:5px;padding:5px 7px;border-radius:6px;}
  .sg-wk-card-actions{display:flex;align-items:center;gap:0;padding:4px 6px 7px;opacity:0;transform:translateY(2px);transition:opacity .15s,transform .15s;pointer-events:none;}
  .sg-wk-card:hover .sg-wk-card-actions{opacity:1;transform:translateY(0);pointer-events:auto;}
  .sg-wk-act-btn{flex:1;display:flex;align-items:center;justify-content:center;gap:4px;padding:5px 3px;border-radius:7px;border:none;background:transparent;cursor:pointer;font-family:inherit;font-size:.6rem;font-weight:700;transition:background .13s,transform .12s;}
  .sg-wk-act-btn:hover{transform:scale(1.06);}
  .sg-wk-act-btn:active{transform:scale(.94);}
  .sg-done-badge{display:inline-flex;align-items:center;gap:3px;padding:2px 7px;border-radius:20px;font-size:.57rem;font-weight:800;background:rgba(0,200,100,.14);border:1px solid rgba(0,200,100,.28);color:#00cc66;margin-top:3px;}
  body.light-mode .sg-done-badge{background:rgba(0,160,80,.1);border-color:rgba(0,160,80,.3);color:#15803d;}
  .sg-missed-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:#ff5555;box-shadow:0 0 6px #ff5555;flex-shrink:0;}
  .sg-wk-today-badge{display:inline-block;padding:1px 6px;border-radius:20px;font-size:.52rem;font-weight:800;letter-spacing:.4px;}
  .sg-wk-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:14px 4px;font-size:.65rem;font-weight:600;text-align:center;opacity:.45;}
  @media(max-width:700px){
    .sg-wk-wrap{grid-template-columns:repeat(4,1fr);}
    .sg-wk-body{min-height:80px;}
    .sg-wk-act-btn span{display:none;}
    .sg-wk-act-btn{padding:6px 5px;}
  }
  @media(max-width:460px){
    .sg-wk-wrap{grid-template-columns:repeat(3,1fr);min-width:320px;}
    .sg-wk-topic{font-size:.73rem;}
    .sg-wk-subj{font-size:.6rem;}
    .sg-wk-head{padding:10px 6px 8px;}
    .sg-wk-day-name{font-size:.72rem;}
    .sg-wk-card-body{padding:7px 8px 5px;}
  }`;
  document.head.appendChild(s);

  // Watch for light/dark mode class changes on body → re-render schedule
  // Only trigger when light-mode class ACTUALLY toggles (not on every class mutation)
  if(!window._sgModeObserver) {
    let _lastLightMode = document.body.classList.contains('light-mode');
    window._sgModeObserver = new MutationObserver(() => {
      const nowLight = document.body.classList.contains('light-mode');
      if(nowLight === _lastLightMode) return; // no change → skip
      _lastLightMode = nowLight;
      const sec = document.getElementById('schedule-planner-section');
      if(sec && sec.classList.contains('active')){
        requestAnimationFrame(()=> window._onScheduleModeChange && window._onScheduleModeChange());
      }
    });
    window._sgModeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
}

// ─── Utils ─────────────────────────────────────────────────────────────────
const esc   = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const today = () => ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date().getDay()];

// Returns the actual Date object for a given day name within the current week (Sat=start)
function _weekDateOf(dayName) {
  if (DAYS.indexOf(dayName) < 0) return null;
  const now = new Date();
  const todayJs = now.getDay(); // 0=Sun..6=Sat

  // ── Week starts on Saturday (JS=6) ──
  // daysSinceSat: how many days ago was this week's Saturday?
  // Sun=1, Mon=2, Tue=3, Wed=4, Thu=5, Fri=6, Sat=0
  const daysSinceSat = (todayJs + 1) % 7;

  // Start of this week = last Saturday (or today if today is Saturday)
  const weekSat = new Date(now);
  weekSat.setHours(0,0,0,0);
  weekSat.setDate(weekSat.getDate() - daysSinceSat);

  // Each day's offset = its position in DAYS array (Sat=0, Sun=1, Mon=2 … Fri=6)
  const dayOffset = DAYS.indexOf(dayName);
  const d = new Date(weekSat);
  d.setDate(d.getDate() + dayOffset);
  return d;
}

// A day is "past" if its calendar date this week is before today's date
function dayPast(dayName) {
  const d = _weekDateOf(dayName);
  if (!d) return false;
  const now = new Date(); now.setHours(0,0,0,0);
  return d < now;
}


// Task is missed only if: day is past AND task was NOT added after the day passed
// i.e. task.createdAt <= end of that day
function _isTaskMissed(task, dayName) {
  if (!dayPast(dayName)) return false;
  if (task.done) return false;
  // If task has createdAt Firestore timestamp, check if it was added before the day ended
  const dayEnd = _weekDateOf(dayName);
  if (!dayEnd) return false; // unknown day → don't assume missed
  dayEnd.setHours(23,59,59,999);
  if (task.createdAt?.toDate) {
    const created = task.createdAt.toDate();
    // If created AFTER the day ended → it's for next week → not missed
    return created <= dayEnd;
  }
  // No timestamp yet (pending serverTimestamp) → NOT missed yet, wait for server
  // This prevents the brief "missed" flash right after adding a task on a past day
  return false;
}

// ─── Firestore ─────────────────────────────────────────────────────────────
const tasksCol = uid => collection(_db,'study_schedules',uid,'tasks');
async function saveTask(uid, data) {
  if (data.id) {
    const {id,...rest}=data;
    await updateDoc(doc(_db,'study_schedules',uid,'tasks',id),{...rest,updatedAt:serverTimestamp()});
    return id;
  }
  // Strip 'id' field entirely — Firestore rejects undefined values
  const { id: _stripId, ...dataWithoutId } = data;
  const ref = await addDoc(tasksCol(uid),{...dataWithoutId,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
  await setDoc(doc(_db,'study_schedules',uid),{
    displayName:_auth.currentUser?.displayName||'Unknown',
    email:_auth.currentUser?.email||'',
    photoURL:_auth.currentUser?.photoURL||'',
    uid, lastUpdated:serverTimestamp(),
  },{merge:true});
  return ref.id;
}
const delTask    = (uid,id)=>deleteDoc(doc(_db,'study_schedules',uid,'tasks',id));
const toggleDone = async (uid,id,done)=>{
  await updateDoc(doc(_db,'study_schedules',uid,'tasks',id),{done,updatedAt:serverTimestamp()});
  await setDoc(doc(_db,'study_schedules',uid),{lastUpdated:serverTimestamp()},{merge:true});
};

// ─── Init ──────────────────────────────────────────────────────────────────
// ─── Auto-refresh at midnight to update dates/missed status ───────────────
let _midnightTimer = null;
function _scheduleMidnightRefresh() {
  if(_midnightTimer) clearTimeout(_midnightTimer);
  const now = new Date();
  const msUntilMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()+1, 0, 0, 5) - now;
  _midnightTimer = setTimeout(() => {
    // Rebuild grid to reflect new day
    const grid = document.getElementById('sg-grid');
    const tbl  = document.getElementById('sg-week-table');
    if(tbl) tbl.remove();
    renderGrid(); renderStats();
    _scheduleMidnightRefresh(); // schedule next day
  }, msUntilMidnight);
}

export function initSchedulePlanner() {
  // If re-opened via normal nav (not via viewStudentSchedule), always reset admin view
  if(!_isAdminView){
    _adminViewUid=null; _adminViewName=null;
  }
  _injectStyles();
  const wrap=document.getElementById('schedule-planner-section-inner');
  // PERF: skip skeleton if schedule data already loaded in background
  const _hasSchedData = Object.keys(_scheduleData).length > 0 || window._schedPrefetched;
  if (wrap && !_hasSchedData) wrap.innerHTML=_skel();
  const cur=_auth.currentUser;
  if (cur) { _uid=cur.uid; _go(_uid); return; }
  const unsub=onAuthStateChanged(_auth,u=>{
    if (u){ _uid=u.uid; unsub(); _go(_uid); }
    else if(wrap) wrap.innerHTML=`<div style="text-align:center;padding:60px 20px;color:rgba(255,255,255,.3);">
      <i class="fas fa-lock" style="font-size:2rem;display:block;margin-bottom:14px;opacity:.4;"></i>Please sign in.</div>`;
  });
}

// PERF: Call this from showApp to start Firestore subscription in background
// so data is ready before user opens the Schedule section
export function prefetchSchedule(uid) {
  if (window._schedPrefetched || _unsubSchedule) return;
  window._schedPrefetched = true;
  _uid = uid;
  _injectStyles();
  _subscribe(uid);
  console.log('[Prefetch] Schedule subscription started');
}
function _go(uid){
  // Only build page shell if it hasn't been built yet — prevents flicker on repeated nav clicks
  if(!document.getElementById('sg-grid')) renderSchedulePage();
  _subscribe(uid);
  _scheduleMidnightRefresh();
}
function _skel(){ return `<div style="display:flex;flex-direction:column;gap:10px;">${[...Array(5)].map(()=>
  `<div class="sg-skel" style="height:52px;border-radius:14px;background:rgba(255,255,255,.035);
    border:1px solid rgba(255,255,255,.05);"></div>`).join('')}</div>`; }

// ─── Subscribe ─────────────────────────────────────────────────────────────
function _subscribe(uid) {
  if (_unsubSchedule) _unsubSchedule();
  // Don't clear existing data if re-subscribing to same user → avoids blank flash
  if (_subscribedUid !== uid) _scheduleData = {};
  _subscribedUid = uid;
  // Debounce: collapse rapid back-to-back snapshots (optimistic write + server confirm)
  // into a single render — eliminates the brief "missed" flash after adding a task
  let _renderTimer = null;
  const handle=snap=>{
    _scheduleData={};
    snap.forEach(d=>{
      const x={id:d.id,...d.data()};
      (_scheduleData[x.day]=_scheduleData[x.day]||[]).push(x);
    });
    Object.values(_scheduleData).forEach(a=>a.sort((a,b)=>(a.startTime||'').localeCompare(b.startTime||'')));
    // 80ms debounce: if server timestamp arrives within this window,
    // only the final correct state gets rendered (no missed flash)
    clearTimeout(_renderTimer);
    _renderTimer = setTimeout(() => {
      renderGrid(); renderStats(); _applyView(_currentView,false);
    }, 80);
  };
  _unsubSchedule=onSnapshot(query(tasksCol(uid),orderBy('createdAt')),handle,err=>{
    console.warn('orderBy err:',err.message);
    _unsubSchedule=onSnapshot(query(tasksCol(uid)),handle,e=>console.error(e));
  });
}

// ─── Page Shell ────────────────────────────────────────────────────────────
export function renderSchedulePage() {
  _injectStyles();
  const wrap=document.getElementById('schedule-planner-section-inner');
  if (!wrap) return;
  const L=document.body.classList.contains('light-mode');
  const A=L?'#0e7490':'#00ffcc';

  wrap.innerHTML=`
    ${_isAdminView?`<div style="display:flex;align-items:center;gap:12px;padding:12px 16px;
      margin-bottom:18px;background:rgba(255,0,85,.06);border:1px solid rgba(255,0,85,.2);border-radius:13px;">
      <i class="fas fa-eye" style="color:#ff0055;"></i>
      <div><div style="font-size:.82rem;font-weight:700;color:#ff0055;">${esc(_adminViewName||_adminViewUid)}</div>
        <div style="font-size:.66rem;color:${L?'rgba(0,0,0,.4)':'rgba(255,255,255,.35)'};">Read-only admin view</div></div>
      <button onclick="window.exitAdminScheduleView()" style="margin-left:auto;background:rgba(255,0,85,.1);
        border:1px solid rgba(255,0,85,.3);color:#ff4444;padding:5px 12px;border-radius:8px;
        cursor:pointer;font-size:.73rem;font-family:inherit;font-weight:600;">
        <i class="fas fa-times"></i> Exit</button></div>`:''}

    <div id="sg-stats" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(92px,1fr));
      gap:9px;margin-bottom:18px;"></div>

    ${!_isAdminView?`<div style="display:flex;align-items:center;gap:8px;margin-bottom:16px;flex-wrap:wrap;">
      <button class="sg-add-btn" onclick="window.openAddTaskModal()"
        style="display:flex;align-items:center;gap:7px;padding:9px 18px;border-radius:11px;
          background:${L?'rgba(14,116,144,.1)':'linear-gradient(135deg,rgba(0,255,200,.18),rgba(0,255,200,.07))'};
          border:${L?'1px solid rgba(14,116,144,.35)':'1px solid rgba(0,255,200,.3)'};
          color:${A};font-size:.82rem;font-weight:700;cursor:pointer;font-family:inherit;touch-action:manipulation;">
        <i class="fas fa-plus"></i> Add Task</button>
      <button onclick="window.clearDoneTasksConfirm()"
        style="display:flex;align-items:center;gap:6px;padding:9px 14px;border-radius:11px;
          background:${L?'rgba(220,38,38,.06)':'rgba(255,68,68,.07)'};
          border:${L?'1px solid rgba(220,38,38,.2)':'1px solid rgba(255,68,68,.2)'};
          color:${L?'#dc2626':'#ff6666'};font-size:.8rem;font-weight:600;cursor:pointer;
          font-family:inherit;touch-action:manipulation;transition:background .15s,transform .15s;"
        onmouseenter="this.style.background='${L?'rgba(220,38,38,.12)':'rgba(255,68,68,.14)'}'"
        onmouseleave="this.style.background='${L?'rgba(220,38,38,.06)':'rgba(255,68,68,.07)'}'">
        <i class="fas fa-check-double"></i> Clear Done</button>
      <div style="margin-left:auto;display:flex;align-items:center;gap:6px;">
        <span style="font-size:.68rem;color:${L?'rgba(0,0,0,.36)':'rgba(255,255,255,.3)'};">View:</span>
        <button id="sv-week" class="sg-view-btn" onclick="window.setScheduleView('week')"
          style="${_vBtn('week',_currentView,L)}">Week</button>
        <button id="sv-day" class="sg-view-btn" onclick="window.setScheduleView('day')"
          style="${_vBtn('day',_currentView,L)}">Today</button>
      </div></div>`:''}

    <div id="sg-grid" style="display:flex;flex-direction:column;gap:11px;">${_skel()}</div>

`;

  // ── Inject modal to body (outside section so it overlays everything) ──
  if(!document.getElementById('sg-modal')){
    const mDiv=document.createElement('div');
    mDiv.id='sg-modal';
    mDiv.setAttribute('onclick',"if(event.target===this)window.closeTaskModal()");
    mDiv.innerHTML=`<div id="sg-modal-box"
        style="background:${L?'rgba(247,249,255,.99)':'rgba(9,9,14,.99)'};
          border:1px solid ${L?'rgba(0,180,140,.2)':'rgba(0,255,200,.13)'};
          box-shadow:0 24px 72px rgba(0,0,0,.54);padding:22px 20px 20px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;">
          <h3 id="sg-modal-title" style="margin:0;font-size:.95rem;font-weight:800;color:${A};">
            <i class="fas fa-calendar-plus" style="margin-right:7px;"></i>Add Study Task</h3>
          <button onclick="window.closeTaskModal()"
            style="background:none;border:none;color:${L?'rgba(0,0,0,.3)':'rgba(255,255,255,.28)'};
              font-size:1.1rem;cursor:pointer;padding:5px 7px;border-radius:7px;line-height:1;
              transition:background .13s;" onmouseenter="this.style.background='rgba(128,128,128,.1)'"
            onmouseleave="this.style.background='transparent'">✕</button>
        </div>
        <div id="sg-modal-body"></div>
      </div>`;
    document.body.appendChild(mDiv);
  } else {
    // Update modal colors for light/dark mode
    const mb=document.getElementById('sg-modal-box');
    if(mb){ mb.style.background=L?'rgba(247,249,255,.99)':'rgba(9,9,14,.99)';
      mb.style.border=`1px solid ${L?'rgba(0,180,140,.2)':'rgba(0,255,200,.13)'}`; }
    const mt=document.getElementById('sg-modal-title');
    if(mt) mt.style.color=A;
  }

  // ── Inject modal to document.body (not inside section, avoids clipping) ──
  let _existingModal = document.getElementById('sg-modal');
  if(_existingModal){
    // Update colors for current mode
    const _mb = document.getElementById('sg-modal-box');
    if(_mb){ _mb.style.background = L?'rgba(247,249,255,.99)':'rgba(9,9,14,.99)';
      _mb.style.border = `1px solid ${L?'rgba(0,180,140,.2)':'rgba(0,255,200,.13)'}`; }
    const _mt = document.getElementById('sg-modal-title');
    if(_mt) _mt.style.color = A;
  } else {
    const _mDiv = document.createElement('div');
    _mDiv.id = 'sg-modal';
    _mDiv.setAttribute('onclick',"if(event.target===this)window.closeTaskModal()");
    _mDiv.innerHTML = `<div id="sg-modal-box"
        style="background:${L?'rgba(247,249,255,.99)':'rgba(9,9,14,.99)'};
          border:1px solid ${L?'rgba(0,180,140,.2)':'rgba(0,255,200,.13)'};
          box-shadow:0 24px 72px rgba(0,0,0,.54);padding:22px 20px 20px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;">
          <h3 id="sg-modal-title" style="margin:0;font-size:.95rem;font-weight:800;color:${A};">
            <i class="fas fa-calendar-plus" style="margin-right:7px;"></i>Add Study Task</h3>
          <button onclick="window.closeTaskModal()"
            style="background:none;border:none;color:${L?'rgba(0,0,0,.3)':'rgba(255,255,255,.28)'};
              font-size:1.1rem;cursor:pointer;padding:5px 7px;border-radius:7px;line-height:1;
              transition:background .13s;" onmouseenter="this.style.background='rgba(128,128,128,.1)'"
            onmouseleave="this.style.background='transparent'">✕</button>
        </div>
        <div id="sg-modal-body"></div>
      </div>`;
    document.body.appendChild(_mDiv);
  }

  // swipe down to close
  let _ty=0;
  document.addEventListener('touchstart',e=>{
    const b=document.getElementById('sg-modal-box');
    if(b?.contains(e.target)) _ty=e.touches[0].clientY;
  },{passive:true});
  document.addEventListener('touchend',e=>{
    const m=document.getElementById('sg-modal');
    const b=document.getElementById('sg-modal-box');
    if(!m?.classList.contains('open')) return;
    if(e.changedTouches[0].clientY-_ty>78 && b?.scrollTop===0) window.closeTaskModal();
  },{passive:true});
}

function _vBtn(btn,cur,L){
  const A=L?'#0e7490':'#00ffcc', active=btn===cur;
  return active
    ? `padding:5px 12px;border-radius:8px;font-size:.72rem;font-weight:700;cursor:pointer;font-family:inherit;
       background:${L?'rgba(14,116,144,.1)':'rgba(0,255,200,.13)'};
       border:1px solid ${L?'rgba(14,116,144,.38)':'rgba(0,255,200,.38)'};color:${A};`
    : `padding:5px 12px;border-radius:8px;font-size:.72rem;font-weight:700;cursor:pointer;font-family:inherit;
       background:${L?'rgba(0,0,0,.04)':'rgba(255,255,255,.04)'};
       border:1px solid ${L?'rgba(0,0,0,.09)':'rgba(255,255,255,.08)'};
       color:${L?'rgba(0,0,0,.36)':'rgba(255,255,255,.36)'};`;
}

// ─── View helpers ──────────────────────────────────────────────────────────
function _applyView(view,_) {
  const now=today();
  const wrap=document.getElementById('sg-week-table');
  if(!wrap) return;
  DAYS.forEach(d=>{
    const col=document.getElementById(`sgcol-${d}`);
    if(!col) return;
    const show=view==='week'||d===now;
    col.style.display=show?'flex':'none';
  });
}
function _refreshViewBtns(v){
  const L=document.body.classList.contains('light-mode');
  const w=document.getElementById('sv-week'),d=document.getElementById('sv-day');
  if(w) w.style.cssText=_vBtn('week',v,L);
  if(d) d.style.cssText=_vBtn('day',v,L);
}

// ─── Stats ─────────────────────────────────────────────────────────────────

// ─── Custom Confirm Dialog ──────────────────────────────────────────────────
function _injectConfirmDialog() {
  if (document.getElementById('sg-confirm-overlay')) return;
  const L = document.body.classList.contains('light-mode');
  const el = document.createElement('div');
  el.id = 'sg-confirm-overlay';
  el.style.cssText = `position:fixed;inset:0;z-index:99999;display:flex;align-items:center;
    justify-content:center;padding:16px;background:rgba(0,0,0,0);
    visibility:hidden;pointer-events:none;
    transition:background .15s ease,visibility 0s .2s;`;
  el.innerHTML = `
    <div id="sg-confirm-box" style="
      width:100%;max-width:380px;border-radius:20px;padding:28px 24px 20px;
      background:${L?'rgba(247,249,255,.99)':'rgba(10,10,16,.98)'};
      border:1px solid ${L?'rgba(0,0,0,.08)':'rgba(255,255,255,.09)'};
      box-shadow:0 32px 80px rgba(0,0,0,.55);
      transform:translateY(14px) scale(.95);opacity:0;
      transition:transform .2s cubic-bezier(.34,1.28,.64,1),opacity .16s ease;">
      <div id="sg-confirm-icon" style="font-size:2rem;text-align:center;margin-bottom:10px;"></div>
      <div id="sg-confirm-title" style="font-size:.95rem;font-weight:800;text-align:center;
        margin-bottom:7px;color:${L?'#0a0f1e':'#fff'};"></div>
      <div id="sg-confirm-msg" style="font-size:.78rem;text-align:center;
        color:${L?'rgba(0,0,0,.44)':'rgba(255,255,255,.44)'};line-height:1.5;margin-bottom:20px;"></div>
      <div style="display:flex;gap:9px;">
        <button id="sg-confirm-cancel" onclick="window._sgConfirmResolve(false)"
          style="flex:1;padding:11px;border-radius:12px;font-size:.82rem;font-weight:700;
            cursor:pointer;font-family:inherit;
            background:${L?'rgba(0,0,0,.04)':'rgba(255,255,255,.06)'};
            border:1px solid ${L?'rgba(0,0,0,.09)':'rgba(255,255,255,.09)'};
            color:${L?'rgba(0,0,0,.45)':'rgba(255,255,255,.45)'};
            transition:background .13s,transform .13s;">Cancel</button>
        <button id="sg-confirm-ok" onclick="window._sgConfirmResolve(true)"
          style="flex:1;padding:11px;border-radius:12px;font-size:.82rem;font-weight:700;
            cursor:pointer;font-family:inherit;
            background:rgba(255,68,68,.12);
            border:1px solid rgba(255,68,68,.3);color:#ff5555;
            transition:background .13s,transform .13s;"
          onmouseenter="this.style.background='rgba(255,68,68,.22)'"
          onmouseleave="this.style.background='rgba(255,68,68,.12)'">Delete</button>
      </div>
    </div>`;
  document.body.appendChild(el);
}

window._sgConfirmResolve = null;

function _sgConfirm({ icon='🗑️', title='Are you sure?', message='', okLabel='Delete', okColor='#ff5555', okBg='rgba(255,68,68,.12)', okBdr='rgba(255,68,68,.3)' }={}) {
  _injectConfirmDialog();
  const ov = document.getElementById('sg-confirm-overlay');
  const box = document.getElementById('sg-confirm-box');
  document.getElementById('sg-confirm-icon').textContent = icon;
  document.getElementById('sg-confirm-title').textContent = title;
  document.getElementById('sg-confirm-msg').textContent = message;
  const okBtn = document.getElementById('sg-confirm-ok');
  okBtn.textContent = okLabel;
  okBtn.style.color = okColor;
  okBtn.style.background = okBg;
  okBtn.style.borderColor = okBdr;
  okBtn.onmouseenter = () => okBtn.style.background = okBg.replace(/[\d.]+\)$/, m => (parseFloat(m)*2.2)+')');
  okBtn.onmouseleave = () => okBtn.style.background = okBg;

  ov.style.visibility = 'visible';
  ov.style.pointerEvents = 'auto';
  ov.style.transition = 'background .15s ease, visibility 0s 0s';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    ov.style.background = 'rgba(0,0,0,.72)';
    box.style.transform = 'none';
    box.style.opacity = '1';
  }));

  return new Promise(resolve => {
    window._sgConfirmResolve = (val) => {
      ov.style.background = 'rgba(0,0,0,0)';
      ov.style.transition = 'background .15s ease, visibility 0s .18s';
      ov.style.visibility = 'hidden';
      ov.style.pointerEvents = 'none';
      box.style.transform = 'translateY(14px) scale(.95)';
      box.style.opacity = '0';
      setTimeout(() => resolve(val), 180);
    };
  });
}

// ─── Stats (smart in-place update — no flicker) ────────────────────────────
function renderStats(){
  const el=document.getElementById('sg-stats'); if(!el) return;
  const L=document.body.classList.contains('light-mode');
  const now=today(); let total=0,done=0,todayCnt=0;
  Object.entries(_scheduleData).forEach(([d,t])=>{
    total+=t.length; done+=t.filter(x=>x.done).length; if(d===now) todayCnt+=t.length;
  });
  const pct=total>0?Math.round(done/total*100):0;
  const pc=pct>=80?'#00ff88':pct>=50?'#ffcc00':'#ff6b6b';

  // Update in-place if cards already rendered — zero flicker
  const vals=el.querySelectorAll('.sg-stat-val');
  if(vals.length===4){
    vals[0].textContent=total;
    vals[1].textContent=done;
    vals[2].textContent=todayCnt;
    vals[3].textContent=pct+'%';
    vals[3].style.color=pc;
    const bar=document.getElementById('sg-prog-bar');
    if(bar){ bar.style.background=pc; bar.style.width=pct+'%'; }
    return;
  }

  const card=(v,label,c,delay)=>`
    <div class="sg-stat" style="background:${L?'rgba(255,255,255,.95)':'rgba(255,255,255,.06)'};
      border:1px solid ${L?c+'55':c+'33'};border-radius:13px;padding:12px 14px;text-align:center;">
      <div class="sg-stat-val" style="font-size:1.5rem;font-weight:800;color:${c};">${v}</div>
      <div style="font-size:.57rem;text-transform:uppercase;letter-spacing:1.5px;margin-top:3px;
        color:${L?'rgba(0,0,0,.5)':'rgba(255,255,255,.5)'};">${label}</div>
    </div>`;
  el.innerHTML=`${card(total,'Total','#00ffcc',0)}${card(done,'Done','#00ff88',.05)}${card(todayCnt,'Today','#f39c12',.1)}
    <div class="sg-stat" style="background:${L?'rgba(255,255,255,.95)':'rgba(255,255,255,.06)'};
      border:1px solid ${L?pc+'55':pc+'33'};border-radius:13px;padding:12px 14px;text-align:center;">
      <div class="sg-stat-val" style="font-size:1.5rem;font-weight:800;color:${pc};">${pct}%</div>
      <div style="font-size:.57rem;text-transform:uppercase;letter-spacing:1.5px;margin-top:3px;
        color:${L?'rgba(0,0,0,.42)':'rgba(255,255,255,.45)'};">Progress</div>
      <div style="height:3px;background:${L?'rgba(0,0,0,.07)':'rgba(255,255,255,.07)'};
        border-radius:4px;margin-top:8px;overflow:hidden;">
        <div id="sg-prog-bar" style="height:100%;width:${pct}%;background:${pc};border-radius:4px;
          transition:width .9s cubic-bezier(.34,1.3,.64,1);"></div></div>
    </div>`;
}

// ─── Professional Weekly Grid ───────────────────────────────────────────────
// Layout: fixed 7-column table-style grid with time column (like Google Calendar)
function renderGrid(){
  const grid=document.getElementById('sg-grid'); if(!grid) return;
  const L=document.body.classList.contains('light-mode');
  const uid=_isAdminView?_adminViewUid:_uid;
  const now=today();
  const existingGrid = document.getElementById('sg-week-table');
  if(existingGrid){
    _patchTasksOnly(uid, L, now);
  } else {
    _buildWeekGrid(grid, uid, L, now);
  }
}

// Light mode neon-to-dark color mapper
function _darkenForLight(hex){
  const map = {
    '#00ffff':'#0891b2','#00ff00':'#16a34a','#ff6b6b':'#dc2626',
    '#38bdf8':'#0284c7','#f39c12':'#d97706','#a855f7':'#7c3aed',
    '#ff6b35':'#ea580c','#64748b':'#475569','#00ffcc':'#0d9488',
    '#00ff88':'#059669',
  };
  return map[hex] || hex;
}

function _buildWeekGrid(grid, uid, L, now){
  grid.style.overflowX = 'auto';
  grid.style.overflowY = 'visible';
  grid.style.paddingBottom = '4px';

  grid.innerHTML = `<div id="sg-week-table" class="sg-wk-wrap">
    ${DAYS.map((day,di)=>`
      <div class="sg-wk-col" id="sgcol-${day}">
        <div class="sg-wk-head" id="sghd-${day}">
          <div class="sg-wk-day-name" id="sgdn-${day}">${day.slice(0,3).toUpperCase()}</div>
          <div class="sg-wk-count" id="sgdc-${day}"></div>
        </div>
        <div class="sg-wk-body" id="sgb-${day}"></div>
      </div>
    `).join('')}
  </div>`;

  _patchTasksOnly(uid, L, now);
}

function _patchTasksOnly(uid, L, now){
  const textMute = L?'rgba(0,0,0,.42)':'rgba(255,255,255,.32)';

  DAYS.forEach(day=>{
    const body    = document.getElementById(`sgb-${day}`);
    const countEl = document.getElementById(`sgdc-${day}`);
    const col     = document.getElementById(`sgcol-${day}`);
    const head    = document.getElementById(`sghd-${day}`);
    const dn      = document.getElementById(`sgdn-${day}`);
    if(!body) return;

    const tasks     = _scheduleData[day]||[];
    const isToday   = day===now;
    const isPast    = dayPast(day);
    const c         = DAY_COLORS[day];
    const lc        = L ? _darkenForLight(c) : c;
    const doneCnt   = tasks.filter(t=>t.done).length;
    const missedCnt = tasks.filter(t=>_isTaskMissed(t, day)).length;

    // Column styling
    if(col){
      col.style.background = L
        ? (isToday ? `linear-gradient(180deg,${lc}22,${lc}0c)` : 'rgba(240,245,255,.95)')
        : (isToday ? c+'14'  : 'rgba(255,255,255,.04)');
      col.style.border     = isToday
        ? `2px solid ${lc}${L?'99':'66'}`
        : `1px solid ${L?'rgba(0,0,0,.1)':'rgba(255,255,255,.09)'}`;
      col.style.boxShadow  = isToday
        ? (L ? `0 0 0 3px ${lc}33, 0 6px 20px ${lc}22` : `0 0 0 3px ${lc}22, 0 8px 28px rgba(0,0,0,.1)`)
        : (L?'0 2px 8px rgba(0,0,0,.05)':'');
    }
    if(head){
      head.style.background   = isToday
        ? (L ? `linear-gradient(135deg,${lc}30,${lc}14)` : `linear-gradient(135deg,${lc}22,${lc}08)`)
        : (L ? lc+'0c' : c+'07');
      head.style.borderBottom = `1px solid ${isToday?(L?lc+'55':lc+'33'):(L?'rgba(0,0,0,.08)':'rgba(255,255,255,.06)')}`;
    }
    if(dn) dn.style.color = isToday ? lc : (L ? _darkenForLight(c) : 'rgba(255,255,255,.55)');


    // Header count
    if(countEl){
      if(tasks.length>0){
        const pct = Math.round(doneCnt/tasks.length*100);
        const pc  = L ? (pct>=100?'#15803d':pct>=50?'#b45309':'#777') : (pct>=100?'#00cc66':pct>=50?'#f39c12':'#aaa');
        countEl.innerHTML =
          `<span style="color:${pc};font-weight:700;">${doneCnt}/${tasks.length}</span>`+
          (isToday?`<span class="sg-wk-today-badge" style="background:${lc}22;color:${lc};">TODAY</span>`:'')+
          (missedCnt>0?`<span class="sg-missed-dot" title="${missedCnt} missed"></span>`:'');
      } else {
        countEl.innerHTML = isToday
          ? `<span class="sg-wk-today-badge" style="background:${lc}22;color:${lc};">TODAY</span>`
          : `<span style="color:${textMute};font-size:.55rem;">—</span>`;
      }
    }

    // Smart patch cards
    const existingCards = {};
    body.querySelectorAll('.sg-wk-card[data-id]').forEach(el=>{ existingCards[el.dataset.id]=el; });

    const seenIds = new Set();
    tasks.forEach((t,i)=>{
      seenIds.add(t.id);
      const subj  = SUBJECTS.find(s=>s.key===t.subject)||SUBJECTS[SUBJECTS.length-1];
      const mt    = _isTaskMissed(t, day);
      const done  = t.done;
      const sc    = L ? _darkenForLight(subj.color) : subj.color;

      const cardBg  = done ? (L?'rgba(0,160,80,.08)':'rgba(0,200,100,.05)')
        : mt   ? (L?'rgba(200,30,30,.07)':'rgba(255,80,80,.05)')
        : L    ? subj.color+'10' : subj.color+'14';
      const cardBdr = done ? (L?'rgba(0,160,80,.28)':'rgba(0,200,100,.22)')
        : mt   ? (L?'rgba(200,30,30,.28)':'rgba(255,80,80,.22)')
        : L    ? subj.color+'44' : `${subj.color}28`;
      const topClr  = done ? (L?'rgba(0,0,0,.38)':'rgba(255,255,255,.3)')
        : mt   ? (L?'#c0392b':'#ff8888')
        : L    ? '#0a0f1e' : '#fff';

      const actBtns = !_isAdminView ? `
        <div class="sg-wk-card-actions">
          <button class="sg-wk-act-btn"
            onclick="event.stopPropagation();window.toggleTask('${t.id}','${uid}',${done})"
            style="color:${done?(L?'#b45309':'#f39c12'):(L?'#15803d':'#00cc66')};background:${done?'rgba(243,156,18,.09)':'rgba(0,200,100,.09)'};"
            title="${done?'Mark undone':'Mark done'}">
            <i class="fas fa-${done?'undo-alt':'check'}"></i>
            <span>${done?'Undo':'Done'}</span>
          </button>
          <button class="sg-wk-act-btn"
            onclick="event.stopPropagation();window.openEditTaskModal('${t.id}','${uid}')"
            style="color:${L?'#0e7490':'#00ffcc'};background:${L?'rgba(14,116,144,.09)':'rgba(0,255,200,.07)'};"
            title="Edit">
            <i class="fas fa-pen"></i>
            <span>Edit</span>
          </button>
          <button class="sg-wk-act-btn"
            onclick="event.stopPropagation();window.deleteTaskConfirm('${t.id}','${uid}')"
            style="color:${L?'#dc2626':'#ff5555'};background:${L?'rgba(220,38,38,.08)':'rgba(255,68,68,.07)'};"
            title="Delete">
            <i class="fas fa-trash"></i>
            <span>Del</span>
          </button>
        </div>` : '';

      const cardHTML = `
        <div class="sg-wk-card-bar" style="background:${done?'rgba(0,200,100,.5)':mt?(L?'rgba(200,30,30,.7)':'rgba(255,80,80,.5)'):sc};"></div>
        <div class="sg-wk-card-body">
          <div class="sg-wk-topic" style="color:${topClr};text-decoration:${done?'line-through':'none'};">${esc(t.topic||'No title')}</div>
          <div class="sg-wk-subj" style="color:${sc};">
            ${_subIcon(subj.icon, sc, "0.88rem")}<span>${subj.name}</span>
          </div>
          ${t.startTime?`<div class="sg-wk-time" style="color:${textMute};">
            <i class="fas fa-clock"></i>
            <span>${t.startTime}${t.endTime?' – '+t.endTime:''}</span>
          </div>`:''}
          ${t.notes?`<div class="sg-wk-notes" style="color:${L?'rgba(0,0,0,.62)':'rgba(255,255,255,.5)'};background:${L?sc+'10':'rgba(255,255,255,.06)'};border-left:2px solid ${sc}66;">
            <i class="fas fa-sticky-note" style="font-size:.48rem;margin-right:3px;opacity:.55;"></i>${esc(t.notes)}
          </div>`:''}
          ${done?`<div class="sg-done-badge"><i class="fas fa-check"></i> Done</div>`:''}
          ${mt?`<div style="display:inline-flex;align-items:center;gap:3px;margin-top:3px;padding:2px 7px;border-radius:20px;font-size:.57rem;font-weight:800;background:rgba(255,80,80,.12);border:1px solid rgba(255,80,80,.28);color:${L?'#c0392b':'#ff7777'};"><i class="fas fa-exclamation-triangle" style="font-size:.5rem;"></i> Missed</div>`:''}
        </div>
        ${actBtns}`;

      const cacheKey = `${done}_${mt}_${t.topic}_${t.notes||''}_${t.startTime||''}_${t.endTime||''}_${L?'L':'D'}`;

      if(existingCards[t.id]){
        const card = existingCards[t.id];
        if(card.getAttribute('data-ck') !== cacheKey){
          card.innerHTML = cardHTML;
          card.style.background  = cardBg;
          card.style.borderColor = cardBdr;
          card.setAttribute('data-ck', cacheKey);
        }
      } else {
        const card = document.createElement('div');
        card.className = 'sg-wk-card';
        card.dataset.id = t.id;
        card.style.background  = cardBg;
        card.style.borderColor = cardBdr;
        card.setAttribute('data-ck', cacheKey);
        card.innerHTML = cardHTML;
        const addBtn = body.querySelector('.sg-wk-add');
        if(addBtn) body.insertBefore(card, addBtn);
        else body.appendChild(card);
      }
    });

    // Remove deleted cards with fade
    Object.entries(existingCards).forEach(([id,el])=>{
      if(!seenIds.has(id)){
        el.style.transition='opacity .18s ease,transform .18s ease';
        el.style.opacity='0'; el.style.transform='scale(.88)';
        setTimeout(()=>el.remove(), 200);
      }
    });

    // Empty state — shown immediately based on current data
    let emptyEl = body.querySelector('.sg-wk-empty');
    if(tasks.length===0){
      if(!emptyEl){
        emptyEl = document.createElement('div');
        emptyEl.className = 'sg-wk-empty';
        emptyEl.style.color = textMute;
        emptyEl.innerHTML = `<i class="fas fa-moon" style="font-size:1.1rem;opacity:.4;"></i><span>Free day</span>`;
        body.appendChild(emptyEl);
      }
    } else {
      if(emptyEl) emptyEl.remove();
    }

    // Add button
    let addBtn = body.querySelector('.sg-wk-add');
    if(!_isAdminView){
      if(!addBtn){
        addBtn = document.createElement('button');
        addBtn.className = 'sg-wk-add';
        addBtn.title = `Add task for ${day}`;
        addBtn.innerHTML = `<i class="fas fa-plus"></i><span>Add</span>`;
        addBtn.onclick = ()=>window.openAddTaskModal(day);
        body.appendChild(addBtn);
      }
    } else {
      if(addBtn) addBtn.remove();
    }
  });
}


// ─── Day collapse ──────────────────────────────────────────────────────────
window.toggleDayCollapse=function(day){
  const b=document.getElementById(`sgb-${day}`);
  const a=document.getElementById(`sga-${day}`);
  if(!b) return;
  const col=!b.style.maxHeight||b.style.maxHeight==='0'||b.style.maxHeight==='0px';
  if(col){ b.style.maxHeight='2000px';b.style.padding='10px 13px';b.style.opacity='1';if(a)a.style.transform='rotate(0deg)'; }
  else   { b.style.maxHeight='0';b.style.padding='0';b.style.opacity='0';if(a)a.style.transform='rotate(-90deg)'; }
};

window.setScheduleView=function(v){ _currentView=v; _refreshViewBtns(v); _applyView(v,true); };

// Called when light/dark mode toggles — force full re-render of grid with new colors
window._onScheduleModeChange = function() {
  const L = document.body.classList.contains('light-mode');
  // Remove grid table so _buildWeekGrid rebuilds with new mode colors
  const tbl = document.getElementById('sg-week-table');
  if(tbl) tbl.remove();
  // Update modal box colors in-place (no remove/recreate = no flicker)
  const mb = document.getElementById('sg-modal-box');
  if(mb){
    mb.style.background = L ? '#ffffff' : 'rgba(9,9,14,.99)';
    mb.style.border = `1px solid ${L?'rgba(0,180,140,.2)':'rgba(0,255,200,.13)'}`;
  }
  const mt = document.getElementById('sg-modal-title');
  if(mt) mt.style.color = L?'#0e7490':'#00ffcc';
  // Rebuild grid + stats (smart in-place for stats, full rebuild for grid)
  renderGrid();
  renderStats();
  _applyView(_currentView, false);
};

// ─── Modal ─────────────────────────────────────────────────────────────────
window.openAddTaskModal=function(preDay=''){
  const m=document.getElementById('sg-modal');
  const ti=document.getElementById('sg-modal-title');
  const b=document.getElementById('sg-modal-body');
  if(!m||!b) return;
  const L=document.body.classList.contains('light-mode');
  const A=L?'#0e7490':'#00ffcc';
  // Build form content synchronously, then open on next paint — zero jank
  ti.innerHTML=`<i class="fas fa-calendar-plus" style="margin-right:7px;color:${A};"></i>Add Study Task`;
  b.innerHTML=_buildForm(null,preDay);
  // Double-rAF: first frame commits DOM, second frame triggers CSS transition
  requestAnimationFrame(()=>requestAnimationFrame(()=>m.classList.add('open')));
};

window.openEditTaskModal=async function(taskId,uid){
  const m=document.getElementById('sg-modal');
  const ti=document.getElementById('sg-modal-title');
  const b=document.getElementById('sg-modal-body');
  if(!m||!b) return;
  const L=document.body.classList.contains('light-mode');
  const A=L?'#0e7490':'#00ffcc';
  let task=null;
  Object.values(_scheduleData).forEach(arr=>arr.forEach(x=>{ if(x.id===taskId) task=x; }));
  if(!task){ try{ const s=await getDoc(doc(_db,'study_schedules',uid,'tasks',taskId));
    if(s.exists()) task={id:s.id,...s.data()}; }catch(e){} }
  if(!task) return;
  ti.innerHTML=`<i class="fas fa-edit" style="margin-right:7px;color:${A};"></i>Edit Task`;
  b.innerHTML=_buildForm(task,task.day);
  requestAnimationFrame(()=>requestAnimationFrame(()=>m.classList.add('open')));
};

window.closeTaskModal=function(){
  const m=document.getElementById('sg-modal'); if(m) m.classList.remove('open');
};

// ─── Form ──────────────────────────────────────────────────────────────────
function _buildForm(task, preDay){
  const L=document.body.classList.contains('light-mode');
  const bg=L?'#ffffff':'rgba(17,17,25,.94)';
  const bdr=L?'rgba(0,0,0,.1)':'rgba(255,255,255,.08)';
  const clr=L?'#0f172a':'#fff';
  const A=L?'#0e7490':'#00ffcc';
  const lbl=`font-size:.6rem;text-transform:uppercase;letter-spacing:1.3px;font-weight:700;
    display:flex;align-items:center;gap:5px;margin:13px 0 7px;
    color:${L?'rgba(0,0,0,.34)':'rgba(255,255,255,.3)'};`;

  const selSubj=task?.subject||SUBJECTS[0].key;
  const subjChips=SUBJECTS.map(s=>{
    const sel=s.key===selSubj;
    return `<div class="sg-subj-chip${sel?' sel':''}" data-key="${s.key}"
      onclick="window._pickSubj(this,'${s.key}')"
      style="background:${sel?(L?_darkenForLight(s.color)+'18':s.color+'14'):(L?'rgba(0,0,0,.05)':'rgba(255,255,255,.05)')};
        border-color:${sel?(L?_darkenForLight(s.color)+'55':s.color+'44'):'transparent'};">
      <span class="sc-icon">${_subIcon(s.icon, s.color, "1rem")}</span>
      <span class="sc-label" style="color:${sel?(L?_darkenForLight(s.color):s.color):clr};">${s.name}</span>
      ${sel?`<i class="fas fa-check sc-chk" style="color:${L?_darkenForLight(s.color):s.color};"></i>`:''}
    </div>`;
  }).join('');

  const selDay=task?.day||preDay||DAYS[0];
  const dayChips=DAYS.map(d=>{
    const sel=d===selDay, c=DAY_COLORS[d];
    return `<div class="sg-day-chip${sel?' sel':''}" data-val="${d}"
      onclick="window._pickDay(this,'${d}')"
      style="background:${sel?(L?'rgba(0,0,0,.05)':c+'14'):(L?'rgba(0,0,0,.04)':'rgba(255,255,255,.04)')};
        border-color:${sel?c+'44':'transparent'};">
      <span class="sg-day-dot" style="background:${c};box-shadow:0 0 5px ${c};"></span>
      <span class="dc-name" style="color:${sel?c:clr};">${d}</span>
      ${sel?`<i class="fas fa-check dc-chk" style="color:${c};"></i>`:''}
    </div>`;
  }).join('');

  const hasTime=!!(task?.startTime);

  return `
    <input type="hidden" id="sf-id"   value="${task?.id||''}"/>
    <input type="hidden" id="sf-subj" value="${selSubj}"/>
    <input type="hidden" id="sf-day"  value="${selDay}"/>

    <label style="${lbl}"><i class="fas fa-book"></i>Subject</label>
    <div class="sg-subj-wrap">${subjChips}</div>

    <label style="${lbl}"><i class="fas fa-calendar-alt"></i>Day</label>
    <div class="sg-day-wrap">${dayChips}</div>

    <label style="${lbl}"><i class="fas fa-pen-nib"></i>Task / Topic <span style="color:#f55;">*</span></label>
    <input id="sf-topic" class="sg-input"
      style="background:${bg};border:1.5px solid ${bdr};color:${clr};"
      placeholder="e.g. Chapter 3 – Memory Management" value="${esc(task?.topic||'')}"/>

    <label style="${lbl}"><i class="fas fa-sticky-note"></i>Notes <span style="opacity:.38;font-size:.85em;">(optional)</span></label>
    <textarea id="sf-notes" class="sg-input"
      style="background:${bg};border:1.5px solid ${bdr};color:${clr};resize:vertical;min-height:56px;"
      placeholder="Any extra notes...">${esc(task?.notes||'')}</textarea>

    <button type="button" class="sg-time-toggle" onclick="window._sgToggleTime()"
      style="color:${L?'rgba(0,0,0,.36)':'rgba(255,255,255,.36)'};margin-top:10px;">
      <i class="fas fa-clock" style="font-size:.63rem;color:${A};"></i>
      <span>⏰ Add time (optional)</span>
      <i id="sg-tarr" class="fas fa-chevron-down sg-tarr${hasTime?' open':''}" style="color:${A};${hasTime?'transform:rotate(180deg);':''}"></i>
    </button>
    <div id="sg-time-wrap" class="${hasTime?'open':''}">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding-top:6px;">
        <div>
          <label style="${lbl};margin-top:0;"><i class="fas fa-play"></i>Start</label>
          <input id="sf-start" type="time" class="sg-input"
            style="background:${bg};border:1.5px solid ${bdr};color:${clr};color-scheme:${L?'light':'dark'};"
            value="${task?.startTime||''}"/>
        </div>
        <div>
          <label style="${lbl};margin-top:0;"><i class="fas fa-stop"></i>End</label>
          <input id="sf-end" type="time" class="sg-input"
            style="background:${bg};border:1.5px solid ${bdr};color:${clr};color-scheme:${L?'light':'dark'};"
            value="${task?.endTime||''}"/>
        </div>
      </div>
    </div>

    <button class="sg-submit" onclick="window.submitTask()"
      style="width:100%;padding:12px;border-radius:12px;margin-top:16px;
        background:${L?'rgba(14,116,144,.1)':'linear-gradient(135deg,rgba(0,255,200,.22),rgba(0,255,200,.09))'};
        border:${L?'1px solid rgba(14,116,144,.36)':'1px solid rgba(0,255,200,.34)'};
        color:${A};font-size:.85rem;font-weight:700;cursor:pointer;
        font-family:Poppins,sans-serif;touch-action:manipulation;">
      <i class="fas fa-${task?'save':'plus'}" style="margin-right:6px;"></i>${task?'Save Changes':'Add Task'}
    </button>
    ${task?`<button onclick="window.closeTaskModal()"
      style="width:100%;padding:9px;border-radius:11px;margin-top:7px;background:transparent;
        border:1px solid ${L?'rgba(0,0,0,.08)':'rgba(255,255,255,.08)'};
        color:${L?'rgba(0,0,0,.36)':'rgba(255,255,255,.3)'};font-size:.78rem;
        cursor:pointer;font-family:Poppins,sans-serif;touch-action:manipulation;
        transition:background .14s;"
      onmouseenter="this.style.background='rgba(128,128,128,.07)'"
      onmouseleave="this.style.background='transparent'">Cancel</button>`:''}`;
}

// ─── Picker helpers ────────────────────────────────────────────────────────
window._pickSubj=function(el,key){
  document.getElementById('sf-subj').value=key;
  const L=document.body.classList.contains('light-mode');
  const clr=L?'#0f172a':'#fff';
  document.querySelectorAll('.sg-subj-chip').forEach(c=>{
    const s=SUBJECTS.find(x=>x.key===c.dataset.key);
    const sel=c.dataset.key===key;
    c.classList.toggle('sel',sel);
    c.style.background=sel?(L?_darkenForLight(s.color)+'18':s.color+'14'):(L?'rgba(0,0,0,.05)':'rgba(255,255,255,.05)');
    c.style.borderColor=sel?(L?_darkenForLight(s.color)+'55':s.color+'44'):'transparent';
    c.style.boxShadow=sel?`0 3px 12px rgba(0,0,0,.15)`:'';
    const lb=c.querySelector('.sc-label'); if(lb) lb.style.color=sel?(L?_darkenForLight(s.color):s.color):clr;
    let ck=c.querySelector('.sc-chk');
    if(sel&&!ck){ ck=document.createElement('i'); ck.className='fas fa-check sc-chk';
      ck.style.cssText=`color:${L?_darkenForLight(s.color):s.color};font-size:.58rem;flex-shrink:0;margin-left:1px;
        animation:sg-check .24s cubic-bezier(.34,1.6,.64,1) both;`; c.appendChild(ck); }
    else if(!sel&&ck) ck.remove();
  });
};

window._pickDay=function(el,val){
  document.getElementById('sf-day').value=val;
  const L=document.body.classList.contains('light-mode');
  const clr=L?'#0f172a':'#fff';
  document.querySelectorAll('.sg-day-chip').forEach(c=>{
    const color=DAY_COLORS[c.dataset.val], sel=c.dataset.val===val;
    c.classList.toggle('sel',sel);
    c.style.background=sel?(L?'rgba(0,0,0,.05)':color+'14'):(L?'rgba(0,0,0,.04)':'rgba(255,255,255,.04)');
    c.style.borderColor=sel?color+'44':'transparent';
    c.style.boxShadow=sel?`0 2px 12px rgba(0,0,0,.18)`:'';
    const nm=c.querySelector('.dc-name'); if(nm) nm.style.color=sel?color:clr;
    let ck=c.querySelector('.dc-chk');
    if(sel&&!ck){ ck=document.createElement('i'); ck.className='fas fa-check dc-chk';
      ck.style.cssText=`font-size:.58rem;color:${color};flex-shrink:0;margin-left:1px;
        animation:sg-check .24s cubic-bezier(.34,1.6,.64,1) both;`; c.appendChild(ck); }
    else if(!sel&&ck) ck.remove();
  });
};

window._sgToggleTime=function(){
  const w=document.getElementById('sg-time-wrap');
  const a=document.getElementById('sg-tarr');
  if(!w) return;
  const open=w.classList.toggle('open');
  if(a){ a.classList.toggle('open',open); a.style.transform=open?'rotate(180deg)':''; }
};

// ─── Submit ────────────────────────────────────────────────────────────────
window.submitTask=async function(){
  if(!_uid) return;
  const id    =document.getElementById('sf-id')?.value;
  const subj  =document.getElementById('sf-subj')?.value;
  const day   =document.getElementById('sf-day')?.value;
  const topic =document.getElementById('sf-topic')?.value?.trim();
  const start =document.getElementById('sf-start')?.value||'';
  const end   =document.getElementById('sf-end')?.value||'';
  const notes =document.getElementById('sf-notes')?.value?.trim()||'';
  if(!topic){
    const inp=document.getElementById('sf-topic');
    if(inp){ inp.classList.add('shake'); inp.focus(); setTimeout(()=>inp.classList.remove('shake'),500); }
    return;
  }
  const btn=document.querySelector('.sg-submit');
  if(btn){ btn.disabled=true; btn.innerHTML='<i class="fas fa-spinner fa-spin"></i> Saving…'; }
  try{
    await saveTask(_uid,{id:id||undefined,subject:subj,day,topic,startTime:start,endTime:end,notes,done:false});
    window.closeTaskModal();
    if(window.Swal) Swal.fire({toast:true,position:'top-start',icon:'success',
      title:id?'Task updated!':'Task added!',showConfirmButton:false,timer:1600,background:'#111',color:'#fff'});
  }catch(e){
    if(window.Swal) Swal.fire({toast:true,position:'top-start',icon:'error',title:'Error: '+e.message,showConfirmButton:false,timer:2400,background:'#111',color:'#fff'});
    if(btn){ btn.disabled=false; btn.innerHTML=`<i class="fas fa-${id?'save':'plus'}"></i> ${id?'Save Changes':'Add Task'}`; }
  }
};

// ─── Actions ───────────────────────────────────────────────────────────────
window.toggleTask=async function(id,uid,done){
  try{ await toggleDone(uid,id,!done); if(navigator.vibrate) navigator.vibrate(30); }catch(e){ console.warn(e); }
};

window.deleteTaskConfirm=async function(id,uid){
  const ok=await _sgConfirm({icon:'🗑️',title:'Delete Task?',message:'This task will be permanently removed.',okLabel:'Delete',okColor:'#ff5555',okBg:'rgba(255,68,68,.12)',okBdr:'rgba(255,68,68,.3)'});
  if(!ok) return;
  try{
    await delTask(uid,id);
  }catch(e){
    if(window.Swal) Swal.fire({toast:true,position:'top-start',icon:'error',title:'Error: '+e.message,showConfirmButton:false,timer:2200,background:'#111',color:'#fff'});
  }
};

window.clearDoneTasksConfirm=async function(){
  if(!_uid) return;
  let count=0;
  Object.values(_scheduleData).forEach(arr=>arr.forEach(t=>{ if(t.done) count++; }));
  if(!count){
    if(window.Swal) Swal.fire({toast:true,position:'top-start',icon:'info',title:'No completed tasks to clear!',showConfirmButton:false,timer:1800,background:'#111',color:'#fff'});
    return;
  }
  const ok=await _sgConfirm({icon:'✅',title:`Clear ${count} done task${count>1?'s':''}?`,message:'All completed tasks will be permanently deleted.',okLabel:'Clear All',okColor:'#00cc66',okBg:'rgba(0,200,100,.1)',okBdr:'rgba(0,200,100,.28)'});
  if(!ok) return;
  const jobs=[];
  Object.values(_scheduleData).forEach(arr=>arr.forEach(t=>{ if(t.done) jobs.push(delTask(_uid,t.id)); }));
  await Promise.all(jobs);
  if(window.Swal) Swal.fire({toast:true,position:'top-start',icon:'success',
    title:`${count} tasks cleared!`,showConfirmButton:false,timer:1600,background:'#111',color:'#fff'});
};

// ─── Admin ─────────────────────────────────────────────────────────────────
window.viewStudentSchedule=async function(uid,name){
  _isAdminView=true;_adminViewUid=uid;_adminViewName=name;
  // Clear existing grid so it rebuilds with admin banner + student data
  const oldGrid=document.getElementById('sg-grid');
  if(oldGrid) oldGrid.remove();
  if(window.showSection) window.showSection('schedule-planner-section');
  if(window.setActiveNav) window.setActiveNav('nav-schedule-planner');
  renderSchedulePage(); _subscribe(uid);
};
window.exitAdminScheduleView=function(silent){
  if(!_isAdminView) return; // nothing to do
  _isAdminView=false;_adminViewUid=null;_adminViewName=null;
  // Clear student grid so banner never leaks on next open
  const staleGrid=document.getElementById('sg-grid');
  if(staleGrid) staleGrid.remove();
  // Immediately restart own subscription → data ready instantly on next open
  if(_uid) _subscribe(_uid);
  if(!silent){
    if(window.showSection) window.showSection('admin-panel');
    if(window.setActiveNav) window.setActiveNav('nav-admin');
  }
};
// Auto-exit hook: called by showSection whenever user navigates away
window._schedAutoExit = function() {
  window.exitAdminScheduleView(true); // silent=true → no redirect, just cleanup + prefetch
};

export async function loadAdminScheduleOverview(){
  const container=document.getElementById('admin-schedules-container'); if(!container) return;
  const L=document.body.classList.contains('light-mode');
  container.innerHTML=`<div style="text-align:center;padding:28px;color:${L?'rgba(0,0,0,.3)':'rgba(255,255,255,.24)'};">
    <i class="fas fa-spinner fa-spin" style="font-size:1.5rem;display:block;margin-bottom:10px;"></i>Loading...</div>`;
  try{
    const snap=await getDocs(collection(_db,'study_schedules'));
    if(snap.empty){ container.innerHTML=`<div style="text-align:center;padding:28px;font-size:.82rem;
      color:${L?'rgba(0,0,0,.3)':'rgba(255,255,255,.24)'};">No students yet.</div>`; return; }
    const students=[];
    // Build a set of all UIDs that should be hidden from moderators:
    // includes the current viewer's UID + all owners/admins in the users collection
    const hiddenUids = new Set();
    hiddenUids.add(_auth.currentUser?.uid || '');
    try {
      const usersSnap = await getDocs(collection(_db, 'users'));
      usersSnap.docs.forEach(u => {
        const role = u.data().role;
        if (role === 'owner' || role === 'admin') hiddenUids.add(u.id);
      });
    } catch(e) { console.warn('[Schedule] Could not fetch users for role filter:', e); }
    for(const d of snap.docs){
      if(hiddenUids.has(d.id)) continue; // skip owners/admins
      const data=d.data(); let tc=0,dc=0;
      try{ const ts=await getDocs(tasksCol(d.id)); tc=ts.size; dc=ts.docs.filter(t=>t.data().done).length; }catch(e){}
      students.push({uid:d.id,...data,taskCount:tc,doneCount:dc});
    }
    students.sort((a,b)=>(b.taskCount||0)-(a.taskCount||0));
    container.innerHTML=`<div style="font-size:.68rem;font-weight:700;letter-spacing:2px;text-transform:uppercase;
      color:${L?'rgba(0,0,0,.28)':'rgba(255,255,255,.24)'};margin-bottom:11px;">${students.length} Students</div>`+
    students.map(s=>{
      const p=s.taskCount>0?Math.round(s.doneCount/s.taskCount*100):0;
      const pc=p>=80?'#00ff88':p>=50?'#ffcc00':'#ff6b6b';
      const ini=(s.displayName||'?').split(' ').map(w=>w[0]||'').join('').slice(0,2).toUpperCase();
      const avatarHTML=s.photoURL
        ?`<img src="${esc(s.photoURL)}" alt="${esc(ini)}"
            style="width:40px;height:40px;border-radius:11px;object-fit:cover;flex-shrink:0;
              border:2px solid rgba(0,255,200,.22);"
            onerror="this.outerHTML='<div style=\\'width:40px;height:40px;border-radius:11px;flex-shrink:0;background:linear-gradient(135deg,#00ffcc,#00ff88);color:#000;font-weight:800;font-size:.82rem;display:flex;align-items:center;justify-content:center;\\'>${ini}</div>'">`
        :`<div style="width:40px;height:40px;border-radius:11px;flex-shrink:0;
            background:linear-gradient(135deg,#00ffcc,#00ff88);color:#000;font-weight:800;font-size:.82rem;
            display:flex;align-items:center;justify-content:center;">${ini}</div>`;
      let lastUpd='—';
      if(s.lastUpdated?.toDate){
        const d=s.lastUpdated.toDate();
        lastUpd=d.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' '+d.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'});
      }
      return `<div style="display:flex;align-items:center;gap:12px;padding:12px 14px;
        background:${L?'rgba(245,248,255,.55)':'rgba(255,255,255,.025)'};
        border:1px solid ${L?'rgba(0,0,0,.07)':'rgba(255,255,255,.06)'};
        border-radius:12px;margin-bottom:8px;">
        ${avatarHTML}
        <div style="flex:1;min-width:0;">
          <div style="font-weight:700;font-size:.83rem;color:${L?'#0a0f1e':'#fff'};
            white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(s.displayName||'Unknown')}</div>
          <div style="font-size:.62rem;color:${L?'rgba(0,0,0,.36)':'rgba(255,255,255,.32)'};margin-top:1px;
            white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(s.email||'')}</div>
          <div style="display:flex;align-items:center;gap:6px;margin-top:3px;flex-wrap:wrap;">
            <span style="font-size:.61rem;color:${L?'rgba(0,0,0,.28)':'rgba(255,255,255,.26)'};">
              ${s.taskCount} tasks · ${s.doneCount} done</span>
            <span style="font-size:.6rem;color:${L?'rgba(0,0,0,.22)':'rgba(255,255,255,.2)'};display:flex;align-items:center;gap:3px;">
              <i class="fas fa-clock" style="font-size:.52rem;"></i>${lastUpd}</span>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:center;gap:3px;min-width:44px;">
          <span style="font-size:.82rem;font-weight:800;color:${pc};">${p}%</span>
          <div style="width:44px;height:3px;background:${L?'rgba(0,0,0,.08)':'rgba(255,255,255,.07)'};border-radius:4px;overflow:hidden;">
            <div style="height:100%;width:${p}%;background:${pc};border-radius:4px;"></div></div>
        </div>
        <button onclick="window.viewStudentSchedule('${s.uid}','${esc(s.displayName||s.uid)}')"
          style="padding:6px 12px;border-radius:9px;background:rgba(0,255,200,.08);
            border:1px solid rgba(0,255,200,.24);color:#00ffcc;font-size:.68rem;font-weight:700;
            cursor:pointer;font-family:inherit;transition:background .13s;flex-shrink:0;"
          onmouseenter="this.style.background='rgba(0,255,200,.16)'"
          onmouseleave="this.style.background='rgba(0,255,200,.08)'">
          <i class="fas fa-eye" style="margin-right:3px;"></i>View</button>
      </div>`;
    }).join('');
  }catch(e){ container.innerHTML=`<div style="color:#ff4444;font-size:.8rem;padding:14px;">Error: ${e.message}</div>`; }
}