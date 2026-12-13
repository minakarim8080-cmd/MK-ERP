export async function compressImageFileToDataUrl(
  file: File,
  maxDimension = 320
): Promise<string> {
  if (file.type === "image/svg+xml") {
    const svgText = await file.text();
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذّر قراءة ملف الصورة."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("ملف الصورة غير صالح."));
      img.onload = () => {
        const scale = Math.min(
          1,
          maxDimension / Math.max(img.width || maxDimension, img.height || maxDimension)
        );
        const w = Math.max(1, Math.round((img.width || maxDimension) * scale));
        const h = Math.max(1, Math.round((img.height || maxDimension) * scale));

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result ?? ""));
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/png", 0.9);
        resolve(dataUrl);
      };
      img.src = String(reader.result ?? "");
    };
    reader.readAsDataURL(file);
  });
}
