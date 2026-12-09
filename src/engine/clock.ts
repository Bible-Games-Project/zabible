/**
 * Game clock driven by requestAnimationFrame. While paused, time stands still for
 * frame callbacks and for wait(), so pausing a game freezes every phase at once.
 */
export class Clock {
  time = 0;
  paused = false;
  private raf = 0;
  private last = performance.now();
  private stopped = false;
  private frames = new Set<(dt: number) => void>();
  private waits: { at: number; resolve: () => void }[] = [];

  constructor() {
    const loop = (now: number) => {
      if (this.stopped) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (this.paused) return;
      this.time += dt;
      for (const fn of [...this.frames]) fn(dt);
      this.waits = this.waits.filter((w) => {
        if (this.time < w.at) return true;
        w.resolve();
        return false;
      });
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Runs fn every unpaused frame with the elapsed seconds. Returns an unsubscribe. */
  onFrame(fn: (dt: number) => void): () => void {
    this.frames.add(fn);
    return () => this.frames.delete(fn);
  }

  wait(seconds: number): Promise<void> {
    return new Promise((resolve) => this.waits.push({ at: this.time + seconds, resolve }));
  }

  /** Waits for the given time, or less if the player taps the element. */
  waitOrTap(seconds: number, el: HTMLElement): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        el.removeEventListener("click", done);
        resolve();
      };
      el.addEventListener("click", done);
      void this.wait(seconds).then(done);
    });
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.frames.clear();
    this.waits = [];
  }
}
