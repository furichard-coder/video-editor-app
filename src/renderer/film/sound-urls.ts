import { useSyncExternalStore } from "react";
import { PHOTO_SOUND_PREVIEW_URL } from "../../shared/domain";

let version = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** A player keeps failing on an address that failed once, so files that were found again get a new one. */
export function lostSoundsFound(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/** Addresses of the project's music and of the camera sound. */
export function useSoundUrls(): { photo: string; bgm(trackId: string): string } {
  const current = useSyncExternalStore(subscribe, () => version);
  const suffix = current ? `?v=${current}` : "";
  return {
    photo: PHOTO_SOUND_PREVIEW_URL + suffix,
    bgm: (trackId) => `preview-media://bgm/${encodeURIComponent(trackId)}${suffix}`,
  };
}
