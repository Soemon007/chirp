import { clipboard, ClipboardItem, desktopCapturer, nativeImage, screen, systemPreferences, type BrowserWindow, type NativeImage } from 'electron';
import type { PictureChoice } from '../shared/ipc';
import type { Picture } from './controller';

const MAX = { width: 1920, height: 1200 };
const preview = (image: NativeImage, width: number) =>
  `data:image/jpeg;base64,${image.resize({ width, quality: 'good' }).toJPEG(82).toString('base64')}`;

/** Takes screenshots for the post. They stay in memory and only ever go to the clipboard. */
export class Camera {
  private readonly images = new WeakMap<Picture, NativeImage>();

  /** `glass` is the frosted window behind the bubble, on a Mac. */
  constructor(private readonly win: BrowserWindow, private readonly glass: BrowserWindow | null = null) {}

  /** What the user is working on: the main screen without the taskbar. Null when the system won't allow it. */
  async screen(): Promise<Picture | null> {
    // Asking here would pop up a macOS permission dialog out of nowhere.
    if (process.platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted') return null;
    try {
      const display = screen.getPrimaryDisplay();
      const { width, height } = display.size;
      const scale = display.scaleFactor;
      const thumbnailSize = { width: Math.round(width * scale), height: Math.round(height * scale) };
      const sources = await this.unseen(() => desktopCapturer.getSources({ types: ['screen'], thumbnailSize }));
      const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
      if (!source || source.thumbnail.isEmpty()) return null;

      const shot = source.thumbnail.getSize();
      const ratio = shot.width / width;
      const area = display.workArea;
      return this.keep(source.thumbnail.crop({
        x: Math.round((area.x - display.bounds.x) * ratio), y: Math.round((area.y - display.bounds.y) * ratio),
        width: Math.min(shot.width, Math.round(area.width * ratio)), height: Math.min(shot.height, Math.round(area.height * ratio)),
      }));
    } catch {
      return null;
    }
  }

  /** A stand-in screenshot for the preview. */
  file(path: string): Picture | null {
    return this.keep(nativeImage.createFromPath(path));
  }

  async windows(): Promise<PictureChoice[]> {
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 320, height: 200 } });
    const own = this.win.getMediaSourceId();
    return sources
      .filter((s) => s.id !== own && s.name && s.name !== 'Chirp' && !s.thumbnail.isEmpty())
      .slice(0, 12)
      .map((s) => ({ id: s.id, name: s.name, preview: preview(s.thumbnail, 320) }));
  }

  async window(id: string): Promise<Picture | null> {
    const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: MAX });
    const source = sources.find((s) => s.id === id);
    return source && !source.thumbnail.isEmpty() ? this.keep(source.thumbnail) : null;
  }

  async copy(picture: Picture): Promise<void> {
    const png = this.images.get(picture)?.toPNG();
    if (png) await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })]);
  }

  private keep(image: NativeImage): Picture | null {
    if (image.isEmpty()) return null;
    const picture = { preview: preview(image, 800) };
    this.images.set(picture, image);
    return picture;
  }

  /** Keeps the penguin out of its own screenshot. Only for a moment, or screen recordings would miss it too. */
  private async unseen<T>(work: () => Promise<T>): Promise<T> {
    if (!this.win.isVisible()) return work();
    for (const w of [this.win, this.glass]) w?.setContentProtection(true);
    try {
      await new Promise((r) => setTimeout(r, 60));
      return await work();
    } finally {
      for (const w of [this.win, this.glass]) if (w && !w.isDestroyed()) w.setContentProtection(false);
    }
  }
}
