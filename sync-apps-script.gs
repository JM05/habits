/**
 * Respaldo en Google Drive para tu app "Hábitos".
 * Guarda tus hábitos en un archivo JSON de tu propio Drive (habitos-datos.json)
 * y, una vez al día, una copia del día anterior (habitos-datos-dia-anterior.json).
 * Solo responde si la app le manda tu clave secreta (propiedad SYNC_KEY).
 *
 * Primera vez: ejecuta crearClave() y copia la clave que aparece en el registro.
 */
const FILE_NAME = 'habitos-datos.json';
const BACKUP_NAME = 'habitos-datos-dia-anterior.json';

function crearClave() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty('SYNC_KEY');
  if (key) {
    Logger.log('Ya tienes una clave. Úsala tal cual en la app: ' + key);
    return;
  }
  key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  props.setProperty('SYNC_KEY', key);
  Logger.log('Tu clave (pégala en la app, en Respaldo): ' + key);
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return reply_({ok: false, error: 'bad_request'}); }
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('SYNC_KEY');
  if (!secret) return reply_({ok: false, error: 'no_key_set'});
  if (!req || req.key !== secret) return reply_({ok: false, error: 'bad_key'});

  if (req.action === 'get') {
    const file = getFile_('FILE_ID', FILE_NAME, false);
    return reply_({ok: true, data: file ? read_(file) : null});
  }

  if (req.action === 'put') {
    if (!req.data || typeof req.data !== 'object') return reply_({ok: false, error: 'bad_request'});
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const file = getFile_('FILE_ID', FILE_NAME, true);
      const current = read_(file);
      const curAt = current && current.savedAt ? current.savedAt : 0;
      // Si otro dispositivo guardó mientras tanto, la app vuelve a leer, junta los cambios y reintenta.
      if (!req.force && curAt && curAt !== (req.base || 0) && curAt !== req.savedAt) {
        return reply_({ok: false, conflict: true, remoteSavedAt: curAt});
      }
      // Una vez al día guarda la versión anterior en un segundo archivo, por si acaso.
      const day = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
      if (current && props.getProperty('BACKUP_DAY') !== day) {
        getFile_('BACKUP_ID', BACKUP_NAME, true).setContent(JSON.stringify(current));
        props.setProperty('BACKUP_DAY', day);
      }
      file.setContent(JSON.stringify(req.data));
      return reply_({ok: true, savedAt: req.data.savedAt || 0});
    } finally {
      lock.releaseLock();
    }
  }
  return reply_({ok: false, error: 'bad_request'});
}

function doGet() {
  return reply_({ok: true, app: 'habitos-sync'});
}

function getFile_(prop, name, create) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(prop);
  if (id) {
    try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (err) {}
  }
  if (!create) return null;
  const f = DriveApp.createFile(name, 'null', MimeType.PLAIN_TEXT);
  props.setProperty(prop, f.getId());
  return f;
}

function read_(file) {
  try {
    const d = JSON.parse(file.getBlob().getDataAsString() || 'null');
    return d && typeof d === 'object' && d.version ? d : null;
  } catch (err) {
    return null;
  }
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
