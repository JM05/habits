# Hábitos

Tracker de hábitos personal, mobile-first, que funciona sin señal.

- Vista **Hoy** en lista con progreso del día; **Resumen** por semana, mes y año con rachas y categorías.
- Hábitos diarios, por días de la semana o "X veces por semana"; sí/no, contador o cantidad.
- **Versión 2:** sincroniza con tu Google Drive entre el iPhone y la compu, con respaldo diario. Es opcional: sin conectarla, la app funciona igual que antes, con los datos solo en el dispositivo.
- Este repositorio contiene únicamente la app vacía. Tus datos nunca van al repo.

## Dónde quedan tus datos

- En cada dispositivo (almacenamiento de la app) y, si conectas Drive, en el archivo `habitos-datos.json` de tu Google Drive.
- Tu propio Apps Script es el que lee y escribe ese archivo. Solo responde a quien tenga la URL y tu clave, que se guardan en la app de cada dispositivo, no aquí.
- Cada día queda además `habitos-datos-dia-anterior.json`, por si algo sale mal.
- Al abrir esta versión por primera vez, la app guarda una copia intacta de tus datos anteriores en el mismo dispositivo (`habitos.v1.antes-de-v2`). No se pierde nada.

## 1. Antes de actualizar (recomendado)

En el iPhone: **Respaldo → Exportar archivo → Guardar en Archivos**. Es solo por si acaso.

## 2. Actualizar la app (Cloudflare)

1. En github.com abre el repo **JM05/habits** → **Add file → Upload files**.
2. Sube estos archivos (reemplazan a los anteriores): `index.html`, `sw.js`, `manifest.webmanifest`, `README.md` y `sync-apps-script.gs`. Los íconos no cambian.
3. **Commit changes**. Cloudflare publica solo en uno o dos minutos en `habits-crym.pages.dev`.
4. En el iPhone abre la app desde tu ícono con señal. Si no ves la sección de Drive en **Respaldo**, ciérrala y ábrela otra vez.

## 3. Crear tu script de Drive (una vez, en la compu)

1. Entra a **script.google.com** con tu cuenta de Google → **Nuevo proyecto**.
2. Borra lo que trae y pega todo `sync-apps-script.gs` (también puedes usar el botón **Copiar el código del script** en Respaldo). Guarda.
3. Arriba elige la función **crearClave** → **Ejecutar** → autoriza con tu cuenta. En el registro de ejecución aparece tu clave: cópiala.
4. **Implementar → Nueva implementación** → tipo **Aplicación web**. Ejecutar como: **Yo**. Quién tiene acceso: **Cualquier persona**. **Implementar** y copia la URL que termina en `/exec`.

"Cualquier persona" solo significa que la app puede llamar al script; sin tu clave, el script no entrega nada.

## 4. Conectar cada dispositivo

1. **Primero el iPhone** (es donde están tus datos): **Respaldo** → pega la URL y la clave → **Conectar mi Drive**. Sube todo tu historial.
2. Luego la compu: abre `habits-crym.pages.dev`, ve a **Respaldo**, pega lo mismo y conecta. Trae tus hábitos desde Drive.

## Cómo sincroniza

- Sin señal marcas normal; se sube solo al volver la conexión, al abrir la app y unos segundos después de cada cambio.
- Si marcas en los dos dispositivos, se juntan: en cada casilla (día y hábito) gana el cambio más reciente. No te pregunta cuál versión conservar.
- **Guardar y cerrar** sube todo y oculta tus datos de la pantalla (útil en una compu compartida).
- **Desconectar** deja tus datos en el dispositivo y en Drive.
- Restaurar desde un archivo reemplaza tus datos aquí y en Drive.

## Revisión con Claude

El archivo de Drive incluye `resumenParaClaude`: cómo te fue en los últimos 7 y 28 días por hábito, rachas y hábitos descuidados. Pídele a Claude "revisa mi semana de hábitos" y lo lee desde tu Drive.

## Instalar en el iPhone

Abre `habits-crym.pages.dev` en **Safari** → **Compartir → Agregar a pantalla de inicio**. Usa siempre ese ícono: Safari y el ícono guardan datos por separado.

## No subas al repo

Ni archivos `habitos-respaldo-*.json`, ni tu URL o clave del script.

## Formato de datos (versión 2)

```json
{
  "version": 2,
  "habits": [{ "id": "…", "name": "Tomar agua", "emoji": "💧", "freq": "daily", "type": "count", "target": 4, "unit": "vasos", "upd": 0 }],
  "logs": { "2026-10-19": { "<id>": 2 } },
  "accepted": { "2026-10-19": { "<id>": 1 } },
  "stamps": { "logs": { "2026-10-19": { "<id>": 1766280000000 } }, "acc": {} },
  "deleted": { "<id>": 1766280000000 },
  "orderAt": 0,
  "meta": { "created": "2026-10-19", "lastBackup": null }
}
```

`stamps`, `deleted` y `upd` son la hora de cada cambio, para juntar bien lo del iPhone y lo de la compu.
