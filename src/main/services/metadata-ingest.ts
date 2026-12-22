import type { SourceAsset } from "../../shared/domain";
import type { ProjectStore } from "./project-store";
import type { SourceService } from "./source-service";

/**
 * Reads the metadata of every imported clip in the background. Cards only probe when they scroll into view, and a
 * clip without a known duration is left out of the timeline, so an unseen clip used to be missing from the output.
 *
 * ponytail: one probe at a time and one project write per clip; batch the commits if large imports feel slow.
 */
export class MetadataIngest {
  private readonly attempted = new Set<string>();
  private generation?: number;
  private running = false;
  private stopped = false;
  private unsubscribe?: () => void;

  constructor(
    private readonly store: ProjectStore,
    private readonly sources: Pick<SourceService, "ensureMetadata">,
  ) {}

  start(): void {
    this.unsubscribe ??= this.store.subscribe(() => void this.drain());
    void this.drain();
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribe?.();
  }

  private next(): SourceAsset | undefined {
    const project = this.store.getProject();
    const inMain = new Set(project.timelineOrder);
    const pending = project.sources.filter(
      (asset) => asset.metadataState === "PENDING" && !this.attempted.has(this.attemptKey(asset)),
    );
    return pending.find((asset) => inMain.has(asset.id)) ?? pending[0];
  }

  /** A replaced file gets a new attempt; a missing or unreadable one is not retried in a loop. */
  private attemptKey(asset: SourceAsset): string {
    return [asset.id, asset.sourcePath, asset.sizeBytes, asset.fileModifiedAt].join("|");
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (!this.stopped) {
        const context = this.store.getProjectContext();
        if (context.generation !== this.generation) {
          this.generation = context.generation;
          this.attempted.clear();
        }
        const asset = this.next();
        if (!asset) return;
        this.attempted.add(this.attemptKey(asset));
        // The card shows its own error and the output window names every clip that is still unread.
        await this.sources.ensureMetadata(asset.id, undefined, context).catch(() => undefined);
      }
    } finally {
      this.running = false;
    }
  }
}
