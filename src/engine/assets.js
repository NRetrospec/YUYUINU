/**
 * assets.js — asset loader with progress reporting.
 * Loads images and JSON declared in a manifest; exposes them by key.
 */
export class Assets {
  constructor() {
    /** @type {Map<string, HTMLImageElement>} */
    this.images = new Map();
    /** @type {Map<string, any>} */
    this.json = new Map();
    this.total = 0;
    this.loaded = 0;
  }

  /** Load everything in a manifest: { images: {key: url}, json: {key: url} } */
  async loadAll(manifest, onProgress) {
    const jobs = [];
    const imgEntries = Object.entries(manifest.images || {});
    const jsonEntries = Object.entries(manifest.json || {});
    this.total = imgEntries.length + jsonEntries.length;
    this.loaded = 0;

    const tick = () => {
      this.loaded++;
      if (onProgress) onProgress(this.loaded / this.total);
    };

    for (const [key, url] of imgEntries) {
      jobs.push(
        loadImage(url).then((img) => {
          this.images.set(key, img);
          tick();
        })
      );
    }
    for (const [key, url] of jsonEntries) {
      jobs.push(
        fetch(url)
          .then((r) => {
            if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
            return r.json();
          })
          .then((data) => {
            this.json.set(key, data);
            tick();
          })
      );
    }
    await Promise.all(jobs);
  }

  /** @returns {HTMLImageElement} */
  image(key) {
    const img = this.images.get(key);
    if (!img) throw new Error(`Missing image asset: ${key}`);
    return img;
  }

  data(key) {
    const d = this.json.get(key);
    if (d === undefined) throw new Error(`Missing json asset: ${key}`);
    return d;
  }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}
