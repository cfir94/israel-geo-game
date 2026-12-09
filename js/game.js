/* =============================================================
   אבן דרך · ידיעת הארץ למורי דרך – מנוע המשחק
   ============================================================= */

/* --------------------------------------------- כלי עזר ---- */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)];

/* --------------------------------------------- שמירה ----
   נשמר ב-localStorage. אם הדפדפן חוסם אותו (גלישה פרטית, או
   דף שמוטמע ב-iframe מוגבל), יורדים ל-sessionStorage ולבסוף
   לזיכרון בלבד – והמשתמש מקבל על כך הודעה במסך ההגדרות.        */
/* שם היסטורי – שינוי המפתח ימחק את ההתקדמות של כל מי שכבר שיחק */
const KEY = 'israel-geo-game-v1';
/* ברירת המחדל בשדה הכיתה – חוסכת הקלדה למחזור הנוכחי */
const DEFAULT_SAVE = {
  coins: 120, xp: 0, stars: {}, best: {},
  sound: 1, haptic: 1, labels: 1, guideQ: 1, theme: 'auto', topo: 'auto', relief: 1, contours: 1,
  daily: {}, seen: {}, misses: [], welcomed: 0, cver: {}, fresh: {},
  streak: 0, bestStreak: 0, shields: 0, lastActive: '', log: {},
  build: null
};

/* ------------------------------------------ גרסת תוכן ---- */
/* כששאלות של מצב משתנות, מי שכבר סיים אותו רואה "הכול הושלם"
   ולעולם לא יפגוש את התוכן החדש. לכן לכל מצב ששוכתב יש מספר
   גרסה, וכשהוא עולה השלבים שהשתנו נפתחים מחדש.

   from – השלב הראשון שהשתנה בפועל. שלבים שלפניו לא נגעו בהם,
   ואין סיבה לקחת בחזרה כוכבים שהורווחו עליהם ביושר. */
let CONTENT_RESET = [];   /* מה אופס בטעינה הזאת, להודעה החד-פעמית */
const CONTENT_VER = {
  /* v2: שלבים 3-8 הוחלפו בשאלות תיאור ויחסים במרחב. 1-2 נשארו. */
  regionFind: { v: 2, from: 3, name: 'אזורי הארץ' }
};

/* מקבל אובייקט שמירה, מאפס בו את מה שהתיישן ומחזיר את מה שאופס.
   נקרא גם על השמירה המקומית וגם על תוצאת המיזוג מהענן – בלי זה
   הכוכבים הישנים היו חוזרים מהמכשיר השני. */
function applyContentGate(save) {
  if (!save || !save.stars) return [];
  const cur = save.cver || {};
  const done = [];
  for (const mode in CONTENT_VER) {
    const { v, from, name } = CONTENT_VER[mode];
    if ((cur[mode] || 0) >= v) continue;
    let n = 0;
    Object.keys(save.stars).forEach(k => {
      if (k !== mode && !k.startsWith(mode + ':')) return;
      Object.keys(save.stars[k]).forEach(lv => {
        if (+lv < from) return;
        delete save.stars[k][lv];
        if (save.best) delete save.best[k + ':' + lv];
        n++;
      });
    });
    cur[mode] = v;
    if (n) done.push({ mode, name, from, n });
  }
  save.cver = cur;
  return done;
}

const Store = (() => {
  const probe = s => {
    try {
      if (!s) return false;
      s.setItem('__t', '1'); s.removeItem('__t');
      return true;
    } catch (e) { return false; }
  };
  let backend = null, kind = 'memory';
  try { if (probe(window.localStorage)) { backend = window.localStorage; kind = 'local'; } } catch (e) {}
  if (!backend) { try { if (probe(window.sessionStorage)) { backend = window.sessionStorage; kind = 'session'; } } catch (e) {} }
  let mem = null;
  return {
    kind,
    persistent: kind === 'local',
    get() {
      try { return backend ? backend.getItem(KEY) : mem; } catch (e) { return mem; }
    },
    set(v) {
      mem = v;
      try { if (backend) backend.setItem(KEY, v); } catch (e) { /* מלא או חסום */ }
    }
  };
})();

let SAVE = load();

function load() {
  try {
    const raw = Store.get();
    /* שחקן חדש: אין מה לאפס, אבל מחתימים את הגרסה הנוכחית כדי
       שהשער לא ירוץ סתם בכל טעינה. */
    if (!raw) {
      const fresh = { ...DEFAULT_SAVE, cver: {}, fresh: {} };
      for (const m in CONTENT_VER) fresh.cver[m] = CONTENT_VER[m].v;
      return fresh;
    }
    const d = JSON.parse(raw);
    const out = { ...DEFAULT_SAVE, ...d, stars: d.stars || {}, best: d.best || {},
      seen: d.seen || {}, misses: Array.isArray(d.misses) ? d.misses : [],
      cver: d.cver || {}, fresh: d.fresh || {},
      log: d.log && typeof d.log === 'object' ? d.log : {} };
    /* מסמנים את המצבים שאופסו: התג "חדש" נשאר עד שמשחקים בהם,
       וההודעה החד-פעמית מסבירה למה ההתקדמות נראית כאילו ירדה. */
    CONTENT_RESET = applyContentGate(out);
    CONTENT_RESET.forEach(r => { out.fresh[r.mode] = r.from; });
    return out;
  } catch (e) { return { ...DEFAULT_SAVE }; }
}
function persist() {
  Store.set(JSON.stringify(SAVE));
  cloudPushSoon();
}

/* --------------------------------------------- סנכרון ענן ----
   כל שמירה מקומית מתזמנת דחיפה לשרת. הדחיפות מקובצות כדי שלא
   נפנה לשרת על כל תשובה בנפרד; אם אין חשבון – לא קורה כלום.  */
let pushTimer = null, syncState = 'idle';
/* מטמון קצר לנתוני הכיתה, כדי לא לפנות לשרת על כל מעבר מסך */
let classCache = { at: 0, week: null, board: null };

function cloudStats() {
  let stars = 0;
  for (const m in SAVE.stars) for (const l in SAVE.stars[m]) stars += SAVE.stars[m][l];
  return { xp: SAVE.xp || 0, stars,
    streak: SAVE.streak || 0, bestStreak: SAVE.bestStreak || 0,
    shields: SAVE.shields || 0, lastActive: SAVE.lastActive || null };
}

function cloudPushSoon(delay = 1500) {
  if (!Cloud.enabled || !Cloud.current()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(cloudPushNow, delay);
}

async function cloudPushNow() {
  if (!Cloud.enabled || !Cloud.current()) return;
  clearTimeout(pushTimer);
  setSync('busy');
  try {
    /* קוראים את מה שיש בשרת וממזגים לפני הכתיבה, אחרת מכשיר
       אחד היה מוחק התקדמות שנעשתה בינתיים במכשיר אחר. */
    const remote = await Cloud.pull();
    if (remote) {
      const before = JSON.stringify(SAVE);
      SAVE = Cloud.merge(SAVE, remote);
      if (JSON.stringify(SAVE) !== before) {
        Store.set(JSON.stringify(SAVE));
        renderHUD();
      }
    }
    await Cloud.push(SAVE, cloudStats());
    await Cloud.pushActivity(SAVE.log);
    classCache.at = 0;   /* מה שהצגנו על הכיתה כבר לא מעודכן */
    setSync('ok');
  } catch (e) {
    setSync('err', e.message);
  }
}

function setSync(state, msg) {
  syncState = state;
  const el = $('#acc-sync');
  if (!el) return;
  el.className = 'acc-sync' + (state === 'busy' ? ' busy' : state === 'err' ? ' err' : '');
  el.textContent = state === 'busy' ? 'מסנכרן…'
    : state === 'err' ? ('הסנכרון נכשל – ' + (msg || 'ננסה שוב בשמירה הבאה'))
    : 'מסונכרן ✓';
}

/* שמירה נוספת ברגעים שבהם הדפדפן עלול להשליך את הדף */
['pagehide', 'beforeunload'].forEach(ev => window.addEventListener(ev, () => {
  Store.set(JSON.stringify(SAVE));
  if (Cloud.enabled && Cloud.current()) cloudPushNow();
}));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') persist();
});

/* מאחד את ההתקדמות שבשרת עם זו שבמכשיר, ושומר את התוצאה בשניהם */
async function cloudSyncIn() {
  if (!Cloud.enabled || !Cloud.current()) return;
  setSync('busy');
  try {
    const remote = await Cloud.pull();
    /* אין יותר כיתת ברירת מחדל: המשחק פתוח לכולם (גם כאפליקציה), וזר
       שהיה מצורף אוטומטית לכיתה היה מופיע בלוח שלה. מי שבחר כיתה נשאר בה. */
    if (remote) SAVE = Cloud.merge(SAVE, remote);
    Store.set(JSON.stringify(SAVE));
    await Cloud.push(SAVE, cloudStats());
    await Cloud.pushActivity(SAVE.log);
    classCache.at = 0;
    setSync('ok');
    renderHUD(); renderModes();
  } catch (e) {
    setSync('err', e.message);
  }
}

/* --------------------------------------------- ערכת נושא ---- */
function applyTheme() {
  const t = SAVE.theme || 'auto';
  if (t === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
  const dark = t === 'dark' ||
    (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0a1622' : '#eef2f7');
  $$('#theme-seg button').forEach(b =>
    b.classList.toggle('on', b.dataset.themeOpt === t));
  if (typeof GameMap !== 'undefined' && GameMap.refreshTheme) {
    try { GameMap.refreshTheme(); } catch (e) {}
  }
}

/* ---------------------------------------- תבליט השטח ---- */
/* המצבים שבהם השאלה עצמה נקראת מצורת השטח: צירי הקמרים והקערים,
   התפרים שבין חבלי הארץ, אגני הניקוז והדרכים העתיקות שנצמדו
   למעברים – ובכולם התבליט הוא חלק מהתשובה, לא קישוט.

   דווקא במצבי הסלע הוא כבוי: המפה הגיאולוגית תופסת את אותו שטח,
   ושתי שכבות צבע זו על זו הופכות את שתיהן לבלתי קריאות. מאותה סיבה
   הוא כבוי גם במצבי האזורים – שם צבע חבל הארץ הוא נושא השאלה ולא
   רקע, ומי שרוצה בכל זאת לראות תבליט לוחץ על הכפתור שעל המפה. */
const TOPO_MODES = new Set(['folds', 'bounds', 'streams', 'routes']);

function topoWanted() {
  const pref = SAVE.topo || 'auto';
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  if (currentScreen === 'atlas') return true;
  /* "מה בסביבתי" מסובב שלוש צורות שאלה, ורק אחת מהן ברשימה למעלה –
     בלי הקיצור הזה התבליט היה נדלק ונכבה כל שאלה שלישית. ממילא זה
     המצב שבו הוא הכי שימושי: עומדים בשטח ומסתכלים על מה שמסביב. */
  if (G && G.nearby) return true;
  /* בשלבים המתקדמים של "אזורי הארץ" אין צבעי חבלים על המפה, ולכן
     הסיבה שהוציאה את המצב הזה מהרשימה כבר לא קיימת – ודווקא שם
     התבליט הוא חלק מהתשובה: השאלות מדברות על גב הר, בקעה ומישור. */
  const q = G && G.qs && G.qs[G.idx];
  if (q && q.mapMode === 'regionsOutline') return true;
  return !!(G && G.mode && TOPO_MODES.has(G.mode));
}

/* שתי שכבות עצמאיות על אותו מתג: ה-seg קובע *מתי* מפת השטח מופיעה,
   ושני המתגים קובעים *מה* מופיע – הצללה, קווי גובה, או שניהם. */
function applyTopo() {
  if (typeof GameMap === 'undefined' || !GameMap.showTopo) return;
  const on = topoWanted();
  GameMap.showTopo(on && !!SAVE.relief);
  GameMap.showContours(on && !!SAVE.contours);
  const b = $('#topo-toggle');
  if (b) {
    const lit = on && (!!SAVE.relief || !!SAVE.contours);
    b.classList.toggle('on', lit);
    b.setAttribute('aria-pressed', lit ? 'true' : 'false');
  }
  $$('#topo-seg button').forEach(x =>
    x.classList.toggle('on', x.dataset.topoOpt === (SAVE.topo || 'auto')));
}

/* הכפתור שעל המפה קובע מפורשות, ולכן יוצא מ"לפי המצב": שתי
   לחיצות מחזירות למצב שממנו התחלנו ולא לאוטומטי, וזה בכוונה –
   מי שנגע בכפתור מצפה שהבחירה תישאר. */
function toggleTopo() {
  if (!SAVE.relief && !SAVE.contours) {
    toast('שתי שכבות מפת השטח כבויות בהגדרות');
    return;
  }
  SAVE.topo = topoWanted() ? 'off' : 'on';
  persist();
  applyTopo();
  toast(SAVE.topo === 'on' ? '⛰️ מפת השטח דולקת' : 'מפת השטח כבויה');
}

/* --------------------------------------------- אודיו ---- */
let actx = null;
function beep(freq, dur = 0.09, type = 'sine', vol = 0.16) {
  if (!SAVE.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.connect(g); g.connect(actx.destination);
    o.start(); o.stop(actx.currentTime + dur);
  } catch (e) { /* ignore */ }
}
const SFX = {
  good() { beep(660, .08, 'triangle'); setTimeout(() => beep(990, .13, 'triangle'), 80); },
  bad()  { beep(200, .18, 'sawtooth', .1); },
  tap()  { beep(520, .04, 'sine', .07); },
  win()  { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, .16, 'triangle'), i * 105)); },
  coin() { beep(880, .06, 'square', .08); setTimeout(() => beep(1320, .09, 'square', .07), 60); }
};
function buzz(ms) { if (SAVE.haptic && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {} }

/* --------------------------------------------- מצבים ---- */
const MODES = [
  { id: 'locate', name: 'מקם על המפה', icon: '📍', color: '#2ee6c5', tag: 'שם אתר → הנקודה המדויקת',
    desc: 'מקבלים שם של אתר – ולוחצים על המקום המדויק שלו במפה. ככל שקרוב יותר, כך מרוויחים יותר.' },
  { id: 'identify', name: 'מה האתר הזה?', icon: '🔎', color: '#4aa8ff', tag: 'סיכה על המפה → מי זה',
    desc: 'סיכה מהבהבת על המפה. זהו את האתר מבין ארבע אפשרויות – בדיוק כשהתייר שואל "מה רואים שם?".' },
  { id: 'regionOf', name: 'לאיזה אזור שייך?', icon: '🧭', color: '#a78bfa', tag: 'אתר → חבל הארץ שלו',
    desc: 'שם של אתר – ואתם לוחצים על חבל הארץ שבו הוא נמצא. הדרך הטובה להפנים את חלוקת הארץ.' },
  { id: 'regionFind', name: 'אזורי הארץ', icon: '🗺️', color: '#ffce4d', tag: '13 חבלי ארץ על המפה',
    desc: '13 חבלי ארץ, מהחרמון ועד אילת. מקבלים שם של אזור – ומזהים אותו על המפה.' },
  { id: 'trivia', name: 'חידון מורה הדרך', icon: '🎓', color: '#ff6b81', tag: 'ידע, תקופות ואירועים',
    desc: 'שאלות ידע על אתרים, תקופות ואירועים – בדיוק מה שנשאלים בשטח ובבחינות ההסמכה.' },
  { id: 'unesco', name: 'מורשת עולמית', icon: '🏆', color: '#46e08a', tag: 'אתרי אונסק״ו בישראל',
    desc: 'אתרי המורשת העולמית של אונסק״ו – 16 אתרים בשטח המרכיבים עשר הכרזות (כולל "התלים המקראיים" ו"דרך הבשמים"). לזהות, למקם ולדעת למה הם ברשימה.' }
];
MODES.push({ id: 'guide', name: 'סדנת הדרכה', icon: '🎤', color: '#f0abfc', tag: 'מה מספרים בכל אתר',
  desc: 'שלוש שאלות על כל אתר: מה עושים שם, מה נקודת ההדרכה, ומה חשוב לדעת מהשטח.' });
MODES.push({ id: 'rockAt', name: 'איזה סלע כאן?', icon: '🪨', color: '#A6D84A', tag: 'מקום על המפה → הסלע שבו',
  desc: 'מקום מודגש על מפת ישראל – ואתם בוחרים איזה סלע יש שם. אחרי התשובה נחשפת המפה הגיאולוגית המלאה בצבעי התקן, והמקום שנשאלתם עליו מסומן בתוכה. שלוש רמות: אזורי הארץ, מקומות מפורסמים, ואתרים ספציפיים.' });
MODES.push({ id: 'rockWhere', name: 'איפה הסלע הזה?', icon: '⛏️', color: '#d4694a', tag: 'יחידת סלע → האזור במפה',
  desc: 'מקבלים יחידת סלע – ומאתרים על המפה אזור שבו היא חשופה. הדרך להפנים את המפה הגיאולוגית של הארץ.' });
MODES.push({ id: 'geology', name: 'חידון גיאולוגי', icon: '🌋', color: '#8fc45c', tag: 'סלעים, קרקעות ומים',
  desc: 'קארסט, נארי, טרה רוסה מול רנדזינה, אקוויפרים, מכתשים ובזלת – הידע הגיאולוגי שנדרש בהסמכה.' });
MODES.push({ id: 'routes', name: 'דרכים עתיקות', icon: '🐫', color: '#ffce4d', tag: 'דרך הים, דרך האבות ודרך המלך',
  desc: 'דרכי המסחר ההיסטוריות של הארץ: לאתר את התוואי על המפה, לדעת איזה כביש מודרני רץ בו היום, ואיזה אתר שמר על המעבר.' });
MODES.push({ id: 'streams', name: 'נחלים ומעיינות', icon: '💧', color: '#2b86b8', tag: 'הירדן, הנחלים והמקורות',
  desc: 'הנהרות, הנחלים והמעיינות: איפה עובר כל נחל, מהו מקורו ולאן הוא נשפך – כולל שלושת מקורות הירדן.' });
MODES.push({ id: 'folds', name: 'קמר או קער?', icon: '⛰️', color: '#e0714a', tag: 'המבנה שמאחורי הנוף',
  desc: 'צירי הקמרים והקערים שבונים את הארץ – חברון, רמאללה, פריעה, שכם, אמיר, הכרמל, החרמון והגולן. המבנה הוא שקובע איזה סלע יהיה בשטח, וכאן לומדים את הקשר – כולל היפוך התבליט בשומרון.' });
MODES.push({ id: 'bounds', name: 'גבולות ותפרים', icon: '📐', color: '#c084fc', tag: 'מה מפריד בין חבל לחבל',
  desc: 'איפה נגמר הגליל העליון ומתחיל התחתון, מה מפריד בין רמות מנשה לכרמל, ואיפה עובר קו פרשת המים. בדיוק השאלות שנשאלות בבחינה על גבולות חבלי הארץ.' });
MODES.push({ id: 'history', name: 'ידיעת המדינה', icon: '🎖️', color: '#e0b04a', tag: 'מלחמות, ראשי ממשלה ומבצעים',
  desc: 'שנות המלחמות, סדר ראשי הממשלה והנשיאים, מבצעים חשובים ורמטכ"לים בזמן אמת – הידע ההיסטורי שנדרש בבחינת ההסמכה.' });
MODES.push({ id: 'periods', name: 'ציר הזמן', icon: '📜', color: '#c9925a', tag: 'מהברונזה ועד המדינה',
  desc: 'שש-עשרה תקופות, מהברונזה והברזל ועד המנדט והמדינה: הסדר הכרונולוגי, מי כבש את מי, ומי בנה מה.' });
MODES.push({ id: 'topics', name: 'נושאים במבחן', icon: '📝', color: '#e08a4a', tag: 'שלב לכל נושא שכיח בחלק ב׳',
  desc: 'הנושאים שחוזרים בשאלות חלק ב׳ של מבחן הרישוי: דתות ועדות, גאולוגיה, מים, אקולוגיה, התיישבות, תקופות קדומות, תנ״ך וארכיאולוגיה, אדם ומדבר והתיישבות יהודית. בכל שלב – האתרים מסיורי הקורס שמתאימים לנושא: איפה הם, ובאיזה חבל ארץ.' });
const MODE_BY_ID = Object.fromEntries(MODES.map(m => [m.id, m]));

/* מצבים שמחולקים לרמות קושי לפי האתרים */
const BY_DIFF = new Set(['locate', 'identify', 'regionOf', 'guide', 'rockAt', 'history', 'periods']);
const DIFFS = [
  { id: 1, name: 'קל',     sub: 'אתרי חובה' },
  { id: 2, name: 'בינוני', sub: 'הרחבה' },
  { id: 3, name: 'מתקדם',  sub: 'למורה ותיק' }
];
const diffKey = (mode, diff) => BY_DIFF.has(mode) ? mode + ':' + diff : mode;
const RANKS = [
  [0, 'מתלמד'], [400, 'מדריך מתחיל'], [1200, 'מורה דרך'],
  [2600, 'מורה דרך בכיר'], [4800, 'מומחה הארץ'], [8000, 'אלוף המפה']
];
function rankOf(xp) {
  let r = RANKS[0], nx = RANKS[1];
  for (let i = 0; i < RANKS.length; i++) {
    if (xp >= RANKS[i][0]) { r = RANKS[i]; nx = RANKS[i + 1] || null; }
  }
  return { name: r[1], base: r[0], next: nx ? nx[0] : r[0] + 1, lvl: RANKS.indexOf(r) + 1, max: !nx };
}

/* ------------------------------------ מאגר שאלות לפי מצב ---- */
const POOL = SITES.slice().sort((a, b) =>
  (a.lvl - b.lvl) || (hashStr(a.id) - hashStr(b.id)));

function poolFor(diff) { return POOL.filter(s => s.lvl === diff); }
function targetsFor(diff) { return GEO_TARGETS.filter(t => t.t === diff); }

/* כמה אתרים בכל שלב. כשמצב "שאלות הדרכה" פעיל, שלב מיקום מכיל
   פחות אתרים – כי כל אתר גורר אחריו שלוש שאלות נוספות. */
function sitesPerLevel(mode) {
  if (mode === 'routes' || mode === 'streams' || mode === 'folds' || mode === 'bounds') return 6;
  if (mode === 'rockAt') return 6;
  if (mode === 'guide') return 3;
  if (mode === 'locate' && SAVE.guideQ) return 4;
  return GAME_CONFIG.questionsPerLevel;
}

/* ------------------------------------------- אזורי הארץ ---- */
/* שלוש משפחות שאלות, כולן באותה משימה – ללחוץ על החבל הנכון – אבל
   הדרך אליה מתארכת: קודם השם, אחר כך תיאור בלי שם, ולבסוף יחסים
   במרחב. משלב 'clue' ואילך גם המפה נעשית קשה יותר: צבעי החבלים
   כבים, ונשאר רק קו המתאר. */
const REGION_LEVELS = [
  { kind: 'name' }, { kind: 'name' },
  { kind: 'clue' }, { kind: 'clue' }, { kind: 'clue' },
  { kind: 'rel' }, { kind: 'rel' }, { kind: 'rel' }
];

/* רמז שמצמצם את החיפוש בלי למסור את התשובה: איפה בערך על המפה,
   ולא איזה חבל. שם החבל היה הופך את הרמז לפתרון. */
function regionWhereHint(id) {
  const rg = REGION_BY_ID[id];
  const lat = rg.poly.reduce((s, p) => s + p[1], 0) / rg.poly.length;
  const lon = rg.poly.reduce((s, p) => s + p[0], 0) / rg.poly.length;
  const ns = lat > 32.6 ? 'בצפון הארץ' : lat > 31.4 ? 'במרכז הארץ' : 'בדרום הארץ';
  const ew = lon < 34.95 ? 'קרוב לחוף' : lon > 35.3 ? 'בצד המזרחי' : 'בין ההר לחוף';
  return 'החבל נמצא ' + ns + ', ' + ew + '.';
}

function regionFindLevel(level, n, rnd) {
  const plan = REGION_LEVELS[Math.min(level, REGION_LEVELS.length) - 1] || REGION_LEVELS[0];

  if (plan.kind === 'name') {
    return shuffle(REGIONS, rnd).slice(0, n).map(rg => ({
      kind: 'mapRegion', showMap: true, mapMode: 'regionsBlank', time: 20,
      kicker: 'איפה האזור הזה?',
      text: rg.name,
      sub: 'לחצו על האזור במפה',
      targetRegion: rg.id,
      hint: { text: rg.desc },
      explain: rg.name + ' – ' + rg.desc
    }));
  }

  /* השלבים המתקדמים מחלקים ביניהם את המאגר לפי מספר השלבים מאותו
     סוג, ב-evenSlice – אחרת שאלות בקצה המאגר נשארות יתומות. */
  const tier = plan.kind === 'clue' ? 2 : 3;
  const pool = REGION_Q_BY_TIER(tier);
  const sameKind = REGION_LEVELS.filter(x => x.kind === plan.kind).length;
  const idx = REGION_LEVELS.slice(0, level).filter(x => x.kind === plan.kind).length;
  const per = Math.max(1, Math.ceil(pool.length / sameKind));
  let list = shuffle(pool, mulberry32(hashStr('regionQ#' + tier)))
    .slice((idx - 1) * per, idx * per);
  if (list.length < n) {
    /* מאגר קטן מהשלב – משלימים מהשאר בלי לחזור על מה שכבר נבחר */
    const rest = pool.filter(q => !list.includes(q));
    list = list.concat(shuffle(rest, rnd).slice(0, n - list.length));
  }
  return shuffle(list, rnd).slice(0, n).map(q => ({
    kind: 'mapRegion', showMap: true, mapMode: 'regionsOutline', time: tier === 3 ? 26 : 30,
    kicker: tier === 3 ? '🧭 יחסים במרחב' : '🔎 זהו את החבל',
    text: q.q,
    sub: 'לחצו על החבל הנכון במפה',
    targetRegion: q.r,
    hint: { text: regionWhereHint(q.r) },
    explain: q.x
  }));
}

function levelCount(mode, diff = 1) {
  if (mode === 'rockAt') return Math.max(1, Math.ceil(targetsFor(diff).length / sitesPerLevel(mode)));
  /* evenLevels/evenSlice ולא slice רגיל – אחרת שאלות בקצה כל רמת
     קושי נשארות יתומות ואף פעם לא עולות (כמו שקרה ב-TRIVIA). */
  if (mode === 'history') return evenLevels(historyPoolFor(diff).length, sitesPerLevel(mode));
  if (mode === 'periods') return evenLevels(periodPoolFor(diff).length, sitesPerLevel(mode));
  if (BY_DIFF.has(mode)) {
    return Math.max(1, Math.min(12, Math.floor(poolFor(diff).length / sitesPerLevel(mode))));
  }
  switch (mode) {
    /* היה 8 שלבים קבועים של אותה שאלה בדיוק מתוך 13 אזורים – חזרה
       ולא התקדמות. עכשיו המספר נגזר מהתוכן: שני שלבי שמות, ואחריהם
       שלבי תיאור ושלבי יחסים במרחב. */
    case 'regionFind': return REGION_LEVELS.length;
    case 'topics': return EXAM_TOPICS.length;
    case 'trivia': return evenLevels(TRIVIA.length, GAME_CONFIG.questionsPerLevel);
    case 'unesco': return 5;
    case 'rockAt': return Math.ceil(GEO_AREAS.length / GAME_CONFIG.questionsPerLevel);
    case 'rockWhere': return 6;
    case 'geology': return evenLevels(GEO_TRIVIA.length, GAME_CONFIG.questionsPerLevel);
    case 'routes': return pathLevels('routes');
    case 'streams': return pathLevels('streams');
    case 'folds': return pathLevels('folds');
    case 'bounds': return pathLevels('bounds');
  }
  return 8;
}

function sitesForLevel(level, diff, mode) {
  const pool = BY_DIFF.has(mode) ? poolFor(diff) : POOL;
  const n = sitesPerLevel(mode);
  const start = (level - 1) * n;
  let out = pool.slice(start, start + n);
  if (out.length < n) out = out.concat(pool.slice(0, n - out.length));
  return out;
}

function historyPoolFor(diff) { return HISTORY_Q.filter(r => r.t === diff); }
function periodPoolFor(diff) { return PERIOD_Q.filter(r => r.t === diff); }

/* ---------- אחוז הדיוק של מיקום על המפה ---------- */
function accuracyPct(km) {
  if (km <= 3) return 100;
  const k = Math.min(1, (km - 3) / 180);
  return Math.max(0, Math.round(100 * (1 - Math.pow(k, 0.6))));
}
function accuracyWord(p) {
  if (p >= 92) return 'בול במקום';
  if (p >= 80) return 'מדויק';
  if (p >= 65) return 'קרוב מאוד';
  if (p >= 45) return 'בערך שם';
  if (p >= 25) return 'צריך לחדד';
  return 'רחוק';
}

/* ---------- שאלת הדרכה כשאלת משחק ---------- */
function guideQuestion(site, row, rnd) {
  const [type, text, ans, w1, w2, w3, why] = row;
  const t = GUIDE_TYPES[type];
  return {
    kind: 'choice', showMap: false, time: 22, site, guide: true, gType: type,
    kicker: t.icon + ' ' + t.name,
    text, sub: site.n,
    options: shuffle([{ label: ans, correct: true }, { label: w1 }, { label: w2 }, { label: w3 }], rnd),
    hint: { text: 'חשבו על מה שהקבוצה באמת רואה ועושה ב' + site.n },
    explain: why || ans
  };
}
function guideRowsFor(site) { return GUIDE_Q[site.id] || []; }

/* שומר את שלוש שאלות ההדרכה כיחידה על אותו אתר, אבל לא מציב מיד
   אחרי הסבר שאלה שהתשובה שלה כבר כתובה בו. זה חשוב במיוחד אחרי
   שאלת מיקום: עובדת האתר מוצגת במשוב לפני ששאלות ההדרכה מוזרקות. */
function orderedGuideRows(site, prior = '') {
  const left = guideRowsFor(site).slice();
  const out = [];
  let shown = String(prior || '');
  while (left.length) {
    let i = left.findIndex(row => !shown.includes(String(row[2] || '')));
    if (i < 0) i = 0;
    const row = left.splice(i, 1)[0];
    out.push(row);
    shown = String(row[6] || row[2] || '');
  }
  return out;
}

/* ---------- דרכים עתיקות, נהרות ונחלים ---------- */
function pathCenter(it) {
  const n = it.path.length;
  return [it.path.reduce((a, p) => a + p[0], 0) / n,
          it.path.reduce((a, p) => a + p[1], 0) / n];
}
/* מסיחים אמיתיים: התוואים השכנים, כדי שההבחנה תהיה גיאוגרפית ולא מקרית */
function pathDecoys(it, all, k = 4) {
  const c = pathCenter(it);
  return all.filter(x => x.id !== it.id)
    .map(x => { const d = pathCenter(x); return { id: x.id, d: Math.hypot(d[0] - c[0], (d[1] - c[1]) * 1.2) }; })
    .sort((a, b) => a.d - b.d).slice(0, k).map(x => x.id);
}

/* שאלת "איפה עובר התוואי" – התוואים מצוירים בצבע נייטרלי, ולוחצים על הנכון */
function pathLocateQ(it, all, isRoute) {
  const cand = shuffle([it.id, ...pathDecoys(it, all)], mulberry32(hashStr('pl' + it.id)));
  const extra = isRoute
    ? 'התוואי המודרני: ' + it.modern + '. ' + it.guards
    : 'מקור: ' + it.src + ' · שפך: ' + it.out;
  return {
    kind: 'mapPath', showMap: true, mapMode: 'pathPick', time: 26,
    pathKind: isRoute ? 'route' : 'stream',
    targetPath: it.id, candidates: cand,
    kicker: (isRoute ? '🐫 איפה עברה הדרך?' : '💧 איפה עובר הנחל?'),
    text: it.name, sub: isRoute ? (it.alt || '') : (it.kind === 'river' ? 'נהר' : 'נחל'),
    hint: { text: isRoute ? 'תקופה: ' + it.era : 'נשפך אל ' + it.out },
    explain: it.name + ' – ' + it.note + ' ' + extra
  };
}

/* שאלת ידע, ואחריה חשיפת התוואי על המפה */
function pathFactQ(row, it, isRoute, rnd) {
  const extra = isRoute
    ? it.name + ' – ' + it.modern + '. ' + it.guards
    : it.name + ' – מקור: ' + it.src + ', שפך: ' + it.out;
  return {
    kind: 'choice', showMap: true, mapMode: 'pathHidden', time: 24,
    pathKind: isRoute ? 'route' : 'stream', revealPath: it.id,
    kicker: isRoute ? '🐫 דרכים עתיקות' : '💧 נחלים ומעיינות',
    text: row.q, sub: '',
    options: shuffle([{ label: row.a, correct: true }, ...row.w.map(w => ({ label: w }))], rnd),
    hint: { text: isRoute ? 'חשבו על התוואי בשטח: איפה נוח לעבור' : 'חשבו על הטופוגרפיה: לאן המים יורדים' },
    explain: row.e + ' (' + extra + ')'
  };
}

/* ---------- קמרים וקערים ---------- */
/* שאלת האיתור מקבלת שם של מבנה ומבקשת את הציר שלו על המפה */
function foldLocateQ(it, all) {
  const cand = shuffle([it.id, ...pathDecoys(it, all)], mulberry32(hashStr('fl' + it.id)));
  return {
    kind: 'mapPath', showMap: true, mapMode: 'pathPick', time: 26,
    pathKind: 'fold', targetPath: it.id, candidates: cand,
    kicker: '⛰️ איפה עובר הציר?',
    text: it.name, sub: it.unit,
    hint: { text: it.where },
    explain: it.name + ' – ' + it.where + '. מסלע: ' + it.rock + '. ' + it.note
  };
}
/* "קמר או קער" – שתי אפשרויות בלבד, ולכן ההסבר הוא העיקר */
function foldKindQ(it, rnd) {
  const opts = [
    { label: 'קמר – השכבות מתקמרות כלפי מעלה', correct: it.kind === 'anticline' },
    { label: 'קער – השכבות שוקעות כלפי מטה', correct: it.kind === 'syncline' }
  ];
  return {
    kind: 'choice', showMap: true, mapMode: 'pathHidden', time: 20,
    pathKind: 'fold', revealPath: it.id,
    kicker: '⛰️ קמר או קער?',
    text: it.unit + ' – מה המבנה שמתחתיו?', sub: '',
    options: shuffle(opts, rnd),
    hint: { text: 'המסלע מסגיר: ' + it.rock },
    explain: it.name + '. ' + it.note
  };
}
/* מהמבנה לסלע – הקשר שהמשחק בא ללמד */
function foldRockQ(it, all, rnd) {
  /* כמה מבנים חולקים את אותו תיאור מסלע – מסננים כפילויות */
  const seen = new Set([it.rock]);
  const others = all.filter(x => {
    if (x.id === it.id || seen.has(x.rock)) return false;
    seen.add(x.rock); return true;
  });
  const wrong = shuffle(others, rnd).slice(0, 3).map(x => ({ label: x.rock }));
  if (wrong.length < 3) return null;
  return {
    kind: 'choice', showMap: true, mapMode: 'pathHidden', time: 22,
    pathKind: 'fold', revealPath: it.id,
    kicker: '⛰️ מבנה ומסלע',
    text: 'איזה מסלע אופייני ל' + it.unit + '?', sub: '',
    options: shuffle([{ label: it.rock, correct: true }, ...wrong], rnd),
    hint: { text: it.kind === 'anticline' ? 'זהו קמר – ובקמר נחשפות השכבות הקדומות' : 'זהו קער – ובקער נשמרות השכבות הצעירות' },
    explain: it.name + ' – ' + it.rock + '. ' + it.note
  };
}

/* ---------- גבולות ותפרים ---------- */
/* "ל" לפני שם מיודע בולעת את ה"א הידיעה: "הגליל" → "לגליל" */
/* ל' + ה"א הידיעה מתמזגות: "הגליל" → "לגליל". אבל ב"הר", "הרי"
   ו"הרים" ה' היא חלק מהמילה, ולכן "הר אמיר" → "להר אמיר".
   הבדיקה היא רווח או סוף מחרוזת ולא \b: ב-JavaScript גבול מילה
   מוגדר על [A-Za-z0-9_] בלבד, ואות עברית אינה תו מילה. */
const B_NOUN_HE = /^(הרים|הרי|הר)(?=\s|$)/;
const leh = s => 'ל' + (s[0] === 'ה' && !B_NOUN_HE.test(s) ? s.slice(1) : s);
const between = it => 'בין ' + it.a + ' ' + leh(it.b);

function boundLocateQ(it, all) {
  const cand = shuffle([it.id, ...pathDecoys(it, all)], mulberry32(hashStr('bl' + it.id)));
  return {
    kind: 'mapPath', showMap: true, mapMode: 'pathPick', time: 26,
    pathKind: 'bound', targetPath: it.id, candidates: cand,
    kicker: '📐 איפה עובר התפר?',
    text: it.name, sub: between(it),
    hint: { text: 'מפריד ' + between(it) },
    explain: it.name + ' – מפריד ' + between(it) + '. ' + it.note
  };
}
/* "מה מפריד בין X ל-Y" – המסיחים הם תפרים אחרים */
function boundWhatQ(it, all, rnd) {
  const wrong = shuffle(all.filter(x => x.id !== it.id), rnd).slice(0, 3).map(x => ({ label: x.name }));
  return {
    kind: 'choice', showMap: true, mapMode: 'pathHidden', time: 22,
    pathKind: 'bound', revealPath: it.id,
    kicker: '📐 מה מפריד ביניהם?',
    text: 'מה מפריד ' + between(it) + '?', sub: '',
    options: shuffle([{ label: it.name, correct: true }, ...wrong], rnd),
    hint: { text: 'חשבו על הקו בשטח – בקעה, נחל או מתלול' },
    explain: it.note
  };
}
/* תפר שכבר יש עליו שאלה כתובה ביד – לא מייצרים לו שאלה אוטומטית */
function boundHasWritten(it) {
  return STRUCT_Q.some(r => r.b === it.id && r.a === it.name);
}

/* שאלת ידע על המבנה או על התפר, עם חשיפת הקו על המפה */
function structFactQ(row, rnd) {
  const it = row.f ? FOLD_BY_ID[row.f] : row.b ? BOUND_BY_ID[row.b] : null;
  return {
    kind: 'choice', showMap: !!it, mapMode: it ? 'pathHidden' : undefined, time: 24,
    pathKind: row.f ? 'fold' : 'bound', revealPath: it ? it.id : undefined,
    kicker: row.f ? '⛰️ מבנה גיאולוגי' : '📐 גבולות ותפרים',
    text: row.q, sub: '',
    options: shuffle([{ label: row.a, correct: true }, ...row.w.map(w => ({ label: w }))], rnd),
    hint: { text: row.f ? 'קמר חושף שכבות קדומות, קער שומר שכבות צעירות' : 'הגבולות בשטח הם בקעות, נחלים ומתלולים' },
    explain: row.e
  };
}

/* כל הנוסחים נשמרים לפי התוואי שלהם. pathSequence מערבב אחר כך
   בין התוואים, תוך שמירת הסדר הפנימי: קודם איתור ורק אחריו ידע. */
let _pathPools = {};
function pathPool(mode) {
  if (_pathPools[mode]) return _pathPools[mode];
  const out = [];
  if (mode === 'folds') {
    FOLDS.forEach(it => {
      out.push(() => foldLocateQ(it, FOLDS));
      out.push(rnd => foldKindQ(it, rnd));
      if (foldRockQ(it, FOLDS, mulberry32(1))) out.push(rnd => foldRockQ(it, FOLDS, rnd));
    });
    STRUCT_Q.filter(r => r.f || (!r.f && !r.b)).forEach(r => out.push(rnd => structFactQ(r, rnd)));
    return (_pathPools[mode] = out);
  }
  if (mode === 'bounds') {
    BOUNDS.forEach(it => {
      out.push(() => boundLocateQ(it, BOUNDS));
      if (!boundHasWritten(it)) out.push(rnd => boundWhatQ(it, BOUNDS, rnd));
    });
    STRUCT_Q.filter(r => r.b).forEach(r => out.push(rnd => structFactQ(r, rnd)));
    return (_pathPools[mode] = out);
  }
  const isRoute = mode === 'routes';
  const all = isRoute ? ROUTES : STREAMS;
  const rows = isRoute ? ROUTE_Q : STREAM_Q;
  const key = isRoute ? 'r' : 's';
  all.forEach(it => {
    out.push(() => pathLocateQ(it, all, isRoute));
    rows.filter(x => x[key] === it.id).forEach(row =>
      out.push(rnd => pathFactQ(row, it, isRoute, rnd)));
  });
  return (_pathPools[mode] = out);
}

/* בונים פעם אחת רצף מלא לכל מצב תוואי. כך אפשר לפזר שאלות על אותו
   נחל/דרך/מבנה גם מעבר לגבולות של שלב, בלי לאבד שאלות בקצוות. */
let _pathSequences = {};
function pathSequence(mode) {
  if (_pathSequences[mode]) return _pathSequences[mode];
  const rnd = mulberry32(hashStr('path-build#' + mode));
  const qs = pathPool(mode).map(f => f(rnd)).filter(Boolean);
  return (_pathSequences[mode] = sequenceTopicQueues(qs, 'path-order#' + mode, 2));
}
/* ---------- חלוקה אחידה לשלבים ----------
   slice רגיל משאיר שאלות מיותמות בסוף המאגר או שלב אחרון קטוע.
   כאן מחלקים את המאגר לשלבים שווים בגודלם, בלי לאבד אף שאלה. */
function evenLevels(len, per) { return Math.max(1, Math.round(len / per)); }
function evenSlice(arr, level, per) {
  const lv = evenLevels(arr.length, per);
  const l = Math.min(Math.max(1, level), lv);
  return arr.slice(Math.floor((l - 1) * arr.length / lv), Math.floor(l * arr.length / lv));
}
function pathLevels(mode) { return evenLevels(pathSequence(mode).length, sitesPerLevel(mode)); }
function pathSlice(mode, level) { return evenSlice(pathSequence(mode), level, sitesPerLevel(mode)); }

function distractorSites(site, count, rnd) {
  const same = SITES.filter(s => s.r === site.r && s.id !== site.id);
  const near = SITES.filter(s => s.id !== site.id && s.r !== site.r)
    .sort((a, b) => GameMap.haversine(site.lat, site.lon, a.lat, a.lon) -
                    GameMap.haversine(site.lat, site.lon, b.lat, b.lon));
  const bag = shuffle(same, rnd).concat(near.slice(0, 14));
  const out = [];
  for (const s of bag) { if (out.length >= count) break; if (!out.includes(s)) out.push(s); }
  return out;
}

/* ---------- מה בסביבתי ----------
   סיבוב חי לפי מיקום אמיתי: לא שלב שמורה, לא מקבל כוכבים, ולא
   חוזר על עצמו באותה צורה פעמיים – כל השאלות נבנות מהאתרים
   הקרובים ביותר למכשיר ברגע הלחיצה. */
const NEARBY_COUNT = 8;

function distanceLabel(km) {
  if (km < 1) return Math.max(1, Math.round(km * 1000)) + ' מ׳';
  if (km < 10) return km.toFixed(1) + ' ק״מ';
  return Math.round(km) + ' ק״מ';
}

function sitesByDistance(loc) {
  return SITES.map(s => ({ s, km: GameMap.haversine(loc.lat, loc.lon, s.lat, s.lon) }))
    .sort((a, b) => a.km - b.km);
}

const nearbyKicker = km => '📍 מה בסביבתי · ' + distanceLabel(km) + ' מכאן';

/* שלושה סוגי שאלה, בדיוק כמו locate / identify / regionOf –
   רק שהאתר נבחר לפי מרחק במקום לפי שלב */
function nearbyLocateQ(s, km) {
  return {
    kind: 'mapPoint', showMap: true, site: s, time: 25,
    kicker: nearbyKicker(km), text: s.n,
    sub: CATEGORIES[s.c].icon + ' ' + CATEGORIES[s.c].name,
    target: { lat: s.lat, lon: s.lon },
    hint: { text: 'האזור: ' + REGION_BY_ID[s.r].name, region: s.r },
    explain: s.f
  };
}
function nearbyIdentifyQ(s, km) {
  const wrong = distractorSites(s, 3, Math.random);
  return {
    kind: 'choice', showMap: true, mapMode: 'pinRegion', site: s, time: 20,
    kicker: nearbyKicker(km), text: 'איזה אתר מסומן בסיכה?', sub: '',
    options: shuffle([{ label: s.n, correct: true }, ...wrong.map(w => ({ label: w.n }))]),
    hint: { text: 'האתר נמצא ב' + REGION_BY_ID[s.r].name },
    explain: s.f
  };
}
function nearbyRegionQ(s, km) {
  const buddy = SITES.filter(x => x.r === s.r && x.id !== s.id && x.lvl === 1)[0] ||
                SITES.filter(x => x.r === s.r && x.id !== s.id)[0];
  return {
    kind: 'mapRegion', showMap: true, mapMode: 'regions', site: s, time: 20,
    kicker: nearbyKicker(km), text: s.n, sub: 'לחצו על האזור הנכון במפה',
    targetRegion: s.r,
    hint: buddy ? { text: 'באותו אזור נמצא גם: ' + buddy.n, pin: buddy } : { text: REGION_BY_ID[s.r].desc },
    explain: s.n + ' – ' + REGION_BY_ID[s.r].name + '. ' + s.f
  };
}
const NEARBY_BUILDERS = [nearbyLocateQ, nearbyIdentifyQ, nearbyRegionQ];

/* מסודר מהקרוב לרחוק בכוונה – "קודם מה שממש לידך" */
function buildNearby(loc) {
  return sitesByDistance(loc).slice(0, NEARBY_COUNT)
    .map(({ s, km }, i) => NEARBY_BUILDERS[i % NEARBY_BUILDERS.length](s, km));
}

/* עטיפת Promise סביב ה-API של הדפדפן, עם דיוק נמוך יחסית – מספיק
   כדי לדרג אתרים בקנה מידה ארצי, ומהיר וחסכוני יותר בסוללה */
function getLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('unsupported')); return; }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      reject,
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 5 * 60 * 1000 }
    );
  });
}
function locErrorMsg(e) {
  if (e && e.message === 'unsupported') return 'הדפדפן הזה לא תומך באיתור מיקום.';
  if (e && e.code === 1) return 'לא אישרתם גישה למיקום. אפשר לאשר בהגדרות הדפדפן ולנסות שוב.';
  if (e && e.code === 2) return 'לא הצלחנו לאתר את המיקום כרגע. נסו שוב בעוד רגע.';
  if (e && e.code === 3) return 'איתור המיקום ארך יותר מדי זמן. נסו שוב.';
  return 'לא הצלחנו לאתר את המיקום.';
}

/* ---------- בניית שאלות ---------- */
function buildQuestionsRaw(mode, level, diff = 1) {
  const rnd = mulberry32(hashStr(mode + '#' + diff + '#' + level));
  const n = GAME_CONFIG.questionsPerLevel;

  if (mode === 'guide') {
    const out = [];
    sitesForLevel(level, diff, mode).forEach(s =>
      orderedGuideRows(s).forEach(row => out.push(guideQuestion(s, row, rnd))));
    return out;
  }

  if (mode === 'locate') {
    return sitesForLevel(level, diff, mode).map(s => ({
      kind: 'mapPoint', showMap: true, site: s, time: 25,
      kicker: 'מקמו על המפה',
      text: s.n,
      sub: CATEGORIES[s.c].icon + ' ' + CATEGORIES[s.c].name,
      target: { lat: s.lat, lon: s.lon },
      hint: { text: 'האזור: ' + REGION_BY_ID[s.r].name, region: s.r },
      explain: s.f
    }));
  }

  if (mode === 'identify') {
    return sitesForLevel(level, diff, mode).map(s => {
      const wrong = distractorSites(s, 3, rnd);
      return {
        kind: 'choice', showMap: true, mapMode: 'pinRegion', site: s, time: 20,
        kicker: 'זיהוי אתר',
        text: 'איזה אתר מסומן בסיכה?',
        sub: '',
        options: shuffle([{ label: s.n, correct: true }, ...wrong.map(w => ({ label: w.n }))], rnd),
        hint: { text: 'האתר נמצא ב' + REGION_BY_ID[s.r].name },
        explain: s.f
      };
    });
  }

  if (mode === 'regionOf') {
    return sitesForLevel(level, diff, mode).map(s => {
      const buddy = SITES.filter(x => x.r === s.r && x.id !== s.id && x.lvl === 1)[0] ||
                    SITES.filter(x => x.r === s.r && x.id !== s.id)[0];
      return {
        kind: 'mapRegion', showMap: true, mapMode: 'regions', site: s, time: 20,
        kicker: 'לאיזה חבל ארץ שייך?',
        text: s.n,
        sub: 'לחצו על האזור הנכון במפה',
        targetRegion: s.r,
        hint: buddy ? { text: 'באותו אזור נמצא גם: ' + buddy.n, pin: buddy } : { text: REGION_BY_ID[s.r].desc },
        explain: s.n + ' – ' + REGION_BY_ID[s.r].name + '. ' + s.f
      };
    });
  }

  if (mode === 'regionFind') return regionFindLevel(level, n, rnd);

  if (mode === 'trivia') {
    return evenSlice(TRIVIA, level, n).map(t => ({
      kind: 'choice', showMap: false, time: 22,
      kicker: 'חידון מורה הדרך',
      text: t.q, sub: '',
      options: shuffle([{ label: t.a, correct: true }, ...t.w.map(w => ({ label: w }))], rnd),
      site: t.site ? SITE_BY_ID[t.site] : null,
      hint: t.site ? { text: 'קשור לאתר באזור ' + REGION_BY_ID[SITE_BY_ID[t.site].r].name } : { text: 'חשבו על ההקשר ההיסטורי' },
      /* t.x – הסבר משלה. משמש בעיקר בשאלות שיא, שבהן המספרים
         הוסרו מהמסיחים כדי לא להסגיר את התשובה, ומופיעים כאן. */
      explain: t.x || (t.site && SITE_BY_ID[t.site]
        ? SITE_BY_ID[t.site].n + ': ' + SITE_BY_ID[t.site].f : t.a)
    }));
  }

  if (mode === 'rockAt') {
    const per = sitesPerLevel('rockAt');
    const pool = shuffle(targetsFor(diff), mulberry32(hashStr('rockAt#' + diff)));
    let list = pool.slice((level - 1) * per, (level - 1) * per + per);
    if (!list.length) list = pool.slice(0, per);
    return list.map(t => {
      const rockKey = t.area ? AREA_BY_ID[t.area].rock : t.rock;
      const right = ROCKS[rockKey];
      const wrong = shuffle(Object.keys(ROCKS).filter(k => k !== rockKey), rnd).slice(0, 3);
      const note = t.note || (t.area ? AREA_BY_ID[t.area].note : '');
      return {
        kind: 'choice', showMap: true, mapMode: 'geoProbe', target: t, rock: rockKey, time: 24,
        kicker: '🪨 איזה סלע יש כאן?',
        text: t.name, sub: t.area ? 'האזור המודגש על המפה' : 'הנקודה המודגשת על המפה',
        options: shuffle([{ label: right.name, correct: true, rk: rockKey },
          ...wrong.map(k => ({ label: ROCKS[k].name, rk: k }))], rnd),
        hint: { text: 'התקופה: ' + right.period },
        explain: t.name + ' – ' + right.name + ' (' + right.group + ', ' + right.period + '). ' + note
      };
    });
  }

  if (mode === 'history') {
    const per = sitesPerLevel('history');
    return evenSlice(historyPoolFor(diff), level, per).map(row => ({
      kind: 'choice', showMap: false, time: 22,
      kicker: '🎖️ ידיעת המדינה',
      text: row.q, sub: '',
      options: shuffle([{ label: row.a, correct: true }, ...row.w.map(w => ({ label: w }))], rnd),
      hint: { text: 'חשבו על הרצף הכרונולוגי' },
      explain: row.x || row.a
    }));
  }

  if (mode === 'periods') {
    const per = sitesPerLevel('periods');
    return evenSlice(periodPoolFor(diff), level, per).map(row => {
      /* הרכבת סדר על ציר הזמן. ההסבר נבנה מהנתונים עצמם – הסדר
         הנכון עם התאריכים, ואחריו התקופה המשותפת. */
      if (row.tl) {
        const list = row.tl.items.map((it, i) => (i + 1) + '. ' + it.label + ' – ' + it.when).join('  ·  ');
        const per2 = row.tl.period && PERIOD_BY_ID[row.tl.period];
        return {
          kind: 'timeline', showMap: false, time: row.tl.time || 45,
          tl: row.tl,
          kicker: '📜 סדרו על ציר הזמן',
          text: row.tl.q || 'מה קדם למה?',
          sub: 'מוקדם משמאל · מאוחר מימין',
          hint: { text: 'הראשון בציר: ' + row.tl.items[0].label },
          explain: list + (per2 ? '  |  כולם ' + per2.name + ' (' + per2.range + ').' : '') +
            (row.tl.x ? '  ' + row.tl.x : '')
        };
      }
      /* שאלת שכנה על ציר הזמן. המסיח הראשון הוא תמיד התקופה
         מהכיוון ההפוך – מי שיודע את הסביבה אבל מתבלבל בכיוון
         ייפול בו, וזה בדיוק מה שהשאלה באה לבדוק. אחריו תקופות
         רחוקות יותר באותו כיוון. */
      if (row.after || row.before) {
        const isAfter = !!row.after;
        const base = PERIOD_BY_ID[row.after || row.before];
        const step = isAfter ? 1 : -1;
        const correct = PERIODS[base.i + step];
        const wrong = [base.i - step, base.i + step * 2, base.i + step * 3, base.i - step * 2]
          .map(i => PERIODS[i])
          .filter(p => p && p.id !== correct.id)
          .slice(0, 3);
        return {
          kind: 'choice', showMap: false, time: 22,
          kicker: '📜 מה בא אחר כך?',
          text: 'איזו תקופה באה מיד ' + (isAfter ? 'אחרי' : 'לפני') + ' ' + base.name + '?',
          sub: base.range,
          options: shuffle([{ label: correct.name, correct: true },
            ...wrong.map(p => ({ label: p.name }))], rnd),
          hint: { text: 'שימו לב לכיוון – קדימה בזמן או אחורה' },
          explain: (isAfter ? 'אחרי ' : 'לפני ') + base.name + ' (' + base.range + ') ' +
            (isAfter ? 'באה ' : 'הייתה ') + correct.name + ' (' + correct.range + ').'
        };
      }
      return {
        kind: 'choice', showMap: false, time: 22,
        kicker: '📜 ציר הזמן',
        text: row.q, sub: '',
        options: shuffle([{ label: row.a, correct: true }, ...row.w.map(w => ({ label: w }))], rnd),
        hint: { text: 'חשבו על סדר התקופות' },
        explain: row.x || row.a
      };
    });
  }

  if (mode === 'rockWhere') {
    const keys = Object.keys(ROCKS).filter(k => GEO_AREAS.some(a => a.rock === k));
    const order = shuffle(keys, mulberry32(hashStr('rockWhere#' + level)));
    const list = [];
    while (list.length < n) list.push(order[list.length % order.length]);
    return list.map(k => {
      const r = ROCKS[k];
      return {
        kind: 'geoArea', showMap: true, mapMode: 'geoBlank', time: 22, rock: k,
        kicker: '⛏️ איפה הסלע הזה?',
        text: r.name, sub: r.group + ' · ' + r.age,
        hint: { text: 'רמז: ' + r.where },
        explain: r.name + ' – ' + r.where + '. ' + r.traits
      };
    });
  }

  if (mode === 'geology') {
    return evenSlice(GEO_TRIVIA, level, n).map(t => ({
      kind: 'choice', showMap: false, time: 22,
      kicker: '🌋 חידון גיאולוגי', text: t.q, sub: '',
      options: shuffle([{ label: t.a, correct: true }, ...t.w.map(w => ({ label: w }))], rnd),
      hint: { text: 'חשבו על הסלע ועל מה שהוא עושה לנוף' },
      explain: t.x || t.a
    }));
  }

  if (mode === 'routes' || mode === 'streams' || mode === 'folds' || mode === 'bounds') {
    return pathSlice(mode, level);
  }

  /* נושאים במבחן: לכל אתר של הנושא – איפה הוא, ובאיזה חבל ארץ. */
  if (mode === 'topics') {
    const t = EXAM_TOPICS[level - 1] || EXAM_TOPICS[0];
    const qs = [];
    t.sites.forEach(s => {
      qs.push({
        kind: 'mapPoint', showMap: true, site: s, time: 25,
        kicker: t.emoji + ' ' + t.title + ' · מקמו על המפה',
        text: s.n, sub: CATEGORIES[s.c].icon + ' ' + CATEGORIES[s.c].name,
        target: { lat: s.lat, lon: s.lon },
        hint: { text: 'האזור: ' + REGION_BY_ID[s.r].name, region: s.r },
        explain: s.f
      });
      qs.push({
        kind: 'mapRegion', showMap: true, mapMode: 'regions', site: s, time: 20,
        kicker: t.emoji + ' ' + t.title + ' · באיזה חבל ארץ?',
        text: s.n, sub: 'לחצו על האזור הנכון במפה',
        targetRegion: s.r,
        hint: { text: REGION_BY_ID[s.r].desc },
        explain: s.n + ' – ' + REGION_BY_ID[s.r].name + '. ' + s.f
      });
    });
    return shuffle(qs, rnd).slice(0, 10);
  }

  if (mode === 'unesco') {
    const qs = [];
    const nonU = SITES.filter(s => !s.u);
    UNESCO_SITES.forEach(s => {
      qs.push({
        kind: 'choice', showMap: false, time: 20, site: s,
        kicker: 'מורשת עולמית', text: 'איזה מהאתרים הוא אתר מורשת עולמית של אונסק״ו?', sub: '',
        options: shuffle([{ label: s.n, correct: true },
          ...shuffle(nonU, rnd).slice(0, 3).map(x => ({ label: x.n }))], rnd),
        hint: { text: 'האתר נמצא ב' + REGION_BY_ID[s.r].name },
        explain: s.n + ': ' + s.f
      });
      qs.push({
        kind: 'mapPoint', showMap: true, time: 25, site: s,
        kicker: 'מורשת עולמית · מיקום', text: s.n, sub: '🏆 אתר מורשת עולמית',
        target: { lat: s.lat, lon: s.lon },
        hint: { text: 'האזור: ' + REGION_BY_ID[s.r].name, region: s.r },
        explain: s.f
      });
      qs.push({
        kind: 'mapRegion', showMap: true, mapMode: 'regions', time: 20, site: s,
        kicker: 'מורשת עולמית · אזור', text: s.n, sub: 'באיזה חבל ארץ?',
        targetRegion: s.r,
        hint: { text: REGION_BY_ID[s.r].desc },
        explain: s.n + ' – ' + REGION_BY_ID[s.r].name
      });
    });
    const all = shuffle(qs, mulberry32(hashStr('unesco-all')));
    const start = (level - 1) * n;
    let out = all.slice(start, start + n);
    if (out.length < n) out = out.concat(all.slice(0, n - out.length));
    return out;
  }
  return [];
}

/* ---------- סדר שאלות בלי רמז מהמסך הקודם ----------
   אותו נושא מקבל מרווח של שתי שאלות כשאפשר: תוואי, אתר, חבל ארץ
   או יחידת סלע. בנוסף נמנעת הצבה של שאלה אם התשובה שלה מופיעה
   במפורש במשוב של השאלה הקודמת. הערבוב יציב לפי מצב ושלב. */
function questionKeys(q) {
  const keys = [];
  const path = q.targetPath || q.revealPath;
  if (path && q.pathKind) keys.push('path:' + q.pathKind + ':' + path);
  if (q.targetRegion) keys.push('region:' + q.targetRegion);
  if (q.rock) keys.push('rock:' + q.rock);
  if (q.site) keys.push('site:' + q.site.id);
  return keys;
}

function questionPrimaryKey(q, i = 0) {
  const path = q.targetPath || q.revealPath;
  if (path && q.pathKind) return 'path:' + q.pathKind + ':' + path;
  return questionKeys(q)[0] || 'question:' + i;
}

function questionAnswer(q) {
  if (q.kind === 'choice') {
    const right = (q.options || []).find(o => o.correct);
    return right ? right.label : '';
  }
  if (q.kind === 'mapPath') {
    const books = { route: ROUTE_BY_ID, stream: STREAM_BY_ID, fold: FOLD_BY_ID, bound: BOUND_BY_ID };
    const it = books[q.pathKind] && books[q.pathKind][q.targetPath];
    return it ? it.name : '';
  }
  if (q.kind === 'mapRegion') return (REGION_BY_ID[q.targetRegion] || {}).name || '';
  if (q.kind === 'mapPoint') return q.site ? q.site.n : q.text;
  if (q.kind === 'geoArea') return (ROCKS[q.rock] || {}).name || '';
  return '';
}

function questionReveal(q) {
  const text = [q.text, q.sub, q.explain, questionAnswer(q)];
  const id = q.targetPath || q.revealPath;
  if (id && q.pathKind) {
    const books = { route: ROUTE_BY_ID, stream: STREAM_BY_ID, fold: FOLD_BY_ID, bound: BOUND_BY_ID };
    const it = books[q.pathKind] && books[q.pathKind][id];
    if (it) {
      text.push(it.name, it.note, it.modern, it.guards, it.src, it.out,
        it.kind === 'anticline' ? 'קמר' : it.kind === 'syncline' ? 'קער' : '',
        it.rock, it.a, it.b);
    }
  }
  return text.filter(Boolean).join(' | ');
}

function revealsNextAnswer(prev, next) {
  if (!prev || !next) return false;
  const answer = String(questionAnswer(next) || '').trim();
  return answer.length >= 5 && questionReveal(prev).includes(answer);
}

function sharesQuestionKey(a, b) {
  const ak = new Set(questionKeys(a));
  return questionKeys(b).some(k => ak.has(k));
}

/* ערבוב רגיל למצבים שאין בהם סדר פנימי מחייב. שאלות עם המפתח
   הנדיר/צפוף ביותר נבחרות קודם כדי שלא יישאר בסוף זוג בלתי נמנע. */
function sequenceQuestions(qs, seed, gap = 2) {
  const rnd = mulberry32(hashStr(seed));
  const rows = qs.map((q, i) => ({ q, i, tie: rnd() }));
  const pressure = x => questionKeys(x.q).reduce((n, key) =>
    n + rows.filter(y => questionKeys(y.q).includes(key)).length, 0);
  rows.sort((a, b) => pressure(b) - pressure(a) || a.tie - b.tie || a.i - b.i);

  /* שלב מכיל לכל היותר תשע שאלות, ולכן חיפוש קטן עם נסיגה עדיף
     על ערבוב חמדני שעלול להשאיר דווקא בסוף את הזוג הבעייתי. */
  const arrange = (minGap, avoidLeak) => {
    const used = new Set(), out = [];
    const walk = () => {
      if (out.length === rows.length) return true;
      for (const row of rows) {
        if (used.has(row.i)) continue;
        const recent = out.slice(-minGap);
        if (recent.some(q => sharesQuestionKey(q, row.q))) continue;
        if (avoidLeak && revealsNextAnswer(out[out.length - 1], row.q)) continue;
        used.add(row.i); out.push(row.q);
        if (walk()) return true;
        out.pop(); used.delete(row.i);
      }
      return false;
    };
    return walk() ? out : null;
  };

  return arrange(gap, true) || arrange(1, true) || arrange(0, true) ||
    arrange(1, false) || rows.map(x => x.q);
}

/* במצבי התוואי חייבים לשמור על סדר פנימי: שאלת האיתור של כל נושא
   קודמת לשאלות הידע שלו. לכן מערבבים תורים, ולא שאלות בודדות. */
function sequenceTopicQueues(qs, seed, gap = 2) {
  const rnd = mulberry32(hashStr(seed));
  const groups = new Map();
  qs.forEach((q, i) => {
    const key = questionPrimaryKey(q, i);
    if (!groups.has(key)) groups.set(key, { key, rows: [], tie: rnd() });
    groups.get(key).rows.push(q);
  });
  const out = [];
  while (groups.size) {
    const recent = out.slice(-gap);
    let eligible = [...groups.values()].filter(g => {
      const q = g.rows[0];
      return !recent.some(prev => sharesQuestionKey(prev, q)) &&
        !revealsNextAnswer(out[out.length - 1], q);
    });
    if (!eligible.length) {
      eligible = [...groups.values()].filter(g => {
        const q = g.rows[0];
        return !sharesQuestionKey(out[out.length - 1] || {}, q) &&
          !revealsNextAnswer(out[out.length - 1], q);
      });
    }
    if (!eligible.length) eligible = [...groups.values()];
    eligible.sort((a, b) => b.rows.length - a.rows.length || a.tie - b.tie);
    const group = eligible[0];
    out.push(group.rows.shift());
    if (!group.rows.length) groups.delete(group.key);
  }
  return out;
}

function buildQuestions(mode, level, diff = 1) {
  const qs = buildQuestionsRaw(mode, level, diff);
  /* שלוש שאלות ההדרכה נשארות יחד בכוונה; הסדר הפנימי שלהן כבר
     מטופל ב-orderedGuideRows. רצפי התוואי פוזרו לפני חלוקת השלבים. */
  if (mode === 'guide' || mode === 'routes' || mode === 'streams' ||
      mode === 'folds' || mode === 'bounds') return qs;
  return sequenceQuestions(qs, 'question-order#' + mode + '#' + diff + '#' + level, 2);
}

/* ------------------------------------ תרגול טעויות ----
   כל שאלה שנפלה נשמרת כהפניה – מצב, רמה, שלב וזיהוי השאלה –
   ולא כאובייקט. כך אפשר לבנות אותה מחדש בכל פעם מהנתונים,
   וגם שמירה ישנה נשארת תקפה אחרי עדכון תוכן.               */
const MISS_CAP = 80;
const missKey = q => q.kind + '|' + q.text;

function recordMiss(q) {
  /* "מה בסביבתי" תלוי במיקום חי – buildQuestions לא יודע לשחזר
     אותו לפי (מצב, רמה, קושי), ולכן טעות משם הייתה נשארת תקועה
     ביומן הטעויות לצמיתות, בלי שתרגול הטעויות יוכל אי־פעם לפרוק
     אותה. כמו יומי, לא נכנס ליומן. */
  if (!G || G.daily || G.nearby) return;
  /* שאלות הדרכה שמוזרקות תוך כדי אינן חלק מהשלב הבנוי */
  if (q.guide && G.mode !== 'guide') return;
  const rec = { m: G.mode, d: G.diff, l: G.level, k: missKey(q), t: Date.now() };
  SAVE.misses = [rec, ...(SAVE.misses || []).filter(x => x.k !== rec.k)].slice(0, MISS_CAP);
}
function clearMiss(q) {
  const k = missKey(q);
  const before = (SAVE.misses || []).length;
  SAVE.misses = (SAVE.misses || []).filter(x => x.k !== k);
  return SAVE.misses.length !== before;
}
function missCount() { return (SAVE.misses || []).length; }

/* בונה מחדש את השאלות שנכשלו. הפניה שכבר אין לה מקור בתוכן
   – למשל אחרי עדכון – פשוט נושרת. */
function buildPractice(limit = 10) {
  const want = (SAVE.misses || []).slice(0, limit);
  const byLevel = {};
  want.forEach(r => {
    const key = r.m + '|' + r.d + '|' + r.l;
    (byLevel[key] = byLevel[key] || []).push(r.k);
  });
  const out = [];
  const alive = new Set();
  for (const key in byLevel) {
    const [m, d, l] = key.split('|');
    let qs = [];
    try { qs = buildQuestions(m, +l, +d); } catch (e) { continue; }
    const want2 = new Set(byLevel[key]);
    qs.forEach(q => {
      if (want2.has(missKey(q))) { out.push(q); alive.add(missKey(q)); }
    });
  }
  /* מנקים הפניות שאבד להן המקור, כדי שהמונה יישאר כן */
  const dead = (SAVE.misses || []).filter(r => !alive.has(r.k) && want.some(w => w.k === r.k));
  if (dead.length) {
    SAVE.misses = SAVE.misses.filter(r => !dead.includes(r));
    persist();
  }
  /* לפי סדר השמירה – הטעות האחרונה ראשונה */
  const order = want.map(r => r.k);
  return out.sort((a, b) => order.indexOf(missKey(a)) - order.indexOf(missKey(b)));
}

function startPractice() {
  const qs = buildPractice(10);
  if (!qs.length) { toast('אין טעויות לתרגל – כל הכבוד'); renderPracticeRow(); return; }
  startGame('practice', 0, { practice: true, qs });
}
/* להבת הרצף ורצועת שבעת הימים */
function renderStreak() {
  const n = SAVE.streak || 0;
  $('#hud-streak').textContent = n;
  const chip = $('#streak-chip');
  chip.classList.toggle('hot', n > 0);
  chip.classList.toggle('cold', n === 0);

  const strip = $('#week-strip');
  const today = dayKey();
  strip.innerHTML = weekDays().map((d, i) => {
    const done = playedOn(d);
    const isToday = d === today;
    const future = d > today;
    return `<span class="wd${done ? ' on' : ''}${isToday ? ' today' : ''}${future ? ' future' : ''}">
              <i>${DAY_LETTER[i]}</i></span>`;
  }).join('');
  const sh = $('#shield-have');
  if (sh) sh.textContent = SAVE.shields || 0;
}

function renderPracticeRow() {
  const row = $('#practice-row');
  if (!row) return;
  const n = missCount();
  row.hidden = n === 0;
  $('#miss-count').textContent = n;
}

/* מאגר מעורב לאתגר היומי */
function buildDaily() {
  const key = new Date().toISOString().slice(0, 10);
  const rnd = mulberry32(hashStr('daily-' + key));
  const all = [];
  ['identify', 'regionOf', 'trivia', 'guide'].forEach(m => {
    DIFFS.forEach(d => {
      for (let l = 1; l <= levelCount(m, d.id); l++) all.push(...buildQuestions(m, l, d.id));
    });
  });
  return { key, qs: shuffle(all, rnd).slice(0, 10) };
}

/* --------------------------------------------- מפה ---- */
let mapWrap = null;
function ensureMap() {
  if (mapWrap) return;
  mapWrap = document.createElement('div');
  mapWrap.style.cssText = 'position:absolute;inset:0';
  GameMap.init(mapWrap);
}
function mountMap(hostId) {
  ensureMap();
  const host = document.getElementById(hostId);
  if (mapWrap.parentNode !== host) host.appendChild(mapWrap);
}

/* --------------------------------------------- מסכים ---- */
let currentScreen = 'home';
function show(id) {
  $$('.screen').forEach(s => s.classList.remove('active'));
  $('#screen-' + id).classList.add('active');
  $('#screen-' + id).scrollTop = 0;
  currentScreen = id;
}

function toast(msg, ms = 1900) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove('on'), ms);
}

/* --------------------------------------------- HUD ---- */
function totalStarsMax() {
  return MODES.reduce((a, m) => a + (BY_DIFF.has(m.id)
    ? DIFFS.reduce((b, d) => b + levelCount(m.id, d.id), 0)
    : levelCount(m.id)) * 3, 0);
}
function totalStars() {
  let s = 0;
  for (const m in SAVE.stars) for (const l in SAVE.stars[m]) s += SAVE.stars[m][l];
  return s;
}
function renderHUD() {
  $('#hud-coins').textContent = SAVE.coins;
  $('#hud-stars').textContent = totalStars() + '/' + totalStarsMax();
  const r = rankOf(SAVE.xp);
  $('#hud-rank').textContent = r.name;
  $('#xp-label').textContent = 'דרגה ' + r.lvl + ' · ' + r.name;
  if (r.max) {
    $('#xp-next').textContent = SAVE.xp + ' נק׳';
    $('#xp-fill').style.width = '100%';
  } else {
    $('#xp-next').textContent = SAVE.xp + ' / ' + r.next + ' נק׳';
    $('#xp-fill').style.width = Math.min(100, ((SAVE.xp - r.base) / (r.next - r.base)) * 100) + '%';
  }
  renderPracticeRow();
  renderStreak();
  $('#cost-fifty').textContent = GAME_CONFIG.fiftyCost;
  $('#cost-hint').textContent = GAME_CONFIG.hintCost;
  $('#cost-skip').textContent = GAME_CONFIG.skipCost;
}

function renderModes() {
  const g = $('#modes-grid');
  g.innerHTML = '';
  MODES.forEach(m => {
    const total = BY_DIFF.has(m.id)
      ? DIFFS.reduce((b, d) => b + levelCount(m.id, d.id), 0)
      : levelCount(m.id);
    const got = (BY_DIFF.has(m.id) ? DIFFS.map(d => diffKey(m.id, d.id)) : [m.id])
      .reduce((a, k) => a + Object.values(SAVE.stars[k] || {}).reduce((x, y) => x + y, 0), 0);
    const b = document.createElement('button');
    b.className = 'mode-card';
    b.style.setProperty('--mc', m.color);
    b.innerHTML = `
      ${SAVE.fresh && SAVE.fresh[m.id] ? '<span class="mode-new">חדש</span>' : ''}
      <div class="mode-ico">${m.icon}</div>
      <h3>${m.name}</h3>
      <p>${m.tag}</p>
      <div class="mode-prog">
        <span>★ ${got}/${total * 3}</span>
        <span class="bar"><i style="width:${(got / (total * 3)) * 100}%"></i></span>
      </div>`;
    b.onclick = () => { SFX.tap(); openLevels(m.id); };
    g.appendChild(b);
  });
  $('#site-count').textContent = SITES.length;
}

/* --------------------------------------------- שלבים ---- */
let curMode = null, curDiff = 1;
function openLevels(mode, diff) {
  curMode = mode;
  if (diff) curDiff = diff;
  const m = MODE_BY_ID[mode];
  $('#lv-mode-icon').textContent = m.icon;
  $('#lv-mode-name').textContent = m.name;
  $('#lv-mode-desc').textContent = m.desc;

  const tabs = $('#diff-tabs');
  tabs.innerHTML = '';
  if (BY_DIFF.has(mode)) {
    DIFFS.forEach(d => {
      const b = document.createElement('button');
      b.className = 'diff-tab' + (curDiff === d.id ? ' on' : '');
      b.innerHTML = `${d.name}<small>${poolFor(d.id).length} אתרים · ${d.sub}</small>`;
      b.onclick = () => { SFX.tap(); openLevels(mode, d.id); };
      tabs.appendChild(b);
    });
  }

  const g = $('#levels-grid');
  g.innerHTML = '';
  const total = levelCount(mode, curDiff);
  const stars = SAVE.stars[diffKey(mode, curDiff)] || {};
  for (let i = 1; i <= total; i++) {
    const got = stars[i] || 0;
    /* בנושאים כל שלב עומד בפני עצמו, ולכן כולם פתוחים ומוצגים בשם הנושא */
    const topic = mode === 'topics' ? EXAM_TOPICS[i - 1] : null;
    const unlocked = !!topic || i === 1 || (stars[i - 1] || 0) > 0;
    const b = document.createElement('button');
    b.className = 'level-btn' + (topic ? ' topic' : '') + (unlocked ? (got ? ' done' : '') : ' locked');
    b.innerHTML = topic
      ? `<span class="num">${topic.emoji}</span><span class="tname">${topic.title}</span><span class="st">${'★'.repeat(got).replace(/★/g, '<b>★</b>')}${'☆'.repeat(3 - got)}</span>`
      : unlocked
      ? `<span class="num">${i}</span><span class="st">${'★'.repeat(got).replace(/★/g, '<b>★</b>')}${'☆'.repeat(3 - got)}</span>`
      : `<span class="num">🔒</span><span class="st">נעול</span>`;
    b.onclick = () => {
      if (!unlocked) { SFX.bad(); toast('סיימו את השלב הקודם כדי לפתוח'); return; }
      SFX.tap(); startGame(mode, i, { diff: curDiff });
    };
    g.appendChild(b);
  }
  show('levels');
}

/* --------------------------------------------- משחק ---- */
let G = null;

function startGame(mode, level, opts = {}) {
  clearTimeout(nextTimer);
  const diff = opts.diff || curDiff;
  const solo = opts.daily || opts.practice || opts.nearby;
  const qs = solo ? opts.qs : buildQuestions(mode, level, diff);
  G = {
    mode, level, diff, qs, idx: 0, score: 0, correct: 0,
    answered: false, results: [], daily: !!opts.daily, practice: !!opts.practice, nearby: !!opts.nearby,
    used: { fifty: false, hint: false }
  };
  $('#play-score').textContent = '0';
  $('#lifelines').style.display = solo ? 'none' : 'flex';
  show('play');
  renderQuestion();
}

/* נקודות ההתקדמות נבנות מחדש, כי שאלות הדרכה מתווספות תוך כדי */
function renderDots() {
  const dots = $('#qdots');
  dots.innerHTML = G.qs.map((q, i) => {
    const r = G.results[i];
    const cls = r ? (r.ok ? 'ok' : 'bad') : (i === G.idx ? 'now' : '');
    return `<i class="${cls}${q.guide ? ' small' : ''}"></i>`;
  }).join('');
}

let timerRAF = null, timerEnd = 0;
function startTimer(sec) {
  stopTimer();
  const fill = $('#timer-fill');
  fill.classList.remove('warn');
  timerEnd = performance.now() + sec * 1000;
  const step = () => {
    const left = timerEnd - performance.now();
    const k = Math.max(0, left / (sec * 1000));
    fill.style.transform = `scaleX(${k})`;
    if (k < 0.3) fill.classList.add('warn');
    if (left <= 0) { timeUp(); return; }
    timerRAF = requestAnimationFrame(step);
  };
  timerRAF = requestAnimationFrame(step);
}
function stopTimer() { if (timerRAF) cancelAnimationFrame(timerRAF); timerRAF = null; }
function timeLeftRatio(sec) { return Math.max(0, (timerEnd - performance.now()) / (sec * 1000)); }

function renderQuestion() {
  const q = G.qs[G.idx];
  G.answered = false;
  G.hintUsed = false;

  renderDots();
  resetPlacement();
  applyTopo();

  $('#prompt-kicker').textContent = q.kicker;
  $('#prompt-text').textContent = q.text;
  $('#prompt-sub').textContent = q.sub || '';
  $('#feedback').className = 'feedback';
  $('#feedback').innerHTML = '';
  $('#map-hud').innerHTML = '';
  $('#play-legend').hidden = true;
  $('#screen-play').classList.remove('geo-reveal');

  $$('.ll').forEach(b => {
    b.classList.remove('used');
    b.disabled = false;
  });
  if (q.kind !== 'choice') { const f = $('[data-ll="fifty"]'); f.disabled = true; f.classList.add('used'); }

  const shell = $('#map-shell');
  const ans = $('#answers');
  ans.innerHTML = '';

  if (q.showMap) {
    shell.classList.add('on');
    mountMap('map-host');
    GameMap.clearPins();
    GameMap.resetRegionStates();

    GameMap.showGeology(false);
    GameMap.hidePaths();
    if (q.mapMode === 'pathPick') {
      /* כל התוואים המועמדים באותו צבע חיוור – הצבע לא מסגיר את התשובה */
      GameMap.showRegions(false);
      GameMap.showRegionLabels(false);
      GameMap.showPaths(q.candidates, true);
      GameMap.fitPaths(q.candidates, 0.25, false);
      GameMap.setTap(ll => onMapTapPath(ll));
      $('#map-hud').innerHTML = '<span class="tag">👆 לחצו על הקו הנכון</span>';
    } else if (q.mapMode === 'pathHidden') {
      /* המפה נקייה בשלב השאלה; התוואי נחשף רק עם התשובה */
      GameMap.showRegions(false);
      GameMap.showRegionLabels(false);
      GameMap.fitAll(false);
      GameMap.setTap(null);
    } else if (q.mapMode === 'pinRegion') {
      GameMap.showRegions(true, .3);
      GameMap.fitAround(q.site.lat, q.site.lon, 0.95, false);
      GameMap.showRegionLabels(true);
      GameMap.pin({ lat: q.site.lat, lon: q.site.lon, type: 'target', pulse: true });
      GameMap.setTap(null);
    } else if (q.mapMode === 'geoProbe') {
      /* שלב השאלה: המפה נייטרלית לגמרי – רק היעד מודגש, כדי
         שצבע הסלע לא יסגיר את התשובה. */
      GameMap.showRegions(false);
      GameMap.showRegionLabels(false);
      GameMap.resetAreaStates();
      GameMap.showGeology(false);
      GameMap.fitAll(false);
      if (q.target.area) {
        GameMap.probeArea(q.target.area);
      } else {
        GameMap.pin({ lat: q.target.lat, lon: q.target.lon, type: 'probe', pulse: true, label: q.target.name });
      }
      GameMap.setTap(null);
    } else if (q.mapMode === 'geoBlank') {
      GameMap.showRegions(false);
      GameMap.showRegionLabels(false);
      GameMap.showGeology(true);
      GameMap.resetAreaStates();
      GameMap.fitAll(false);
      GameMap.setTap(ll => onMapTapArea(ll));
    } else if (q.mapMode === 'regionsOutline') {
      /* בשלבים המתקדמים אין רמז צבעוני: רק מתאר הארץ, וצריך לדעת
         איפה עובר הגבול ולא רק לזהות כתם צבע. */
      GameMap.showRegions(false);
      GameMap.showRegionLabels(false);
      GameMap.fitAll(false);
      GameMap.setTap(ll => onMapTapRegion(ll));
    } else if (q.mapMode === 'regions' || q.mapMode === 'regionsBlank') {
      GameMap.showRegions(true, .5);
      GameMap.showRegionLabels(false);
      GameMap.fitAll(false);
      GameMap.setTap(ll => onMapTapRegion(ll));
    } else {
      /* mapPoint – מציבים סיכה בגרירה או בלחיצה, ואז מאשרים */
      GameMap.showGeology(false);
      GameMap.showRegions(true, .2);
      GameMap.showRegionLabels(!!SAVE.labels);
      GameMap.fitAll(false);
      GameMap.setTap(ll => placePin(ll));
      $('#dock').classList.add('on');
      showZoomHint();
    }
  } else {
    shell.classList.remove('on');
    GameMap.setTap(null);
  }
  if (q.guide) {
    $('#prompt-kicker').style.color = GUIDE_TYPES[q.gType].color;
  } else {
    $('#prompt-kicker').style.color = '';
  }

  if (q.kind === 'choice') {
    q.options.forEach(o => {
      const b = document.createElement('button');
      b.className = 'ans';
      b.textContent = o.label;
      b.onclick = () => answerChoice(b, o);
      ans.appendChild(b);
    });
  } else if (q.kind === 'timeline') {
    tlRender(q);
  }

  startTimer(q.time || 20);
}

/* ---------- תשובות ---------- */
function gradeStars(scorePct) {
  if (scorePct >= 0.9) return 3;
  if (scorePct >= 0.7) return 2;
  if (scorePct >= 0.45) return 1;
  return 0;
}

function award(q, pts, ok, note) {
  if (G.answered) return;
  G.answered = true;
  stopTimer();
  GameMap.setTap(null);

  const bonus = ok ? Math.round(pts * 0.25 * timeLeftRatio(q.time || 20)) : 0;
  const total = pts + bonus;
  G.score += total;
  if (ok) G.correct++;
  $('#play-score').textContent = G.score;

  G.results[G.idx] = { q, ok, note, pts: total };
  /* יומן הטעויות: נכשלת – נכנסת לתרגול; ענית נכון בתרגול – יצאת */
  if (G.practice) { if (ok) { clearMiss(q); persist(); } }
  else if (!ok) { recordMiss(q); persist(); }
  renderDots();

  if (ok) { SFX.good(); buzz(24); } else { SFX.bad(); buzz([28, 60, 28]); }

  if (q.site) SAVE.seen[q.site.id] = (SAVE.seen[q.site.id] || 0) + 1;

  if (q.mapMode === 'geoProbe') revealGeoMap(q);
  if (q.mapMode === 'pathHidden') revealPathMap(q);
  maybeInjectGuide(q);

  /* אין מעבר אוטומטי – ההסבר נשאר על המסך עד שלוחצים "המשך",
     כדי שיהיה זמן לקרוא אותו עד הסוף. */
  const last = G.idx >= G.qs.length - 1;
  const fb = $('#feedback');
  fb.className = 'feedback on ' + (ok ? 'good' : 'bad');
  fb.innerHTML =
    `<div class="fb-head">
       <b>${ok ? '✔ ' + (note || 'נכון!') : '✘ ' + (note || 'לא מדויק')}</b>
       <button class="fb-next" id="fb-next">${last ? 'לסיכום ←' : 'המשך ←'}</button>
     </div>
     <span>${q.explain || ''}</span>`;
  $('#fb-next').onclick = e => { e.stopPropagation(); advanceNow(); };
}

/* אחרי התשובה נחשפת המפה הגיאולוגית המלאה, והיעד מסומן בתוכה */
function revealGeoMap(q) {
  /* בשלב החשיפה מפנים מקום למפה: קווי החיים והאפשרויות שלא
     נבחרו מתקפלים, כדי שהמפה הגיאולוגית תהיה גדולה וקריאה. */
  $('#screen-play').classList.add('geo-reveal');
  /* המפה הגיאולוגית המלאה של הארץ, והיעד מודגש בתוכה */
  GameMap.revealGeology();
  if (q.target.area) {
    GameMap.markArea(q.target.area);
  } else {
    GameMap.clearPins();
    const id = GameMap.areaAt(q.target.lon, q.target.lat);
    if (id) GameMap.markArea(id);
    GameMap.pin({ lat: q.target.lat, lon: q.target.lon, type: 'correct', label: q.target.name });
  }
  GameMap.fitAll(true);

  const r = ROCKS[q.rock];
  $('#map-hud').innerHTML =
    `<span class="tag"><i class="sw" style="background:${r.color}"></i>${r.name}</span>`;

  /* המקרא המלא יושב מתחת למפה ולא מסתיר אותה */
  const seen = [...new Set(GEO_AREAS.map(a => a.rock))];
  const lg = $('#play-legend');
  lg.hidden = false;
  lg.innerHTML = seen.map(k =>
    `<span class="${k === q.rock ? 'hit' : ''}"><i style="background:${ROCKS[k].color}"></i>${ROCKS[k].name}</span>`
  ).join('');
}

/* ---------- חשיפת תוואי הדרך או הנחל ---------- */
function pathItemOf(q) {
  const id = q.revealPath || q.targetPath;
  if (!id || !PATH_BOOKS[q.pathKind]) return null;
  return pathBook(q)[id];
}
const PATH_BOOKS = {
  route: () => ROUTE_BY_ID, stream: () => STREAM_BY_ID,
  fold: () => FOLD_BY_ID, bound: () => BOUND_BY_ID
};
function pathBook(q) { return PATH_BOOKS[q.pathKind](); }

/* הפרטים שמלווים כל סוג תוואי במקרא */
function pathFacts(kind, it) {
  if (kind === 'route') return [['🛣️', it.modern], ['🏰', it.guards]];
  if (kind === 'stream') return [['⛲', it.src], ['🌊', it.out]];
  if (kind === 'fold') return [[it.kind === 'anticline' ? '⛰️' : '🥣', it.kind === 'anticline' ? 'קמר' : 'קער'],
                               ['🪨', it.rock]].concat(it.peak ? [['📏', it.peak]] : []);
  return [['◀', it.a], ['▶', it.b]];
}

/* המקרא מתחת למפה. בשאלת איתור – שמות כל המועמדים, כדי שיישאר
   בזיכרון מי מהם מי. בשאלת ידע – הפרטים על התוואי שנחשף. */
function pathLegend(q, ids) {
  const target = q.revealPath || q.targetPath;
  const byId = pathBook(q);
  const lg = $('#play-legend');
  lg.hidden = false;
  if (ids && ids.length > 1) {
    /* התשובה ראשונה – המקרא נגלל, וכך היא תמיד בשדה הראייה */
    lg.innerHTML = [target, ...ids.filter(id => id !== target)].map(id =>
      `<span class="${id === target ? 'hit' : ''}"><i style="background:${byId[id].color}"></i>${byId[id].name}</span>`
    ).join('');
    return;
  }
  const it = byId[target];
  lg.innerHTML = `<span class="hit"><i style="background:${it.color}"></i>${it.name}</span>` +
    pathFacts(q.pathKind, it).filter(f => f[1]).map(([ic, tx]) => `<span>${ic} ${tx}</span>`).join('');
}

/* מסמנים בשם רק את התוואי הנכון ואת זה שנבחר בטעות – שאר השמות
   נמצאים במקרא, ועל המפה הם היו נופלים זה על זה ליד המפגשים.
   כל תווית נתלית בנקודה הרחוקה ביותר מזו שכבר הונחה. */
function labelPaths(q, ids) {
  const byId = pathBook(q);
  const target = q.revealPath || q.targetPath;
  const order = [target, ...ids.filter(id => id !== target)];
  const placed = [];
  order.forEach((id, i) => {
    const pts = byId[id].path.map(([lo, la]) => ({ lat: la, lon: lo }));
    const inner = pts.length > 2 ? pts.slice(1, -1) : pts;
    let best = inner[Math.floor(inner.length / 2)];
    if (placed.length) {
      let bd = -1;
      inner.forEach(p => {
        const d = Math.min(...placed.map(o => GameMap.haversine(p.lat, p.lon, o.lat, o.lon)));
        if (d > bd) { bd = d; best = p; }
      });
    }
    placed.push(best);
    GameMap.pin({ lat: best.lat, lon: best.lon, small: true, label: byId[id].name,
      type: id === target ? 'path' : 'pathwrong', labelDy: i % 2 ? 128 : -88 });
  });
}

function revealPathMap(q) {
  const it = pathItemOf(q);
  if (!it) return;
  $('#screen-play').classList.add('geo-reveal');
  GameMap.showPaths([it.id]);
  GameMap.setPathState(it.id, 'correct');
  GameMap.clearPins();
  labelPaths(q, [it.id]);
  /* קמר או תפר בודד קצר מדי כדי למלא את המסך – משאירים הקשר ארצי */
  const wide = q.pathKind === 'fold' || q.pathKind === 'bound' ? 2.4 : 0;
  GameMap.fitPaths([it.id], 0.3, true, wide);
  $('#map-hud').innerHTML =
    `<span class="tag"><i class="sw" style="background:${it.color}"></i>${it.name}</span>`;
  pathLegend(q);
}

/* חשיפת שאלת האיתור: הנכון מודגש, הבחירה השגויה באדום, וכולם בשמם */
function showPathAnswer(q, hit) {
  const byId = pathBook(q);
  GameMap.showPaths(q.candidates);
  GameMap.setPathState(q.targetPath, 'correct');
  if (hit && hit !== q.targetPath) GameMap.setPathState(hit, 'wrong');
  GameMap.clearPins();
  labelPaths(q, hit && hit !== q.targetPath ? [q.targetPath, hit] : [q.targetPath]);
  $('#screen-play').classList.add('geo-reveal');
  $('#map-hud').innerHTML =
    `<span class="tag"><i class="sw" style="background:${byId[q.targetPath].color}"></i>${byId[q.targetPath].name}</span>`;
  pathLegend(q, q.candidates);
}

/* לחיצה על אחד התוואים המועמדים */
function onMapTapPath(ll) {
  if (G.answered) return;
  const q = G.qs[G.idx];
  const hit = GameMap.pathAt(ll.lon, ll.lat, q.candidates);
  if (!hit) { toast('לחצו על אחד הקווים שעל המפה'); return; }
  const ok = hit === q.targetPath;
  const byId = pathBook(q);
  showPathAnswer(q, hit);
  award(q, ok ? 100 : 0, ok, ok ? 'נכון – ' + byId[hit].name : 'זה ' + byId[hit].name);
}

/* אחרי מיקום על המפה – שלוש שאלות הדרכה על אותו אתר */
function maybeInjectGuide(q) {
  /* בסיבוב "מה בסביבתי" זה היה מנפח סיבוב קצר וצפוי לעשרות
     שאלות בלי אזהרה – נשאר קבוע וקצר כמו כל סיבוב חי אחר */
  if (!SAVE.guideQ || G.daily || G.nearby) return;
  if (q.kind !== 'mapPoint' || q.guide || q.guideDone) return;
  const site = q.site;
  if (!site) return;
  const rows = orderedGuideRows(site, site.f);
  if (!rows.length) return;
  q.guideDone = true;
  const rnd = mulberry32(hashStr('gq' + site.id + G.level));
  const added = rows.map(r => guideQuestion(site, r, rnd));
  G.qs.splice(G.idx + 1, 0, ...added);
  renderDots();
}

/* המעבר לשאלה הבאה הוא ידני בלבד. scheduleNext משמש רק לדילוג,
   שבו אין מה לקרוא. */
let nextTimer = null;
function scheduleNext(ms) {
  clearTimeout(nextTimer);
  nextTimer = setTimeout(nextQuestion, ms);
}
function advanceNow() {
  if (!G || !G.answered) return;
  clearTimeout(nextTimer);
  nextQuestion();
}

function answerChoice(btn, opt) {
  if (G.answered) return;
  const q = G.qs[G.idx];
  const all = $$('#answers .ans');
  all.forEach(b => b.disabled = true);
  if (opt.correct) {
    btn.classList.add('correct');
    award(q, 100, true, 'נכון!');
  } else {
    btn.classList.add('wrong');
    all.forEach((b, i) => { if (q.options[i].correct) b.classList.add('correct'); });
    const right = q.options.find(o => o.correct).label;
    /* בחירה מאותה משפחת סלעים – הבחנה אמיתית שמגיע לה הסבר */
    if (opt.rk && q.rock && ROCKS[opt.rk].family === ROCKS[q.rock].family &&
        familySize(ROCKS[q.rock].family) <= 3) {
      const got = ROCKS[opt.rk], want = ROCKS[q.rock];
      q.explain = 'שתיהן ' + FAMILY[got.family].plural + ', וההבדל הוא בסוג: ' +
        got.name + ' – ' + got.group + '; ואילו כאן ' + want.name + ' – ' + want.group +
        '. ' + want.traits;
      award(q, 0, false, 'כמעט – גם ' + got.name + ' היא ' + FAMILY[got.family].single);
      return;
    }
    award(q, 0, false, 'התשובה: ' + right);
  }
}

/* --------- הצבת הסיכה, אישור, ואחוזי דיוק --------- */
let placedLL = null;

/* ------------------------------------------ ציר הזמן ----
   הרכבת סדר כרונולוגי: בנק אירועים למטה, משבצות על הציר למעלה.
   הצבה בלחיצה (הדרך האמינה בנייד, וגם נגישה למקלדת) ובגרירה
   (למקום מדויק ולסידור מחדש). הסדר הנכון הוא סדר המערך items. */
let tlState = null;

function tlItems(q) { return q.tl.items; }

function tlRender(q) {
  $('#timeline').hidden = false;
  $('#tl-from').textContent = q.tl.from;
  $('#tl-to').textContent = q.tl.to;
  $('#tl-hint').hidden = false;
  const n = tlItems(q).length;
  /* סדר הבנק מעורבב אך יציב – אותה שאלה תיראה תמיד אותו דבר */
  tlState = {
    placed: new Array(n).fill(null), graded: false,
    order: shuffle(tlItems(q).map((_, i) => i), mulberry32(hashStr('tl|' + q.text)))
  };
  tlPaint(q);
}

function tlChip(q, idx, inSlot) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tl-chip' + (inSlot ? ' in' : '');
  b.textContent = tlItems(q)[idx].label;
  b.dataset.i = idx;
  return b;
}

function tlPaint(q) {
  const slots = $('#tl-slots'), bank = $('#tl-bank');
  slots.innerHTML = ''; bank.innerHTML = '';

  tlState.placed.forEach((idx, s) => {
    const d = document.createElement('div');
    d.className = 'tl-slot' + (idx === null ? ' empty' : '');
    d.dataset.slot = s;
    if (idx === null) {
      const num = document.createElement('span');
      num.className = 'tl-num'; num.textContent = s + 1;
      d.appendChild(num);
    } else {
      d.appendChild(tlChip(q, idx, true));
    }
    slots.appendChild(d);
  });

  tlState.order.forEach(i => {
    if (!tlState.placed.includes(i)) bank.appendChild(tlChip(q, i, false));
  });

  $('#tl-confirm').disabled = tlState.placed.some(x => x === null);
}

/* לחיצה: מהבנק אל המשבצת הפנויה הראשונה, וממשבצת חזרה לבנק */
function tlTap(q, idx, fromSlot) {
  if (tlState.graded || G.answered) return;
  if (fromSlot !== null) { tlState.placed[fromSlot] = null; }
  else {
    const free = tlState.placed.indexOf(null);
    if (free < 0) return;
    tlState.placed[free] = idx;
  }
  SFX.tap();
  tlPaint(q);
}

/* הצבה במשבצת מסוימת. אם היא תפוסה, השבב שהיה בה מתחלף במקומות
   עם הנגרר – כך שגרירה בין שתי משבצות היא סידור מחדש, לא דריסה. */
function tlDrop(q, idx, slot) {
  if (tlState.graded || G.answered) return;
  const from = tlState.placed.indexOf(idx);
  const evicted = tlState.placed[slot];
  tlState.placed[slot] = idx;
  if (from >= 0 && from !== slot) tlState.placed[from] = evicted;
  SFX.tap();
  tlPaint(q);
}

/* גרירה ב-Pointer Events. מתחת לסף התנועה זו נשארת לחיצה רגילה,
   כדי ששתי הדרכים יחיו יחד בלי להפריע זו לזו. */
function initTimelineDrag() {
  const tl = $('#timeline');
  let drag = null;

  tl.addEventListener('pointerdown', e => {
    const chip = e.target.closest('.tl-chip');
    if (!chip || !tlState || tlState.graded || (G && G.answered)) return;
    const r = chip.getBoundingClientRect();
    drag = {
      chip, idx: +chip.dataset.i, moved: false,
      dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height,
      slot: chip.parentElement.classList.contains('tl-slot') ? +chip.parentElement.dataset.slot : null
    };
    tl.setPointerCapture(e.pointerId);
  });

  tl.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - (drag.dx + drag.chip.getBoundingClientRect().left),
                     e.clientY - (drag.dy + drag.chip.getBoundingClientRect().top)) < 7) return;
      drag.moved = true;
      drag.chip.classList.add('flying');
      drag.chip.style.width = drag.w + 'px';
      drag.chip.style.height = drag.h + 'px';
    }
    e.preventDefault();
    drag.chip.style.left = (e.clientX - drag.dx) + 'px';
    drag.chip.style.top = (e.clientY - drag.dy) + 'px';
    const over = tlSlotAt(e.clientX, e.clientY);
    $$('#tl-slots .tl-slot').forEach(s => s.classList.toggle('over', s === over));
  });

  const end = e => {
    if (!drag) return;
    const d = drag; drag = null;
    $$('#tl-slots .tl-slot').forEach(s => s.classList.remove('over'));
    if (!d.moved) { tlTap(G.qs[G.idx], d.idx, d.slot); return; }
    d.chip.classList.remove('flying');
    d.chip.style.cssText = '';
    const slot = tlSlotAt(e.clientX, e.clientY);
    const q = G.qs[G.idx];
    if (slot) tlDrop(q, d.idx, +slot.dataset.slot);
    else if (d.slot !== null) tlTap(q, d.idx, d.slot);   /* נגרר החוצה – חזרה לבנק */
    else tlPaint(q);
  };
  tl.addEventListener('pointerup', end);
  tl.addEventListener('pointercancel', end);
}

function tlSlotAt(x, y) {
  return document.elementsFromPoint(x, y).find(el => el.classList && el.classList.contains('tl-slot')) || null;
}

function confirmTimeline() {
  const q = G.qs[G.idx];
  if (!q || !q.tl || G.answered || !tlState || tlState.graded) return;
  if (tlState.placed.some(x => x === null)) return;
  tlState.graded = true;
  const ok = tlState.placed.every((idx, s) => idx === s);
  tlReveal(q, ok);
  award(q, ok ? 100 : 0, ok,
    ok ? 'סדר נכון!' : 'הסדר לא מדויק – הנה הסדר הנכון');
}

/* אחרי התשובה: כל משבצת מסומנת נכון/שגוי, ואם טעו – הציר נבנה
   מחדש בסדר הנכון, עם התאריך של כל אירוע. */
function tlReveal(q, ok) {
  const slots = $('#tl-slots');
  if (!ok) {
    slots.innerHTML = '';
    tlItems(q).forEach((it, s) => {
      const d = document.createElement('div');
      d.className = 'tl-slot ' + (tlState.placed[s] === s ? 'ok' : 'bad');
      d.appendChild(tlChip(q, s, true));
      slots.appendChild(d);
    });
  } else {
    $$('#tl-slots .tl-slot').forEach(s => s.classList.add('ok'));
  }
  $('#tl-confirm').disabled = true;
  $('#tl-hint').hidden = true;
  $('#tl-bank').innerHTML = '';
}

function resetPlacement() {
  const tl = $('#timeline');
  if (tl) { tl.hidden = true; $('#tl-confirm').disabled = true; }
  tlState = null;
  placedLL = null;
  $('#dock').classList.remove('on');
  $('#dock-pin').classList.remove('placed');
  $('#btn-confirm').classList.remove('on');
  $('#dock-hint').textContent = 'גררו את הסיכה אל המקום הנכון במפה';
  const b = $('#acc-badge');
  b.className = 'acc-badge';
  $('#acc-fill').style.strokeDashoffset = 327;
  $('#acc-pct').textContent = '0';
  $('#acc-word').textContent = '';
}

function placePin(ll) {
  if (!G || G.answered) return;
  const q = G.qs[G.idx];
  if (q.kind !== 'mapPoint') return;
  if (!GameMap.onLand(ll.lon, ll.lat) && !placedLL) {
    /* מותר להניח גם בים, אבל נרמז שזה כנראה לא הכוונה */
    $('#dock-hint').textContent = 'הנחתם מחוץ ליבשה – אפשר לגרור שוב';
  } else {
    $('#dock-hint').textContent = 'אפשר לגרור שוב כדי לדייק, או לאשר';
  }
  placedLL = { lat: ll.lat, lon: ll.lon };
  GameMap.clearPins();
  GameMap.pin({ lat: ll.lat, lon: ll.lon, type: 'answer', pulse: true });
  $('#dock-pin').classList.add('placed');
  $('#btn-confirm').classList.add('on');
  SFX.tap(); buzz(12);
}

function showAccuracy(pct) {
  const b = $('#acc-badge');
  b.className = 'acc-badge on' + (pct >= 65 ? '' : pct >= 35 ? ' mid' : ' low');
  $('#acc-word').textContent = accuracyWord(pct);
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / 900);
    $('#acc-pct').textContent = Math.round(pct * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  requestAnimationFrame(() => {
    $('#acc-fill').style.strokeDashoffset = 327 * (1 - pct / 100);
  });
}

function confirmPlacement() {
  if (!G || G.answered || !placedLL) return;
  const q = G.qs[G.idx];
  const ll = placedLL;
  const d = GameMap.haversine(ll.lat, ll.lon, q.target.lat, q.target.lon);
  const pct = accuracyPct(d);

  GameMap.clearPins();
  GameMap.pin({ lat: ll.lat, lon: ll.lon, type: 'answer' });
  GameMap.pin({ lat: q.target.lat, lon: q.target.lon, type: 'correct', label: q.site ? q.site.n : '' });
  GameMap.line(ll, { lat: q.target.lat, lon: q.target.lon });
  showAccuracy(pct);

  $('#dock').classList.remove('on');
  $('#map-hud').innerHTML = `<span class="tag">${Math.round(d)} ק״מ מהיעד</span>`;
  award(q, pct, pct >= 70, accuracyWord(pct) + ' · ' + pct + '% דיוק');
}

function onMapTapRegion(ll) {
  if (G.answered) return;
  const q = G.qs[G.idx];
  const hit = GameMap.regionAt(ll.lon, ll.lat);
  if (!hit) { toast('לחצו בתוך שטח המפה'); return; }
  const ok = hit === q.targetRegion;
  GameMap.setRegionState(q.targetRegion, 'correct');
  if (!ok) GameMap.setRegionState(hit, 'wrong');
  if (q.site) GameMap.pin({ lat: q.site.lat, lon: q.site.lon, type: 'correct', label: q.site.n });
  $('#map-hud').innerHTML = `<span class="tag">${REGION_BY_ID[q.targetRegion].name}</span>`;
  award(q, ok ? 100 : 0, ok, ok ? 'נכון!' : 'זה ' + REGION_BY_ID[hit].name + ', והתשובה: ' + REGION_BY_ID[q.targetRegion].name);
}

function onMapTapArea(ll) {
  if (G.answered) return;
  const q = G.qs[G.idx];
  const hit = GameMap.areaAt(ll.lon, ll.lat);
  if (!hit) { toast('לחצו בתוך שטח המפה'); return; }
  const got = ROCKS[AREA_BY_ID[hit].rock], want = ROCKS[q.rock];
  const ok = AREA_BY_ID[hit].rock === q.rock;
  /* מדגישים את כל האזורים שבהם הסלע הזה חשוף */
  GEO_AREAS.filter(a => a.rock === q.rock).forEach(a => GameMap.setAreaState(a.id, 'correct'));
  if (!ok) GameMap.setAreaState(hit, 'wrong');
  $('#map-hud').innerHTML = `<span class="tag">${want.name}</span>`;

  /* תשובה מאותה משפחת סלעים היא הבחנה אמיתית ולא ניחוש – מגיע לה
     הסבר מה בדיוק ההבדל. רלוונטי רק למשפחה מצומצמת: "סלע משקע"
     מכסה כמעט הכול ואינו אומר דבר. */
  const near = !ok && got.family === want.family && familySize(want.family) <= 3;
  if (near) q.explain = 'שתי היחידות הן ' + FAMILY[got.family].plural +
    ', וההבדל הוא בסוג: ב' + AREA_BY_ID[hit].name + ' יש ' + got.name +
    ' – ' + got.group + '; והתשובה כאן היא ' + want.name + ' – ' + want.group + '. ' + want.traits;

  award(q, ok ? 100 : 0, ok,
    ok ? 'נכון – ' + AREA_BY_ID[hit].name
       : near ? 'כמעט – גם ' + got.name + ' היא ' + FAMILY[got.family].single
              : 'ב' + AREA_BY_ID[hit].name + ' יש ' + got.name);
}
const FAMILY = {
  magmatic: { single: 'סלע מגמתי', plural: 'סלעים מגמתיים' },
  sediment: { single: 'סלע משקע', plural: 'סלעי משקע' }
};
function familySize(f) { return Object.values(ROCKS).filter(r => r.family === f).length; }

function timeUp() {
  const q = G.qs[G.idx];
  if (G.answered) return;
  if (q.kind === 'choice') {
    $$('#answers .ans').forEach((b, i) => {
      b.disabled = true;
      if (q.options[i].correct) b.classList.add('correct');
    });
    award(q, 0, false, 'נגמר הזמן! התשובה: ' + q.options.find(o => o.correct).label);
  } else if (q.kind === 'mapPoint') {
    if (placedLL) return confirmPlacement();
    GameMap.pin({ lat: q.target.lat, lon: q.target.lon, type: 'correct', label: q.site ? q.site.n : '' });
    $('#dock').classList.remove('on');
    award(q, 0, false, 'נגמר הזמן – לא הונחה סיכה');
  } else if (q.kind === 'mapPath') {
    showPathAnswer(q, null);
    award(q, 0, false, 'נגמר הזמן! ' + pathBook(q)[q.targetPath].name);
  } else if (q.kind === 'geoArea') {
    GEO_AREAS.filter(a => a.rock === q.rock).forEach(a => GameMap.setAreaState(a.id, 'correct'));
    award(q, 0, false, 'נגמר הזמן! ' + ROCKS[q.rock].where);
  } else if (q.kind === 'timeline') {
    if (tlState) tlState.graded = true;
    tlReveal(q, false);
    award(q, 0, false, 'נגמר הזמן – הנה הסדר הנכון');
  } else {
    GameMap.setRegionState(q.targetRegion, 'correct');
    award(q, 0, false, 'נגמר הזמן! ' + REGION_BY_ID[q.targetRegion].name);
  }
}

function nextQuestion() {
  clearTimeout(nextTimer);
  G.idx++;
  if (G.idx >= G.qs.length) finishGame();
  else renderQuestion();
}

/* ---------- קווי חיים ---------- */
function useLifeline(type) {
  if (!G || G.answered) return;
  const q = G.qs[G.idx];
  const cost = { fifty: GAME_CONFIG.fiftyCost, hint: GAME_CONFIG.hintCost, skip: GAME_CONFIG.skipCost }[type];
  if (SAVE.coins < cost) { SFX.bad(); toast('אין מספיק מטבעות'); return; }

  if (type === 'fifty') {
    if (q.kind !== 'choice') return;
    const btns = $$('#answers .ans');
    const wrongIdx = q.options.map((o, i) => o.correct ? -1 : i).filter(i => i >= 0);
    shuffle(wrongIdx).slice(0, 2).forEach(i => btns[i].classList.add('dim'));
  } else if (type === 'hint') {
    const h = q.hint || { text: 'אין רמז' };
    $('#map-hud').innerHTML = `<span class="tag">💡 ${h.text}</span>`;
    if (!q.showMap) {
      const fb = $('#feedback');
      fb.className = 'feedback on';
      fb.innerHTML = `<b>💡 רמז</b><span>${h.text}</span>`;
    }
    if (h.region) GameMap.setRegionState(h.region, 'correct');
    if (h.pin) GameMap.pin({ lat: h.pin.lat, lon: h.pin.lon, type: 'atlas', label: h.pin.n });
  } else if (type === 'skip') {
    stopTimer();
    G.answered = true;
    G.results[G.idx] = { q, ok: false, note: 'דילוג', pts: 0, skipped: true };
    renderDots();
    scheduleNext(250);
  }

  SAVE.coins -= cost; persist(); renderHUD(); SFX.coin();
  const b = $(`[data-ll="${type}"]`);
  if (type !== 'skip') { b.classList.add('used'); b.disabled = true; }
}

/* ---------- סיום ---------- */
function finishGame() {
  stopTimer();
  const maxScore = G.qs.length * 125;
  const misses0 = G.results.filter(r => r && !r.ok).length;
  const pct = G.score / maxScore;
  const solo = G.daily || G.practice || G.nearby;   // סיבוב ללא שלב וללא כוכבים
  const stars = solo ? 0 : gradeStars(G.correct / G.qs.length);

  let coins = G.correct * GAME_CONFIG.coinsCorrect;
  if (!solo && G.correct === G.qs.length) coins += GAME_CONFIG.coinsPerfect;
  SAVE.coins += coins;
  SAVE.xp += G.score;

  /* רצף ויומן – נספרים על כל סיבוב שהושלם, כולל יומי ותרגול */
  const streakNews = touchStreak();
  logActivity(G.score, G.qs.length);
  SAVE.weak = weakestMode();

  if (G.daily) {
    SAVE.daily = { key: G.dailyKey, score: G.score, correct: G.correct };
  } else if (G.practice) {
    /* התרגול לא מזכה בכוכבים – הרווח הוא שהטעויות יורדות מהיומן */
  } else {
    const key = diffKey(G.mode, G.diff);
    /* התג יורד ברגע שנפגשת בפועל עם התוכן החדש */
    if (SAVE.fresh && SAVE.fresh[G.mode] && G.level >= SAVE.fresh[G.mode]) {
      delete SAVE.fresh[G.mode];
    }
    SAVE.stars[key] = SAVE.stars[key] || {};
    SAVE.stars[key][G.level] = Math.max(SAVE.stars[key][G.level] || 0, stars);
    SAVE.best[key + ':' + G.level] = Math.max(SAVE.best[key + ':' + G.level] || 0, G.score);
  }
  persist();

  const sr = $('#stars-row');
  sr.style.display = solo ? 'none' : 'flex';
  $$('#stars-row .star').forEach((s, i) => {
    s.classList.remove('on');
    if (i < stars) setTimeout(() => { s.classList.add('on'); SFX.coin(); }, 380 + i * 300);
  });

  const titles = ['נמשיך להתאמן', 'לא רע בכלל!', 'יפה מאוד!', 'מושלם! 🎉'];
  const left = missCount();
  $('#res-title').textContent = G.practice
    ? (G.correct === G.qs.length ? 'ניקינו את הטעויות! 🎯' : 'תרגול טעויות הושלם')
    : G.daily
      ? (G.correct >= 8 ? 'אתגר יומי – מצוין!' : 'אתגר יומי הושלם')
      : G.nearby
        ? (G.correct === G.qs.length ? 'הכרתם את כל מה שסביבכם! 🎯' : 'כך נראית הסביבה שלכם')
        : titles[stars];
  $('#res-sub').textContent = G.practice
    ? (left ? 'נשארו ' + left + ' שאלות ביומן הטעויות' : 'יומן הטעויות ריק – כל הכבוד')
    : G.daily
      ? 'חזרו מחר לאתגר חדש'
      : G.nearby
        ? 'האתרים הקרובים ביותר למיקום שלכם עכשיו'
        : G.mode === 'topics' && EXAM_TOPICS[G.level - 1]
        ? MODE_BY_ID[G.mode].name + ' · ' + EXAM_TOPICS[G.level - 1].title
        : MODE_BY_ID[G.mode].name + ' · ' +
          (BY_DIFF.has(G.mode) ? DIFFS[G.diff - 1].name + ' · ' : '') + 'שלב ' + G.level;
  $('#res-score').textContent = G.score;
  $('#res-correct').textContent = G.correct + '/' + G.qs.length;
  $('#res-coins').textContent = '+' + coins;

  const sl = $('#res-streak');
  sl.textContent = streakLine(streakNews);
  sl.hidden = !sl.textContent;

  const rv = $('#res-review');
  const misses = G.results.filter(r => r && !r.ok);
  rv.innerHTML = misses.length
    ? '<div class="sec-title" style="margin:6px 0 10px">כדאי לחזור על:</div>' + misses.map(r => `
        <div class="rv"><span class="mk">${r.q.site ? CATEGORIES[r.q.site.c].icon : '📌'}</span>
        <div><b>${r.q.site ? r.q.site.n : r.q.text}</b><p>${(r.q.explain || '').slice(0, 150)}</p></div></div>`).join('')
    : '<div class="rv"><span class="mk">🏅</span><div><b>ללא טעויות</b><p>סיבוב מושלם – אתם מוכנים לשטח.</p></div></div>';

  /* בסוף שלב נושא: הקישור לעמוד הנושא באתר – מה המבחן שאל, ואיך בונים יום כזה */
  const tp = G.mode === 'topics' && !G.daily && !G.practice && !G.nearby ? EXAM_TOPICS[G.level - 1] : null;
  if (tp) rv.insertAdjacentHTML('afterbegin', `<a class="rv topic-link" href="${TOPICS_SITE}${tp.id}/" target="_blank" rel="noopener">
      <span class="mk">${tp.emoji}</span><div><b>${tp.title} במבחן</b><p>מה נשאל, אילו אתרים מתאימים ואיך בונים יום – בעמוד הנושא באתר ←</p></div></a>`);

  const hasNext = !solo && G.level < levelCount(G.mode, G.diff) && stars > 0;
  $('#res-next').style.display = hasNext ? 'block' : 'none';
  $('#res-again').textContent = G.practice ? (left ? 'עוד סיבוב' : 'לתפריט') : (G.daily || G.nearby) ? 'לתפריט' : 'שוב';

  reportAchievements(stars, streakNews);
  if (stars === 3 || (G.daily && G.correct >= 8) || (G.practice && G.correct === G.qs.length) ||
      (G.nearby && G.correct === G.qs.length)) { SFX.win(); confetti(); }
  else if (stars > 0) SFX.coin();

  renderHUD();
  show('result');
}

/* מדווח לפיד הכיתתי – רק הישגים אמיתיים, ורק אם יש כיתה */
let lastStreakShout = '';
function reportAchievements(stars, news) {
  if (!Cloud.enabled || !Cloud.current()) return;
  if (!G.daily && !G.practice && !G.nearby && stars === 3) {
    Cloud.logEvent('level', MODE_BY_ID[G.mode].name +
      (BY_DIFF.has(G.mode) ? ' · ' + DIFFS[G.diff - 1].name : '') + ' · שלב ' + G.level, 3);
  }
  if (G.practice && G.correct === G.qs.length && G.qs.length >= 5) {
    Cloud.logEvent('practice', 'ניקה ' + G.qs.length + ' טעויות', G.qs.length);
  }
  /* אבני דרך של רצף בלבד, ופעם אחת לכל ערך */
  const milestone = [3, 7, 14, 21, 30, 50, 100].includes(news.streak);
  if (milestone && lastStreakShout !== String(news.streak)) {
    lastStreakShout = String(news.streak);
    Cloud.logEvent('streak', 'רצף של ' + news.streak + ' ימים', news.streak);
  }
}

/* שורת הרצף במסך הסיכום */
function streakLine(news) {
  if (!news) return '';
  if (news.kind === 'grew')  return '🔥 רצף של ' + news.streak + ' ימים';
  if (news.kind === 'start') return '🔥 התחלתם רצף';
  if (news.kind === 'saved') return '🛡️ מגן הרצף הציל אתכם · רצף ' + news.streak;
  if (news.kind === 'broke') return '🔥 רצף חדש מתחיל היום';
  return '🔥 רצף של ' + news.streak + ' ימים';
}

function confetti() {
  const box = document.createElement('div');
  box.className = 'confetti';
  const colors = ['#2ee6c5', '#ffce4d', '#4aa8ff', '#ff6b81', '#a78bfa', '#46e08a'];
  for (let i = 0; i < 70; i++) {
    const s = document.createElement('i');
    s.style.left = Math.random() * 100 + '%';
    s.style.top = '-20px';
    s.style.background = colors[i % colors.length];
    s.style.animationDuration = (1.6 + Math.random() * 1.6) + 's';
    s.style.animationDelay = (Math.random() * .5) + 's';
    s.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.appendChild(s);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3800);
}

/* --------------------------------------------- אטלס ---- */
let atlasFilter = 'all', atlasQuery = '';
function openAtlas() {
  show('atlas');
  atlasQuery = '';
  const box = $('#atlas-search');
  if (box) box.value = '';
  mountMap('atlas-host');
  GameMap.showRegions(true, .35);
  GameMap.showRegionLabels(true);
  GameMap.fitAll(false);
  GameMap.setTap(null);
  applyTopo();
  renderAtlasChips();
  renderAtlasList();
}
function renderAtlasChips() {
  const c = $('#atlas-chips');
  c.innerHTML = '';
  const mk = (id, label) => {
    const b = document.createElement('button');
    b.className = 'chip' + (atlasFilter === id ? ' on' : '');
    b.textContent = label;
    b.onclick = () => { atlasFilter = id; SFX.tap(); renderAtlasChips(); renderAtlasList(); };
    c.appendChild(b);
  };
  mk('all', 'הכול (' + SITES.length + ')');
  mk('geo', '🪨 מפה גיאולוגית');
  ATLAS_LAYERS.forEach(l => mk(l.id, l.icon + ' ' + l.name));
  mk('unesco', '🏆 מורשת עולמית');
  REGIONS.forEach(r => mk(r.id, r.short));
}

/* שכבות הקווים באטלס – אותם נתונים של מצבי המשחק, במצב עיון */
const ATLAS_LAYERS = [
  { id: 'lyRoutes', icon: '🐫', name: 'דרכים', kind: 'route', items: () => ROUTES,
    sub: it => it.modern },
  { id: 'lyStreams', icon: '💧', name: 'נחלים', kind: 'stream', items: () => STREAMS,
    sub: it => it.src + ' → ' + it.out },
  { id: 'lyFolds', icon: '⛰️', name: 'מבנה', kind: 'fold', items: () => FOLDS,
    sub: it => (it.kind === 'anticline' ? 'קמר' : 'קער') + ' · ' + it.rock },
  { id: 'lyBounds', icon: '📐', name: 'גבולות', kind: 'bound', items: () => BOUNDS,
    sub: it => it.a + ' | ' + it.b }
];
const LAYER_BY_ID = Object.fromEntries(ATLAS_LAYERS.map(l => [l.id, l]));

/* כרטיס פרטים לקו שנבחר באטלס */
function openPath(layer, it) {
  const rows = layer.kind === 'route'
    ? [['תקופה', it.era], ['בימינו', it.modern], ['שמרו עליה', it.guards]]
    : layer.kind === 'stream'
      ? [['מקור', it.src], ['שפך', it.out]]
      : layer.kind === 'fold'
        ? [['מבנה', it.kind === 'anticline' ? 'קמר' : 'קער'], ['יחידה', it.unit],
           ['מסלע', it.rock], ['שיא', it.peak], ['היכן', it.where]]
        : [['מפריד בין', it.a], ['לבין', it.b]];
  SFX.tap();
  $('#sheet-ico').textContent = layer.icon;
  $('#sheet-name').textContent = it.name;
  $('#sheet-meta').textContent = layer.name + (it.alt ? ' · ' + it.alt : '');
  $('#sheet-fact').innerHTML = '<div class="rock-card">' +
    rows.filter(r => r[1]).map(r =>
      `<div class="rock-row"><b>${escapeHtml(r[0])}</b><span>${escapeHtml(r[1])}</span></div>`).join('') +
    `<div class="rock-row"><b>הסבר</b><span>${escapeHtml(it.note)}</span></div></div>`;
  $('#sheet-tags').innerHTML = '';
  $('#sheet').classList.add('on');

  GameMap.showPaths([it.id]);
  GameMap.setPathState(it.id, 'correct');
  GameMap.fitPaths([it.id], 0.3, true,
    layer.kind === 'fold' || layer.kind === 'bound' ? 2.4 : 0);
}
function renderAtlasList() {
  const list = $('#atlas-list');
  const legend = $('#geo-legend');
  const q = (atlasQuery || '').trim();
  GameMap.hidePaths();   /* אחרת קווים ממשחק קודם נשארים על המפה */

  /* ---- שכבת קווים: דרכים, נחלים, מבנה או גבולות ---- */
  const layer = LAYER_BY_ID[atlasFilter];
  if (layer) {
    legend.hidden = true;
    GameMap.clearPins();
    GameMap.resetRegionStates();
    GameMap.showRegions(false);
    GameMap.showRegionLabels(false);
    GameMap.showGeology(false);
    let items = layer.items();
    if (q) items = items.filter(it => it.name.includes(q));
    GameMap.showPaths(items.map(it => it.id));
    GameMap.fitAll(true);
    GameMap.setTap(ll => {
      const id = GameMap.pathAt(ll.lon, ll.lat, items.map(it => it.id));
      if (id) openPath(layer, items.find(it => it.id === id));
    });
    list.innerHTML = items.map(it =>
      `<button class="site-row" data-path="${it.id}">
         <span class="ico"><span style="display:inline-block;width:13px;height:13px;border-radius:4px;background:${it.color}"></span></span>
         <span><b>${escapeHtml(it.name)}</b><small>${escapeHtml(layer.sub(it) || '')}</small></span>
       </button>`).join('') ||
      '<div class="board-empty">אין תוצאות לחיפוש הזה.</div>';
    list.querySelectorAll('.site-row').forEach(b => b.onclick = () =>
      openPath(layer, items.find(it => it.id === b.dataset.path)));
    return;
  }

  /* ---- מצב לימוד גיאולוגי ---- */
  if (atlasFilter === 'geo') {
    legend.hidden = false;
    GameMap.clearPins();
    GameMap.resetRegionStates();
    GameMap.showRegions(false);
    GameMap.showRegionLabels(false);
    GameMap.showGeology(true);
    GameMap.fitAll(true);
    GameMap.setTap(ll => {
      const id = GameMap.areaAt(ll.lon, ll.lat);
      if (id) openRock(AREA_BY_ID[id]);
    });
    legend.innerHTML = Object.entries(ROCKS).map(([k, r]) =>
      `<button data-rock="${k}"><i style="background:${r.color}"></i>${r.name}</button>`).join('');
    legend.querySelectorAll('button').forEach(b => b.onclick = () => {
      const k = b.dataset.rock;
      GameMap.resetAreaStates();
      GEO_AREAS.filter(a => a.rock === k).forEach(a => GameMap.setAreaState(a.id, 'correct'));
      legend.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      const first = GEO_AREAS.find(a => a.rock === k);
      if (first) openRock(first);
    });
    list.innerHTML = GEO_AREAS.map(a =>
      `<button class="site-row" data-area="${a.id}">
         <span class="ico"><span style="display:inline-block;width:13px;height:13px;border-radius:4px;background:${ROCKS[a.rock].color}"></span></span>
         <span><b>${a.name}</b><small>${ROCKS[a.rock].name}</small></span>
       </button>`).join('');
    list.querySelectorAll('.site-row').forEach(b => b.onclick = () => {
      const a = AREA_BY_ID[b.dataset.area];
      GameMap.resetAreaStates();
      GameMap.setAreaState(a.id, 'correct');
      GameMap.fitArea(a.id, true);
      openRock(a);
    });
    return;
  }
  legend.hidden = true;
  GameMap.showGeology(false);
  GameMap.setTap(null);

  let arr = SITES;
  if (atlasFilter === 'unesco') arr = UNESCO_SITES;
  else if (atlasFilter !== 'all') arr = SITES.filter(s => s.r === atlasFilter);
  /* חיפוש חופשי – גם בשם וגם בעובדה, כדי למצוא לפי נושא */
  if (q) arr = arr.filter(s => s.n.includes(q) || (s.f || '').includes(q));

  GameMap.clearPins();
  GameMap.resetRegionStates();
  if (atlasFilter !== 'all' && atlasFilter !== 'unesco') {
    GameMap.setRegionState(atlasFilter, 'correct');
    GameMap.fitRegion(atlasFilter, true);
  } else {
    GameMap.fitAll(true);
  }
  arr.forEach(s => GameMap.pin({ lat: s.lat, lon: s.lon, type: 'atlas' }));

  list.innerHTML = arr.length ? '' : '<div class="board-empty">אין תוצאות לחיפוש הזה.</div>';
  arr.forEach(s => {
    const b = document.createElement('button');
    b.className = 'site-row';
    b.innerHTML = `<span class="ico">${CATEGORIES[s.c].icon}</span>
      <span><b>${s.n}</b><small>${REGION_BY_ID[s.r].name}</small></span>
      ${s.u ? '<span class="u">🏆</span>' : ''}`;
    b.onclick = () => openSheet(s);
    list.appendChild(b);
  });
}

/* כרטיס יחידת סלע */
function openRock(area) {
  const r = ROCKS[area.rock];
  SFX.tap();
  $('#sheet-ico').textContent = '🪨';
  $('#sheet-name').textContent = area.name;
  $('#sheet-meta').textContent = r.name + ' · ' + r.group;
  $('#sheet-fact').innerHTML = `<div class="rock-card">
    <div class="rock-row"><b>גיל</b><span>${r.age}</span></div>
    <div class="rock-row"><b>מאפיינים</b><span>${r.traits}</span></div>
    <div class="rock-row"><b>קרקע</b><span>${r.soil}</span></div>
    <div class="rock-row"><b>מים</b><span>${r.water}</span></div>
    <div class="rock-row"><b>איפה עוד</b><span>${r.where}</span></div>
    <div class="rock-row"><b>הערה</b><span>${area.note}</span></div>
  </div>`;
  $('#sheet-tags').innerHTML = '';
  $('#sheet').classList.add('on');
}

function openSheet(s) {
  SFX.tap();
  $('#sheet-ico').textContent = CATEGORIES[s.c].icon;
  $('#sheet-name').textContent = s.n;
  $('#sheet-meta').textContent = REGION_BY_ID[s.r].name + ' · ' + CATEGORIES[s.c].name;
  $('#sheet-fact').textContent = s.f;
  const tags = [];
  if (s.u) tags.push('🏆 מורשת עולמית');
  tags.push('דרגה ' + s.lvl);
  tags.push(s.lat.toFixed(3) + '°N, ' + s.lon.toFixed(3) + '°E');
  if (SAVE.seen[s.id]) tags.push('נשאלתם ' + SAVE.seen[s.id] + ' פעמים');
  $('#sheet-tags').innerHTML = tags.map(t => `<span class="tag-s">${t}</span>`).join('');
  $('#sheet').classList.add('on');

  if (currentScreen === 'atlas') {
    GameMap.clearPins();
    GameMap.pin({ lat: s.lat, lon: s.lon, type: 'target', pulse: true, label: s.n });
    GameMap.fitBounds([{ lat: s.lat - .35, lon: s.lon - .35 }, { lat: s.lat + .35, lon: s.lon + .35 }], .05, true);
  }
}

let zoomHintShown = false;
function showZoomHint() {
  if (zoomHintShown) return;
  zoomHintShown = true;
  const h = $('#zoom-hint');
  h.classList.add('on');
  setTimeout(() => h.classList.remove('on'), 4200);
}

/* --------------------------------------------- חשבון ---- */

function openAccount(welcome) {
  if (!welcome) SFX.tap();
  renderAccount();
  const me = Cloud.enabled && Cloud.current();
  const cf = $('#acc-class');
  if (cf && !cf.value) cf.value = (me && me.class_code) || '';
  /* מצב "ברוכים הבאים": כותרת פתיחה, בלי כפתור סגירה שמבלבל */
  $('#acc-hero').hidden = !welcome;
  $('#acc-title').hidden = !!welcome;
  $('#acc-lead').hidden = !!welcome;
  $('#account-close').hidden = !!welcome;
  $('#account').classList.toggle('welcome', !!welcome);
  $('#account').classList.add('on');
}

function renderAccount() {
  const me = Cloud.current();
  const note = $('#acc-note');

  if (!Cloud.enabled) {
    $('#acc-out').hidden = true;
    $('#acc-in').hidden = true;
    note.textContent = 'החשבונות אינם מוגדרים בעותק הזה. ההתקדמות נשמרת במכשיר בלבד. ' +
      'להפעלה: מלאו את js/config.js לפי ההוראות ב-README.';
    return;
  }
  note.textContent = '';

  if (me) {
    $('#acc-out').hidden = true;
    $('#acc-in').hidden = false;
    const nm = me.display_name || me.email || 'מחובר';
    $('#acc-initial').textContent = (nm.trim()[0] || '?').toUpperCase();
    $('#acc-who-name').textContent = nm;
    $('#acc-who-mail').textContent = me.email || '';
    const st = cloudStats();
    $('#acc-xp').textContent = st.xp;
    $('#acc-stars').textContent = st.stars;
    setSync(syncState);
  } else {
    $('#acc-out').hidden = false;
    $('#acc-in').hidden = true;
    $('#acc-err').textContent = '';
    setAccTab();
  }
}

/* נשאר תואם לקריאות ישנות – הטופס אחד ואין יותר לשוניות */
function setAccTab() {
  const waiting = !$('#fld-code').hidden;
  $('#acc-submit').textContent = waiting ? 'כניסה' : 'שליחת קוד למייל';
}

/* כניסה בשני צעדים (26.11): שם ואימייל, ואז הקוד שהגיע במייל.
   עד אז הסיסמה נגזרה מהאימייל, וכל מי שידע אימייל יכל להיכנס. */
async function submitAccount() {
  const email = $('#acc-email').value.trim();
  const name = $('#acc-name').value.trim();
  const cls = normClass($('#acc-class').value);
  const code = $('#acc-code').value.trim();
  const waiting = !$('#fld-code').hidden;
  const err = $('#acc-err');
  err.textContent = '';

  if (!email || !/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'צריך כתובת אימייל תקינה'; return; }
  if (waiting && !/\d{4,}/.test(code)) { err.textContent = 'הקלידו את הקוד מהמייל'; return; }

  const btn = $('#acc-submit');
  btn.disabled = true;
  btn.textContent = 'רגע…';
  try {
    if (!waiting) {
      await Cloud.requestCode(email, name, cls);
      $('#fld-code').hidden = false;
      $('#acc-email').readOnly = true;
      err.textContent = 'שלחנו קוד ל-' + email + '. הוא מגיע תוך דקה, ולפעמים לתיקיית הספאם.';
      $('#acc-code').focus();
      return;
    }
    await Cloud.verifyCode(email, code, name, cls);
    $('#fld-code').hidden = true;
    $('#acc-code').value = '';
    $('#acc-email').readOnly = false;
    await cloudSyncIn();
    dismissWelcome();
    renderAccount();
    renderHUD();
    updateAccountChip();
    refreshClassCards(true);
    /* ישר למשחק. מסך פרטי החשבון הוא מסך שירות – מי שנרשם עכשיו
       רוצה לשחק, לא לקרוא כמה נקודות יש לו (אפס). הוא נשאר זמין
       דרך הצ'יפ בכותרת למי שמחפש אותו. */
    $('#account').classList.remove('on');
    if (currentScreen !== 'home') goHome();
    SFX.coin();
    toast('שלום ' + (Cloud.current().display_name || name || '') + ' · ההתקדמות נשמרת');
  } catch (e) {
    err.textContent = /expired|invalid|otp/i.test(e.message || '') ? 'הקוד לא נכון או שפג תוקפו. בקשו קוד חדש.' : friendlyAuthError(e);
    if (waiting && /expired|invalid|otp/i.test(e.message || '')) {
      $('#fld-code').hidden = true;
      $('#acc-email').readOnly = false;
    }
    SFX.bad();
  } finally {
    btn.disabled = false;
    setAccTab();
  }
}

/* מסך הפתיחה נפתח פעם אחת, בכניסה הראשונה */
function maybeWelcome() {
  if (!Cloud.enabled || Cloud.current() || SAVE.welcomed) return;
  openAccount(true);
}
function dismissWelcome() {
  if (SAVE.welcomed) return;
  SAVE.welcomed = 1;
  persist();
}

function friendlyAuthError(e) {
  const m = (e && e.message || '').toLowerCase();
  if (e && e.needsConfirm) return e.message;
  if (m.includes('invalid login')) return 'אימייל או סיסמה שגויים';
  if (m.includes('already registered') || m.includes('already been registered')) return 'האימייל הזה כבר רשום – נסו להתחבר';
  if (m.includes('failed to fetch') || m.includes('networkerror')) return 'אין חיבור לשרת. בדקו אינטרנט, או שהפרויקט בהשהיה';
  if (m.includes('password')) return 'הסיסמה קצרה מדי';
  /* refresh token שנפסל לגמרי (למשל התחברות לאותו חשבון ממכשיר
     אחר) – Cloud כבר ניקה את הסשן; מזכירים שהחזרה קלה, בלי סיסמה */
  if (m.includes('refresh token')) return 'תוקף ההתחברות פג. היכנסו שוב עם אותו אימייל – בלי סיסמה, זה מיידי.';
  return e.message || 'משהו השתבש';
}

/* כרטיס האתגר וכרטיס הלוח – נטענים ברקע, ונשארים מוסתרים
   כל עוד אין חשבון או אין כיתה. */
async function refreshClassCards(force) {
  const me = Cloud.enabled && Cloud.current();
  const has = !!(me && me.class_code);
  $('#class-card').hidden = !has;
  $('#board-card').hidden = !has;
  if (!has) return;

  const topic = weeklyTopic();
  $('#cc-topic').textContent = topic.icon + ' ' + topic.name;

  if (!force && Date.now() - classCache.at < 60000 && classCache.week) {
    paintClassCards(); return;
  }
  try {
    const [week, board] = await Promise.all([Cloud.classWeek(), Cloud.leaderboard('week')]);
    classCache = { at: Date.now(), week, board };
    paintClassCards();
  } catch (e) {
    $('#cc-txt').textContent = 'לא הצלחנו לטעון את נתוני הכיתה';
    /* אם ה-refresh token נפסל לגמרי, Cloud כבר ניקה את הסשן;
       מרעננים את הצ'יפ והכרטיסים כדי שהמסך יפסיק להיראות מחובר
       בעוד שבפועל הוא לא, ולא יחכה לרענון הבא */
    if (!Cloud.current()) { updateAccountChip(); refreshClassCards(true); }
  }
}
function paintClassCards() {
  const w = classCache.week || { members: 0, active: 0, questions: 0 };
  /* היעד לפי מי שתרגל בפועל. מציגים כמה תרגלו בלי "מתוך 37" –
     שבר עם מכנה גדול קורא כמו כישלון גם בשבוע שדווקא היה טוב. */
  const goal = classGoal(w.active);
  const act = w.active || 0;
  const pct = Math.min(100, Math.round(100 * (w.questions || 0) / goal));
  $('#cc-fill').style.width = pct + '%';
  $('#cc-txt').innerHTML = `<b>${w.questions || 0}</b> מתוך <b>${goal}</b> שאלות השבוע · ` +
    (act === 0 ? 'עוד לא תרגלו השבוע' : act === 1 ? 'אחד תרגל השבוע' : `${act} תרגלו השבוע`) +
    (pct >= 100 ? ' · <b>היעד הושג! 🎉</b>' : '');

  const rows = (classCache.board || []).slice(0, 3);
  const mine = (classCache.board || []).findIndex(r => r.is_me);
  const mini = $('#board-mini');
  mini.innerHTML = rows.map((r, i) => `
    <div class="bm-row${r.is_me ? ' me' : ''}">
      <span class="rank">${['🥇','🥈','🥉'][i]}</span>
      <b>${escapeHtml(r.display_name)}</b>
      ${r.streak ? `<span class="bm-streak">🔥${r.streak}</span>` : ''}
      <span class="sc">${r.score}</span>
    </div>`).join('') +
    (mine > 2 ? `<div class="bm-row me"><span class="rank">${mine + 1}</span>
       <b>${escapeHtml(classCache.board[mine].display_name)}</b>
       <span class="sc">${classCache.board[mine].score}</span></div>` : '') ||
    '<div class="board-empty">עוד לא שיחקו השבוע. תהיו הראשונים.</div>';
}

function updateAccountChip() {
  const btn = $('#btn-account');
  const me = Cloud.enabled && Cloud.current();
  const nm = me ? (me.display_name || (me.email || '').split('@')[0] || 'מחובר') : '';
  btn.classList.toggle('linked', !!me);
  btn.querySelector('.ac-ini').textContent = me ? ((nm.trim()[0] || '?').toUpperCase()) : '👤';
  $('#ac-name').textContent = nm;
  btn.setAttribute('aria-label', me ? 'החשבון של ' + nm : 'חשבון');
  $('#board-row').hidden = !me;
}

function doSignOut() {
  Cloud.signOut();
  updateAccountChip();
  renderAccount();
  toast('יצאת מהחשבון. ההתקדמות נשארה במכשיר');
}

async function doDeleteAccount() {
  const me = Cloud.current();
  if (!me) return;
  const typed = prompt('מחיקת החשבון סופית: השם, המייל, ההתקדמות בענן והניקוד בטבלאות יימחקו, גם באתר אבן דרך.\nכדי לאשר, כתבו: למחוק');
  if (typed === null) return;
  if (typed.trim() !== 'למחוק') { toast('המחיקה בוטלה'); return; }
  try {
    await Cloud.deleteAccount();
    updateAccountChip();
    renderAccount();
    toast('החשבון נמחק');
  } catch (e) {
    toast('המחיקה לא הצליחה. נסו שוב, או בקשו במייל דרך moreyderech.com/delete-account');
  }
}

/* ------------------------------------------ לוח הקבוצה ---- */
let boardTab = 'week';
async function openBoard() {
  show('board');
  const me = Cloud.current();
  $('#board-title').textContent = (me && me.class_code) ? me.class_code : 'לוח הכיתה';
  $('[data-board-tab="class"]').hidden = !(me && me.is_teacher);
  renderBoardTabs();
  loadBoard();
}
function renderBoardTabs() {
  $$('#board-tabs button').forEach(b => b.classList.toggle('on', b.dataset.boardTab === boardTab));
}

const BOARD_NOTE = {
  week: 'ניקוד השבוע בלבד, מתאפס כל יום ראשון – כך שכל שבוע אפשר לנצח מחדש.',
  all: 'הניקוד המצטבר מאז ההתחלה.',
  feed: 'מה קרה בכיתה לאחרונה. רק הישגים, בלי צ׳אט.',
  class: 'מבט מרצה: מי פעיל, מי בפיגור ובאיזה נושא כל אחד נופל.'
};

async function loadBoard() {
  const list = $('#board-list');
  $('#board-note').textContent = BOARD_NOTE[boardTab] || '';
  list.innerHTML = '<div class="board-empty">טוען…</div>';
  try {
    if (boardTab === 'feed') return paintFeed(await Cloud.classFeed(40));
    if (boardTab === 'class') return paintRoster(await Cloud.classRoster());
    paintBoard(await Cloud.leaderboard(boardTab));
  } catch (e) {
    list.innerHTML = '<div class="board-empty">לא הצלחנו לטעון.<br>' + escapeHtml(friendlyAuthError(e)) + '</div>';
    if (!Cloud.current()) updateAccountChip();
  }
}

function paintBoard(rows) {
  const list = $('#board-list');
  if (!rows.length) {
    list.innerHTML = '<div class="board-empty">עדיין אין תוצאות בכיתה.<br>סיימו שלב וההתקדמות תופיע כאן.</div>';
    return;
  }
  list.innerHTML = rows.map((r, i) => `
    <div class="board-row ${i < 3 ? 'top' + (i + 1) : ''} ${r.is_me ? 'me' : ''}">
      <span class="rank">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</span>
      <b>${escapeHtml(r.display_name)}</b>
      ${r.streak ? `<span class="bm-streak">🔥${r.streak}</span>` : ''}
      <span class="sc">${r.score} נק׳ · ${r.stars} ★</span>
    </div>`).join('');
}

const FEED_ICON = { level: '⭐', streak: '🔥', practice: '🎯' };
function paintFeed(rows) {
  const list = $('#board-list');
  if (!rows.length) {
    list.innerHTML = '<div class="board-empty">עוד אין הישגים בכיתה.<br>סיימו שלב עם שלושה כוכבים ותהיו הראשונים.</div>';
    return;
  }
  list.innerHTML = rows.map(r => `
    <div class="feed-row">
      <span class="fi">${FEED_ICON[r.kind] || '📌'}</span>
      <div><b>${escapeHtml(r.display_name)}</b><p>${escapeHtml(r.label)}</p></div>
      <span class="ago">${timeAgo(r.created_at)}</span>
    </div>`).join('');
}
function timeAgo(iso) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (m < 60) return m <= 1 ? 'עכשיו' : 'לפני ' + m + ' דק׳';
  const h = Math.round(m / 60);
  if (h < 24) return 'לפני ' + h + ' ש׳';
  const d = Math.round(h / 24);
  return d === 1 ? 'אתמול' : 'לפני ' + d + ' ימים';
}

/* מבט המרצה: מי פעיל, מי בפיגור, ומה הנקודה החלשה */
function paintRoster(rows) {
  const list = $('#board-list');
  if (!rows.length) {
    list.innerHTML = '<div class="board-empty">אין עדיין תלמידים בכיתה הזאת.</div>';
    return;
  }
  const today = dayKey();
  list.innerHTML = rows.map(r => {
    const gap = r.last_active ? daysBetween(r.last_active, today) : 999;
    const state = gap <= 1 ? 'ok' : gap <= 3 ? 'mid' : 'cold';
    const when = !r.last_active ? 'לא התחיל' : gap === 0 ? 'היום' : gap === 1 ? 'אתמול' : 'לפני ' + gap + ' ימים';
    return `<div class="roster-row ${state}">
      <div class="rr-top"><b>${escapeHtml(r.display_name)}</b>
        <span class="rr-when">${when}</span></div>
      <div class="rr-meta">
        <span>🔥 ${r.streak || 0}</span>
        <span>השבוע: ${r.week_questions || 0} שאלות</span>
        <span>${r.xp || 0} נק׳ · ${r.stars || 0} ★</span>
      </div>
      ${r.weak_spot ? `<p class="rr-weak">נקודה חלשה: <b>${escapeHtml(r.weak_spot)}</b></p>` : ''}
    </div>`;
  }).join('');
}

function escapeHtml(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ------------------------------------------ גרירת סיכה ---- */
let drag = null;

function initDragPin() {
  const pin = $('#dock-pin');
  pin.addEventListener('pointerdown', startDrag);
  pin.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    const q = G && G.qs[G.idx];
    if (q && q.kind === 'mapPoint') {
      toast('אפשר גם ללחוץ ישירות על המפה כדי להניח את הסיכה');
    }
  });
}

function startDrag(e) {
  if (!G || G.answered) return;
  const q = G.qs[G.idx];
  if (!q || q.kind !== 'mapPoint') return;
  e.preventDefault();
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.innerHTML = $('#dock-pin').innerHTML;
  document.body.appendChild(ghost);
  drag = { ghost };
  moveDrag(e);
  window.addEventListener('pointermove', moveDrag, { passive: false });
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
}

function overMap(x, y) {
  const r = $('#map-shell').getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

function moveDrag(e) {
  if (!drag) return;
  e.preventDefault();
  drag.x = e.clientX; drag.y = e.clientY;
  drag.ghost.style.left = e.clientX + 'px';
  drag.ghost.style.top = e.clientY + 'px';
  $('#map-shell').classList.toggle('drop-ready', overMap(e.clientX, e.clientY));
}

function endDrag() {
  if (!drag) return;
  window.removeEventListener('pointermove', moveDrag);
  window.removeEventListener('pointerup', endDrag);
  window.removeEventListener('pointercancel', endDrag);
  $('#map-shell').classList.remove('drop-ready');
  const { x, y, ghost } = drag;
  ghost.remove();
  drag = null;
  if (x !== undefined && overMap(x, y)) {
    placePin(GameMap.clientToLatLon(x, y));
  }
}

/* --------------------------------------------- אירועים ---- */
function bind() {
  $$('[data-back]').forEach(b => b.onclick = () => { SFX.tap(); goHome(); });
  $('#btn-quit').onclick = () => {
    stopTimer();
    if (G && (G.daily || G.practice)) goHome(); else openLevels(curMode || 'locate');
  };
  $('#btn-atlas').onclick = () => { SFX.tap(); openAtlas(); };
  $('#btn-practice').onclick = () => { SFX.tap(); startPractice(); };
  $('#btn-shield').onclick = () => {
    const r = buyShield();
    if (r === 'poor') { SFX.bad(); toast('צריך ' + SHIELD_COST + ' מטבעות'); return; }
    if (r === 'full') { toast('יש כבר ' + SHIELD_MAX + ' מגנים'); return; }
    persist(); SFX.coin(); renderHUD();
    toast('🛡️ מגן רצף נוסף · ' + SAVE.shields + '/' + SHIELD_MAX);
  };
  $$('#board-tabs button').forEach(b => b.onclick = () => {
    SFX.tap(); boardTab = b.dataset.boardTab; renderBoardTabs(); loadBoard();
  });
  $('#board-more').onclick = () => { SFX.tap(); boardTab = 'week'; openBoard(); };
  $('#atlas-search').addEventListener('input', e => {
    atlasQuery = e.target.value; renderAtlasList();
  });
  $('#btn-daily').onclick = () => {
    SFX.tap();
    const d = buildDaily();
    if (SAVE.daily && SAVE.daily.key === d.key) {
      toast('כבר שיחקתם היום · שיא: ' + SAVE.daily.score + ' נק׳');
    }
    startGame('daily', 0, { daily: true, qs: d.qs });
    G.dailyKey = d.key;
  };
  $('#btn-build').onclick = () => { SFX.tap(); openBuild(); };
  $('#btn-nearby').onclick = async () => {
    SFX.tap();
    const btn = $('#btn-nearby');
    btn.disabled = true; btn.textContent = '📍 מאתר מיקום…';
    try {
      const loc = await getLocation();
      startGame('nearby', 0, { nearby: true, qs: buildNearby(loc) });
    } catch (e) {
      SFX.bad();
      toast(locErrorMsg(e), 4000);
    } finally {
      btn.disabled = false; btn.textContent = '📍 מה בסביבתי';
    }
  };
  $('#res-again').onclick = () => {
    SFX.tap();
    if (G.practice) { if (missCount()) startPractice(); else goHome(); }
    else if (G.daily || G.nearby) goHome();
    else startGame(G.mode, G.level, { diff: G.diff });
  };
  $('#res-next').onclick = () => { SFX.tap(); startGame(G.mode, G.level + 1, { diff: G.diff }); };
  $$('.ll').forEach(b => b.onclick = () => useLifeline(b.dataset.ll));
  $('#feedback').onclick = advanceNow;
  $('#btn-confirm').onclick = () => { SFX.tap(); confirmPlacement(); };
  $('#tl-confirm').onclick = () => { SFX.tap(); confirmTimeline(); };
  initDragPin();
  initTimelineDrag();
  bInit();

  $('#sheet-close').onclick = () => { $('#sheet').classList.remove('on'); if (currentScreen === 'atlas') renderAtlasList(); };
  $('#sheet').onclick = e => { if (e.target.id === 'sheet') $('#sheet-close').click(); };

  $('#btn-account').onclick = openAccount;
  $('#account-close').onclick = () => $('#account').classList.remove('on');
  $('#account').onclick = e => { if (e.target.id === 'account') $('#account').classList.remove('on'); };
  $('#acc-guest').onclick = () => {
    SFX.tap();
    dismissWelcome();
    $('#account').classList.remove('on');
    toast('אפשר לפתוח חשבון בכל רגע מהכפתור למעלה');
  };
  $('#acc-submit').onclick = submitAccount;
  $('#acc-code').addEventListener('keydown', e => { if (e.key === 'Enter') submitAccount(); });
  $('#acc-signout').onclick = doSignOut;
  $('#acc-delete').onclick = doDeleteAccount;
  $('#acc-board').onclick = () => { $('#account').classList.remove('on'); openBoard(); };
  $('#btn-board').onclick = () => { SFX.tap(); openBoard(); };
  $('#board-refresh').onclick = () => { SFX.tap(); openBoard(); };

  $('#btn-settings').onclick = () => { SFX.tap(); $('#settings').classList.add('on'); };
  $('#settings-close').onclick = () => $('#settings').classList.remove('on');
  $('#settings').onclick = e => { if (e.target.id === 'settings') $('#settings').classList.remove('on'); };
  $('#opt-sound').onchange = e => { SAVE.sound = e.target.checked ? 1 : 0; persist(); };
  $('#opt-haptic').onchange = e => { SAVE.haptic = e.target.checked ? 1 : 0; persist(); };
  $$('#theme-seg button').forEach(b => b.onclick = () => {
    SAVE.theme = b.dataset.themeOpt; persist(); applyTheme(); SFX.tap();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if ((SAVE.theme || 'auto') === 'auto') applyTheme();
  });

  $('#zoom-in').onclick = () => { GameMap.zoomBy(1.7); SFX.tap(); };
  $('#zoom-out').onclick = () => { GameMap.zoomBy(1 / 1.7); SFX.tap(); };
  $('#zoom-reset').onclick = () => { GameMap.fitAll(true); SFX.tap(); };
  $('#topo-toggle').onclick = () => { SFX.tap(); toggleTopo(); };
  $$('#topo-seg button').forEach(b => b.onclick = () => {
    SAVE.topo = b.dataset.topoOpt; persist(); applyTopo(); SFX.tap();
  });
  $('#opt-relief').onchange = e => { SAVE.relief = e.target.checked ? 1 : 0; persist(); applyTopo(); };
  $('#opt-contours').onchange = e => { SAVE.contours = e.target.checked ? 1 : 0; persist(); applyTopo(); };

  $('#opt-labels').onchange = e => { SAVE.labels = e.target.checked ? 1 : 0; persist(); };
  $('#opt-guideq').onchange = e => {
    SAVE.guideQ = e.target.checked ? 1 : 0; persist(); renderModes();
    toast(SAVE.guideQ ? 'שאלות ההדרכה פעילות' : 'שאלות ההדרכה כבויות');
  };
  $('#btn-reset').onclick = () => {
    if (!confirm('לאפס את כל ההתקדמות?')) return;
    SAVE = { ...DEFAULT_SAVE, stars: {}, best: {}, seen: {}, daily: {} };
    persist(); renderHUD(); renderModes();
    $('#settings').classList.remove('on');
    toast('ההתקדמות אופסה');
  };

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') { goHome(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && G && G.answered &&
        $('#screen-play').classList.contains('active')) {
      e.preventDefault();
      advanceNow();
    }
  });
}

function goHome() {
  stopTimer();
  clearTimeout(nextTimer);
  GameMap.setTap(null);
  GameMap.hidePaths();
  renderHUD();
  renderModes();
  renderPracticeRow();
  refreshClassCards();
  show('home');
}

/* --------------------------------------------- הפעלה ---- */
function boot() {
  applyTheme();
  ensureMap();
  if (Cloud.enabled) {
    Cloud.loadSession();
    if (Cloud.current()) cloudSyncIn();
  }
  updateAccountChip();
  if (!Store.persistent) {
    const n = $('#storage-note');
    n.classList.add('warn');
    n.textContent = Store.kind === 'session'
      ? 'הדפדפן חוסם שמירה קבועה כאן – ההתקדמות תישמר רק עד סגירת הלשונית. פתחו את המשחק בכתובת שלו כדי שיישמר.'
      : 'הדפדפן חוסם שמירה במכשיר – ההתקדמות לא תישמר. פתחו את המשחק בכתובת שלו במקום בתוך מסגרת מוטמעת.';
  }
  $('#opt-sound').checked = !!SAVE.sound;
  $('#opt-haptic').checked = !!SAVE.haptic;
  $('#opt-labels').checked = !!SAVE.labels;
  $('#opt-guideq').checked = !!SAVE.guideQ;
  $('#opt-relief').checked = !!SAVE.relief;
  $('#opt-contours').checked = !!SAVE.contours;
  bind();
  applyTopo();
  if (CONTENT_RESET.length) {
    const r = CONTENT_RESET[0];
    setTimeout(() => toast(
      '✨ "' + r.name + '" התחדש – שלבים ' + r.from + ' ומעלה נפתחו מחדש עם שאלות חדשות',
      5200), 900);
  }
  renderHUD();
  renderModes();
  show('home');
  refreshClassCards();
  /* בכניסה הראשונה נפתח מסך הפתיחה: שם, אימייל, או כאורח */
  /* קישור ישיר לשלב (?play=<מצב>&level=<מספר>), למשל לדף הנחיתה של moreyderech.com:
     נכנסים ישר למשחק, בלי מסך הפתיחה. מצב לא מוכר נשאר בתפריט הרגיל. */
  const q = new URLSearchParams(location.search);
  const play = q.get('play');
  if (play && MODES.some(m => m.id === play)) {
    startGame(play, Math.max(1, parseInt(q.get('level'), 10) || 1));
    return;
  }
  setTimeout(maybeWelcome, 450);
}
/* עבודה בלי רשת. נרשם רק כשהדף מוגש מקובץ אמיתי – בגרסת
   ה-Artifact המשחק מוטמע ואין לו service worker משלו. */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* לא קריטי */ });
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

/* inside the site's own iframe the link back to the site is redundant */
(function () {
  let embedded = true;
  try { embedded = window.self !== window.top; } catch (e) { embedded = true; }
  const row = document.getElementById('site-row');
  if (row && embedded) row.hidden = true;
})();
