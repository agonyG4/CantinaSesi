//! Prepara o upload local sem enviar a foto original nem seus metadados.

export const PRODUCT_PHOTO_LIMIT = 512 * 1024;

export function productPhotoPath(id) {
  return `/api/v1/products/${encodeURIComponent(id)}/photo`;
}

export async function prepareProductPhoto(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Escolha uma foto JPG, PNG ou WebP.');
  }
  if (file.size > 15 * 1024 * 1024) throw new Error('Escolha uma foto de até 15 MB.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Não consegui abrir essa foto. Tente outro arquivo.');
  }
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('O navegador não conseguiu preparar a foto.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.5]) {
      const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (image?.type === 'image/jpeg' && image.size <= PRODUCT_PHOTO_LIMIT) return image;
    }
    throw new Error('Não foi possível reduzir a foto para 512 KB. Tente uma imagem menor.');
  } finally {
    bitmap.close();
  }
}
