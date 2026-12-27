import { type Pixels, sharpen } from './sharpen';

async function pixels(url: string): Promise<Pixels> {
  const picture = await createImageBitmap(await (await fetch(url)).blob());
  const g = new OffscreenCanvas(picture.width, picture.height).getContext('2d')!;
  g.drawImage(picture, 0, 0);
  return g.getImageData(0, 0, picture.width, picture.height);
}

/** Gets the addresses of two sheets and gives back the one of the skin as large as the other, or null if it cannot. */
self.onmessage = async (e: MessageEvent<[small: string, large: string]>) => {
  const post = self.postMessage.bind(self) as (msg: ImageBitmap | null, transfer?: Transferable[]) => void;
  try {
    const [small, large] = await Promise.all(e.data.map(pixels));
    const { data, width, height } = sharpen(small, large);
    const picture = await createImageBitmap(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height));
    post(picture, [picture]);
  } catch {
    post(null);
  }
};
