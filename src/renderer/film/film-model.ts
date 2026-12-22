import type { ProjectManifest, SubtitleCueReviewStatus, UserPreferences } from "../../shared/domain";
import { buildTimelinePlan } from "../../shared/timeline-plan";

export interface OverviewBlock {
  key: string;
  startMs: number;
  endMs: number;
  label: string;
  /** Asset card to locate when the block is clicked. */
  assetId?: string;
  kind?: "VIDEO" | "IMAGE";
  status?: SubtitleCueReviewStatus;
}

/** A piece of footage in the finished film. */
export interface FilmClip extends OverviewBlock {
  /** The source that is seen and heard; differs from `assetId` for footage inserted into another clip. */
  sourceId: string;
  sourceInMs: number;
  mediaInsertionId?: string;
}

export interface TimelineOverviewModel {
  totalMs: number;
  introMs: number;
  intro: FilmClip[];
  main: FilmClip[];
  bgm: OverviewBlock[];
  cues: OverviewBlock[];
}

/** The output settings that decide where the music starts. */
export type OverviewOutputDefaults = Pick<UserPreferences["renderDefaults"], "prependIntro" | "mainBgmScopes">;

/** Same placement as the renderer's `selectBgmTracksForScopes`: one continuous mix from 0 when both scopes are on. */
function overviewBgm(
  project: ProjectManifest,
  mainOriginMs: number,
  output: OverviewOutputDefaults | undefined,
): OverviewBlock[] {
  const scopes = { intro: true, main: true, ...(output?.mainBgmScopes ?? {}) };
  const withIntro = output?.prependIntro === true && project.introSegments.length > 0;
  const intro = withIntro && scopes.intro;
  if (output && !intro && !scopes.main) return [];
  const originMs = intro ? 0 : mainOriginMs;
  const limitMs = intro && !scopes.main ? mainOriginMs : Infinity;
  return project.bgmTracks.flatMap((track) => {
    const startMs = originMs + track.timelineInMs;
    const endMs = Math.min(originMs + track.timelineOutMs, limitMs);
    return endMs > startMs ? [{ key: track.id, startMs, endMs, label: track.fileName }] : [];
  });
}

/**
 * One axis from `buildTimelinePlan` with the intro: 片頭 first, then 正片 (starting at its outputStartMs). MAIN cues live on the
 * 正片 clock, INTRO cues on the 片頭 clock; both are shifted onto the shared axis here. BGM follows the output settings.
 */
export function buildTimelineOverview(
  project: ProjectManifest,
  output?: OverviewOutputDefaults,
): TimelineOverviewModel {
  const assets = new Map(project.sources.map((asset) => [asset.id, asset] as const));
  const anchors = new Map((project.mediaInsertions ?? []).map((item) => [item.id, item.anchorVideoAssetId] as const));
  // The same plan the renderer uses (intro + main with the project's transition), so boundaries match the output.
  const plan = buildTimelinePlan(project, { includeIntro: true, transitionSeconds: project.timelineTransitionSeconds });
  const firstMain = plan.clips.find((clip) => clip.scope === "MAIN");
  // MAIN cues start at the first main clip; INTRO cues at 0.
  const mainOriginMs = firstMain?.outputStartMs ?? plan.durationMs;
  const clipBlock = (clip: (typeof plan.clips)[number], index: number): FilmClip => {
    const asset = assets.get(clip.assetId);
    return {
      key: `${clip.scope}-${clip.segmentId ?? clip.mediaInsertionId ?? clip.assetId}-${index}`,
      startMs: clip.outputStartMs,
      endMs: clip.outputEndMs,
      label: asset?.fileName ?? "（找不到素材）",
      assetId: (clip.mediaInsertionId ? anchors.get(clip.mediaInsertionId) : undefined) ?? clip.assetId,
      kind: asset?.kind,
      sourceId: clip.assetId,
      sourceInMs: clip.inMs,
      mediaInsertionId: clip.mediaInsertionId,
    };
  };
  const blocks = plan.clips.map((clip, i) => [clip.scope, clipBlock(clip, i)] as const);
  return {
    totalMs: plan.durationMs,
    introMs: mainOriginMs,
    intro: blocks.filter(([scope]) => scope === "INTRO").map(([, block]) => block),
    main: blocks.filter(([scope]) => scope === "MAIN").map(([, block]) => block),
    bgm: overviewBgm(project, mainOriginMs, output),
    cues: project.subtitleCues.map((cue) => {
      const offset = cue.timelineScope === "INTRO" ? 0 : mainOriginMs;
      return {
        key: cue.id,
        startMs: offset + cue.startMs,
        endMs: offset + cue.endMs,
        label: cue.text,
        status: cue.reviewStatus ?? "CONFIRMED",
      };
    }),
  };
}

/** Index of the clip that owns this moment: during a cross-fade that is the one coming in. */
export function clipIndexAt(clips: readonly FilmClip[], timeMs: number): number {
  let index = 0;
  while (index + 1 < clips.length && clips[index + 1].startMs <= timeMs) index += 1;
  return index;
}

/** Where a moment of a source is in the film; undefined when that moment is cut out. */
export function filmTimeOf(clips: readonly FilmClip[], assetId: string, sourceMs: number): number | undefined {
  const clip = clips.find(
    (item) =>
      item.sourceId === assetId &&
      !item.mediaInsertionId &&
      sourceMs >= item.sourceInMs &&
      sourceMs < item.sourceInMs + item.endMs - item.startMs,
  );
  return clip && clip.startMs + sourceMs - clip.sourceInMs;
}
