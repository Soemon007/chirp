import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MemoryStore } from '../memory/store';
import type { Footage } from '../shared/studio';
import type { MediaAsset, MediaKind } from './types';

export const assetId = /^[a-f\d-]{36}$/;
const LIMIT = 500_000_000;
export const MAX_ASSET_BYTES = 64_000_000;
const DAY = 24 * 60 * 60 * 1000;
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export class VideoLibrary {
  readonly folder: string;

  constructor(private readonly store: MemoryStore, readonly project: string, data: string) {
    if (!assetId.test(project)) throw new Error('The video library requires a stable project ID.');
    this.folder = join(data, 'video-media', project);
  }

  files(id: string) {
    if (!assetId.test(id)) throw new Error('The media ID is invalid.');
    return { bytes: join(this.folder, id + '.media'), poster: join(this.folder, id + '.jpg') };
  }

  list() {
    return this.store.videoAssets(this.project);
  }

  find(id: string) {
    const asset = this.list().find((item) => item.id === id);
    if (!asset || (asset.expiresAt && Date.parse(asset.expiresAt) <= Date.now())) throw new Error('That media is no longer available.');
    return asset;
  }

  async read(asset: MediaAsset) {
    const bytes = await readFile(this.files(asset.id).bytes);
    if (hash(bytes) !== asset.checksum) throw new Error('This media changed on disk. Import it again for review.');
    return new Uint8Array(bytes);
  }

  async save(bytes: Uint8Array, probe: Footage, props: { kind: MediaKind; mime: string; label: string; origin: MediaAsset['origin'];
    capture?: MediaAsset['capture']; reveal?: MediaAsset['reveal'] }, current: () => boolean) {
    if (!bytes.length || bytes.length > MAX_ASSET_BYTES || !probe.poster.startsWith('data:image/jpeg;base64,')) {
      throw new Error('Use a valid media file below 64 MB.');
    }
    if (!current()) throw new Error('The capture session ended.');
    const checksum = hash(bytes);
    const found = this.list().find((asset) => asset.checksum === checksum && asset.review !== 'rejected' &&
      (!asset.expiresAt || Date.parse(asset.expiresAt) > Date.now()));
    if (found) return found;
    const id = randomUUID();
    const paths = this.files(id);
    const poster = Buffer.from(probe.poster.split(',')[1]!, 'base64');
    const asset: MediaAsset = { ...props, id, checksum, recordedAt: new Date().toISOString(), bytes: bytes.length + poster.length,
      seconds: probe.seconds, review: props.origin === 'sample' ? 'approved' : 'candidate',
      expiresAt: props.origin === 'sample' ? null : new Date(Date.now() + DAY).toISOString() };
    await mkdir(this.folder, { recursive: true });
    try {
      await writeFile(paths.bytes + '.pending', bytes, { flag: 'wx' });
      await writeFile(paths.poster + '.pending', poster, { flag: 'wx' });
      await rename(paths.bytes + '.pending', paths.bytes);
      await rename(paths.poster + '.pending', paths.poster);
      if (!current()) throw new Error('The capture session ended.');
      if (this.list().reduce((sum, item) => sum + item.bytes, 0) + asset.bytes > LIMIT) {
        throw new Error('The project media library is full. Remove a candidate before saving another.');
      }
      this.saveManifest(asset);
      return asset;
    } catch (error) {
      await Promise.allSettled(Object.values(paths).flatMap((path) => [rm(path, { force: true }), rm(path + '.pending', { force: true })]));
      throw error;
    }
  }

  saveManifest(asset: MediaAsset) { this.store.saveVideoAsset(this.project, asset); }

  async delete(id: string) {
    const paths = this.files(id);
    this.store.deleteVideoAsset(this.project, id);
    await Promise.all(Object.values(paths).map((path) => rm(path, { force: true })));
  }

  async reconcile() {
    for (const asset of this.list()) {
      if (asset.expiresAt && Date.parse(asset.expiresAt) <= Date.now()) await this.delete(asset.id);
    }
    const known = new Set(this.list().map((asset) => asset.id));
    const names = await readdir(this.folder).catch(() => []);
    for (const name of names) {
      const [id, ext] = name.split('.');
      if (id && assetId.test(id) && (ext === 'jpg' || ext === 'media') && !known.has(id)) {
        const path = join(this.folder, name);
        const changed = await stat(path).then((item) => item.mtimeMs, () => Infinity);
        if (Date.now() - changed > 300_000) await rm(path, { force: true });
      }
    }
  }
}
