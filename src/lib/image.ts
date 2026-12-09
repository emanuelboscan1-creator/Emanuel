/**
 * Achica una foto en el propio teléfono antes de subirla.
 *
 * Las fotos de perfil se guardan como data URL dentro de la cuenta, así que se
 * reducen a un cuadrado razonable y se bajan de peso hasta quedar por debajo de
 * `maxBytes`. Si el navegador no puede procesarla, se devuelve el original.
 */

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('No pudimos leer la imagen.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('La imagen no se pudo abrir.'));
    image.src = src;
  });
}

/** Peso aproximado (en bytes) de un data URL base64. */
function dataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.split(',')[1] ?? '';
  return Math.round((base64.length * 3) / 4);
}

export async function compressImage(
  file: File,
  options: { maxSide?: number; maxBytes?: number } = {},
): Promise<string> {
  const maxSide = options.maxSide ?? 640;
  const maxBytes = options.maxBytes ?? 320 * 1024;
  const original = await readAsDataUrl(file);

  let image: HTMLImageElement;
  try {
    image = await loadImage(original);
  } catch {
    return original;
  }

  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return original;

  context.drawImage(image, 0, 0, width, height);

  let quality = 0.82;
  let result = canvas.toDataURL('image/jpeg', quality);
  while (dataUrlBytes(result) > maxBytes && quality > 0.4) {
    quality -= 0.12;
    result = canvas.toDataURL('image/jpeg', quality);
  }
  return result;
}
