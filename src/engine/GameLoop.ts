/**
 * Fixed-timestep accumulator. Pure logic so it can be unit tested.
 * Returns the interpolation alpha (0..1) between the last two simulation states.
 */
export class FixedStepper {
  private acc = 0;

  constructor(
    readonly dt: number,
    readonly maxSteps: number,
  ) {}

  advance(frameDt: number, step: (dt: number) => void): number {
    // Clamp so a long stall (tab switch, GC) cannot cause a spiral of death.
    this.acc += Math.min(Math.max(frameDt, 0), this.dt * this.maxSteps);
    let n = 0;
    while (this.acc >= this.dt && n < this.maxSteps) {
      step(this.dt);
      this.acc -= this.dt;
      n++;
    }
    return this.acc / this.dt;
  }

  reset(): void {
    this.acc = 0;
  }
}

export interface LoopCallbacks {
  /** Simulation: physics, AI, noise. Always called with the same dt. */
  fixedUpdate(dt: number): void;
  /** Once per displayed frame. `alpha` interpolates between sim states. */
  frame(frameDt: number, alpha: number): void;
}

export class GameLoop {
  private raf = 0;
  private last = 0;
  private running = false;
  private readonly stepper: FixedStepper;
  /** 1 = real time; below 1 = slow motion (cinematics) */
  timeScale = 1;

  constructor(
    hz: number,
    maxSubSteps: number,
    private readonly cb: LoopCallbacks,
  ) {
    this.stepper = new FixedStepper(1 / hz, maxSubSteps);
  }

  get isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.stepper.reset();
    this.raf = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    const frameDt = ((now - this.last) / 1000) * this.timeScale;
    this.last = now;
    const alpha = this.stepper.advance(frameDt, this.cb.fixedUpdate);
    this.cb.frame(frameDt, alpha);
    this.raf = requestAnimationFrame(this.tick);
  };
}
