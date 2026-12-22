import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { DUNES_SHUTTER_EFFECT_SHA256 } from "../../shared/domain";

export const PHOTO_SOUND_FILE_NAME = "camera-shutter-click-14671.mp3";
const DUNES_SHUTTER_LEGACY_PATH =
  "C:\\草漯沙丘地質公園 YT長片\\camera shutter sound\\freesound_community-camera-shutter-click-14671.mp3";

async function isVerifiedShutterFile(filePath: string): Promise<boolean> {
  try {
    if (!(await stat(filePath)).isFile()) return false;
    const bytes = await readFile(filePath);
    return createHash("sha256").update(bytes).digest("hex").toUpperCase() === DUNES_SHUTTER_EFFECT_SHA256;
  } catch {
    return false;
  }
}

/** The camera sound is not part of a project: it comes with the packaged app, or from a file the user points at once. */
export class PhotoSound {
  path?: string;

  constructor(
    private readonly folders: string[],
    /** Where a file chosen by the user is kept, so the original may move. */
    private readonly keepFolder: string,
  ) {}

  /** Looks again only while nothing was found. */
  async find(): Promise<string | undefined> {
    if (this.path && (await stat(this.path).catch(() => undefined))?.isFile()) return this.path;
    this.path = undefined;
    const candidates = [
      ...[...this.folders, this.keepFolder].map((folder) => path.join(folder, PHOTO_SOUND_FILE_NAME)),
      DUNES_SHUTTER_LEGACY_PATH,
    ];
    for (const candidate of candidates) if (await isVerifiedShutterFile(candidate)) return (this.path = candidate);
    return undefined;
  }

  async adopt(filePath: string): Promise<void> {
    if (!(await isVerifiedShutterFile(filePath)))
      throw new Error("這不是原本的相機快門音效。請選擇從音效來源頁下載、沒有改過的 MP3。");
    await mkdir(this.keepFolder, { recursive: true });
    const kept = path.join(this.keepFolder, PHOTO_SOUND_FILE_NAME);
    await copyFile(filePath, kept);
    this.path = kept;
  }
}
