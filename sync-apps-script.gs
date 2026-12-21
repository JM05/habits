/**
 * Respaldo en Google Drive para la app "Hábitos".
 * Archivo armado con la plantilla común (núcleo v1.0.0). No lo edites a mano:
 * los cambios se hacen en plantilla-apps y se vuelve a armar.
 *
 * Instalación (una vez, desde la compu):
 *  1. En Drive, dentro de la carpeta de la app: Nuevo → Más → Google Apps Script.
 *     Borra lo que trae, pega este código y guarda.
 *  2. Elige la función crearClave arriba y presiona Ejecutar. Autoriza con tu cuenta.
 *     En el registro aparece "Tu clave: ...". Cópiala.
 *  3. Implementar → Nueva implementación → Aplicación web.
 *     Ejecutar como: Yo. Quién tiene acceso: Cualquier persona. Copia la URL que termina en /exec.
 *  4. En la app: Ajustes → Respaldo en Google Drive → pega la URL y la clave.
 *
 * Si ya lo tenías instalado y solo lo actualizas: pega este código, guarda y luego
 * Implementar → Gestionar implementaciones → lápiz → Versión: Nueva versión → Implementar.
 * Así la URL y la clave no cambian.
 */

/* ===== CONFIGURACIÓN DE ESTA APP: Hábitos =====
 * Lo único que cambia entre apps. El resto del archivo (el núcleo) es igual en todas.
 */
const CONFIG = {
  APP: 'habitos',  // nombre corto, sale en doGet y en revisar
  ARCHIVO: 'habitos-datos.json',  // tus datos
  ARCHIVO_DIA_ANTERIOR: 'habitos-datos-dia-anterior.json',  // copia del día anterior
  PREFIJO_SEMANAL: 'habitos-',  // copias: habitos-AAAA-semanaNN.json
  SEMANAS_CONSERVAR: 12,  // 0 apaga las copias semanales
  CARPETA: ['Hábitos App', 'Data'],  // dónde se crean archivos nuevos
  CONFLICTO: 'savedAt',  // 'savedAt' o 'rev' (debe coincidir con la app)
};

/* =====================================================================
 * NÚCLEO COMÚN DE RESPALDO EN DRIVE · v1.0.0
 * Es igual en todas tus apps. No lo edites dentro de una app: los cambios
 * generales se hacen una vez en plantilla-apps/servidor/nucleo.gs y se
 * vuelven a armar los archivos de cada app.
 * Lo que cambia por app está arriba, en const CONFIG (y ACCIONES_EXTRA si la app las usa).
 *
 * Funciones que puedes ejecutar desde el editor:
 *  - crearClave: crea tu clave (si ya tienes una, la muestra sin cambiarla).
 *  - cambiarClave: crea una clave nueva. Después hay que pegarla en todos tus dispositivos.
 *  - revisar: muestra en el registro dónde están tus datos y cuántas copias semanales hay.
 *  - hacerCopiaSemanal: guarda ahora la copia de esta semana, para probar.
 * ===================================================================== */
const NUCLEO_VERSION = '1.0.0';

function crearClave() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('SYNC_KEY');
  const nueva = !key;
  if (nueva) {
    key = nuevaClave_();
    props.setProperty('SYNC_KEY', key);
  }
  carpetaDatos_(); // pide el permiso de Drive en esta misma ejecución
  Logger.log((nueva ? 'Tu clave: ' : 'Ya tenías una clave y no cambió: ') + key);
  Logger.log('Pégala en la app junto con la URL de la implementación.');
  return key;
}

function cambiarClave() {
  const key = nuevaClave_();
  PropertiesService.getScriptProperties().setProperty('SYNC_KEY', key);
  Logger.log('Tu clave nueva: ' + key);
  Logger.log('La anterior ya no sirve: pega esta en Ajustes de la app en cada dispositivo.');
  return key;
}

function revisar() {
  const props = PropertiesService.getScriptProperties();
  Logger.log('App: ' + CONFIG.APP + ' · núcleo ' + NUCLEO_VERSION);
  Logger.log('Clave: ' + (props.getProperty('SYNC_KEY') ? 'configurada' : 'FALTA, ejecuta crearClave'));
  const file = archivo_('FILE_ID', CONFIG.ARCHIVO, false);
  if (!file) { Logger.log('Todavía no hay datos (' + CONFIG.ARCHIVO + '). Se crea en la primera sincronización.'); return; }
  const data = leer_(file), folder = carpetaDe_(file);
  Logger.log('Datos: ' + folder.getName() + '/' + file.getName() + (data && data.savedAt ? ' · guardado ' + new Date(data.savedAt) : ''));
  Logger.log('Copias semanales en esa carpeta: ' + copiasSemanales_(folder).length + ' (se conservan ' + CONFIG.SEMANAS_CONSERVAR + ')');
}

function hacerCopiaSemanal() {
  const file = archivo_('FILE_ID', CONFIG.ARCHIVO, false);
  const data = file ? leer_(file) : null;
  if (!data) { Logger.log('No encontré datos en ' + CONFIG.ARCHIVO + '.'); return; }
  Logger.log('Copia guardada: ' + copiaSemanal_(file, data, true));
}

function doGet() {
  return responder_({ok: true, app: CONFIG.APP + '-sync'});
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return responder_({ok: false, error: 'bad_request'}); }
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('SYNC_KEY');
  if (!secret) return responder_({ok: false, error: 'no_key_set'});
  if (!req || typeof req !== 'object' || req.key !== secret) return responder_({ok: false, error: 'bad_key'});

  if (req.action === 'get') return accionGet_();
  if (req.action === 'put') return accionPut_(req, props);
  const extra = typeof ACCIONES_EXTRA === 'object' && ACCIONES_EXTRA &&
    Object.prototype.hasOwnProperty.call(ACCIONES_EXTRA, req.action) ? ACCIONES_EXTRA[req.action] : null;
  if (typeof extra === 'function') return responder_(extra(req) || {ok: false, error: 'bad_request'});
  return responder_({ok: false, error: 'bad_request'});
}

function accionGet_() {
  const file = archivo_('FILE_ID', CONFIG.ARCHIVO, false);
  const data = file ? leer_(file) : null;
  return responder_({ok: true, data: data, rev: data && data.rev ? data.rev : 0, savedAt: data && data.savedAt ? data.savedAt : 0});
}

function accionPut_(req, props) {
  // Sin "version" el archivo no se podría volver a leer, así que no se acepta.
  if (!req.data || typeof req.data !== 'object' || Array.isArray(req.data) || !req.data.version) {
    return responder_({ok: false, error: 'bad_request'});
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return responder_({ok: false, error: 'busy'});
  try {
    const file = archivo_('FILE_ID', CONFIG.ARCHIVO, true);
    const current = leer_(file);
    const curAt = current && current.savedAt ? current.savedAt : 0;
    const curRev = current && current.rev ? current.rev : 0;
    // Si otro dispositivo guardó primero, no se pisa: se regresa lo que hay para que la app decida o junte.
    const choque = CONFIG.CONFLICTO === 'rev'
      ? (req.base || 0) !== curRev
      : curAt && curAt !== (req.base || 0) && curAt !== (req.savedAt || req.data.savedAt || 0);
    if (!req.force && choque) {
      return responder_({ok: false, conflict: true, data: current, rev: curRev, remoteSavedAt: curAt});
    }
    // Una vez al día guarda la versión anterior en un segundo archivo, por si acaso.
    const day = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    if (current && props.getProperty('BACKUP_DAY') !== day) {
      archivo_('BACKUP_ID', CONFIG.ARCHIVO_DIA_ANTERIOR, true).setContent(JSON.stringify(current));
      props.setProperty('BACKUP_DAY', day);
    }
    req.data.rev = curRev + 1;
    file.setContent(JSON.stringify(req.data));
    // La primera sincronización de cada semana guarda una copia semanal. Si falla, la sincronización sigue.
    try { copiaSemanal_(file, req.data, false); } catch (err) { Logger.log('Copia semanal: ' + err); }
    return responder_({ok: true, savedAt: req.data.savedAt || 0, rev: req.data.rev});
  } finally {
    lock.releaseLock();
  }
}

// Copia semanal PREFIJO-AAAA-semanaNN.json junto al archivo de datos. Deja solo las últimas SEMANAS_CONSERVAR.
function copiaSemanal_(file, data, forzar) {
  if (!CONFIG.SEMANAS_CONSERVAR) return null;
  const props = PropertiesService.getScriptProperties();
  const tag = semanaIso_(new Date());
  if (!forzar && props.getProperty('WEEKLY_TAG') === tag) return null;
  const folder = carpetaDe_(file);
  const name = CONFIG.PREFIJO_SEMANAL + tag + '.json';
  const same = folder.getFilesByName(name);
  if (same.hasNext()) same.next().setContent(JSON.stringify(data));
  else folder.createFile(name, JSON.stringify(data), MimeType.PLAIN_TEXT);
  props.setProperty('WEEKLY_TAG', tag);
  const list = copiasSemanales_(folder);
  list.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; }); // la más nueva primero
  list.slice(CONFIG.SEMANAS_CONSERVAR).forEach(function (f) { f.setTrashed(true); }); // 30 días en la papelera
  return name;
}

function copiasSemanales_(folder) {
  const re = new RegExp('^' + CONFIG.PREFIJO_SEMANAL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\d{4}-semana\\d{2}\\.json$');
  const out = [], it = folder.getFiles();
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed() && re.test(f.getName())) out.push(f); }
  return out;
}

// Semana ISO (lunes a domingo; la semana 1 trae el primer jueves del año), en la zona del script: '2026-semana51'.
function semanaIso_(date) {
  const p = Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd').split('-').map(Number);
  const t = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const y = t.getUTCFullYear();
  const week = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return y + '-semana' + (week < 10 ? '0' : '') + week;
}

// Archivo guardado por id. Si no hay id (por ejemplo, un script nuevo), adopta el que ya exista con ese
// nombre en la carpeta de datos antes de crear uno vacío, para no duplicar tus datos.
function archivo_(prop, name, crear) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(prop);
  if (id) {
    try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (err) {}
  }
  const folder = carpetaDatos_();
  const it = folder.getFilesByName(name);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) { props.setProperty(prop, f.getId()); return f; }
  }
  if (!crear) return null;
  const f = folder.createFile(name, 'null', MimeType.PLAIN_TEXT);
  props.setProperty(prop, f.getId());
  return f;
}

// Carpeta donde se crean los archivos nuevos: CONFIG.CARPETA, por ejemplo ['Hábitos App', 'Data'].
// Si CONFIG.CARPETA está vacía, la raíz de tu Drive. Si la carpeta no existe, la crea.
function carpetaDatos_() {
  const ruta = CONFIG.CARPETA || [];
  if (!ruta.length) return DriveApp.getRootFolder();
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('DATA_FOLDER_ID');
  if (id) {
    try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (err) {}
  }
  let folder = primera_(DriveApp.getFoldersByName(ruta[0])) || DriveApp.createFolder(ruta[0]);
  for (let i = 1; i < ruta.length; i++) folder = primera_(folder.getFoldersByName(ruta[i])) || folder.createFolder(ruta[i]);
  props.setProperty('DATA_FOLDER_ID', folder.getId());
  return folder;
}

function carpetaDe_(file) {
  const parents = file.getParents();
  return parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
}

function primera_(it) {
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}

function nuevaClave_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function leer_(file) {
  try {
    const d = JSON.parse(file.getBlob().getDataAsString() || 'null');
    return d && typeof d === 'object' && d.version ? d : null;
  } catch (err) {
    return null;
  }
}

function responder_(obj) {
  obj.core = NUCLEO_VERSION;
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
