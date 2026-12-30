/* Capa de datos en vivo de Racing Club: Firebase Realtime Database, o un modo de prueba local con ?mock=1 */
(function () {
  const cfg = window.FIREBASE_CONFIG || {};
  const mock = /[?&]mock=1/.test(location.search);
  if (!mock && !cfg.apiKey) { window.RDB = null; return; }
  const V = '10.12.2', BASE = 'https://www.gstatic.com/firebasejs/' + V + '/';
  const load = src => new Promise((ok, ko) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
  const R = { mock, offset: 0 };

  // ---- normalización de un partido para la web ----
  R.toMatch = (id, r) => {
    const ev = Object.entries(r.ev || {}).map(([k, e]) => ({ k, ...e })).sort((a, b) => (a.min - b.min) || (a.t - b.t));
    const conv = r.conv || {};
    const m = {
      id, rival: r.rival || 'Rival', fecha: r.fecha || '', hora: r.hora || '', cancha: r.cancha || '', local: r.local !== false, fase: r.fase || '',
      estado: r.estado || 'programado', escudo: r.escudo || '', form: r.form || '4-4-2', slots: Array.isArray(r.slots) ? r.slots : Object.keys(r.slots || {}).sort((a, b) => a - b).map(k => r.slots[k]), mvp: r.mvp || '', mt: +r.mt || 45, reloj: r.reloj || { fase: 'PRE' }, fotos: r.fotos || [],
      titulares: Object.keys(conv).filter(p => conv[p] === 't'), suplentes: Object.keys(conv).filter(p => conv[p] === 's'),
      ev, goles: [], tarjetas: [], cambios: [], acc: [], fb: true
    };
    for (const e of ev) {
      if (e.tipo === 'gol') m.goles.push({ j: e.j, min: e.min, a: e.a || '' });
      else if (e.tipo === 'ta' || e.tipo === 'tr') m.tarjetas.push({ j: e.j, min: e.min, c: e.tipo });
      else if (e.tipo === 'cambio') m.cambios.push({ min: e.min, sale: e.sale, entra: e.entra });
      else if (e.tipo !== 'golRival') m.acc.push({ tipo: e.tipo, j: e.j, min: e.min });
    }
    m.gf = m.goles.length; m.gc = ev.filter(e => e.tipo === 'golRival').length;
    return m;
  };
  R.minuto = (m, now) => {
    const rl = m.reloj || {}, el = rl.desde ? Math.max(0, Math.floor(((now || Date.now()) + R.offset - rl.desde) / 60000)) : 0;
    if (rl.fase === '1T') return { txt: (el + 1 > m.mt ? m.mt + '+' + (el + 1 - m.mt) : el + 1) + "'", min: Math.min(el + 1, m.mt), fase: '1er tiempo' };
    if (rl.fase === '2T') return { txt: (el + 1 > m.mt ? 2 * m.mt + '+' + (el + 1 - m.mt) : m.mt + el + 1) + "'", min: m.mt + Math.min(el + 1, m.mt), fase: '2do tiempo' };
    if (rl.fase === 'ET') return { txt: 'ET', min: m.mt, fase: 'Entretiempo' };
    if (rl.fase === 'FIN') return { txt: 'Final', min: 2 * m.mt, fase: 'Final' };
    return { txt: 'Previa', min: 0, fase: 'Por empezar' };
  };
  R.FORMS = { '4-4-2': [4, 4, 2], '4-3-3': [4, 3, 3], '4-5-1': [4, 5, 1], '3-4-3': [3, 4, 3], '3-5-2': [3, 5, 2], '3-1-5-1': [3, 1, 5, 1], '5-3-2': [5, 3, 2], '5-4-1': [5, 4, 1], '4-2-2-2': [4, 2, 2, 2], '4-2-3-1': [4, 2, 3, 1], '2-4-4': [2, 4, 4], '2-5-3': [2, 5, 3] };
  R.MAX_TIT = 11; R.MAX_CAMBIOS = 7;
  // Líneas de la formación, de atrás hacia adelante: [[portero],[defensas],[medios],[delanteros]]
  // Orden de los titulares en la cancha: el que eligió el DT (m.slots) o, si no, por puesto y número
  R.orden = (m, P) => {
    const ORD = { Portero: 0, Defensa: 1, Mediocampista: 2, Delantero: 3 };
    const tit = m.titulares.filter(id => P[id]);
    const def = [...tit].sort((a, b) => (ORD[P[a].pos] ?? 9) - (ORD[P[b].pos] ?? 9) || P[a].numero - P[b].numero);
    const sl = (m.slots || []).filter((id, i, a) => id && tit.includes(id) && a.indexOf(id) === i);
    return sl.length ? sl.concat(def.filter(id => !sl.includes(id))) : def;
  };
  R.lineas = (m, P) => {
    const ORD = { Portero: 0, Defensa: 1, Mediocampista: 2, Delantero: 3 };
    const slots = R.orden(m, P);
    for (const c of m.cambios) { const i = slots.indexOf(c.sale); if (i >= 0) slots[i] = c.entra; }
    for (const t of m.tarjetas) if (t.c === 'tr') { const i = slots.indexOf(t.j); if (i >= 0) slots[i] = null; }
    const out = [slots.slice(0, 1)]; let k = 1;
    for (const n of (R.FORMS[m.form] || R.FORMS['4-4-2'])) { out.push(slots.slice(k, k + n)); k += n; }
    if (slots.length > k) out[out.length - 1] = out[out.length - 1].concat(slots.slice(k));
    return out;
  };
  R.enCancha = m => {
    const s = new Set(m.titulares);
    for (const c of m.cambios) { s.delete(c.sale); if (c.entra) s.add(c.entra); }
    for (const t of m.tarjetas) if (t.c === 'tr') s.delete(t.j);
    return [...s];
  };

  if (mock) {
    const KEY = 'rcMockDB', subs = [];
    let db = {}; try { db = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { }
    const parts = p => p.split('/').filter(Boolean);
    const getP = p => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), db);
    const clean = o => { if (o && typeof o === 'object') { for (const k of Object.keys(o)) { o[k] = clean(o[k]); if (o[k] == null) delete o[k]; } return Object.keys(o).length ? o : null; } return o; };
    const setP = (p, v) => { const ks = parts(p); if (!ks.length) { db = v || {}; return; } let o = db; ks.slice(0, -1).forEach(k => { if (typeof o[k] !== 'object' || !o[k]) o[k] = {}; o = o[k]; }); if (v == null) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = JSON.parse(JSON.stringify(v)); db = clean(db) || {}; };
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { } subs.forEach(s => s.cb(getP(s.p) ?? null)); };
    addEventListener('storage', e => { if (e.key === KEY) { try { db = JSON.parse(e.newValue || '{}'); } catch (x) { } subs.forEach(s => s.cb(getP(s.p) ?? null)); } });
    let user = null; try { user = JSON.parse(localStorage.getItem('rcMockUser') || 'null'); } catch (e) { }
    const ucb = [];
    Object.assign(R, {
      init: () => Promise.resolve(true), TS: () => Date.now(),
      on(p, cb) { const s = { p, cb }; subs.push(s); setTimeout(() => cb(getP(p) ?? null)); return () => subs.splice(subs.indexOf(s), 1); },
      set: (p, v) => (setP(p, v), save(), Promise.resolve()),
      update: (p, o) => { for (const [k, v] of Object.entries(o)) setP(p + '/' + k, v); save(); return Promise.resolve(); },
      push: (p, v) => { const k = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); setP(p + '/' + k, v); save(); return Promise.resolve(k); },
      remove: p => (setP(p, null), save(), Promise.resolve()),
      newKey: () => 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      onUser: cb => { ucb.push(cb); setTimeout(() => cb(user)); },
      signIn: () => { user = { email: 'demo@racing.test', name: 'Modo prueba' }; localStorage.setItem('rcMockUser', JSON.stringify(user)); ucb.forEach(c => c(user)); return Promise.resolve(); },
      signOut: () => { user = null; localStorage.removeItem('rcMockUser'); ucb.forEach(c => c(null)); return Promise.resolve(); }
    });
    window.RDB = R; return;
  }

  let ready = null;
  Object.assign(R, {
    init() {
      return ready || (ready = load(BASE + 'firebase-app-compat.js').then(() => Promise.all([load(BASE + 'firebase-database-compat.js'), load(BASE + 'firebase-auth-compat.js')])).then(() => {
        firebase.initializeApp(cfg); R._db = firebase.database();
        R._db.ref('.info/serverTimeOffset').on('value', s => { R.offset = s.val() || 0; });
        return true;
      }).catch(() => false));
    },
    TS: () => firebase.database.ServerValue.TIMESTAMP,
    on(p, cb) { const r = R._db.ref(p), f = s => cb(s.val()); r.on('value', f); return () => r.off('value', f); },
    set: (p, v) => R._db.ref(p).set(v),
    update: (p, o) => R._db.ref(p).update(o),
    push: (p, v) => { const r = R._db.ref(p).push(); return r.set(v).then(() => r.key); },
    remove: p => R._db.ref(p).remove(),
    newKey: () => R._db.ref().push().key,
    onUser: cb => firebase.auth().onAuthStateChanged(u => cb(u ? { email: u.email, name: u.displayName, uid: u.uid } : null)),
    signIn() { const pv = new firebase.auth.GoogleAuthProvider(); pv.setCustomParameters({ prompt: 'select_account' }); return firebase.auth().signInWithPopup(pv).catch(e => { if (/popup/.test(e.code || '')) return firebase.auth().signInWithRedirect(pv); throw e; }); },
    signOut: () => firebase.auth().signOut()
  });
  window.RDB = R;
})();
