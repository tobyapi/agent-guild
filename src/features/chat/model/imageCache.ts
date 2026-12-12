/** 添付とローカル画像で共有。バイト数はデコード前のファイル本体を数える。 */
const IMAGE_BUDGET = 64 * 1024 * 1024;

export interface ImageData {
  blob: Blob;
  revision?: string;
  /** Object URL 非対応の環境だけで使用する。 */
  dataUrl?: string;
}

export interface ImageLease {
  status: 'ok';
  src: string;
  release: () => void;
}

interface Entry {
  data: ImageData;
  users: number;
  url?: string;
}

export class ImageCache {
  private readonly entries = new Map<string, Entry>();
  private bytes = 0;

  constructor(private readonly limit = IMAGE_BUDGET) {}

  get residentBytes() {
    return this.bytes;
  }

  peek(key: string) {
    return this.entries.get(key)?.data;
  }

  /** 差し替え前の画像を拡大中なら、最後の利用者が閉じるまで容量に含める。 */
  forget(key: string) {
    const old = this.entries.get(key);
    if (!old) return;
    this.entries.delete(key);
    if (!old.users) this.bytes -= old.data.blob.size;
  }

  private touch(key: string, data: ImageData) {
    let entry = this.entries.get(key);
    if (entry?.data !== data) {
      this.forget(key);
      entry = { data, users: 0 };
      this.bytes += data.blob.size;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  prime(key: string, data: ImageData) {
    this.touch(key, data);
    this.trim();
  }

  acquire(key: string, data: ImageData): ImageLease {
    const entry = this.touch(key, data);
    try {
      entry.url ??= data.dataUrl ?? URL.createObjectURL(data.blob);
      entry.users++;
    } finally {
      this.trim();
    }
    let released = false;
    return {
      status: 'ok',
      src: entry.url,
      release: () => {
        if (released) return;
        released = true;
        if (--entry.users) return;
        if (entry.url && !data.dataUrl) URL.revokeObjectURL(entry.url);
        entry.url = undefined;
        if (this.entries.get(key) !== entry) this.bytes -= data.blob.size;
        this.trim();
      },
    };
  }

  private trim() {
    // 小さな画像のキーも無制限に残さない。上限を超えられるのは使用中の画像だけ。
    for (const [key, entry] of this.entries) {
      if (this.bytes <= this.limit && this.entries.size <= 1024) break;
      if (!entry.users) this.forget(key);
    }
  }
}
