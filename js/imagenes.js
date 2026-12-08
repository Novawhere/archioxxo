// Compresión de fotos y visor ampliado. Todo se guarda dentro de Firestore,
// sin Cloud Storage: la foto completa va en un documento aparte y la
// miniatura se queda en el anuncio para que la lista cargue ligero.
import { $ } from "./util.js";

export const MAX_IMAGENES = 5;

const TIPOS = ["image/jpeg", "image/png", "image/webp"];
const MAX_ORIGINAL = 20 * 1024 * 1024; // 20 MB
const MAX_COMPLETA = 850000;           // caracteres base64 (límite de Firestore: 1 MB)
const MAX_MINI = 70000;

const INTENTOS = [
  { lado: 1920, calidad: 0.78 },
  { lado: 1920, calidad: 0.68 },
  { lado: 1600, calidad: 0.62 },
  { lado: 1400, calidad: 0.58 },
  { lado: 1280, calidad: 0.55 },
  { lado: 1080, calidad: 0.5 }
];

function nuevoId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function medidas(ancho, alto, ladoMaximo) {
  const escala = Math.min(1, ladoMaximo / Math.max(ancho, alto));
  return {
    ancho: Math.max(1, Math.round(ancho * escala)),
    alto: Math.max(1, Math.round(alto * escala))
  };
}

function aJpeg(fuente, ancho, alto, ladoMaximo, calidad) {
  const m = medidas(ancho, alto, ladoMaximo);
  const lienzo = document.createElement("canvas");
  lienzo.width = m.ancho;
  lienzo.height = m.alto;
  const ctx = lienzo.getContext("2d");
  // Fondo blanco: evita que los PNG transparentes salgan negros al pasar a JPEG.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, m.ancho, m.alto);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(fuente, 0, 0, m.ancho, m.alto);
  return { datos: lienzo.toDataURL("image/jpeg", calidad), ancho: m.ancho, alto: m.alto };
}

async function cargarFuente(archivo) {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(archivo, { imageOrientation: "from-image" });
    } catch {
      // Algunos navegadores no aceptan la opción; se intenta con <img>.
    }
  }
  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen. Prueba con un JPG o PNG."));
    };
    img.src = url;
  });
}

export async function comprimirImagen(archivo) {
  if (!TIPOS.includes(archivo.type)) {
    throw new Error("Formato no compatible. Usa JPG, PNG o WebP.");
  }
  if (archivo.size > MAX_ORIGINAL) {
    throw new Error("La imagen es demasiado grande (máximo 20 MB).");
  }

  const fuente = await cargarFuente(archivo);
  const ancho = fuente.width || fuente.naturalWidth;
  const alto = fuente.height || fuente.naturalHeight;
  if (!ancho || !alto) {
    if (fuente.close) fuente.close();
    throw new Error("La imagen no tiene un tamaño válido.");
  }

  try {
    let completa = null;
    for (const intento of INTENTOS) {
      const prueba = aJpeg(fuente, ancho, alto, intento.lado, intento.calidad);
      if (prueba.datos.length <= MAX_COMPLETA) { completa = prueba; break; }
    }
    if (!completa) {
      const ultimo = aJpeg(fuente, ancho, alto, 800, 0.45);
      if (ultimo.datos.length <= MAX_COMPLETA) completa = ultimo;
    }
    if (!completa) {
      throw new Error("La imagen no se pudo reducir lo suficiente. Prueba con otra foto.");
    }

    let mini = aJpeg(fuente, ancho, alto, 480, 0.62);
    if (mini.datos.length > MAX_MINI) mini = aJpeg(fuente, ancho, alto, 360, 0.55);
    if (mini.datos.length > MAX_MINI) mini = aJpeg(fuente, ancho, alto, 280, 0.5);
    if (mini.datos.length > MAX_MINI) {
      throw new Error("La imagen no se pudo preparar. Prueba con otra foto.");
    }

    return {
      id: nuevoId(),
      thumb: mini.datos,
      ancho: mini.ancho,
      alto: mini.alto,
      completo: completa.datos,
      anchoCompleto: completa.ancho,
      altoCompleto: completa.alto
    };
  } finally {
    if (fuente.close) fuente.close();
  }
}

/* =========================================================
   Visor ampliado
   ========================================================= */
let visorListo = false;

function prepararVisor() {
  if (visorListo) return;
  const dlg = $("dlg-imagen");
  if (!dlg) return;
  visorListo = true;

  $("cerrar-imagen").onclick = () => dlg.close();
  dlg.addEventListener("click", e => {
    // Cierra al tocar el fondo oscuro, no la caja blanca.
    if (e.target === dlg) dlg.close();
  });
  dlg.addEventListener("close", () => {
    const img = $("imagen-grande");
    img.hidden = true;
    img.removeAttribute("src");
    $("imagen-carga").hidden = true;
    $("imagen-error").hidden = true;
  });
}

export function visorCargando(titulo) {
  prepararVisor();
  $("imagen-titulo").textContent = titulo || "Imagen";
  $("imagen-grande").hidden = true;
  $("imagen-grande").removeAttribute("src");
  $("imagen-error").hidden = true;
  $("imagen-carga").hidden = false;
  const dlg = $("dlg-imagen");
  if (!dlg.open) dlg.showModal();
}

export function visorImagen(datos, textoAlt) {
  prepararVisor();
  const img = $("imagen-grande");
  img.src = datos;
  img.alt = textoAlt || "Imagen del anuncio";
  img.hidden = false;
  $("imagen-carga").hidden = true;
  $("imagen-error").hidden = true;
}

export function visorError(texto) {
  prepararVisor();
  $("imagen-carga").hidden = true;
  $("imagen-grande").hidden = true;
  $("imagen-error").textContent = texto || "No se pudo cargar la imagen.";
  $("imagen-error").hidden = false;
}
