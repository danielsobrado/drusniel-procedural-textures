/** A frame ought to take no longer than this, in milliseconds. */
const WANTED = 1000 / 60;
/** Frames judged together, and those let go by first, while a scene is still being put together. */
const [BATCH, WARMING] = [40, 90];
/** A frame this long is the browser being busy elsewhere, or a page that was out of sight. */
const STALL = 250;
const [COARSER, COARSEST] = [1.3, 4];
/** Being coarser has to save at least this share of a frame, or it is not the triangles that are slow. */
const WORTH = 0.03;
/** Quick batches in a row before a finer picture is tried again. It doubles whenever that turns out too slow. */
const PATIENCE = 8;

/**
 * Says how coarse the shapes of a scene may be on this machine: 1 where it keeps up, more where frames come late.
 * It gives up detail only as long as that makes frames quicker, and takes it back when there is time to spare.
 */
export class Pace {
  public coarseness = 1;
  private readonly frames: number[] = [];
  private waiting = WARMING;
  private last: { spent: number; coarseness: number } | null = null;
  private isHopeless = false;
  private quick = 0;
  private patience = PATIENCE;
  private isTrying = false;

  /** Takes in how many milliseconds the last frame took. */
  public tell(spent: number): void {
    if (spent > STALL) return;
    if (this.waiting > 0) {
      this.waiting -= 1;
      return;
    }
    if (this.frames.push(spent) < BATCH) return;
    const usual = this.frames.sort((a, b) => a - b)[BATCH / 2]!;
    this.frames.length = 0;
    if (usual > WANTED * 1.12) this.loosen(usual);
    else this.tighten();
  }

  private loosen(usual: number): void {
    this.quick = 0;
    if (this.isTrying) this.patience *= 2;
    this.isTrying = false;
    if (this.isHopeless) return;
    if (this.last !== null && usual > this.last.spent * (1 - WORTH)) {
      // The last step bought nothing.
      this.coarseness = this.last.coarseness;
      this.isHopeless = true;
      return;
    }
    if (this.coarseness >= COARSEST) return;
    this.last = { spent: usual, coarseness: this.coarseness };
    this.coarseness = Math.min(this.coarseness * COARSER, COARSEST);
  }

  private tighten(): void {
    this.last = null;
    this.isHopeless = false;
    this.quick += 1;
    if (this.coarseness === 1 || this.quick < this.patience) return;
    this.quick = 0;
    this.isTrying = true;
    this.coarseness = Math.max(this.coarseness / COARSER, 1);
  }
}
