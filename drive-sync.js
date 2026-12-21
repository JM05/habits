/* =====================================================================
 * drive-sync.js · bloque común de sincronización con Google Drive · v1.0.0
 * Igual en todas tus apps. Se carga con una etiqueta script con src="drive-sync.js"
 * antes del script de la app, y se agrega a la lista de archivos de sw.js.
 * No lo edites dentro de una app: los cambios generales se hacen en
 * plantilla-apps/cliente/drive-sync.js y se copia el archivo a cada app.
 *
 * Qué resuelve, una sola vez para todas:
 *  - Guardar URL y clave, validar la URL y hablar con tu script (con límite de tiempo).
 *  - Un borrador de URL y clave que no se borra si sales a copiar el otro dato.
 *  - Botones Pegar y Copiar, y copiar el código del script desde sync-apps-script.gs.
 *  - El ciclo de sincronizar: leer Drive, juntar o preguntar, guardar, reintentar si otro
 *    dispositivo guardó al mismo tiempo. Mensajes de error iguales en todas las apps.
 * Lo propio de cada app (cómo juntar dos versiones, qué se sube) lo pone la app en las opciones.
 * ===================================================================== */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';
  var URL_RE = /^https:\/\/script\.google\.com\/(a\/[^/\s]+\/)?macros\/s\/[\w-]+\/exec$/;

  var MENSAJES = {
    syncing: 'Sincronizando con tu Drive…',
    saved: 'Guardado en tu Drive',
    upToDate: 'Todo al día con tu Drive',
    loaded: 'Cargué tus datos de Drive',
    emptyRemote: 'Conectado. Tu Drive aún no tiene datos.',
    conflict: 'Tu Drive tiene otra versión. Elige cuál conservar.',
    many: 'Tu Drive cambió varias veces seguidas. Lo intento de nuevo en un momento.',
    bad_key: 'La clave no coincide con la de tu script. Revísala en Ajustes.',
    no_key_set: 'A tu script le falta la clave. Ejecuta crearClave en script.google.com.',
    busy: 'Tu Drive está ocupado guardando otra cosa. Lo intento de nuevo en un momento.',
    bad_request: 'Tu script no entendió el pedido. Revisa que el código sea el de esta app.',
    other: 'Tu script respondió con un error. Revisa que el código sea el de esta app.',
    notjson: 'Google no dejó entrar a la app. Revisa que la implementación diga "Cualquier persona" en quién tiene acceso.',
    iframe: 'En la vista previa no se puede conectar con Google. En tu página publicada sí funciona.',
    offline: 'Sin señal. Tus cambios están guardados aquí y se suben solos cuando haya conexión.',
    net: 'No pude conectar con tu Drive. Tus cambios siguen guardados aquí; intenta de nuevo en un momento.',
    timeout: 'Drive tardó demasiado en responder. Tus cambios siguen guardados aquí.',
    url: 'La URL debe empezar con https://script.google.com/macros/s/ y terminar en /exec.',
    key: 'Pega la clave completa que te dio crearClave.',
  };

  function leerJSON(k, def) {
    try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; }
  }
  function escribirJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function borrar(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function clonar(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }

  // JSON con llaves ordenadas, para comparar dos versiones sin importar el orden.
  function canon(x) {
    if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
    if (x && typeof x === 'object') {
      return '{' + Object.keys(x).sort().filter(function (k) { return x[k] !== undefined; })
        .map(function (k) { return JSON.stringify(k) + ':' + canon(x[k]); }).join(',') + '}';
    }
    return JSON.stringify(x === undefined ? null : x);
  }

  function fecha(ms) {
    if (!ms) return '';
    var d = new Date(ms);
    return d.toLocaleDateString('es-MX', {day: 'numeric', month: 'short'}) + ', ' +
      d.toLocaleTimeString('es-MX', {hour: 'numeric', minute: '2-digit'});
  }

  function error(code) { var e = new Error(code); e.code = code; return e; }

  /**
   * Crea el sincronizador de una app.
   * Opciones (las marcadas * son obligatorias):
   *  * getLocal(): los datos de la app tal como se suben (objeto con "version").
   *  * setLocal(datos, {source}): reemplaza los datos de la app ('merge' o 'remote') y la redibuja si conviene.
   *    cfgKey: llave de localStorage para URL, clave y estado (por ejemplo 'habitos.sync').
   *    loadCfg() / saveCfg(cfg): en lugar de cfgKey, si la app guarda eso dentro de su propio estado.
   *    draftKey: llave del borrador de URL y clave (por omisión cfgKey + 'Draft').
   *    urlInputId / keyInputId: ids de los campos de URL y clave (por omisión 'syncUrl' y 'syncKey').
   *    mode: 'savedAt' (por omisión) o 'rev'. Debe coincidir con CONFIG.CONFLICTO del script.
   *    merge(local, remoto): junta dos versiones. Si la app no la tiene, en un choque se llama onConflict.
   *    onConflict({remote, remoteSavedAt, takeRemote(), keepLocal()}): la app pregunta cuál conservar.
   *    body(datos): la parte que se compara (por omisión, todo menos savedAt, rev, app).
   *    prepare(copia, savedAt): agrega lo que se sube además de los datos (por ejemplo un resumen).
   *    onSaved(datosSubidos): después de guardar en Drive.
   *    isEmpty(datos): true si este dispositivo aún no tiene nada propio (no sube encima de Drive vacío).
   *    onStatus({busy, msg, ok}): para pintar el mensaje y deshabilitar botones.
   *    canAuto(): false cuando no conviene sincronizar solo (por ejemplo, a media rutina).
   *    autoDelay: ms después de un cambio para sincronizar solo (por omisión 3000; 0 lo apaga).
   *    minKeyLength: largo mínimo de la clave (por omisión 12).
   *    messages: textos para reemplazar los de MENSAJES.
   */
  function create(o) {
    if (!o || typeof o.getLocal !== 'function' || typeof o.setLocal !== 'function') {
      throw new Error('DriveSync.create necesita getLocal y setLocal');
    }
    var mode = o.mode === 'rev' ? 'rev' : 'savedAt';
    var msg = Object.assign({}, MENSAJES, o.messages || {});
    var loadCfg = o.loadCfg || function () { return leerJSON(o.cfgKey, {}) || {}; };
    var saveCfg = o.saveCfg || function (c) { escribirJSON(o.cfgKey, c); };
    var draftKey = o.draftKey || ((o.cfgKey || 'driveSync') + 'Draft');
    var urlId = o.urlInputId || 'syncUrl', keyId = o.keyInputId || 'syncKey';
    var body = o.body || function (d) {
      var c = Object.assign({}, d); delete c.savedAt; delete c.rev; delete c.app; return c;
    };
    var same = function (a, b) { return canon(body(a)) === canon(body(b)); };
    var autoDelay = o.autoDelay == null ? 3000 : o.autoDelay;
    var st = {busy: false, msg: '', ok: null}, otraVez = false, timer = null;
    var api = {version: VERSION, scriptVersion: null};

    function cfg() { return loadCfg() || {}; }
    function patch(p) { var c = Object.assign(cfg(), p); saveCfg(c); return c; }
    function isOn() { var c = cfg(); return !!(c.url && c.key); }
    function status(busy, text, ok) { st = {busy: busy, msg: text, ok: ok}; if (o.onStatus) o.onStatus(st); }
    function puedeAuto() { return isOn() && (!o.canAuto || o.canAuto()); }

    function texto(e) {
      var code = (e && (e.code || e.message)) || 'other';
      if (code === 'net' && global.self !== global.top) return msg.iframe;
      if (code === 'net' && global.navigator && global.navigator.onLine === false) return msg.offline;
      return msg[code] || msg.other;
    }

    async function call(payload, ms) {
      var c = cfg();
      var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var t = setTimeout(function () { if (ctl) ctl.abort(); }, ms || o.timeoutMs || 30000);
      try {
        var r;
        try {
          r = await fetch(c.url, {method: 'POST', body: JSON.stringify(Object.assign({}, payload, {key: c.key})),
            redirect: 'follow', signal: ctl ? ctl.signal : undefined});
        } catch (e) { throw error(e && e.name === 'AbortError' ? 'timeout' : 'net'); }
        var txt = await r.text(), j;
        try { j = JSON.parse(txt); } catch (e) { throw error('notjson'); }
        if (j && j.core) api.scriptVersion = j.core;
        return j || {};
      } finally { clearTimeout(t); }
    }

    function fallo(code, manual) {
      var m = msg[code] || msg.other;
      status(false, m, false);
      if (manual && o.toast) o.toast(m);
      if (code === 'busy') schedule(8000);
      return false;
    }

    function listo(text) {
      var c = cfg();
      status(false, text + (c.last ? ' (' + fecha(c.last) + ').' : '.'), true);
      return true;
    }

    function token(res) {
      return mode === 'rev' ? (+res.rev || 0) : ((res.data && res.data.savedAt) || +res.savedAt || 0);
    }

    async function subir(base, force) {
      var savedAt = Date.now();
      var data = clonar(o.getLocal());
      data = o.prepare ? (o.prepare(data, savedAt) || data) : data;
      data.savedAt = savedAt;
      var p = await call({action: 'put', data: data, savedAt: savedAt, base: base, force: !!force});
      if (p.ok) {
        patch({base: mode === 'rev' ? (+p.rev || base + 1) : savedAt, dirty: false, last: Date.now()});
        if (o.onSaved) o.onSaved(data);
      }
      return p;
    }

    function choque(remote, remoteBase, manual) {
      status(false, msg.conflict, false);
      if (!o.onConflict) return false;
      o.onConflict({
        remote: remote,
        remoteSavedAt: (remote && remote.savedAt) || 0,
        takeRemote: function () {
          o.setLocal(clonar(remote), {source: 'remote'});
          patch({base: remoteBase, dirty: false, last: Date.now()});
          return listo(msg.loaded);
        },
        keepLocal: async function () {
          status(true, msg.syncing, null);
          try {
            var p = await subir(remoteBase, true);
            return p.ok ? listo(msg.saved) : fallo(p.error, true);
          } catch (e) { var m = texto(e); status(false, m, false); return false; }
        },
        manual: !!manual,
      });
      return false;
    }

    // Lee Drive, junta o pregunta, y guarda. Regresa true si al final Drive y este dispositivo quedan iguales.
    async function syncNow(manual) {
      if (!isOn()) return false;
      if (st.busy) { otraVez = true; return false; }
      clearTimeout(timer);
      if (global.navigator && global.navigator.onLine === false) { status(false, msg.offline, null); return false; }
      status(true, msg.syncing, null);
      try {
        var g = await call({action: 'get'});
        for (var i = 0; i < 4; i++) {
          if (!g.ok) return fallo(g.error, manual);
          var remote = g.data && g.data.version ? g.data : null;
          var base = token(g), c = cfg(), local = o.getLocal();
          if (remote) {
            if (o.merge) {
              var merged = o.merge(clonar(local), clonar(remote));
              if (!same(merged, local)) { o.setLocal(merged, {source: 'merge'}); local = o.getLocal(); }
            } else if (base !== (c.base || 0) && !same(remote, local)) {
              // Drive cambió desde la última vez. Sin cambios aquí: se trae. Con cambios aquí: se pregunta.
              if (!c.dirty) {
                o.setLocal(clonar(remote), {source: 'remote'});
                patch({base: base, dirty: false, last: Date.now()});
                return listo(msg.loaded);
              }
              return choque(remote, base, manual);
            }
            if (same(remote, local)) { patch({base: base, dirty: false, last: Date.now()}); return listo(msg.upToDate); }
          } else if (o.isEmpty && o.isEmpty(local)) {
            status(false, msg.emptyRemote, true);
            return true;
          }
          var p = await subir(base, false);
          if (p.ok) return listo(msg.saved);
          if (!p.conflict) return fallo(p.error, manual);
          if (!o.merge) return choque(p.data, token(p), manual);
          // Otro dispositivo guardó justo ahora: se junta con lo que regresó el script y se reintenta.
          g = p.data !== undefined ? {ok: true, data: p.data, rev: p.rev, savedAt: p.remoteSavedAt} : await call({action: 'get'});
        }
        status(false, msg.many, null);
        schedule(8000);
        return false;
      } catch (e) {
        var m = texto(e);
        status(false, m, e && e.code === 'net' ? null : false);
        if (manual && o.toast) o.toast(m);
        return false;
      } finally {
        if (st.busy) st.busy = false;
        if (otraVez) { otraVez = false; schedule(1500); }
      }
    }

    function schedule(ms) {
      if (!isOn()) return;
      clearTimeout(timer);
      timer = setTimeout(function () { if (puedeAuto()) syncNow(false); }, ms);
    }

    // Llamar después de cada cambio de datos en la app.
    function markDirty() {
      if (!isOn()) return;
      if (!cfg().dirty) patch({dirty: true});
      if (autoDelay) schedule(autoDelay);
    }

    /* ---------- borrador de URL y clave ---------- */
    function draft() { return leerJSON(draftKey, {}) || {}; }
    function fieldValues() {
      var d = draft(), c = cfg();
      return {url: d.url != null ? d.url : (c.url || ''), key: d.key != null ? d.key : (c.key || '')};
    }
    function onInput(e) {
      var id = e && e.target && e.target.id;
      if (id !== urlId && id !== keyId) return;
      var d = draft();
      d[id === urlId ? 'url' : 'key'] = e.target.value;
      escribirJSON(draftKey, d);
    }
    if (global.document && global.document.addEventListener) global.document.addEventListener('input', onInput);
    // Por si la app redibujó los campos sin usar fieldValues(): vuelve a poner lo que estaba escrito.
    function restoreFields() {
      var v = fieldValues(), doc = global.document;
      if (!doc) return;
      var u = doc.getElementById(urlId), k = doc.getElementById(keyId);
      if (u && !u.value) u.value = v.url;
      if (k && !k.value) k.value = v.key;
    }

    async function connect(url, key) {
      url = String(url == null ? fieldValues().url : url).trim();
      key = String(key == null ? fieldValues().key : key).trim();
      if (!URL_RE.test(url)) return {ok: false, message: msg.url};
      if (key.length < (o.minKeyLength || 12)) return {ok: false, message: msg.key};
      var old = cfg(), cambio = old.url !== url;
      patch({url: url, key: key, base: cambio ? 0 : (old.base || 0), dirty: true, last: cambio ? 0 : old.last});
      borrar(draftKey);
      var ok = await syncNow(true);
      return {ok: ok, message: st.msg};
    }

    function forget() {
      patch({url: '', key: '', base: 0, dirty: false, last: 0});
      borrar(draftKey);
      status(false, '', null);
    }

    // Sincroniza al volver la señal, al volver a la app (si pasó un rato) y al salir (si hay cambios).
    function watch(opts) {
      opts = opts || {};
      var cada = opts.onVisibleAfter == null ? 60000 : opts.onVisibleAfter;
      global.addEventListener('online', function () { if (puedeAuto()) syncNow(false); });
      global.document.addEventListener('visibilitychange', function () {
        if (!puedeAuto()) return;
        if (global.document.hidden) { if (cfg().dirty) syncNow(false); }
        else if (Date.now() - (cfg().last || 0) > cada) syncNow(false);
      });
    }

    api.cfg = cfg;
    api.isOn = isOn;
    api.state = function () { return st; };
    api.call = call;
    api.syncNow = syncNow;
    api.schedule = schedule;
    api.markDirty = markDirty;
    api.connect = connect;
    api.forget = forget;
    api.fieldValues = fieldValues;
    api.restoreFields = restoreFields;
    api.watch = watch;
    api.errorText = texto;
    return api;
  }

  /* ---------- ayudas sueltas ---------- */

  // Pega el portapapeles en un campo y avisa al borrador. Regresa true si pudo.
  async function paste(inputId) {
    var el = global.document.getElementById(inputId);
    if (!el) return false;
    try {
      var t = (await global.navigator.clipboard.readText()).trim();
      if (!t) return false;
      el.value = t;
      el.dispatchEvent(new Event('input', {bubbles: true}));
      return true;
    } catch (e) { el.focus(); return false; }
  }

  // Copia un texto. Si el navegador no deja, intenta con un campo temporal. Regresa true si pudo.
  async function copy(text) {
    if (!text) return false;
    try { await global.navigator.clipboard.writeText(text); return true; } catch (e) {}
    var doc = global.document, ta = doc.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    doc.body.appendChild(ta); ta.select();
    var ok = false;
    try { ok = doc.execCommand('copy'); } catch (e) {}
    ta.remove();
    return ok;
  }

  // Copia el código del script desde el archivo del repo, así nunca queda una copia vieja dentro de la app.
  async function copyScript(path) {
    try {
      var r = await fetch(path || 'sync-apps-script.gs', {cache: 'no-store'});
      if (!r.ok) return false;
      return await copy(await r.text());
    } catch (e) { return false; }
  }

  global.DriveSync = {
    VERSION: VERSION, URL_RE: URL_RE, MENSAJES: MENSAJES,
    create: create, paste: paste, copy: copy, copyScript: copyScript, canon: canon, formatDate: fecha,
  };
})(typeof window !== 'undefined' ? window : globalThis);
