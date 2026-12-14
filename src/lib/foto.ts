// Reduce una foto antes de subirla: lado mayor de 1000 px, JPEG. Una foto del iPhone (3–5 MB) queda en unos 150 KB.
export async function reducirFoto(file: File, max = 1000, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Elige una foto');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ko(new Error('No se ha podido abrir la foto'));
      i.src = url;
    });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // las PNG con transparencia, sobre blanco
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('No se ha podido preparar la foto'))), 'image/jpeg', quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}
