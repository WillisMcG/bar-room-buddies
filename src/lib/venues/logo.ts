const SIZE = 128;

/** Crops a picture to a small square and returns it as a data URL, small enough to keep with the venue. */
export async function imageToLogo(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const side = Math.min(image.width, image.height);
  canvas.getContext('2d')!.drawImage(
    image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE
  );
  image.close();
  return canvas.toDataURL('image/png');
}
