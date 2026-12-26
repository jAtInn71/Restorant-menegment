import { improvePixels } from "@/lib/improve-photo";

const LONGEST_SIDE = 1600;

async function redraw(file: Blob, change?: (pixels: Uint8ClampedArray) => void): Promise<File> {
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) throw new Error("This file could not be opened as a photo. Choose a JPEG or PNG.");
  const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const pen = canvas.getContext("2d")!;
  // JPEG has no transparency; without this, see-through parts turn black.
  pen.fillStyle = "#ffffff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  if (change) {
    const image = pen.getImageData(0, 0, canvas.width, canvas.height);
    change(image.data);
    pen.putImageData(image, 0, 0);
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) throw new Error("This photo could not be prepared. Try another one.");
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}

/** Phone photos are often over the 5 MB limit, and far bigger than any screen needs. */
export const shrinkPhoto = (file: Blob) => redraw(file);

/** Better light and colour. Nothing leaves the browser for this. */
export const improvePhoto = (file: Blob) => redraw(file, improvePixels);
