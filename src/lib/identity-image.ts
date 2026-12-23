export async function convertSquarePhoto(file: File, size = 256): Promise<Blob> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024 ||
    file.size === 0
  )
    throw new Error("Escolha uma imagem JPG, PNG ou WebP de até 5 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const w = Math.min(bitmap.width, bitmap.height);
    if (!w) throw new Error("Imagem inválida.");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Este navegador não conseguiu preparar a foto.");
    ctx.fillStyle = "#1e1e24";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(bitmap, (bitmap.width - w) / 2, (bitmap.height - w) / 2, w, w, 0, 0, size, size);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Não foi possível preparar a foto."))),
        "image/jpeg",
        0.88,
      ),
    );
  } finally {
    bitmap.close();
  }
}
