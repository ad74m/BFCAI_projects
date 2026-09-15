// =====================================================
// BFCAI HUB — quiz.js  v3
// Code Quiz (VS Code look) + Terminal Quiz (Cisco look)
// + Edit pre-fill for code/terminal quizzes
// =====================================================

import { getApp }  from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import {
  getFirestore, collection, addDoc, doc, setDoc, getDoc, getDocs, query, orderBy, where, limit
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

const app  = getApp();
const db   = getFirestore(app);
const auth = getAuth(app);
const getUser = () => auth.currentUser;
const _isAdmin = () => typeof window.isAdmin === 'function' && window.isAdmin();
let _testMode = false; // Admin test mode: skip duplicate check + Firestore save

// ── OpenRouter API (Free, no billing needed) ────────
// روح openrouter.ai وعمل account واعمل Free API Key

// ── Local Smart Grader (no external API needed) ────
function localGradeCode(code, problem, criteria, lang, expectedOutput) {
  const c    = code.toLowerCase();
  const prob = (problem||'').toLowerCase();
  const crit = (criteria||'').toLowerCase();
  const exp  = (expectedOutput||'').toLowerCase().trim();
  const lineCount = code.split('\n').length;
  const isEmpty = code.replace(/\s+/g,'').length < 20;

  if (isEmpty) return {
    score:0, passed:false,
    summary:'No code was submitted. Write your solution first.',
    correctness:'Nothing was written.', efficiency:'N/A', style:'N/A',
    issues:['Code is empty.'], suggestions:['Write a solution first.']
  };

  let score = 0;
  const issues = [], suggestions = [], goodPoints = [];

  // 1. STRUCTURE (30 pts)
  const hasMain   = /main\s*\(/.test(c);
  const hasReturn = /return/.test(c);
  const hasOutput = /printf|cout|print\b|system\.out/.test(c);
  const hasLoop   = /for\s*\(|while\s*\(/.test(c);
  const hasArray  = /\[\s*\d|int\s+\w+\[|arr|array/.test(c);
  const hasFn     = /void\s+\w+|int\s+\w+\s*\(|def\s+\w+/.test(c);

  if (hasMain)   { score += 10; goodPoints.push('Has main() entry point'); }
  else             issues.push('Missing main() function');
  if (hasReturn) { score += 5; }
  if (hasOutput) { score += 10; goodPoints.push('Has output statement'); }
  else             issues.push('No output found (cout / printf / print)');
  if (hasFn)     { score += 5; goodPoints.push('Has helper function'); }

  // 2. ALGORITHM DETECTION (40 pts)
  const algoMap = [
    { name:'insertion sort', keys:['insertion sort','insertion'], codeHints:['key','j--','j -=','j>=','arr[j+1]','a[j+1]','temp'] },
    { name:'bubble sort',    keys:['bubble sort','bubble'],       codeHints:['swap','temp','arr[j]','a[j]','j+1'] },
    { name:'selection sort', keys:['selection sort','selection'], codeHints:['min','max','minidx','swap','temp'] },
    { name:'merge sort',     keys:['merge sort','merge'],         codeHints:['merge','mid','left','right'] },
    { name:'quick sort',     keys:['quick sort','quick'],         codeHints:['pivot','partition','swap'] },
    { name:'binary search',  keys:['binary search'],              codeHints:['mid','low','high'] },
    { name:'linked list',    keys:['linked list','node'],         codeHints:['node','next','head'] },
    { name:'stack',          keys:['stack'],                      codeHints:['push','pop','top'] },
    { name:'queue',          keys:['queue'],                      codeHints:['enqueue','dequeue','front','rear'] },
  ];

  const wantsDescending = /descend|desc\b|reverse order|largest first/.test(prob+crit);
  const hasDescLogic    = />=|>\s*arr|>\s*a\[|>\s*key|>\s*temp/.test(c);
  const hasAscLogic     = /<=|<\s*arr|<\s*a\[|<\s*key|<\s*temp/.test(c);

  // Detect recursion
  const fnNames = [...c.matchAll(/(?:void|int|float|def)\s+(\w+)\s*\(/g)].map(m=>m[1]).filter(n=>n!=='main');
  const hasRecursion = fnNames.some(fn => {
    const after = c.slice(c.indexOf(fn+'(') + fn.length + 1);
    return new RegExp('\\b'+fn+'\\s*\\(').test(after);
  });

  let targetAlgo = null;
  for (const a of algoMap) {
    if (a.keys.some(k => prob.includes(k) || crit.includes(k))) { targetAlgo = a; break; }
  }

  let algoScore = 0;
  if (targetAlgo) {
    const hintMatches = targetAlgo.codeHints.filter(h => c.includes(h)).length;
    const hintRatio   = hintMatches / Math.max(targetAlgo.codeHints.length, 1);
    if (hintRatio >= 0.45) {
      algoScore = 40; goodPoints.push('Uses '+targetAlgo.name+' correctly');
    } else if (hintRatio >= 0.2) {
      algoScore = 22; issues.push('Partial '+targetAlgo.name+' detected - check shifting/comparison logic');
    } else {
      algoScore = 5; issues.push('Could not confirm '+targetAlgo.name+' implementation');
      suggestions.push('Ensure you used '+targetAlgo.name+' as required by the problem');
    }
    if (wantsDescending) {
      if (hasDescLogic)  { algoScore = Math.min(40, algoScore+5); goodPoints.push('Descending order logic found'); }
      else if (hasAscLogic) { algoScore = Math.max(0, algoScore-10); issues.push('Problem requires DESCENDING order but ascending comparison detected'); }
    }
  } else {
    if (hasLoop)      { algoScore += 15; goodPoints.push('Uses loops'); }
    if (hasArray)     { algoScore += 10; goodPoints.push('Uses arrays'); }
    if (hasRecursion) { algoScore += 15; goodPoints.push('Uses recursion'); }
    algoScore = Math.min(40, algoScore);
  }
  score += algoScore;

  // 3. CRITERIA KEYWORDS (15 pts)
  const stopWords = new Set(['the','and','for','must','use','with','that','this','from','your','each','check','code','sort','output','final','using','implement','descending','ascending']);
  const critWords = [...new Set((crit.match(/\b[a-z][a-z0-9_]{2,}\b/g)||[]).filter(w=>!stopWords.has(w)))];
  const critHits  = critWords.filter(w => c.includes(w)).length;
  score += critWords.length > 0 ? Math.round((critHits/critWords.length)*15) : 8;

  // 4. EXPECTED OUTPUT (10 pts)
  let outputNote = '';
  if (exp) {
    const expTokens = (exp.match(/[\w.]+/g)||[]);
    const outHits   = expTokens.filter(t => c.includes(t)).length;
    if (outHits / Math.max(expTokens.length,1) >= 0.55) {
      score += 10; outputNote = 'Output values match expected.';
      goodPoints.push('Output matches expected values');
    } else {
      issues.push('Output may not match expected: '+(expectedOutput||'').slice(0,50));
      outputNote = 'Check output matches: '+(expectedOutput||'').slice(0,50);
    }
  }

  // 5. STYLE (5 pts)
  const hasComments = /\/\/[^\n]{3,}|#[^\n]{3,}/.test(code);
  if (hasComments) { score += 3; goodPoints.push('Has code comments'); }
  else suggestions.push('Add comments to explain your logic');
  if (lineCount >= 8) score += 2;

  score = Math.min(100, Math.max(0, score));
  const passed = score >= 60;

  if (!issues.length)      issues.push('No obvious structural issues found.');
  if (!suggestions.length) suggestions.push('Review edge cases and output format.');

  return {
    score, passed,
    summary: `Score ${score}/100. ${passed?'Solution meets requirements.':'Needs more work.'} ${goodPoints.slice(0,2).join(', ')}.`,
    correctness: targetAlgo
      ? (algoScore>=30 ? `${targetAlgo.name} correctly implemented.${outputNote?' '+outputNote:''}`
                       : `${targetAlgo.name} implementation incomplete.${outputNote?' '+outputNote:''}`)
      : `Logic: ${critHits}/${critWords.length} criteria matched.${outputNote?' '+outputNote:''}`,
    efficiency: hasLoop ? (hasRecursion?'Uses loops + recursion.':'Uses iterative loops.')
                        : (hasRecursion?'Uses recursive approach.':'No loop/recursion detected.'),
    style: hasComments ? `Well-documented (${lineCount} lines).`
                       : `No comments (${lineCount} lines). Add documentation.`,
    issues, suggestions
  };
}


function localGradeTerminal(sessionLog, scenario, expectedCmds) {
  const log = (sessionLog||'').toLowerCase();
  const lines = (expectedCmds||'').split('\n').map(l=>l.trim().toLowerCase()).filter(Boolean);
  if (!log || log.length < 3) {
    return { score:0, passed:false, summary:'No commands were entered.',
      configured_correctly:[], missing: lines, suggestions:['Enter the required commands in the terminal.'] };
  }
  const correct = [], missing = [];
  lines.forEach(cmd => {
    // normalize: accept abbreviations
    const norm = cmd
      .replace(/^int(erface)?\s+/,'int ')
      .replace(/fastethernet|fa/,'fa')
      .replace(/gigabitethernet|gi/,'gi')
      .replace(/\s+/,' ').trim();
    // check if any log line contains this command or its tokens
    const tokens = norm.split(' ').filter(t=>t.length>1);
    const hits = tokens.filter(t => log.includes(t)).length;
    if (hits >= Math.ceil(tokens.length * 0.6)) {
      correct.push(cmd);
    } else {
      missing.push(cmd);
    }
  });
  const ratio = correct.length / Math.max(lines.length, 1);
  const score = Math.round(ratio * 100);
  const passed = score >= 60;
  return {
    score, passed,
    summary: `${correct.length} of ${lines.length} expected commands matched. ${passed?'Configuration accepted.':'Configuration incomplete.'}`,
    configured_correctly: correct,
    missing,
    suggestions: missing.length ? ['Make sure to enter: ' + missing.slice(0,3).join(', ')] : ['All commands entered correctly!']
  };
}


// ── Judge0 Code Execution (free, no key needed via rapid API free tier) ──
// Language IDs: C=50, C++=54, Python=71, Java=62
const JUDGE0_LANG = { c:50, cpp:54, python:71, java:62 };
const JUDGE0_URL  = 'https://judge0-ce.p.rapidapi.com';
// Free public instance - no key needed for basic use
const JUDGE0_PUBLIC = 'https://ce.judge0.com';

async function runCode(code, lang, stdin='') {
  const langId = JUDGE0_LANG[lang] || 54;
  try {
    // Submit
    const submitRes = await fetch(JUDGE0_PUBLIC + '/submissions?base64_encoded=false&wait=true', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Auth-Token': '' },
      body: JSON.stringify({
        source_code: code,
        language_id: langId,
        stdin: stdin,
        cpu_time_limit: 5,
        memory_limit: 128000,
      })
    });
    if (!submitRes.ok) throw new Error('Judge0 submit failed: ' + submitRes.status);
    const data = await submitRes.json();
    return {
      stdout:       (data.stdout||'').trim(),
      stderr:       (data.stderr||'').trim(),
      compile_err:  (data.compile_output||'').trim(),
      status:       data.status?.description || 'Unknown',
      status_id:    data.status?.id || 0,
      time:         data.time || '?',
      memory:       data.memory || '?',
    };
  } catch(e) {
    return { stdout:'', stderr:'', compile_err:'', status:'Execution unavailable', status_id:-1, time:'', memory:'' };
  }
}

// Grade using real execution output
async function gradeWithExecution(code, lang, problem, criteria, expectedOutput) {
  const execResult = await runCode(code, lang);
  const localResult = localGradeCode(code, problem, criteria, lang, expectedOutput);

  // If compile error — override with 0
  if (execResult.compile_err) {
    return {
      ...localResult,
      score: 0,
      passed: false,
      execResult,
      summary: 'Compilation failed. Fix errors before submitting.',
      correctness: 'Code does not compile.',
      issues: [...(localResult.issues||[]), 'Compilation error: ' + execResult.compile_err.slice(0,200)],
    };
  }

  // If runtime error
  if (execResult.status_id === 11 || execResult.status_id === 12) {
    return {
      ...localResult,
      score: Math.min(localResult.score, 30),
      passed: false,
      execResult,
      correctness: 'Runtime error: ' + (execResult.stderr||'unknown').slice(0,150),
      issues: [...(localResult.issues||[]), 'Runtime error detected'],
    };
  }

  // If we have expected output — compare actual output
  let outputScore = localResult.score;
  let outputNote  = localResult.correctness;

  if (expectedOutput && execResult.stdout) {
    const normalize = s => s.replace(/\s+/g,' ').trim().toLowerCase();
    const actual    = normalize(execResult.stdout);
    const expected  = normalize(expectedOutput);

    if (actual === expected) {
      // Perfect match — boost score significantly
      outputScore = Math.max(localResult.score, 90);
      outputNote  = 'Output exactly matches expected. \u2714';
    } else {
      // Partial match — count matching tokens
      const expToks = expected.split(/\s+/);
      const actToks = actual.split(/\s+/);
      const hits    = expToks.filter(t => actToks.includes(t)).length;
      const ratio   = hits / Math.max(expToks.length, 1);
      if (ratio >= 0.8) {
        outputScore = Math.max(localResult.score, 75);
        outputNote  = `Output mostly matches (${Math.round(ratio*100)}%). Actual: "${execResult.stdout.slice(0,80)}"`;
      } else {
        outputScore = Math.min(localResult.score, 50);
        outputNote  = `Output mismatch. Expected: "${expectedOutput.slice(0,60)}" | Got: "${execResult.stdout.slice(0,60)}"`;
      }
    }
  } else if (execResult.stdout) {
    // No expected output but code ran — confirm it produced something
    outputNote = localResult.correctness + ` | Actual output: "${execResult.stdout.slice(0,80)}"`;
  }

  return {
    ...localResult,
    score:       Math.min(100, outputScore),
    passed:      Math.min(100, outputScore) >= 60,
    execResult,
    correctness: outputNote,
    summary:     `Score ${Math.min(100,outputScore)}/100. ${Math.min(100,outputScore)>=60?'Passed.':'Needs work.'} Ran in ${execResult.time}s.`,
  };
}

// ── CodeMirror loader ──────────────────────────────
let _cmLoaded = false;
async function loadCM() {
  if (_cmLoaded) return;
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16';
  await Promise.all([
    loadCSS(`${base}/codemirror.min.css`),
    loadScript(`${base}/codemirror.min.js`),
  ]);
  await Promise.all([
    loadScript(`${base}/mode/clike/clike.min.js`),
    loadScript(`${base}/mode/python/python.min.js`),
  ]);
  // Inject VS Code Dark+ theme manually
  injectVSCodeTheme();
  _cmLoaded = true;
}

function injectVSCodeTheme() {
  if (document.getElementById('_vscode_theme')) return;
  const st = document.createElement('style');
  st.id = '_vscode_theme';
  st.textContent = `
.cm-s-vscode.CodeMirror { background:#1e1e1e; color:#d4d4d4; font-family:'Consolas','Courier New',monospace; font-size:13px; line-height:1.6; }
.cm-s-vscode .CodeMirror-gutters { background:#1e1e1e; border-right:1px solid #333; }
.cm-s-vscode .CodeMirror-linenumber { color:#858585; padding:0 8px; }
.cm-s-vscode .CodeMirror-cursor { border-left:2px solid #aeafad; }
.cm-s-vscode .CodeMirror-selected { background:#264f78; }
.cm-s-vscode .CodeMirror-activeline-background { background:#2a2d2e; }
.cm-s-vscode .CodeMirror-matchingbracket { background:#3b514d; color:#fff !important; }
.cm-s-vscode span.cm-keyword   { color:#569cd6; font-style:normal; }
.cm-s-vscode span.cm-def       { color:#dcdcaa; }
.cm-s-vscode span.cm-variable  { color:#9cdcfe; }
.cm-s-vscode span.cm-variable-2{ color:#9cdcfe; }
.cm-s-vscode span.cm-property  { color:#9cdcfe; }
.cm-s-vscode span.cm-operator  { color:#d4d4d4; }
.cm-s-vscode span.cm-number    { color:#b5cea8; }
.cm-s-vscode span.cm-string    { color:#ce9178; }
.cm-s-vscode span.cm-string-2  { color:#ce9178; }
.cm-s-vscode span.cm-comment   { color:#6a9955; font-style:italic; }
.cm-s-vscode span.cm-type      { color:#4ec9b0; }
.cm-s-vscode span.cm-builtin   { color:#569cd6; }
.cm-s-vscode span.cm-atom      { color:#569cd6; }
.cm-s-vscode span.cm-meta      { color:#c586c0; }
.cm-s-vscode span.cm-qualifier { color:#4ec9b0; }
.cm-s-vscode span.cm-error     { color:#f44747; }
.cm-s-vscode .CodeMirror-scroll { padding-bottom: 30px; }
/* scrollbar */
.cm-s-vscode .CodeMirror-scroll::-webkit-scrollbar { width:10px; height:10px; }
.cm-s-vscode .CodeMirror-scroll::-webkit-scrollbar-track { background:#1e1e1e; }
.cm-s-vscode .CodeMirror-scroll::-webkit-scrollbar-thumb { background:#424242; border-radius:3px; }
.cm-s-vscode .CodeMirror-scroll::-webkit-scrollbar-thumb:hover { background:#555; }
/* VS Code bracket guide lines */
.cm-s-vscode .CodeMirror-indent-guides { border-left:1px solid #404040; }
/* fade out at bottom */
.vscode-editor-wrap .CodeMirror { border-radius:0; }
  `;
  document.head.appendChild(st);
}

function loadScript(src) {
  return new Promise(r=>{if(document.querySelector(`script[src="${src}"]`))return r();const s=document.createElement('script');s.src=src;s.onload=r;document.head.appendChild(s);});
}
function loadCSS(href) {
  return new Promise(r=>{if(document.querySelector(`link[href="${href}"]`))return r();const l=document.createElement('link');l.rel='stylesheet';l.href=href;l.onload=r;document.head.appendChild(l);});
}

// ── Misc utils ─────────────────────────────────────
const esc   = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const toast = (icon,title) => window.Swal?.fire({toast:true,position:'top-start',icon,title,showConfirmButton:false,timer:2400,background:'#111',color:'#fff'});
const $     = id => document.getElementById(id);
const rmEl  = id => $(id)?.remove();
const setV  = (id,v) => { const e=$(id); if(e) e.value = v??''; };

// =====================================================
//  ADMIN — quiz type selector + code/terminal panels
// =====================================================

function patchAdminForm() {
  if ($('adm-quiz-type')) return;
  const titleEl = $('adm-quiz-title'); if (!titleEl) return;

  /* ── Type selector ── */
  const wrap = document.createElement('div');
  wrap.style.cssText = 'margin-bottom:12px;';
  wrap.innerHTML = `
    <div style="font-size:0.7rem;color:rgba(255,255,255,0.3);margin-bottom:7px;letter-spacing:1px;font-weight:600;">QUIZ TYPE</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <label id="qt-mcq" onclick="window._qtype('mcq')"
        style="flex:1;min-width:130px;padding:10px 14px;border-radius:12px;cursor:pointer;
               border:1px solid rgba(168,85,247,0.6);background:rgba(168,85,247,0.12);transition:all 0.2s;">
        <div style="font-size:0.82rem;font-weight:700;color:#c084fc;margin-bottom:2px;">🧠 MCQ</div>
        <div style="font-size:0.62rem;color:rgba(255,255,255,0.3);">Multiple choice questions</div>
      </label>
      <label id="qt-code" onclick="window._qtype('code')"
        style="flex:1;min-width:130px;padding:10px 14px;border-radius:12px;cursor:pointer;
               border:1px solid rgba(0,200,100,0.15);background:rgba(0,200,100,0.02);transition:all 0.2s;">
        <div style="font-size:0.82rem;font-weight:700;color:rgba(0,200,100,0.4);margin-bottom:2px;">💻 Code Challenge</div>
        <div style="font-size:0.62rem;color:rgba(255,255,255,0.3);">Students write & run code</div>
      </label>
      <label id="qt-terminal" onclick="window._qtype('terminal')"
        style="flex:1;min-width:130px;padding:10px 14px;border-radius:12px;cursor:pointer;
               border:1px solid rgba(0,180,255,0.15);background:rgba(0,180,255,0.02);transition:all 0.2s;">
        <div style="font-size:0.82rem;font-weight:700;color:rgba(0,180,255,0.4);margin-bottom:2px;">🌐 Network CLI</div>
        <div style="font-size:0.62rem;color:rgba(255,255,255,0.3);">Cisco IOS terminal</div>
      </label>
    </div>
    <input type="hidden" id="adm-quiz-type" value="mcq"/>`;
  titleEl.parentNode.insertBefore(wrap, titleEl);

  const qList = $('adm-quiz-questions-list');
  if (!qList) return;

  /* ── Code panel ── */
  const cp = document.createElement('div');
  cp.id = 'adm-code-panel'; cp.style.display = 'none';
  cp.innerHTML = `
    <div style="background:rgba(0,200,100,0.04);border:1px solid rgba(0,200,100,0.18);border-radius:14px;padding:16px;margin-bottom:10px;">
      <div style="font-size:0.72rem;font-weight:700;color:#00c864;letter-spacing:1px;margin-bottom:14px;">💻 CODE CHALLENGE SETTINGS</div>

      <div style="font-size:0.7rem;color:rgba(255,255,255,0.35);margin-bottom:5px;">Programming Language</div>
      <select id="adm-code-lang" class="ai" style="margin-bottom:14px;">
        <option value="c">C</option>
        <option value="cpp">C++</option>
        <option value="python">Python</option>
        <option value="java">Java</option>
      </select>

      <div style="font-size:0.7rem;color:rgba(255,255,255,0.35);margin-bottom:5px;">Problem Statement <span style="color:#ff6666;">*</span></div>
      <textarea id="adm-code-problem" class="ai" rows="4"
        placeholder="e.g. Given arr[8]={11,2,7,6,1,20,3,5}, implement Insertion Sort in DESCENDING order. Use sizeof() to determine array size. Print the sorted array."
        style="resize:vertical;margin-bottom:14px;"></textarea>

      <div style="font-size:0.7rem;color:rgba(255,255,255,0.35);margin-bottom:5px;">Starter Code <span style="color:rgba(255,255,255,0.2);">(shown in student editor)</span></div>
      <textarea id="adm-code-starter" class="ai" rows="5"
        placeholder="#include&lt;iostream&gt;&#10;using namespace std;&#10;&#10;void sort(int arr[], int n){&#10;    // write your code here&#10;}"
        style="resize:vertical;font-family:monospace;font-size:0.78rem;margin-bottom:14px;"></textarea>

      <div style="font-size:0.7rem;color:rgba(255,255,255,0.35);margin-bottom:5px;">AI Grading Criteria <span style="color:#ff6666;">*</span></div>
      <textarea id="adm-code-criteria" class="ai" rows="3"
        placeholder="e.g. insertion sort descending. shifting logic with key variable. output: 20 11 7 6 5 3 2 1"
        style="resize:vertical;margin-bottom:14px;"></textarea>

      <div style="font-size:0.7rem;color:rgba(255,255,255,0.35);margin-bottom:5px;">
        Expected Output <span style="color:rgba(255,255,255,0.2);">(shown to AI grader for exact verification)</span>
      </div>
      <textarea id="adm-code-expected-output" class="ai" rows="3"
        placeholder="e.g. 20 11 7 6 5 3 2 1&#10;(one test case per line, or describe exact expected stdout)"
        style="resize:vertical;font-family:monospace;font-size:0.78rem;"></textarea>
      <div style="font-size:0.62rem;color:rgba(255,255,255,0.2);margin-top:4px;">
        💡 Tip: Write the exact numbers/values your code should print. Students can use any variable names or style — only logic and output are graded.
      </div>
    </div>`;
  qList.parentNode.insertBefore(cp, qList);

  /* ── Terminal panel ── */
  const tp = document.createElement('div');
  tp.id = 'adm-term-panel'; tp.style.display = 'none';
  tp.innerHTML = `
    <div style="background:rgba(0,180,255,0.04);border:1px solid rgba(0,180,255,0.18);border-radius:14px;padding:16px;margin-bottom:10px;">
      <div style="font-size:0.72rem;font-weight:700;color:#00b4ff;letter-spacing:1px;margin-bottom:14px;">🌐 NETWORK CLI SETTINGS</div>

      <div style="font-size:0.7rem;color:rgba(255,255,255,0.35);margin-bottom:5px;">Device Type</div>
      <select id="adm-term-device" class="ai" style="margin-bottom:14px;">
        <option value="router">Cisco Router (IOS)</option>
        <option value="switch">Cisco Switch (IOS)</option>
      </select>

      <div style="font-size:0.7rem;color:rgba(255,255,255,0.35);margin-bottom:5px;">Task Scenario <span style="color:#ff6666;">*</span></div>
      <textarea id="adm-term-scenario" class="ai" rows="4"
        placeholder="e.g. Configure the router: set hostname to R1, enable secret password 'cisco', configure Fa0/0 with IP 192.168.1.1/24 and activate it."
        style="resize:vertical;margin-bottom:14px;"></textarea>

      <div style="font-size:0.7rem;color:rgba(255,255,255,0.35);margin-bottom:5px;">Expected Commands <span style="color:rgba(255,255,255,0.2);">(one per line, for AI grader)</span> <span style="color:#ff6666;">*</span></div>
      <textarea id="adm-term-expected" class="ai" rows="6"
        placeholder="hostname R1&#10;enable secret cisco&#10;interface fastethernet 0/0&#10;ip address 192.168.1.1 255.255.255.0&#10;no shutdown"
        style="resize:vertical;font-family:monospace;font-size:0.78rem;"></textarea>
    </div>`;
  qList.parentNode.insertBefore(tp, qList);

  window._adminQuizType = 'mcq';
}

// ── Switch quiz type ───────────────────────────────
window._qtype = function(type) {
  window._adminQuizType = type;
  const inp = $('adm-quiz-type'); if(inp) inp.value = type;

  const C = { mcq:'168,85,247', code:'0,200,100', terminal:'0,180,255' };
  ['mcq','code','terminal'].forEach(t=>{
    const el = $(`qt-${t}`); if(!el) return;
    const c=C[t], on=t===type;
    el.style.borderColor = `rgba(${c},${on?'0.6':'0.15'})`;
    el.style.background  = `rgba(${c},${on?'0.12':'0.02'})`;
    el.querySelector('div').style.color = `rgba(${c},${on?'1':'0.35'})`;
  });

  const ql=$('adm-quiz-questions-list');
  const ab=document.querySelector('[onclick="window.addAdminQuizQuestion()"]');
  if(ql) ql.style.display = type==='mcq'?'':'none';
  if(ab) ab.style.display = type==='mcq'?'':'none';

  const cp=$('adm-code-panel'), tp=$('adm-term-panel');
  if(cp) cp.style.display = type==='code'?'':'none';
  if(tp) tp.style.display = type==='terminal'?'':'none';
};

// ── Save (non-MCQ) ─────────────────────────────────
const _origSave = window.saveAdminQuiz;
window.saveAdminQuiz = async function() {
  const type = $('adm-quiz-type')?.value || 'mcq';
  if(type==='mcq') return _origSave?.();

  const title    = $('adm-quiz-title')?.value?.trim();
  const subject  = $('adm-quiz-subject')?.value;
  const duration = parseInt($('adm-quiz-duration')?.value)||0;
  const startRaw = $('adm-quiz-start')?.value;
  const endRaw   = $('adm-quiz-end')?.value;

  if(!title)    return toast('warning','Enter a quiz title');
  if(!duration) return toast('warning','Enter duration (minutes)');

  const base = {
    title, subject, duration, quizType:type, active:true, createdAt:Date.now(),
    questions:[],
    startAt: startRaw?new Date(startRaw).getTime():null,
    endAt:   endRaw  ?new Date(endRaw).getTime()  :null,
  };

  if(type==='code'){
    const problem  = $('adm-code-problem')?.value?.trim();
    const starter  = $('adm-code-starter')?.value||'';
    const criteria = $('adm-code-criteria')?.value?.trim();
    const lang     = $('adm-code-lang')?.value||'c';
    if(!problem)  return toast('warning','Enter the problem statement');
    if(!criteria) return toast('warning','Enter grading criteria');
    const expectedOutput = $('adm-code-expected-output')?.value?.trim()||'';
    Object.assign(base,{codeProblem:problem,codeStarter:starter,codeCriteria:criteria,codeLang:lang,codeExpectedOutput:expectedOutput});
  }
  if(type==='terminal'){
    const scenario = $('adm-term-scenario')?.value?.trim();
    const expected = $('adm-term-expected')?.value?.trim();
    const device   = $('adm-term-device')?.value||'router';
    if(!scenario) return toast('warning','Enter the scenario');
    if(!expected) return toast('warning','Enter expected commands');
    Object.assign(base,{termScenario:scenario,termExpected:expected,termDevice:device});
  }

  try {
    if(window._editingQuizId){
      await setDoc(doc(db,'quizzes',window._editingQuizId),base,{merge:true});
      toast('success','Quiz updated!');
    } else {
      await addDoc(collection(db,'quizzes'),base);
      toast('success','Quiz saved!');
    }
    window._editingQuizId=null;
    ['adm-quiz-title','adm-quiz-start','adm-quiz-end','adm-quiz-duration',
     'adm-code-problem','adm-code-starter','adm-code-criteria','adm-code-expected-output',
     'adm-term-scenario','adm-term-expected'].forEach(id=>{const e=$(id);if(e)e.value='';});
    window._qtype('mcq');
    // reset save button style
    const sb=$('adm-quiz-save-btn');
    if(sb){sb.innerHTML='<i class="fas fa-save"></i> Save Quiz';sb.style.background='';sb.style.borderColor='';sb.style.color='';}
    window.loadAdminQuizList?.();
  } catch(e){console.error(e);toast('error','Save failed: '+e.message);}
};

// ── Override editQuiz to handle code/terminal ──────
const _origEdit = window.editQuiz;
window.editQuiz = async function(quizId) {
  try {
    const snap = await getDoc(doc(db,'quizzes',quizId));
    if(!snap.exists()) return toast('error','Quiz not found');
    const q = snap.data();

    if(q.quizType!=='code' && q.quizType!=='terminal') return _origEdit?.(quizId);

    // Ensure form is patched
    patchAdminForm();

    // Scroll to form
    const formEl = $('adm-quiz-title');
    if(formEl) formEl.scrollIntoView({behavior:'smooth',block:'center'});

    // Switch type (shows correct panel)
    window._qtype(q.quizType);

    // Fill common fields
    setV('adm-quiz-title',    q.title);
    setV('adm-quiz-subject',  q.subject);
    setV('adm-quiz-duration', q.duration);
    setV('adm-quiz-start', q.startAt?new Date(q.startAt).toISOString().slice(0,16):'');
    setV('adm-quiz-end',   q.endAt  ?new Date(q.endAt  ).toISOString().slice(0,16):'');

    // Fill type-specific fields
    if(q.quizType==='code'){
      setV('adm-code-lang',     q.codeLang||'c');
      setV('adm-code-problem',  q.codeProblem||'');
      setV('adm-code-starter',  q.codeStarter||'');
      setV('adm-code-criteria', q.codeCriteria||'');
      setV('adm-code-expected-output', q.codeExpectedOutput||'');
    }
    if(q.quizType==='terminal'){
      setV('adm-term-device',   q.termDevice||'router');
      setV('adm-term-scenario', q.termScenario||'');
      setV('adm-term-expected', q.termExpected||'');
    }

    window._editingQuizId = quizId;

    // Change save button to Update
    const sb=$('adm-quiz-save-btn');
    if(sb){
      sb.innerHTML='💾 Update Quiz';
      sb.style.background='linear-gradient(135deg,rgba(255,204,0,0.22),rgba(255,204,0,0.1))';
      sb.style.borderColor='rgba(255,204,0,0.4)'; sb.style.color='#ffcc00';
    }
    toast('info','Quiz loaded for editing ✏️');
  } catch(e){ console.error(e); toast('error','Error: '+e.message); }
};

// =====================================================
//  PATCH quiz lobby cards for code/terminal
// =====================================================

const _origLoad = window.loadQuizSection;
window.loadQuizSection = async function() {
  await _origLoad?.();
  // Single patch after render — no extra Firestore fetch needed
  requestAnimationFrame(() => patchCards());
  // Retry once for admin auth
  setTimeout(() => patchCards(), 800);
};

async function patchCards() {
  try {
    // Use cached quizzes from loadQuizSection — no extra fetch!
    const cached = window._quizCache || [];
    if (cached.length === 0) return;
    cached.forEach(q=>{
      if(q.quizType!=='code'&&q.quizType!=='terminal') return;
      // Find card button — onclick now includes spinner code, use contains search
      let anchorBtn = document.querySelector(`[onclick*="startQuiz('${q.id}')"]`)
                   || document.querySelector(`[onclick*="showLeaderboardFromLobby('${q.id}'"]`);
      if(!anchorBtn) return;
      const btn = document.querySelector(`[onclick*="startQuiz('${q.id}')"]`);
      // walk up to the card container
      let card = anchorBtn.parentElement;
      for(let i=0;i<5;i++){ if(card?.style?.borderRadius?.includes('18px'))break; card=card?.parentElement; }
      if(!card) return;

      const isCode = q.quizType==='code';
      const c      = isCode?'0,200,100':'0,180,255';
      const hex    = isCode?'#00c864':'#00b4ff';
      const faIcon = isCode?'fa-code':'fa-terminal';
      const lbl    = isCode?`Code · ${({c:'C',cpp:'C++',python:'Python',java:'Java'}[q.codeLang]||'')}` :'CLI Task';

      card.style.borderColor = `rgba(${c},0.28)`;
      card.style.boxShadow   = `0 4px 20px rgba(${c},0.08)`;

      const accent = card.querySelector('[style*="height:2px"]');
      if(accent) accent.style.background=`linear-gradient(90deg,${hex},transparent)`;

      const corner = card.querySelector('[style*="opacity:0.07"]');
      if(corner) corner.style.background=hex;

      const qCountEl = card.querySelector('.fa-question-circle')?.parentElement;
      if(qCountEl) qCountEl.innerHTML=`<i class="fas ${faIcon}" style="color:${hex};opacity:0.9;margin-right:5px;"></i>${lbl}`;

      if(btn) btn.style.cssText += `background:linear-gradient(135deg,rgba(${c},0.28),rgba(${c},0.08)) !important;border-color:rgba(${c},0.55) !important;color:${hex} !important;box-shadow:0 0 18px rgba(${c},0.18);font-weight:800;letter-spacing:0.5px;`;
      const icon = btn?.querySelector('i');
      if(icon){ icon.className=''; icon.className=`fas ${isCode?'fa-laptop-code':'fa-terminal'} fa-fw`; }
      // Button text already correct from initial render — no override needed

      // Admin test button — always re-evaluate on each patchCards call
      // (admin auth may not be ready on first 250ms run)
      const existingTestBtn = card.querySelector('.quiz-test-btn');
      if (existingTestBtn) existingTestBtn.remove();
      if (_isAdmin()) {
        const testBtn = document.createElement('button');
        testBtn.className = 'quiz-test-btn';
        testBtn.style.cssText = `display:flex;align-items:center;justify-content:center;gap:6px;
            width:100%;padding:8px;margin-top:6px;
            background:linear-gradient(135deg,rgba(255,200,0,0.15),rgba(255,200,0,0.05));
            border:1px solid rgba(255,200,0,0.3);border-radius:10px;
            color:#ffcc00;font-size:0.72rem;font-weight:700;
            cursor:pointer;font-family:Poppins,sans-serif;`;
        testBtn.innerHTML = '<i class="fas fa-flask"></i> Test Quiz';
        testBtn.onclick = (e) => {
          e.stopPropagation();
          _testMode = true;
          toast('info', 'Test mode ON - results not saved');
          window.startQuiz(q.id);
        };
        anchorBtn.insertAdjacentElement('afterend', testBtn);
      }
    });
  } catch(e){ console.warn('patchCards:',e); }
}

// =====================================================
//  INTERCEPT startQuiz
// =====================================================

const _origStart = window.startQuiz;
window.startQuiz = async function(quizId) {
  const user = getUser();
  if(!user) return toast('warning','Please sign in first');
  try {
    const snap = await getDoc(doc(db,'quizzes',quizId));
    if(!snap.exists()) return _origStart?.(quizId);
    const qd = snap.data();
    if(qd.quizType==='code')     return startCodeQuiz(quizId,qd);
    if(qd.quizType==='terminal') return startTerminalQuiz(quizId,qd);
  } catch(e){ console.error(e); }
  return _origStart?.(quizId);
};

// =====================================================
//  CODE QUIZ — VS Code look
// =====================================================

let _cm=null, _codeQuizId=null, _codeQD=null;
const langMap  = {c:'text/x-csrc',cpp:'text/x-c++src',python:'python',java:'text/x-java'};
const langName = {c:'C',cpp:'C++',python:'Python',java:'Java'};
const langExt  = {c:'main.c',cpp:'main.cpp',python:'main.py',java:'Main.java'};

async function startCodeQuiz(quizId, qdata) {
  const user=getUser(); if(!user) return;
  if (!_testMode) {
    const rs = await getDocs(query(
      collection(db,'quizResponses'),
      where('userId','==',user.uid),
      where('quizId','==',quizId),
      limit(1)
    ));
    if(!rs.empty) return toast('info','You already completed this quiz');
  }

  _codeQuizId=quizId; _codeQD=qdata;
  // Clean up leftover buttons/state from previous quiz
  document.getElementById('code-back-btn')?.remove();
  document.getElementById('term-back-btn')?.remove();
  document.getElementById('code-quiz-submit-btn')?.remove();
  document.getElementById('run-output-panel')?.remove();
  document.getElementById('code-quiz-feedback') && (document.getElementById('code-quiz-feedback').innerHTML = '');
  window._codeSubmitting = false;
  window._codeQuizSubmitted = false;

  const lang    = qdata.codeLang||'c';
  const fname   = langExt[lang];
  const subName = window.SUBJECT_NAMES?.[qdata.subject]||qdata.subject||'';

  // ── Render header & content FIRST (before any await) ──
  $('quiz-take-header').innerHTML = `
    <div style="background:rgba(0,200,100,0.06);border:1px solid rgba(0,200,100,0.2);border-radius:14px;padding:16px 20px;margin-bottom:4px;">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:5px;">
        <span>💻</span>
        <div style="font-size:1.05rem;font-weight:800;color:#fff;">${esc(qdata.title)}</div>
        <span style="padding:3px 10px;border-radius:20px;background:rgba(0,200,100,0.15);border:1px solid rgba(0,200,100,0.3);font-size:0.68rem;font-weight:700;color:#00c864;">${langName[lang]}</span>
      </div>
      <div style="font-size:0.78rem;color:rgba(255,255,255,0.38);">${subName} · Code Challenge</div>
    </div>`;

  // ── Problem statement + editor HTML (before showing UI) ──
  $('quiz-questions-area').innerHTML = `
    <div style="background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.07);border-radius:14px;padding:18px;margin-bottom:14px;">
      <div style="font-size:0.68rem;font-weight:700;color:#00c864;letter-spacing:1.5px;margin-bottom:10px;">📋 PROBLEM STATEMENT</div>
      <div style="font-size:0.87rem;color:rgba(255,255,255,0.78);line-height:1.8;white-space:pre-wrap;">${esc(qdata.codeProblem)}</div>
    </div>

    <!-- ===== VS CODE EDITOR ===== -->
    <div id="vscode-wrap" style="border-radius:10px;overflow:hidden;border:1px solid #333;box-shadow:0 8px 32px rgba(0,0,0,0.6);margin-bottom:14px;">

      <!-- Title bar -->
      <div style="background:#323233;padding:0;display:flex;align-items:center;">
        <div style="display:flex;gap:0;">
          <!-- active tab -->
          <div style="
            display:flex;align-items:center;gap:7px;padding:8px 16px;
            background:#1e1e1e;border-top:1px solid #007acc;border-right:1px solid #333;
            font-size:0.75rem;color:#ccc;font-family:'Segoe UI',sans-serif;white-space:nowrap;min-width:120px;">
            <i class="fas fa-file-code" style="color:#75beff;font-size:0.7rem;"></i>
            ${fname}
            <button onclick="window._resetCode()" title="Reset to starter code"
              style="margin-left:4px;background:none;border:none;color:rgba(255,255,255,0.25);
                     cursor:pointer;font-size:0.65rem;padding:0 2px;line-height:1;" >⟳</button>
          </div>
        </div>
        <!-- window controls (cosmetic) -->
        <div style="margin-left:auto;display:flex;gap:0;">
          <div style="width:46px;height:30px;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,0.5);font-size:0.7rem;cursor:default;">─</div>
          <div style="width:46px;height:30px;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,0.5);font-size:0.7rem;cursor:default;">▭</div>
          <div style="width:46px;height:30px;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,0.5);font-size:0.7rem;cursor:default;">✕</div>
        </div>
      </div>

      <!-- Editor area -->
      <div class="vscode-editor-wrap">
        <textarea id="code-quiz-editor"></textarea>
      </div>

       <!-- Run bar -->
      <div style="background:#2d2d2d;border-top:1px solid #1a1a1a;padding:5px 12px;display:flex;align-items:center;gap:8px;">
        <button id="run-code-btn" onclick="window._runCodePreview()"
          style="display:flex;align-items:center;gap:6px;padding:4px 14px;background:rgba(0,200,100,0.15);border:1px solid rgba(0,200,100,0.35);border-radius:6px;color:#00c864;font-size:0.72rem;font-weight:700;cursor:pointer;font-family:'Segoe UI',sans-serif;">
          <i class="fas fa-play" style="font-size:0.6rem;"></i> Run
        </button>
        <span style="font-size:0.68rem;color:rgba(255,255,255,0.2);">Run to check output before submitting</span>
        <div id="run-status" style="margin-left:auto;font-size:0.65rem;color:rgba(255,255,255,0.25);"></div>
      </div>
     <!-- Status bar -->
      <div id="vscode-statusbar"
        style="background:#007acc;display:flex;align-items:center;padding:0 10px;height:22px;gap:14px;font-family:'Segoe UI',monospace;font-size:0.65rem;color:rgba(255,255,255,0.85);">
        <span>⎇ main</span>
        <span style="margin-left:auto;" id="cm-position">Ln 1, Col 1</span>
        <span>${langName[lang]}</span>
        <span>UTF-8</span>
        <span>CRLF</span>
        <span style="color:#4ec9b0;">●</span>
      </div>
    </div>

    <div id="code-quiz-feedback"></div>`;

  // Hide default submit, add ours
  const defBtn=$('quiz-submit-btn'); if(defBtn) defBtn.style.display='none';
  // Remove ALL leftover buttons from any previous quiz
  ['term-quiz-submit-btn','code-quiz-submit-btn','term-back-btn','code-back-btn'].forEach(id=>{const el=document.getElementById(id);if(el)el.remove();});
  rmEl('code-quiz-submit-btn');
  const btn=mkBtn('code-quiz-submit-btn','0,200,100',
    '<i class="fas fa-paper-plane"></i> Submit Code', submitCodeQuiz);
  $('quiz-questions-area').after(btn);

  // ── NOW show the UI (content already rendered, no blank flash) ──
  showTakeUI();

  // Show test mode banner
  if (_testMode) {
    const existing = $('test-mode-banner'); if(existing) existing.remove();
    const banner = document.createElement('div');
    banner.id = 'test-mode-banner';
    banner.style.cssText = 'background:rgba(255,200,0,0.1);border:1px solid rgba(255,200,0,0.3);border-radius:10px;padding:8px 14px;margin-bottom:12px;display:flex;align-items:center;gap:8px;font-size:0.75rem;color:#ffcc00;font-weight:700;';
    banner.innerHTML = '<i class="fas fa-flask"></i> ADMIN TEST MODE - Results not saved to database. Retry as many times as you want.';
    $('quiz-take-header')?.insertAdjacentElement('beforebegin', banner);
  }

  // ── Load CodeMirror in background (editor activates after load) ──
  loadCM().then(() => {
  // Init CodeMirror
  setTimeout(()=>{
    const ta=$('code-quiz-editor'); if(!ta||!window.CodeMirror) return;
    _cm = window.CodeMirror.fromTextArea(ta, {
      mode: langMap[lang]||'text/x-csrc',
      theme: 'vscode',
      lineNumbers: true,
      indentUnit: 4, tabSize: 4, indentWithTabs: true,
      lineWrapping: false, autofocus: true,
      matchBrackets: true,
      autoCloseBrackets: true,
      styleActiveLine: true,
      extraKeys: { Tab: cm => cm.replaceSelection('    ') }
    });
    _cm.setValue(qdata.codeStarter||'');
    _cm.getWrapperElement().style.cssText = 'min-height:280px;max-height:520px;overflow:auto;';

    // Update status bar cursor position
    _cm.on('cursorActivity', ()=>{
      const c = _cm.getCursor();
      const el = $('cm-position');
      if(el) el.textContent = `Ln ${c.line+1}, Col ${c.ch+1}`;
    });
    // Ctrl+Enter to run (inside setTimeout so _cm is ready)
    _cm.addKeyMap({'Ctrl-Enter': () => window._runCodePreview()});
  }, 150);
  }); // end loadCM().then

  window._resetCode = ()=> _cm?.setValue(_codeQD?.codeStarter||'');

  // Run Code button handler
  window._runCodePreview = async () => {
    const runBtn = $('run-code-btn');
    const runStatus = $('run-status');
    const output = $('run-output-panel');
    if (runBtn) { runBtn.disabled=true; runBtn.innerHTML='<i class="fas fa-spinner fa-spin" style="font-size:0.6rem;"></i> Running...'; }
    if (runStatus) runStatus.textContent = '';
    const code = _cm?.getValue()||'';
    const res = await runCode(code, _codeQD?.codeLang||'cpp');
    if (runBtn) { runBtn.disabled=false; runBtn.innerHTML='<i class="fas fa-play" style="font-size:0.6rem;"></i> Run'; }
    // Show output panel below editor
    let panel = $('run-output-panel');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'run-output-panel';
      $('vscode-wrap')?.insertAdjacentElement('afterend', panel);
    }
    if (res.compile_err) {
      panel.innerHTML = `<div style='background:rgba(255,40,40,0.07);border:1px solid rgba(255,40,40,0.2);border-radius:10px;padding:12px 14px;font-family:monospace;font-size:0.73rem;margin-bottom:10px;'>
        <div style='color:#ff5555;font-weight:700;margin-bottom:6px;font-size:0.65rem;letter-spacing:1px;'>🔴 COMPILE ERROR</div>
        <pre style='color:#ff9999;white-space:pre-wrap;margin:0;'>${esc(res.compile_err.slice(0,600))}</pre></div>`;
      if (runStatus) runStatus.innerHTML = '<span style="color:#ff5555;">Compile error</span>';
    } else if (res.status_id === 11 || res.status_id === 12) {
      panel.innerHTML = `<div style='background:rgba(255,120,0,0.07);border:1px solid rgba(255,120,0,0.2);border-radius:10px;padding:12px 14px;font-family:monospace;font-size:0.73rem;margin-bottom:10px;'>
        <div style='color:#ff9944;font-weight:700;margin-bottom:6px;font-size:0.65rem;letter-spacing:1px;'>⚠️ RUNTIME ERROR</div>
        <pre style='color:#ffcc88;white-space:pre-wrap;margin:0;'>${esc((res.stderr||res.status).slice(0,400))}</pre></div>`;
      if (runStatus) runStatus.innerHTML = '<span style="color:#ff9944;">Runtime error</span>';
    } else {
      const statusColor = res.status_id===3?'#00c864':'#ffcc00';
      const statusLabel = res.status_id===3 ? 'Ran OK ✓' : res.status;
      panel.innerHTML = `<div style='background:rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:12px 14px;font-family:monospace;font-size:0.73rem;margin-bottom:10px;'>
        <div style='display:flex;justify-content:space-between;margin-bottom:6px;'>
          <span style='color:rgba(255,255,255,0.3);font-size:0.6rem;letter-spacing:1px;'>OUTPUT</span>
          <span style='color:${statusColor};font-size:0.6rem;'>${statusLabel} | ${res.time}s</span></div>
        <pre style='color:#a8ff80;white-space:pre-wrap;margin:0;min-height:20px;'>${esc(res.stdout||'(no output)')}</pre>
        ${res.stderr ? `<div style='margin-top:8px;border-top:1px solid rgba(255,255,255,0.05);padding-top:6px;color:#ff9944;font-size:0.68rem;'>${esc(res.stderr.slice(0,200))}</div>` : ''}
        </div>`;
      if (runStatus) runStatus.innerHTML = `<span style='color:${statusColor};'>${statusLabel}</span>`;
    }
  };

  startTimer(qdata.duration, ()=>submitCodeQuiz(true), '_codeTimer');
}

async function submitCodeQuiz(auto=false) {
  if (window._codeSubmitting) return;
  window._codeSubmitting = true;
  if(!auto){
    const r=await Swal.fire({
      title:'<span style="color:#00c864;">Submit Code?</span>',
      html:'<p style="color:rgba(255,255,255,0.6);font-size:0.85rem;">The AI will review your solution.</p>',
      background:'#0a0a0a',color:'#fff',showCancelButton:true,
      confirmButtonText:'Submit',cancelButtonText:'Keep Working',confirmButtonColor:'#00c864'
    });
    if(!r.isConfirmed) return;
  }
  clearInterval(window._codeTimer);

  const code = _cm?.getValue()||'';
  const btn=$('code-quiz-submit-btn');
  if(btn){btn.disabled=true;btn.innerHTML='<i class="fas fa-check-circle"></i> Grading...';}
  const fb=$('code-quiz-feedback');

  let score=0, result={};
  if(fb) fb.innerHTML = `<div style='padding:14px;text-align:center;color:rgba(255,255,255,0.4);font-size:0.82rem;'><i class='fas fa-cog fa-spin' style='margin-right:6px;'></i>Running & grading your code...</div>`;
  try {
    // Run code on Judge0 + smart local grading
    result = await gradeWithExecution(
      code,
      _codeQD.codeLang,
      _codeQD.codeProblem,
      _codeQD.codeCriteria,
      _codeQD.codeExpectedOutput
    );
    score = result.score||0;

    const c     = score>=80?'0,200,100':score>=50?'245,158,11':'255,68,68';
    const emoji = score>=80?'🎉':score>=50?'⚠️':'❌';

    if(fb) fb.innerHTML=`
      <div style="background:rgba(0,0,0,0.5);border:1px solid rgba(${c},0.3);border-radius:14px;padding:18px;margin-top:4px;">
        <div style="display:flex;align-items:center;gap:12px;padding-bottom:14px;margin-bottom:14px;border-bottom:1px solid rgba(255,255,255,0.07);">
          <div style="font-size:2.2rem;">${emoji}</div>
          <div style="flex:1;">
            <div style="font-size:1rem;font-weight:800;color:#fff;margin-bottom:2px;">${result.passed?'Passed ✓':'Not Passed'}</div>
            <div style="font-size:0.78rem;color:rgba(255,255,255,0.45);">${esc(result.summary||'')}</div>
          </div>
          <div style="text-align:center;background:rgba(${c},0.12);border:1px solid rgba(${c},0.3);border-radius:12px;padding:10px 16px;">
            <div style="font-size:1.8rem;font-weight:900;color:rgb(${c});">${score}</div>
            <div style="font-size:0.6rem;color:rgba(255,255,255,0.3);">/ 100</div>
          </div>
        </div>
        ${rows([['⚙️ Correctness',result.correctness],['⚡ Efficiency',result.efficiency],['🎨 Code Style',result.style]])}
        ${list('🐛 ISSUES FOUND',result.issues,'255,68,68','ff6666','•')}
        ${list('💡 SUGGESTIONS',result.suggestions,'0,200,100','00c864','→')}
        
        ${result.execResult ? `
        <div style='margin-top:14px;border-top:1px solid rgba(255,255,255,0.06);padding-top:12px;'>
          <div style='font-size:0.64rem;font-weight:700;color:rgba(255,255,255,0.28);letter-spacing:1px;margin-bottom:6px;'>&#9654; EXECUTION RESULT</div>
          ${result.execResult.compile_err ? `
            <div style='background:rgba(255,50,50,0.08);border:1px solid rgba(255,50,50,0.2);border-radius:8px;padding:10px;font-family:monospace;font-size:0.72rem;color:#ff8080;white-space:pre-wrap;'>
              <div style='font-size:0.62rem;font-weight:700;color:#ff6666;margin-bottom:5px;'>COMPILE ERROR</div>
              ${esc(result.execResult.compile_err.slice(0,400))}
            </div>` : ''}
          ${result.execResult.stdout && !result.execResult.compile_err ? `
            <div style='background:rgba(0,0,0,0.4);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:10px;font-family:monospace;font-size:0.75rem;color:#a8ff80;white-space:pre-wrap;'>
              <div style='font-size:0.6rem;color:rgba(255,255,255,0.25);margin-bottom:4px;'>stdout</div>
              ${esc(result.execResult.stdout.slice(0,300))}
            </div>` : ''}
          ${result.execResult.stderr && !result.execResult.compile_err ? `
            <div style='background:rgba(255,100,0,0.06);border:1px solid rgba(255,100,0,0.15);border-radius:8px;padding:10px;font-family:monospace;font-size:0.72rem;color:#ffaa60;white-space:pre-wrap;margin-top:6px;'>
              <div style='font-size:0.6rem;color:rgba(255,150,60,0.6);margin-bottom:4px;'>stderr</div>
              ${esc(result.execResult.stderr.slice(0,200))}
            </div>` : ''}
          <div style='font-size:0.62rem;color:rgba(255,255,255,0.2);margin-top:6px;'>
            Status: ${result.execResult.status} | Time: ${result.execResult.time}s | Memory: ${result.execResult.memory}KB
          </div>
        </div>` : ''}
      </div>`;
  } catch(e){
    console.error('AI eval:',e);
    if(fb) fb.innerHTML=errBox('AI evaluation failed. Please try again.');
    if(btn){btn.disabled=false;btn.innerHTML='<i class="fas fa-paper-plane"></i> Submit Code';}
    return;
  }

  if (!_testMode) {
    const user=getUser();
    // ── حساب الوقت المستغرق فعلياً ──
    const _codeDeadline = parseInt(localStorage.getItem('_codeQuizDeadline__codeTimer')) || 0;
    const _codeStartedAt = _codeDeadline - ((_codeQD?.duration || 0) * 60000);
    const timeTaken = _codeDeadline ? Math.round((Date.now() - _codeStartedAt) / 1000) : 0;
    if(user) addDoc(collection(db,'quizResponses'),{
      quizId:_codeQuizId, userId:user.uid,
      userName:user.displayName||'', userEmail:user.email||'', userPhoto:user.photoURL||'',
      quizType:'code', code, score, total:100, timeTaken, submittedAt:Date.now(),
      gradeDetails: {
        issues:      result.issues      || [],
        suggestions: result.suggestions || [],
        summary:     result.summary     || '',
        correctness: result.correctness || '',
        efficiency:  result.efficiency  || '',
        style:       result.style       || '',
      },
    }).catch(console.warn);
    if(btn){btn.disabled=true;btn.innerHTML='✓ Submitted';btn.style.opacity='0.5';}
    clearTimerStorage('_codeTimer');
    window._codeQuizSubmitted = true;
    window._codeSubmitting = false;
    showCodeBackButton();
  } else {
    // Test mode: change submit button to "Try Again" — clicking resets editor & feedback
    if(btn){
      btn.disabled=false;
      btn.innerHTML='<i class="fas fa-redo"></i> Try Again';
      btn.style.background='linear-gradient(135deg,rgba(255,200,0,0.22),rgba(255,200,0,0.1))';
      btn.style.borderColor='rgba(255,200,0,0.45)';
      btn.style.color='#ffcc00';
      // Override onclick: reset editor instead of re-submitting
      btn.onclick = () => {
        // Clear feedback panel
        const fb = $('code-quiz-feedback');
        if(fb) fb.innerHTML = '';
        // Clear run output panel
        const rp = $('run-output-panel');
        if(rp) rp.remove();
        // Reset run status
        const rs = $('run-status');
        if(rs) rs.textContent = '';
        // Restore submit button
        btn.innerHTML='<i class="fas fa-paper-plane"></i> Submit Code';
        btn.style.background='';
        btn.style.borderColor='';
        btn.style.color='';
        btn.onclick = submitCodeQuiz;
        // Remove back button so it can be re-added after next submit
        $('code-back-btn')?.remove();
        window._codeSubmitting = false;
        // Scroll editor into view
        $('vscode-wrap')?.scrollIntoView({behavior:'smooth', block:'center'});
        _cm?.focus();
        toast('info', 'Test mode: edit and resubmit');
      };
    }
    showCodeBackButton();
    toast('info','Test mode: not saved to database');
  }
}

function showCodeBackButton() {
  // Remove any existing back buttons first (prevent duplicates)
  $('code-back-btn')?.remove();
  $('term-back-btn')?.remove();
  const b = document.createElement('button');
  b.id = 'code-back-btn';
  b.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:14px;margin-top:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);border-radius:14px;color:rgba(255,255,255,0.5);font-size:0.9rem;font-weight:600;cursor:pointer;font-family:Poppins,sans-serif;transition:all 0.2s;';
  b.innerHTML = '<i class="fas fa-arrow-left"></i> Back to Quizzes';
  b.onmouseenter = () => { b.style.color='#fff'; b.style.borderColor='rgba(255,255,255,0.3)'; };
  b.onmouseleave = () => { b.style.color='rgba(255,255,255,0.5)'; b.style.borderColor='rgba(255,255,255,0.1)'; };
  b.onclick = () => {
    clearInterval(window._codeTimer);
    clearTimerStorage('_codeTimer');
    _testMode = false;
    window._codeQuizSubmitted = false;
    window._codeSubmitting = false;
    const lobby=$('quiz-lobby'), take=$('quiz-take-ui');
    if(take)  take.style.display='none';
    if(lobby) lobby.style.display='block';
    window.loadQuizSection?.();
  };
  const submitBtn = $('code-quiz-submit-btn');
  if(submitBtn) submitBtn.insertAdjacentElement('afterend', b);
}

// =====================================================
//  TERMINAL QUIZ — authentic Cisco Packet Tracer look
// =====================================================

let _S=null, _termQuizId=null, _termQD=null, _hist=[];

async function startTerminalQuiz(quizId, qdata) {
  const user=getUser(); if(!user) return;
  if (!_testMode) {
    const rs = await getDocs(query(
      collection(db,'quizResponses'),
      where('userId','==',user.uid),
      where('quizId','==',quizId),
      limit(1)
    ));
    if(!rs.empty) return toast('info','You already completed this quiz');
  }

  _termQuizId=quizId; _termQD=qdata; _hist=[]; _S=initCisco(qdata.termDevice||'router');
  // Clean up leftover buttons/state from previous quiz
  document.getElementById('term-back-btn')?.remove();
  document.getElementById('code-back-btn')?.remove();
  document.getElementById('term-feedback')?.remove();
  document.getElementById('test-mode-banner')?.remove();
  window._termSubmitting = false;
  window._codeQuizSubmitted = false;
  // Show UI immediately 
  showTakeUI();

  const subName = window.SUBJECT_NAMES?.[qdata.subject]||qdata.subject||'';
  const isSwitch = qdata.termDevice==='switch';
  const devName  = isSwitch?'Catalyst 2960':'Cisco 2911';

  $('quiz-take-header').innerHTML=`
    <div style="background:rgba(0,180,255,0.06);border:1px solid rgba(0,180,255,0.2);border-radius:14px;padding:16px 20px;">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
        <span>🌐</span>
        <div style="font-size:1.05rem;font-weight:800;color:#fff;">${esc(qdata.title)}</div>
        <span style="padding:3px 10px;border-radius:20px;background:rgba(0,180,255,0.15);border:1px solid rgba(0,180,255,0.3);font-size:0.68rem;font-weight:700;color:#00b4ff;">
          ${isSwitch?'SWITCH':'ROUTER'}
        </span>
      </div>
      <div style="font-size:0.78rem;color:rgba(255,255,255,0.35);margin-bottom:10px;">${subName} · Network CLI</div>
      <div style="background:rgba(255,200,50,0.06);border:1px solid rgba(255,200,50,0.16);border-radius:10px;padding:11px 14px;">
        <div style="font-size:0.67rem;font-weight:700;color:#ffc832;letter-spacing:1.5px;margin-bottom:5px;">📋 YOUR TASK</div>
        <div style="font-size:0.83rem;color:rgba(255,255,255,0.72);line-height:1.7;white-space:pre-wrap;">${esc(qdata.termScenario)}</div>
      </div>
    </div>`;

  // ── Packet Tracer–style terminal ───────────────────
  $('quiz-questions-area').innerHTML=`
    <!-- Cisco terminal window -->
    <div style="border-radius:8px;overflow:hidden;border:1px solid #2a2a2a;box-shadow:0 12px 40px rgba(0,0,0,0.8);font-family:'Courier New',Courier,monospace;margin-bottom:4px;">

      <!-- Window chrome bar (dark grey like PT) -->
      <div style="background:#2d2d2d;padding:7px 12px;display:flex;align-items:center;gap:8px;border-bottom:1px solid #1a1a1a;">
        <div style="width:12px;height:12px;border-radius:50%;background:#ff5f57;box-shadow:0 0 4px rgba(255,95,87,0.5);"></div>
        <div style="width:12px;height:12px;border-radius:50%;background:#ffbd2e;box-shadow:0 0 4px rgba(255,189,46,0.4);"></div>
        <div style="width:12px;height:12px;border-radius:50%;background:#28c840;box-shadow:0 0 4px rgba(40,200,64,0.4);"></div>
        <div style="margin-left:10px;font-size:0.72rem;color:rgba(255,255,255,0.35);font-family:'Segoe UI',sans-serif;letter-spacing:0.5px;">
          IOS Terminal — ${devName}
        </div>
        <div style="margin-left:auto;display:flex;gap:6px;align-items:center;">
          <span style="font-size:0.62rem;color:rgba(0,255,100,0.5);background:rgba(0,255,100,0.07);padding:2px 8px;border-radius:4px;border:1px solid rgba(0,255,100,0.12);">
            ● connected
          </span>
          <button onclick="$('term-output').innerHTML=''"
            style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);
                   color:rgba(255,255,255,0.3);padding:2px 9px;border-radius:4px;
                   cursor:pointer;font-size:0.62rem;font-family:inherit;">clear</button>
        </div>
      </div>

      <!-- Output area (black background, green text like real IOS) -->
      <div id="term-output"
        style="background:#0c0c0c;padding:12px 16px;min-height:260px;max-height:400px;
               overflow-y:auto;font-size:13px;line-height:1.5;color:#d4ffdc;
               cursor:text;user-select:text;"
        onclick="$('term-input').focus()">
      </div>

      <!-- Input row -->
      <div style="background:#0c0c0c;display:flex;align-items:center;padding:6px 16px 10px;border-top:1px solid #1c1c1c;">
        <span id="term-prompt" style="color:#00e676;white-space:nowrap;font-size:13px;margin-right:4px;font-weight:bold;">${prompt_(_S)}</span>
        <input id="term-input" autocomplete="off" spellcheck="false"
          style="flex:1;background:transparent;border:none;outline:none;
                 color:#d4ffdc;font-family:'Courier New',Courier,monospace;
                 font-size:13px;caret-color:#00e676;"
          placeholder=""/>
      </div>
    </div>`;

  // Boot sequence
  tPrint('');
  tPrint(`  Cisco IOS Software, Version 15.2(4)M7, RELEASE SOFTWARE (fc4)`);
  tPrint(`  Technical Support: http://www.cisco.com/techsupport`);
  tPrint(`  Device: ${devName} | Type ? or help for available commands`);
  tPrint('');

  const inp=$('term-input');
  let hidx=-1;
  inp.addEventListener('keydown', e=>{
    if(e.key==='Enter'){
      const cmd=inp.value; inp.value=''; hidx=-1;
      if(cmd.trim()) _hist.unshift(cmd);
      runCmd(cmd);
    } else if(e.key==='ArrowUp'){
      if(hidx<_hist.length-1){hidx++;inp.value=_hist[hidx]||'';} e.preventDefault();
    } else if(e.key==='ArrowDown'){
      if(hidx>0){hidx--;inp.value=_hist[hidx]||'';}else{hidx=-1;inp.value='';} e.preventDefault();
    } else if(e.key==='Tab'){
      e.preventDefault();
      const cur = inp.value;
      const m = tabComp(cur.trim(), _S);
      if (m.length === 1) {
        // Single match: auto-complete fully
        inp.value = m[0];
        // Add trailing space if command takes an argument (ends with space in pool)
        if (!inp.value.endsWith(' ')) inp.value += ' ';
        inp.value = inp.value.trimEnd(); // remove if not needed
      } else if (m.length > 1) {
        // Find longest common prefix to auto-complete as far as possible
        let prefix = m[0];
        for (let i = 1; i < m.length; i++) {
          while (!m[i].toLowerCase().startsWith(prefix.toLowerCase()) && prefix.length > 0) {
            prefix = prefix.slice(0, -1);
          }
        }
        if (prefix.length > cur.trim().length) {
          inp.value = prefix;
        } else {
          // Show all options in a formatted table
          tPrint(prompt_(_S) + cur);
          const cols = 3;
          const sorted = [...m].sort();
          for (let i = 0; i < sorted.length; i += cols) {
            const row = sorted.slice(i, i + cols).map(s => s.padEnd(28)).join('');
            tPrint('  ' + row.trimEnd(), '#aaaaaa');
          }
        }
      } else {
        // No match
        tPrint(prompt_(_S) + cur);
        tPrint('% Unrecognized command', '#ff7043');
      }
    } else if(e.key==='?'){
      e.preventDefault();
      const cur = inp.value.trim();
      tPrint(prompt_(_S) + (cur ? cur + ' ?' : '?'));
      if (cur) {
        // Contextual: show completions for what's already typed
        const m = tabComp(cur, _S);
        if (m.length > 0) {
          m.forEach(c => {
            const parts = c.trim().split(/\s+/);
            const cmd = parts[0].padEnd(26);
            tPrint('  ' + cmd, '#aaaaaa');
          });
        } else {
          tPrint('  % No completions available', '#ff7043');
        }
      } else {
        // Full help for current mode
        helpLines(_S).forEach(l => tPrint(l, '#aaaaaa'));
      }
      // Keep the input text intact (real IOS behavior)
      inp.value = cur;
    }
  });
  inp.focus();

  const defBtn=$('quiz-submit-btn'); if(defBtn) defBtn.style.display='none';
  // Remove ALL leftover buttons from any previous quiz
  ['term-quiz-submit-btn','code-quiz-submit-btn','term-back-btn','code-back-btn'].forEach(id=>{const el=document.getElementById(id);if(el)el.remove();});
  rmEl('term-quiz-submit-btn');
  const btn=mkBtn('term-quiz-submit-btn','0,180,255',
    '<i class="fas fa-paper-plane"></i> Submit Configuration', submitTerminalQuiz);
  btn.style.marginTop='16px';
  $('quiz-questions-area').after(btn);

  startTimer(qdata.duration, ()=>submitTerminalQuiz(true), '_termTimer');
}

async function submitTerminalQuiz(auto=false) {
  if (window._termSubmitting) return;
  window._termSubmitting = true;
  if(!auto){
    const r=await Swal.fire({
      title:'<span style="color:#00b4ff;">Submit Configuration?</span>',
      html:'<p style="color:rgba(255,255,255,0.6);font-size:0.85rem;">AI will evaluate your terminal session.</p>',
      background:'#0a0a0a',color:'#fff',showCancelButton:true,
      confirmButtonText:'Submit',cancelButtonText:'Keep Configuring',confirmButtonColor:'#00b4ff'
    });
    if(!r.isConfirmed) return;
  }
  clearInterval(window._termTimer);

  const btn=$('term-quiz-submit-btn');
    if(btn){btn.disabled=true;btn.innerHTML='<i class="fas fa-check-circle"></i> Checking...';}

  const sessionLog=_S.runningConfig.join('\n');
  const qa=$('quiz-questions-area');
  if(qa) qa.insertAdjacentHTML('beforeend','<div id="term-feedback"></div>');

  let score=0;
  try {
    // Local grading - no external API needed
    const result = localGradeTerminal(
      sessionLog,
      _termQD.termScenario,
      _termQD.termExpected
    );
    score = result.score||0;
    const c=score>=80?'0,200,100':score>=50?'245,158,11':'255,68,68';
    const emoji=score>=80?'🎉':score>=50?'⚠️':'❌';

    const fb=$('term-feedback');
    if(fb) fb.innerHTML=`
      <div style="background:rgba(0,0,0,0.5);border:1px solid rgba(${c},0.3);border-radius:14px;padding:18px;">
        <div style="display:flex;align-items:center;gap:12px;padding-bottom:14px;margin-bottom:14px;border-bottom:1px solid rgba(255,255,255,0.07);">
          <div style="font-size:2.2rem;">${emoji}</div>
          <div style="flex:1;">
            <div style="font-size:1rem;font-weight:800;color:#fff;margin-bottom:2px;">${result.passed?'Configuration Accepted ✓':'Not Accepted'}</div>
            <div style="font-size:0.78rem;color:rgba(255,255,255,0.45);">${esc(result.summary||'')}</div>
          </div>
          <div style="text-align:center;background:rgba(${c},0.12);border:1px solid rgba(${c},0.3);border-radius:12px;padding:10px 16px;">
            <div style="font-size:1.8rem;font-weight:900;color:rgb(${c});">${score}</div>
            <div style="font-size:0.6rem;color:rgba(255,255,255,0.3);">/ 100</div>
          </div>
        </div>
        ${list('✅ DONE CORRECTLY',result.configured_correctly,'0,200,100','00c864','✓')}
        ${list('❌ MISSING / WRONG',result.missing,'255,68,68','ff6666','✗')}
        ${list('💡 TIPS',result.suggestions,'0,180,255','00b4ff','→')}
      </div>`;
  } catch(e){
    console.error(e);
    const fb=$('term-feedback'); if(fb) fb.innerHTML=errBox('AI evaluation failed.');
    if(btn){btn.disabled=false;btn.innerHTML='<i class="fas fa-paper-plane"></i> Submit Configuration';}
    return;
  }

  if (!_testMode) {
    const user=getUser();
    // ── حساب الوقت المستغرق فعلياً ──
    const _termDeadline = parseInt(localStorage.getItem('_codeQuizDeadline__termTimer')) || 0;
    const _termStartedAt = _termDeadline - ((_termQD?.duration || 0) * 60000);
    const timeTaken = _termDeadline ? Math.round((Date.now() - _termStartedAt) / 1000) : 0;
    if(user) addDoc(collection(db,'quizResponses'),{
      quizId:_termQuizId,userId:user.uid,
      userName:user.displayName||'',userEmail:user.email||'',userPhoto:user.photoURL||'',
      quizType:'terminal',sessionLog,score,total:100,timeTaken,submittedAt:Date.now(),
    }).catch(console.warn);
    if(btn){btn.disabled=true;btn.innerHTML='✓ Submitted';btn.style.opacity='0.5';}
    clearTimerStorage('_termTimer');
    window._codeQuizSubmitted = true;
    window._termSubmitting = false;
  } else {
    if(btn){
      btn.disabled=false;
      btn.innerHTML='<i class="fas fa-redo"></i> Try Again';
      btn.style.background='linear-gradient(135deg,rgba(255,200,0,0.22),rgba(255,200,0,0.1))';
      btn.style.borderColor='rgba(255,200,0,0.45)';
      btn.style.color='#ffcc00';
      // Override onclick: reset terminal instead of re-submitting
      btn.onclick = () => {
        // Clear feedback
        const fb = $('term-feedback');
        if(fb) fb.remove();
        // Clear terminal output
        const out = $('term-output');
        if(out) out.innerHTML = '';
        // Reset running config
        _S.runningConfig = [];
        // Restore submit button
        btn.innerHTML='<i class="fas fa-paper-plane"></i> Submit Configuration';
        btn.style.background='';
        btn.style.borderColor='';
        btn.style.color='';
        btn.onclick = submitTerminalQuiz;
        // Remove back button
        $('term-back-btn')?.remove();
        // Re-print boot sequence
        tPrint('');
        tPrint('  Cisco IOS — Terminal reset. Ready for new configuration.');
        tPrint('');
        // Refocus input
        $('term-input')?.focus();
        toast('info', 'Test mode: terminal reset, try again');
      };
    }
    toast('info','Test mode: not saved to database');
  }
  window._termSubmitting = false;
  // Back button for terminal quiz
  setTimeout(() => {
    // Remove any existing back buttons first (prevent duplicates)
    $('term-back-btn')?.remove();
    $('code-back-btn')?.remove();
    const b = document.createElement('button');
    b.id = 'term-back-btn';
    b.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:14px;margin-top:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);border-radius:14px;color:rgba(255,255,255,0.5);font-size:0.9rem;font-weight:600;cursor:pointer;font-family:Poppins,sans-serif;transition:all 0.2s;';
    b.innerHTML = '<i class="fas fa-arrow-left"></i> Back to Quizzes';
    b.onmouseenter = () => { b.style.color='#fff'; b.style.borderColor='rgba(255,255,255,0.3)'; };
    b.onmouseleave = () => { b.style.color='rgba(255,255,255,0.5)'; b.style.borderColor='rgba(255,255,255,0.1)'; };
    b.onclick = () => {
      clearInterval(window._termTimer);
      clearTimerStorage('_termTimer');
      _testMode = false;
      window._codeQuizSubmitted = false;
      window._termSubmitting = false;
      const lobby=$('quiz-lobby'), take=$('quiz-take-ui');
      if(take)  take.style.display='none';
      if(lobby) lobby.style.display='block';
      window.loadQuizSection?.();
    };
    $('term-quiz-submit-btn')?.insertAdjacentElement('afterend', b);
  }, 300);
}
// =====================================================
//  CISCO IOS ENGINE
// =====================================================

function initCisco(device){return{device,mode:'user',hostname:device==='switch'?'Switch':'Router',enablePassword:'',secretPassword:'',interfaces:{},vlans:{},routes:[],bannerMotd:'',lines:{},runningConfig:[],_ci:null,_cl:null};}
function prompt_(s){const h=s.hostname;if(s.mode==='user')return h+'>';if(s.mode==='enable')return h+'#';if(s.mode==='config')return h+'(config)#';if(s.mode==='interface')return h+'(config-if)#';if(s.mode==='line')return h+'(config-line)#';return h+'#';}

function tPrint(text,color){
  const out=$('term-output'); if(!out) return;
  const d=document.createElement('div');
  d.style.cssText=`white-space:pre;margin:0;padding:0;${color?'color:'+color+';':''}`;
  d.textContent=text; out.appendChild(d); out.scrollTop=out.scrollHeight;
}

function runCmd(raw){
  tPrint(prompt_(_S)+raw, '#e0e0e0');
  const cmd=raw.trim(); if(!cmd)return;
  _S.runningConfig.push(cmd);
  const out=ios(cmd,_S);
  (out.lines||[]).forEach(l=>{
    const col = l.startsWith('%')?'#ff7043': l.startsWith('%LINK')||l.startsWith('%LINE')?'#ffcc02':'#d4ffdc';
    tPrint(l, l===''?'':col);
  });
  const p=$('term-prompt'); if(p) p.textContent=prompt_(_S);
}

function ios(raw,s){
  const pts=raw.trim().split(/\s+/),cmd=pts[0].toLowerCase(),rest=pts.slice(1);
  if(cmd==='?'||cmd==='help') return {lines:helpLines(s)};
  if(cmd==='exit'||cmd==='end'){
    if(s.mode==='interface'||s.mode==='line'){s.mode='config';return{};}
    if(s.mode==='config'){s.mode='enable';return{};}
    if(s.mode==='enable'){s.mode='user';return{};}
    return{};
  }
  if(cmd==='cls'||cmd==='clear'){setTimeout(()=>{const o=$('term-output');if(o)o.innerHTML='';},10);return{};}
  switch(s.mode){
    case 'user':      return mU(cmd,rest,s);
    case 'enable':    return mE(cmd,rest,s);
    case 'config':    return mC(cmd,rest,raw,s);
    case 'interface': return mI(cmd,rest,s);
    case 'line':      return mL(cmd,rest,s);
  }
  return{lines:['% Unknown command or not available in current mode.']};
}

function mU(c,r,s){if(c==='enable'){s.mode='enable';return{};}if(c==='show')return doShow(r,s);return{lines:['                               ^','% Invalid input detected at \'^\' marker.',' ','% Type ? for a list of available commands.']};}
function mE(c,r,s){
  if((c==='configure'||c==='conf')&&r[0]?.startsWith('t')){s.mode='config';return{lines:['Enter configuration commands, one per line.  End with CNTL/Z.']};}
  if(c==='show') return doShow(r,s);
  if(c==='write'||c==='wr') return{lines:['Building configuration...','[OK]']}; 
  if(c==='copy') return{lines:['Destination filename [startup-config]? ','Building configuration...[OK]']};
  if(c==='ping') return{lines:[`Type escape sequence to abort.`,`Sending 5, 100-byte ICMP Echos to ${r[0]||'?'}, timeout is 2 seconds:`,'!!!!!',`Success rate is 100 percent (5/5), round-trip min/avg/max = 1/2/4 ms`]};
  if(c==='disable'){s.mode='user';return{};}
  if(c==='reload') return{lines:['Proceed with reload? [confirm]']};
  if(c==='traceroute') return{lines:[`Tracing the route to ${r[0]||'?'}:`,'  1 192.168.1.1 4 msec 4 msec 4 msec']};
  return{lines:['                               ^','% Invalid input detected at \'^\' marker.']};
}
function mC(c,r,raw,s){
  if(c==='hostname'&&r[0]){s.hostname=r[0];return{};}
  if(c==='enable'&&r[0]==='secret'){s.secretPassword=r[1]||'';return{};}
  if(c==='enable'&&r[0]==='password'){s.enablePassword=r[1]||'';return{};}
  if(c==='no') return{};
  if(c==='interface'||c==='int'){
    const n=r.join(' ');if(!n)return{lines:['% Incomplete command.']};
    const nm=normI(n);
    if(!s.interfaces[nm])s.interfaces[nm]={ip:'',mask:'',status:'down',desc:''};
    s._ci=nm;s.mode='interface';return{};
  }
  if(c==='ip'&&r[0]==='route'){s.routes.push(r.slice(1).join(' '));return{};}
  if(c==='ip') return{};
  if(c==='banner'){s.bannerMotd=r.slice(1).join(' ');return{};}
  if(c==='line'){s._cl=r.join(' ');s.mode='line';return{};}
  if(c==='vlan'&&r[0]){s.vlans[r[0]]=s.vlans[r[0]]||{};return{};}
  if(['service','spanning-tree','cdp','lldp','username','crypto','aaa','access-list','router','network','logging','ntp','snmp','ip-routing'].includes(c)) return{};
  if(c==='do') return ios(r.join(' '),{...s,mode:'enable'});
  return{lines:['                    ^','% Invalid input detected.']};
}
function mI(c,r,s){
  const d=s.interfaces[s._ci]; if(!d) return{lines:['% No interface selected']};
  if(c==='ip'&&r[0]==='address'){d.ip=r[1]||'';d.mask=r[2]||'';return{};}
  if(c==='no'&&r[0]==='ip'){d.ip='';d.mask='';return{};}
  if(c==='no'&&r[0]==='shutdown'){d.status='up';return{lines:[`%LINK-5-CHANGED: Interface ${s._ci}, changed state to up`,`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${s._ci}, changed state to up`]};}
  if(c==='shutdown'){d.status='down';return{lines:[`%LINK-5-CHANGED: Interface ${s._ci}, changed state to administratively down`,`%LINEPROTO-5-UPDOWN: Line protocol on Interface ${s._ci}, changed state to down`]};}
  if(c==='description'||c==='desc'){d.desc=r.join(' ');return{};}
  if(['speed','duplex','bandwidth','encapsulation','channel-group','switchport','spanning-tree','ip','clock','no','nameif','security-level'].includes(c)) return{};
  return{lines:['                    ^','% Invalid input detected.']};
}
function mL(c,r,s){
  if(!s.lines[s._cl])s.lines[s._cl]={};
  if(c==='password'){s.lines[s._cl].password=r[0]||'';return{};}
  if(c==='login'){s.lines[s._cl].login=true;return{};}
  if(['transport','exec-timeout','logging','no','length','motd-banner'].includes(c)) return{};
  return{lines:['% Unknown command.']};
}

function doShow(r,s){
  const sub=r[0]?.toLowerCase();
  if(!sub) return{lines:['% Incomplete command.','% Type ? for available show commands.']};
  if(sub==='version') return{lines:['Cisco IOS Software, Version 15.2(4)M7','','ROM: System Bootstrap, Version 15.2','','cisco 2911 (revision 1.0) with 483328K/32768K bytes of memory.',`Processor board ID FTX152400KS`,`${s.hostname} uptime is 0 minutes`,'','Configuration register is 0x2102','']};
  if(sub==='run'||sub==='running-config') return showRun(s);
  if(sub==='ip'&&r[1]==='interface') return showIPBrief(s);
  if(sub==='ip'&&r[1]==='route') return showRoutes(s);
  if(sub==='ip'&&r[1]==='arp') return{lines:['Protocol  Address          Age (min)  Hardware Addr   Type   Interface','Internet  192.168.1.1             -   aabb.cc00.0100  ARPA   FastEthernet0/0','']};
  if(sub==='interface'||sub==='interfaces') return showIfaces(s);
  if(sub==='vlan') return showVlan(s);
  if(sub==='cdp'||sub==='spanning-tree') return{lines:['(no output)']};
  return{lines:[`% Invalid input detected.`]};
}

function showRun(s){
  const L=['Building configuration...','','Current configuration :','!','version 15.2','!',`hostname ${s.hostname}`,'!'];
  if(s.enablePassword) L.push(`enable password ${s.enablePassword}`);
  if(s.secretPassword) L.push(`enable secret 5 ${s.secretPassword}`);
  if(s.bannerMotd) L.push(`banner motd ^C${s.bannerMotd}^C`);
  L.push('!','ip cef','!');
  Object.entries(s.interfaces).forEach(([n,d])=>{
    L.push(`interface ${n}`);
    if(d.desc) L.push(` description ${d.desc}`);
    if(d.ip)   L.push(` ip address ${d.ip} ${d.mask}`);
    L.push(d.status==='up'?' no shutdown':' shutdown','!');
  });
  Object.entries(s.lines).forEach(([n,c])=>{
    L.push(`line ${n}`);
    if(c.password) L.push(` password ${c.password}`);
    if(c.login)    L.push(' login');
    L.push('!');
  });
  s.routes.forEach(r=>L.push(`ip route ${r}`));
  L.push('!','end','');
  return{lines:L};
}
function showIPBrief(s){
  const L=['Interface              IP-Address      OK? Method Status                Protocol'];
  Object.entries(s.interfaces).forEach(([n,d])=>{
    const up=d.status==='up';
    L.push(`${n.padEnd(22)} ${(d.ip||'unassigned').padEnd(15)} YES manual ${(up?'up':'administratively down').padEnd(22)} ${up?'up':'down'}`);
  });
  if(!Object.keys(s.interfaces).length) L.push('(no interfaces configured)');
  L.push('');
  return{lines:L};
}
function showRoutes(s){
  const L=['Codes: C - connected, S - static','      R - RIP, M - mobile, B - BGP',''];
  if(s.routes.length) s.routes.forEach(r=>L.push(`S    ${r} [1/0] via ...`));
  else L.push('(no routes configured)');
  L.push(''); return{lines:L};
}
function showIfaces(s){
  const L=[];
  Object.entries(s.interfaces).forEach(([n,d])=>{
    const up=d.status==='up';
    L.push(`${n} is ${up?'up':'administratively down'}, line protocol is ${up?'up':'down'}`);
    L.push(`  Hardware is MV96340 Ethernet, address is aabb.cc00.0100 (bia aabb.cc00.0100)`);
    if(d.desc) L.push(`  Description: ${d.desc}`);
    if(d.ip)   L.push(`  Internet address is ${d.ip}/${mcidr(d.mask)}`);
    L.push(`  MTU 1500 bytes, BW 100000 Kbit/sec, DLY 100 usec`,'');
  });
  if(!L.length) L.push('(no interfaces configured)','');
  return{lines:L};
}
function showVlan(s){
  const L=['VLAN Name                             Status    Ports','---- --------------------------------- --------- -------------------','1    default                           active    Fa0/1, Fa0/2'];
  Object.keys(s.vlans).forEach(v=>L.push(`${String(v).padEnd(5)}VLAN${String(v).padEnd(33)}active`));
  L.push(''); return{lines:L};
}
function helpLines(s){
  if(s.mode==='user') return [
    'Exec commands:',
    '  enable           Turn on privileged commands',
    '  show             Show running system information',
    '  ping             Send echo messages',
    '  traceroute       Trace route to destination',
    '  exit / logout    Exit from the EXEC',
  ];
  if(s.mode==='enable') return [
    'Privileged Exec commands:',
    '  configure terminal   Enter global configuration mode',
    '  show running-config  Show current configuration',
    '  show startup-config  Show startup configuration',
    '  show ip interface brief  IP interface summary',
    '  show ip route        Show routing table',
    '  show interfaces      Show interface status',
    '  show vlan [brief]    Show VLAN information',
    '  show version         Show system version',
    '  write memory         Save config to NVRAM',
    '  copy run start       Save config to NVRAM',
    '  erase startup-config Erase saved config',
    '  ping <ip>            Send ICMP echo',
    '  traceroute <ip>      Trace route',
    '  reload               Restart device',
    '  disable              Return to User EXEC',
    '  exit                 Exit privileged mode',
  ];
  if(s.mode==='config') return [
    'Global configuration commands:',
    '  hostname <name>              Set device hostname',
    '  enable secret <pw>           Set encrypted enable password',
    '  enable password <pw>         Set enable password',
    '  service password-encryption  Encrypt all passwords',
    '  banner motd <text>           Set login banner',
    '  interface <type/num>         Enter interface config',
    '  interface vlan <id>          Enter VLAN interface',
    '  ip route <net> <mask> <nh>   Add static route',
    '  ip default-gateway <ip>      Set default gateway',
    '  ip domain-name <name>        Set domain name',
    '  ip routing                   Enable IP routing',
    '  vlan <id>                    Create/enter VLAN',
    '  line console 0               Configure console line',
    '  line vty 0 4                 Configure VTY lines',
    '  username <name> secret <pw>  Create local user',
    '  crypto key generate rsa      Generate SSH keys',
    '  ip ssh version 2             Enable SSH v2',
    '  spanning-tree mode <mode>    Set STP mode',
    '  no <command>                 Negate a command',
    '  do <exec-cmd>                Run Exec command',
    '  exit                         Exit config mode',
    '  end                          Return to Exec mode',
  ];
  if(s.mode==='interface') return [
    'Interface configuration commands:',
    '  ip address <ip> <mask>       Set IP address',
    '  no ip address                Remove IP address',
    '  no shutdown                  Enable the interface',
    '  shutdown                     Disable the interface',
    '  description <text>           Set interface description',
    '  duplex <auto|full|half>      Set duplex mode',
    '  speed <auto|10|100|1000>     Set interface speed',
    '  switchport mode <access|trunk>  Set switchport mode',
    '  switchport access vlan <id>  Assign access VLAN',
    '  switchport trunk allowed vlan <range>  Trunk VLANs',
    '  spanning-tree portfast       Enable PortFast',
    '  ip helper-address <ip>       Set DHCP relay',
    '  encapsulation dot1q <vlan>   Set 802.1Q encapsulation',
    '  bandwidth <kbps>             Set bandwidth',
    '  clock rate <rate>            Set clock rate (DCE)',
    '  exit                         Exit interface mode',
    '  end                          Return to Exec mode',
  ];
  return [
    'Line configuration commands:',
    '  password <pw>            Set line password',
    '  login                    Enable password checking',
    '  login local              Use local user database',
    '  transport input <ssh|telnet|all>  Set allowed protocols',
    '  exec-timeout <min> <sec> Set idle timeout',
    '  logging synchronous      Sync log messages',
    '  exit                     Exit line mode',
    '  end                      Return to Exec mode',
  ];
}
function tabComp(p,s){
  const pool={
    user:[
      'enable','show version','show running-config','show ip interface brief',
      'show ip route','show interfaces','show vlan','show cdp neighbors',
      'ping ','traceroute ','exit','logout','help','?'
    ],
    enable:[
      'configure terminal','show running-config','show startup-config',
      'show ip interface brief','show ip route','show interfaces',
      'show version','show vlan','show vlan brief','show cdp neighbors',
      'show spanning-tree','show mac address-table','show arp',
      'show ip arp','show clock','show users','show line',
      'write memory','write erase','copy running-config startup-config',
      'copy startup-config running-config','erase startup-config',
      'ping ','traceroute ','telnet ','ssh -l ',
      'reload','disable','exit','clock set ',
      'debug ip rip','no debug all','undebug all',
    ],
    config:[
      'hostname ','banner motd ','no banner motd',
      'enable secret ','enable password ','no enable secret','no enable password',
      'service password-encryption','no service password-encryption',
      'ip domain-name ','ip name-server ','no ip domain-lookup',
      'ip routing','no ip routing',
      'ip default-gateway ','no ip default-gateway ',
      'interface fastethernet 0/0','interface fastethernet 0/1',
      'interface gigabitethernet 0/0','interface gigabitethernet 0/1',
      'interface gigabitethernet 0/2','interface serial 0/0','interface serial 0/1',
      'interface vlan 1','interface vlan ','interface loopback 0',
      'ip route ','no ip route ',
      'router rip','router ospf ','router eigrp ',
      'access-list ','ip access-list ',
      'line console 0','line vty 0 4','line vty 0 15','line aux 0',
      'vlan ','no vlan ',
      'spanning-tree mode rapid-pvst','spanning-tree mode pvst',
      'no spanning-tree ','spanning-tree portfast default',
      'username ','no username ',
      'crypto key generate rsa','ip ssh version 2','no ip ssh',
      'ntp server ','clock timezone ',
      'logging ','no logging ',
      'snmp-server community ',
      'do show running-config','do show ip interface brief',
      'do show vlan','do write memory',
      'no ','shutdown','exit','end',
    ],
    interface:[
      'ip address ','no ip address','secondary',
      'no shutdown','shutdown',
      'description ','no description',
      'duplex auto','duplex full','duplex half',
      'speed auto','speed 10','speed 100','speed 1000',
      'switchport mode access','switchport mode trunk',
      'switchport access vlan ','switchport trunk allowed vlan ',
      'switchport trunk encapsulation dot1q',
      'switchport nonegotiate','no switchport',
      'spanning-tree portfast','spanning-tree bpduguard enable',
      'no spanning-tree portfast',
      'ip helper-address ','no ip helper-address',
      'bandwidth ','clock rate ',
      'encapsulation dot1q ','encapsulation ppp','encapsulation hdlc',
      'channel-group ','no channel-group',
      'ip ospf ','ip rip ',
      'no ip ospf','no shutdown',
      'exit','end',
    ],
    line:[
      'password ','no password',
      'login','login local','no login',
      'transport input ssh','transport input telnet',
      'transport input all','transport input none',
      'exec-timeout 0 0','exec-timeout 5 0','exec-timeout ',
      'logging synchronous','no logging synchronous',
      'motd-banner','no motd-banner',
      'length 0','length ','width ',
      'exit','end',
    ],
  };

  const candidates = pool[s.mode] || [];

  // Smart multi-word completion: match anywhere in the command list
  const lower = p.toLowerCase();
  const matches = candidates.filter(c => c.toLowerCase().startsWith(lower));

  // If no prefix match, try word-by-word (e.g. "int f" matches "interface fastethernet 0/0")
  if (matches.length === 0 && lower.length > 0) {
    const words = lower.split(/\s+/);
    return candidates.filter(c => {
      const cWords = c.toLowerCase().split(/\s+/);
      return words.every((w, i) => cWords[i] && cWords[i].startsWith(w));
    });
  }

  return matches;
}
function normI(raw){
  const r=raw.replace(/\s+/g,'').toLowerCase();
  for(const[sh,fu]of[['fastethernet','FastEthernet'],['fa','FastEthernet'],['gigabitethernet','GigabitEthernet'],['gi','GigabitEthernet'],['serial','Serial'],['se','Serial'],['loopback','Loopback'],['lo','Loopback'],['vlan','Vlan'],['tunnel','Tunnel']]){
    if(r.startsWith(sh)) return fu+r.slice(sh.length);
  }
  return raw;
}
function mcidr(m){if(!m)return'?';return m.split('.').reduce((a,n)=>a+parseInt(n).toString(2).split('').filter(b=>b==='1').length,0);}

// =====================================================
//  SHARED UI HELPERS
// =====================================================

function showTakeUI(){
  ['quiz-lobby','quiz-leaderboard-ui'].forEach(id=>{const e=$(id);if(e)e.style.display='none';});
  const t=$('quiz-take-ui');
  if(t){
    t.style.opacity='0';
    t.style.transform='translateY(18px)';
    t.style.display='block';
    // Force reflow then animate in
    requestAnimationFrame(()=>{
      requestAnimationFrame(()=>{
        t.style.transition='opacity 0.28s ease, transform 0.28s cubic-bezier(0.34,1.56,0.64,1)';
        t.style.opacity='1';
        t.style.transform='translateY(0)';
      });
    });
  }
}
function startTimer(mins, cb, ref) {
  clearInterval(window[ref]);
  // Store deadline in localStorage so timer survives page navigation
  const lsKey = '_codeQuizDeadline_' + ref;
  let deadline = parseInt(localStorage.getItem(lsKey));
  if (!deadline || deadline < Date.now()) {
    deadline = Date.now() + mins * 60000;
    localStorage.setItem(lsKey, deadline);
  }
  window[ref] = setInterval(() => {
    const rem = Math.max(0, deadline - Date.now());
    const m = Math.floor(rem / 60000), s = Math.floor((rem % 60000) / 1000);
    const el = $('quiz-timer-text');
    if (el) el.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
    if (rem <= 0) { clearInterval(window[ref]); localStorage.removeItem(lsKey); cb(); }
  }, 1000);
}
// Clear a quiz timer from localStorage
function clearTimerStorage(ref) {
  localStorage.removeItem('_codeQuizDeadline_' + ref);
}
function mkBtn(id,rgb,html,cb){
  const b=document.createElement('button');
  b.id=id;
  b.style.cssText=`display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:15px;
    background:linear-gradient(135deg,rgba(${rgb},0.22),rgba(${rgb},0.1));
    border:1px solid rgba(${rgb},0.45);border-radius:14px;color:rgb(${rgb});
    font-size:1rem;font-weight:700;cursor:pointer;transition:all 0.25s;font-family:Poppins,sans-serif;`;
  b.innerHTML=html; b.onclick=cb; return b;
}
function loadingHTML(label){
  if(!$('_dp')){const st=document.createElement('style');st.id='_dp';st.textContent='@keyframes _dp{0%,80%,100%{transform:scale(0.8);opacity:0.4}40%{transform:scale(1.2);opacity:1}}';document.head.appendChild(st);}
  return `<div style="background:rgba(0,180,255,0.06);border:1px solid rgba(0,180,255,0.18);border-radius:14px;padding:18px;text-align:center;margin-top:4px;">
    <div style="font-size:1.3rem;margin-bottom:8px;">🤖</div>
    <div style="color:rgba(255,255,255,0.55);font-size:0.85rem;">${label}</div>
    <div style="margin-top:10px;display:flex;justify-content:center;gap:6px;">
      ${[0,1,2].map(i=>`<div style="width:8px;height:8px;border-radius:50%;background:rgba(0,180,255,0.5);animation:_dp 1.2s ${i*0.2}s ease-in-out infinite;"></div>`).join('')}
    </div></div>`;
}
function errBox(m){return`<div style="background:rgba(255,68,68,0.08);border:1px solid rgba(255,68,68,0.25);border-radius:12px;padding:14px;color:#ff8888;font-size:0.82rem;margin-top:4px;">⚠️ ${esc(m)}</div>`;}
function rows(data){return data.filter(([,v])=>v).map(([l,v])=>`<div style="margin-bottom:10px;"><div style="font-size:0.64rem;font-weight:700;color:rgba(255,255,255,0.28);letter-spacing:1px;margin-bottom:3px;">${l}</div><div style="font-size:0.8rem;color:rgba(255,255,255,0.65);">${esc(v)}</div></div>`).join('');}
function list(label,items,rgb,hex,bullet){if(!items?.length)return'';return`<div style="margin-top:10px;"><div style="font-size:0.64rem;font-weight:700;color:rgba(${rgb},0.85);letter-spacing:1px;margin-bottom:6px;">${label}</div>${items.map(i=>`<div style="display:flex;gap:7px;align-items:flex-start;margin-bottom:5px;font-size:0.78rem;color:rgba(255,255,255,0.65);"><span style="color:#${hex};flex-shrink:0;">${bullet}</span>${esc(i)}</div>`).join('')}</div>`;}

// ── Background timer: auto-submit if deadline passed while away ─────
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  // Check code quiz deadline
  const codeDeadline = parseInt(localStorage.getItem('_codeQuizDeadline__codeTimer'));
  if (codeDeadline && codeDeadline < Date.now() && _codeQuizId) {
    localStorage.removeItem('_codeQuizDeadline__codeTimer');
    submitCodeQuiz(true);
  }
  // Check terminal quiz deadline
  const termDeadline = parseInt(localStorage.getItem('_codeQuizDeadline__termTimer'));
  if (termDeadline && termDeadline < Date.now() && _termQuizId) {
    localStorage.removeItem('_codeQuizDeadline__termTimer');
    submitTerminalQuiz(true);
  }
});

// ── Override exitQuiz to skip warning after code/terminal submission ──
const _origExitQuiz = window.exitQuiz;
window.exitQuiz = async function() {
  if (window._codeQuizSubmitted) {
    window._codeQuizSubmitted = false;
    _testMode = false;
    const lobby = document.getElementById('quiz-lobby');
    const take  = document.getElementById('quiz-take-ui');
    if (take)  take.style.display  = 'none';
    if (lobby) lobby.style.display = 'block';
    window.loadQuizSection?.();
    return;
  }
  return _origExitQuiz?.();
};

// ── Boot: patch admin form whenever it appears ─────
function tryPatch(){if($('adm-quiz-title')&&!$('adm-quiz-type'))patchAdminForm();}
new MutationObserver(tryPatch).observe(document.body,{childList:true,subtree:true});
const _origSwitch=window.switchAdminTab;
window.switchAdminTab=function(tab,el){_origSwitch?.(tab,el);if(tab?.includes('quiz'))setTimeout(tryPatch,80);};