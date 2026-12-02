/**
 * Pengukur FPS sederhana (rata-rata bergerak per 0.5 detik).
 */
export class FpsMeter {
  constructor() {
    this.frames = 0;
    this.last = performance.now();
    this.fps = 0;
  }

  /**
   * Panggil sekali per frame.
   * @returns {number} FPS terakhir yang terukur.
   */
  tick() {
    this.frames++;
    const now = performance.now();
    if (now - this.last >= 500) {
      this.fps = (this.frames * 1000) / (now - this.last);
      this.frames = 0;
      this.last = now;
    }
    return this.fps;
  }
}
