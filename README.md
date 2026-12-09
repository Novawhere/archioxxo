# Archioxxo

Herramienta privada para una sola tienda (PWA sin build, sin servidor propio). Reemplaza tareas que hoy se hacen en papel.

- **Hosting:** GitHub Pages: <https://novawhere.github.io/archioxxo/>.
- **Backend:** Firebase Authentication (correo/contraseña) + Firestore, plan gratuito Spark.
- **Sin dependencias ni build:** HTML, CSS y JavaScript con módulos ES. SDK de Firebase por CDN (`10.14.1`).
- **Imágenes de anuncios y horario:** se comprimen en el teléfono y se guardan en Firestore. No se usa Cloud Storage.

## Cómo probar localmente

```bash
python -m http.server 8000
```

Abre <http://localhost:8000>. Para el login y los datos hace falta internet; el service worker y el modo sin conexión solo funcionan en `localhost` o en HTTPS.

## Configuración en Firebase (una sola vez)

1. **Authentication → Sign-in method:** activa Correo electrónico/contraseña.
2. **Authentication → Users:** crea cada cuenta a mano con el correo `usuario@archioxxo.app`.
3. **Firestore → Datos:** crea `usuarios/{uid}` con `rol` (`lider` o `empleado`) y `nombre`. Las cuentas y los roles solo se editan desde la consola.
4. **Firestore → Reglas:** pega el contenido de [`firestore.rules`](firestore.rules) y publica.
5. **Authentication → Settings → Authorized domains:** agrega `novawhere.github.io` para que el login funcione en GitHub Pages.

> Sin el paso 4 la app no puede leer ni escribir teléfonos, plantillas, conteos ni imágenes.

## Estructura

```
index.html            # pantallas y navegación
styles.css            # estilos (tokens, tema claro/oscuro)
app.js                # arranque, sesión y navegación
firebase-config.js    # configuración pública de Firebase
firestore.rules       # reglas de seguridad (se publican en la consola)
sw.js                 # service worker / modo sin conexión
manifest.webmanifest  # instalación como app
js/
  firebase.js         # inicialización de Firebase
  util.js             # utilidades compartidas (DOM, avisos, fechas, rol)
  tema.js             # tema claro/oscuro
  imagenes.js         # compresión de fotos y visor ampliado
  anuncios.js         # anuncios de Inicio
  telefonos.js        # teléfonos con contador (Fase 2)
  preinventarios.js   # preinventarios del empleado (Fase 3)
  lider.js            # panel de la líder: conteos, estados y comparativas (Fase 4)
  horario.js          # horario semanal publicado por la líder (Fase 7)
  cortes.js           # cuentas de efectivo por corte de caja (Fase 7)
  sugerencias.js      # comentarios y sugerencias del equipo (Fase 7)
  bitacora.js         # registro de acciones para la líder (Fase 7)
icons/                # iconos de la PWA
```

## Pautas del proyecto

- Nunca `innerHTML` con datos de usuario: `textContent` y `createElement`.
- Escrituras sin `await` en la interfaz; `.catch` y aviso de guardado local.
- Fechas con `serverTimestamp()` y zona `America/Mexico_City`.
- Consultas con un solo `where` o un solo `orderBy` (sin índices compuestos).
- Nada se borra: los conteos, usos y teléfonos se archivan, se anulan o se ignoran por fecha. Las fotos que la líder quita de un anuncio sí se eliminan, porque son contenido adjunto.
- Sin secretos en el repo.

El plan completo de desarrollo vive en [`plan.md`](plan.md).
