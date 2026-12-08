# Plan de desarrollo: Archioxxo

PWA privada para una sola tienda. Reemplaza tareas que hoy se hacen en papel. Lee este archivo completo antes de escribir código y avanza por fases, en orden.

## 1. Contexto

- **Usuarios:** empleados y una líder de tienda. Sin otros roles.
- **Hosting:** GitHub Pages (después se migra a Cloudflare Pages o Netlify). No hay servidor propio ni Node.
- **Backend:** Firebase (proyecto `archioxxo`), plan gratuito Spark: **Authentication** (correo/contraseña) y **Firestore** (región nam5). No usar Cloud Functions, Storage ni Analytics, porque exigen plan de pago o no hacen falta. Las fotos de anuncios se comprimen en el teléfono y se guardan en Firestore.
- **Login:** el usuario escribe `tania`; la app lo convierte en `tania@archioxxo.app`. Las cuentas se crean a mano en la consola de Firebase. No existe registro libre.
- **Rol:** vive en `usuarios/{uid}` con los campos `rol` (`lider` o `empleado`) y `nombre`. Solo se edita desde la consola.

## 2. Ya construido (no rehacer)

Archivos en la raíz del repo: `index.html`, `styles.css`, `app.js`, `firebase-config.js`, `sw.js`, `manifest.webmanifest`, `icons/`.

- Login, carga de perfil y pantalla "Cuenta sin permisos".
- Pantalla Inicio con anuncios (CRUD solo para la líder) y modo sin internet.
- Barra inferior con Teléfonos y Preinventarios desactivados ("pronto").
- Utilidades en `app.js`: `$`, `pantalla()`, `aviso()` (toast), `fecha()`, `esLider()`, variable `perfil`.

## 3. Reglas de implementación (obligatorias)

1. **Sin build ni dependencias:** HTML, CSS y JavaScript con módulos ES. SDK de Firebase por CDN de gstatic, versión fija `10.14.1`, igual que `app.js`.
2. **Separar en módulos** dentro de `js/`: `util.js`, `anuncios.js`, `telefonos.js`, `preinventarios.js`. `app.js` queda como arranque, sesión y navegación. Todo lo nuevo se agrega al arreglo `SHELL` de `sw.js`, y se sube la versión (`V`) en cada cambio.
3. **Nunca `innerHTML` con datos del usuario.** Usar `textContent` y `createElement`.
4. **Escrituras sin `await` en la interfaz.** Sin internet, `await` no resuelve hasta reconectar. Cerrar la ventana de inmediato, usar `.catch` y mostrar "Guardado en el teléfono, se enviará cuando haya internet" si `navigator.onLine` es falso.
5. **Fechas:** guardar siempre con `serverTimestamp()`, nunca con la hora del teléfono. Mostrar y calcular el cambio de día en `America/Mexico_City`.
6. **Evitar índices compuestos de Firestore:** consultas con un solo `where` o un solo `orderBy`, y ordenar o filtrar el resto en el cliente. Los volúmenes son pequeños.
7. **Seguridad real en `firestore.rules`**, no solo ocultar cosas en pantalla. Los empleados jamás deben poder leer cifras de conteos.
8. **Textos en español de México**, frases cortas y con verbos claros ("Guardar", "Enviar conteo"). Los errores dicen qué pasó y cómo resolverlo.
9. **Móvil primero**, con botones grandes (mínimo 44 px) y sin dependencias de ancho de pantalla.
10. **Sin secretos en el repo.** El repositorio será público al inicio. Nada de contraseñas, tokens ni cuentas de servicio.
11. **Todo cambio de datos se conserva:** no se borran conteos, usos ni teléfonos. Se marcan como anulados o archivados, o se ignoran por fecha.

## 4. Reglas de Firestore (crear `firestore.rules`)

Generar el archivo con este contenido. El usuario lo pega en Firebase, en Firestore → Reglas → Publicar, y recibe aviso de que debe hacerlo.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function tieneRol() {
      return request.auth != null &&
        exists(/databases/$(database)/documents/usuarios/$(request.auth.uid));
    }
    function esLider() {
      return tieneRol() &&
        get(/databases/$(database)/documents/usuarios/$(request.auth.uid)).data.rol == 'lider';
    }

    match /usuarios/{uid} {
      allow read: if request.auth != null && (request.auth.uid == uid || esLider());
      allow write: if false;
    }

    match /anuncios/{id} {
      allow read: if tieneRol();
      allow delete: if esLider();
      allow create, update: if esLider()
        && (!('imagenes' in request.resource.data)
            || (request.resource.data.imagenes is list
                && request.resource.data.imagenes.size() <= 5));

      match /imagenes/{imagenId} {
        allow read: if tieneRol();
        allow create: if esLider()
          && request.resource.data.tipo == 'image/jpeg'
          && request.resource.data.datos is string
          && request.resource.data.datos.size() <= 850000
          && request.resource.data.creado == request.time;
        allow update: if false;
        allow delete: if esLider();
      }
    }

    // Cada usuario (empleado o líder) solo ve y edita sus propios teléfonos
    match /telefonos/{id} {
      allow read: if tieneRol() && resource.data.ownerUid == request.auth.uid;
      allow create: if tieneRol() && request.resource.data.ownerUid == request.auth.uid;
      allow update: if tieneRol() && resource.data.ownerUid == request.auth.uid
        && request.resource.data.ownerUid == resource.data.ownerUid;
      allow delete: if false; // se archiva con archivado = true

      match /usos/{usoId} {
        function esDueno() {
          return tieneRol() &&
            get(/databases/$(database)/documents/telefonos/$(id)).data.ownerUid == request.auth.uid;
        }
        allow read: if esDueno();
        allow create: if esDueno()
          && request.resource.data.delta in [1, -1]
          && request.resource.data.fecha == request.time;
        allow update, delete: if false;
      }
    }

    match /plantillas/{id} {
      allow read: if tieneRol();
      allow write: if esLider();
    }

    // Solo metadatos, sin cifras
    match /conteos/{id} {
      allow read: if esLider() ||
        (tieneRol() && resource.data.empleadoUid == request.auth.uid);
      allow create: if tieneRol()
        && request.resource.data.empleadoUid == request.auth.uid
        && request.resource.data.estado == 'pendiente'
        && request.resource.data.fecha == request.time;
      allow update: if esLider();
      allow delete: if false;
    }

    // SKU, teóricos, físicos y monto neto: solo la líder lee
    match /conteos_privados/{id} {
      allow read: if esLider();
      allow create: if tieneRol()
        && request.resource.data.empleadoUid == request.auth.uid
        && request.resource.data.fecha == request.time;
      allow update: if esLider();
      allow delete: if false;
    }
  }
}
```

Cambios respecto a las reglas actuales: `telefonos` pasa a ser privado por dueño (`ownerUid`), y ni siquiera la líder lee los de otros. Los usos son movimientos `+1` o `-1` que no se borran. `usos`, `conteos` y `conteos_privados` exigen `fecha == request.time` para que nadie falsee la hora.

## 5. Fase 2: Teléfonos con contador

**Objetivo:** cada persona lleva su propia lista de números familiares, con un contador de usos del día **por número** y un **total del día** que suma todos sus números. **Cada usuario solo ve los números que él mismo agregó**; nadie ve los de otros, tampoco la líder.

**Datos**
- `telefonos/{id}`: `ownerUid`, `nombre`, `numero`, `favorito` (bool, por defecto false), `archivado` (bool, por defecto false), `ultimoReinicio` (timestamp, puede ser nulo).
- `telefonos/{id}/usos/{id}`: `delta` (`1` o `-1`) y `fecha` (serverTimestamp). Cada toque de **+** o **−** es un documento nuevo. No se edita ni se borra nada, así se conserva el historial.

**Cómo cuenta**
- **Contador por número** = suma de `delta` de sus usos con `fecha >= max(inicio del día en CDMX, ultimoReinicio)`. Mostrar `max(0, suma)`.
- **Total del día** = suma de `delta` de los usos de **todos** los números del usuario con `fecha >= inicio del día en CDMX`, **sin importar los reinicios manuales** de cada número. Así el total refleja cuántas veces se usaron los números ese día, aunque se hayan reiniciado contadores. Incluir también los números archivados. Mostrar `max(0, suma)`.
- Una sola suscripción por número, con `where('fecha','>=',inicioDelDía)`. Con esos mismos datos se calculan en el cliente el contador por número (filtrando por `ultimoReinicio`) y el total del día.
- El reinicio diario es automático al cambiar el día. No hay tarea programada.
- Calcular el inicio del día con `Intl.DateTimeFormat` y zona `America/Mexico_City`, no con la zona del teléfono.
- Cargar los teléfonos con `where('ownerUid','==',uid)` (un solo filtro) y ordenar en el cliente. Por cada teléfono, suscribir los usos con `where('fecha','>=',inicioDelDía)`. Recalcular `inicioDelDía` si cambia el día con la app abierta y al volver a primer plano (`visibilitychange`).

**Pantalla Teléfonos**
- **Total del día:** tarjeta fija arriba de la lista con el texto "Total de hoy: N usos" y, debajo, "en X números" (cuántos números tuvieron al menos un uso hoy). Se actualiza en tiempo real con cada + o −.
- **Orden:** primero los favoritos, luego el resto por nombre. Ocultar los archivados.
- **Tarjeta por número:** estrella de favorito (alterna `favorito`), nombre, número (toque para copiar o `tel:`), contador de hoy grande y la hora del último movimiento.
- **Botones + y −:**
  - **+** suma un uso (`delta: 1`).
  - **−** deshace un uso (`delta: -1`) y se desactiva cuando el contador es 0.
  - Botones grandes (mínimo 44 px) y separados, para evitar toques accidentales.
- **Reiniciar contador:** pide confirmación y escribe `ultimoReinicio = serverTimestamp()`.
- **Agregar número:** botón arriba, con nombre y número. Validar que el número tenga 10 dígitos y no se repita en la lista del usuario.
- **Editar:** cambia nombre y número. **Archivar:** pide confirmación y pone `archivado = true`. No se borra.
- **Historial:** al abrir un número, mostrar sus últimos 30 movimientos con fecha y hora ("+1" o "−1").

**Criterios de aceptación**
- Un empleado solo ve sus propios números. Con la consola del navegador no puede leer los de otro usuario (verificar contra las reglas).
- El total del día es la suma de los usos de todos los números. Con A = 3 y B = 2, el total es 5. Al deshacer un uso en B, el total baja a 4.
- Al reiniciar el contador de A, el contador de A vuelve a 0, pero el total del día no cambia.
- A las 00:00 de CDMX el total del día vuelve a 0.
- Dos teléfonos distintos con la misma cuenta ven el mismo contador casi en tiempo real.
- Con 0 usos, − está desactivado. Con +, +, − el contador queda en 1.
- Sin internet, + y − funcionan y sincronizan al reconectar.
- A las 00:00 de CDMX el contador vuelve a 0 sin intervención.
- Un número marcado favorito aparece arriba y se mantiene así al recargar.

## 6. Fase 3: Preinventarios, lado empleado

**Datos**
- `plantillas/{id}`: `nombre`, `referencia` (timestamp, base del contador de días), `diasAmarillo` (por defecto 7), `diasRojo` (por defecto 14), `activa` (bool).
- `conteos/{id}`: `plantillaId`, `plantillaNombre`, `empleadoUid`, `empleadoNombre`, `fecha`, `estado` (`pendiente`).
- `conteos_privados/{id}` con **el mismo ID** que el conteo: `plantillaId`, `empleadoUid`, `fecha`, `items` (arreglo de `{nombre, ult4, teorico, fisico}`) y `montoNeto` (número; positivo sobró, negativo faltó, 0 cuadró).

**Flujo del empleado**
1. Ve las plantillas activas y toca **Hacer conteo**.
2. Captura filas de SKU: nombre, últimos 4 dígitos (validar `^\d{4}$`), teórico y físico (enteros >= 0). La diferencia (físico menos teórico) se calcula sola y se muestra en la fila.
3. Captura el **monto neto en pesos** con ayuda de texto: "Positivo si sobró, negativo si faltó, 0 si cuadró".
4. **Borrador local:** guardar el avance en `localStorage` con la clave `borrador:{uid}:{plantillaId}` en cada cambio. Se restaura al reabrir y se borra al enviar.
5. **Enviar conteo** abre una ventana de confirmación con:
   - Advertencia: "Una vez enviado, no podrás editar ni volver a ver esta información. Si te equivocas, avisa a la líder."
   - Resumen completo (plantilla, SKU con teórico, físico y diferencia, y monto con texto "Sobraron $X", "Faltaron $X" o "Cuadró").
   - Botones: **Regresar a revisar** y **Sí, enviar definitivamente**.
6. Al confirmar, generar el ID con `doc(collection(db,'conteos')).id` y escribir ambos documentos en un solo `writeBatch` (sin `await` en la interfaz). Bloquear el botón tras el primer toque.
7. Mensaje final: "Conteo enviado" si hay internet, o "Guardado en el teléfono, se enviará cuando haya internet".

**Historial del empleado:** lista de sus propios conteos (plantilla, fecha, "Enviado"). Consulta `where('empleadoUid','==',uid)` y ordenar en el cliente. **Nunca mostrar cifras ni estado interno.**

**Líder, en esta fase:** CRUD de plantillas (nombre, umbrales, activa).

**Criterios de aceptación**
- Un empleado no puede leer `conteos_privados` por ninguna vía (probar con un intento directo desde la consola del navegador).
- Si se cierra la app a medio llenado, el borrador reaparece.
- Doble toque en "Sí, enviar" crea un solo conteo.
- Enviar sin internet no duplica ni pierde el conteo.

## 7. Fase 4: Preinventarios, panel de la líder

**Vista general (pestaña Preinventarios, solo líder)**
- Por plantilla: nombre, **días sin realizarse** (desde `referencia`) en color: verde (menos de `diasAmarillo`), amarillo, rojo (desde `diasRojo`), y la fecha del último conteo.
- Al tocar una plantilla: lista de conteos por fecha, con quién lo hizo, resultado en texto (**"Cuadró ($0)"**, **"Sobraron $X"**, **"Faltaron $X"**), diferencia total en piezas y estado.

**Detalle de un conteo**
- SKU con nombre, 4 dígitos, teórico, físico y diferencia por fila.
- Acciones de estado: `pendiente` → `validado` → `ajuste_pendiente` → `ajustado`, y `anulado` en cualquier momento. Cada cambio guarda fecha en la subcolección `conteos/{id}/estados` (documentos `{estado, fecha}`) para que la fecha venga del servidor.
- Al **validar**, ofrecer casilla "Reiniciar contador de días de esta plantilla". Es decisión de la líder, nunca automática. Reiniciar es poner `referencia = serverTimestamp()` en la plantilla.
- **Corregir:** la líder puede editar SKU y monto de `conteos_privados`. Guardar `corregidoEn` y `corregidoPor`. Si anula, el conteo queda visible como "Anulado".

**Comparativas**
- **Por plantilla en el tiempo:** conteos ordenados por fecha, mostrando la evolución del monto neto (por ejemplo -$150, -$80, $0) y quién hizo cada uno.
- **Por SKU:** dentro de una plantilla, agrupar por `ult4 + nombre` entre conteos. Resaltar cuando (a) el mismo SKU tiene diferencia en varios conteos, o (b) dos empleados contaron un físico distinto del mismo SKU.
- Aviso fijo en pantalla: "El monto neto puede ocultar diferencias que se compensan; revisa el detalle por SKU."

**Recordatorio en Inicio (solo líder)**
- Tarjeta arriba de los anuncios: "N conteos pendientes de revisar" y "N con ajuste pendiente, el más antiguo lleva X días". Dentro de la app, sin notificaciones push.

**Criterios de aceptación**
- La líder ve todos los conteos con sus cifras. Un empleado no ve nada de esto.
- Validar sin marcar la casilla no cambia los días sin realizarse.
- Ningún conteo se borra nunca; anular solo cambia el estado.

## 8. Fase 5: imágenes en anuncios

- Hasta 5 fotos opcionales por anuncio.
- La líder elige archivos JPG, PNG o WebP. La app los redibuja en un canvas, corrige la orientación y los convierte a JPEG.
- La miniatura (lado mayor 480 px) se guarda en `anuncios/{id}.imagenes` como `{id, thumb, ancho, alto}`. La foto completa (lado mayor 1920 px) se guarda en `anuncios/{id}/imagenes/{imagenId}` con `{datos, tipo, ancho, alto, creado}`.
- Límites para no pasar el 1 MB por documento de Firestore: foto completa <= 850,000 caracteres base64; miniatura <= 70,000. Si no cabe, se reduce la calidad o se rechaza con aviso.
- La lista muestra miniaturas; al tocarlas se abre un visor `<dialog>` con la foto completa.
- Al quitar una foto o borrar un anuncio se eliminan sus documentos de imagen. Son contenido adjunto, no registros de conteo.
- Reglas nuevas en `firestore.rules` y prueba en el emulador.

## 9. Fase 6: PWA y publicación

- Registrar `sw.js` en `app.js` y subir `V` en cada cambio.
- Agregar `.nojekyll` para GitHub Pages.
- Publicar en `https://novawhere.github.io/archioxxo/`.
- Agregar `novawhere.github.io` a Authentication → Settings → Authorized domains.
- Probar login, imágenes, visor y modo sin conexión desde el sitio publicado.

## 10. Orden de trabajo y pruebas

1. Dividir `app.js` en módulos sin cambiar el comportamiento. Probar que el login y los anuncios siguen funcionando.
2. Fase 2, luego Fase 3, luego Fase 4, con un commit por fase.
3. Probar localmente con `python3 -m http.server 8000` y abrir `http://localhost:8000`. Agregar `localhost` a Dominios autorizados en Firebase solo si hace falta.
4. Probar con **dos cuentas** (líder y empleado) en navegadores distintos. Probar también sin internet (modo avión en las herramientas del navegador).
5. Al final de cada fase, dar al usuario una lista corta de lo que debe verificar a mano y avisarle de cualquier cambio en reglas de Firestore.

## 11. Fuera de alcance por ahora

Notificaciones push, escaneo de código de barras con cámara, catálogo de SKU con autocompletado, precios por SKU, varias tiendas, rol de supervisor y exportación a Excel.

## 12. Antes de cambiar algo que no esté en este plan

Preguntar al usuario. Esto incluye cambios en la estructura de datos, en las reglas de seguridad o en los permisos de cada rol.
