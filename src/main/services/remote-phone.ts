import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { COMMANDS, isCommandName } from "../../shared/command-catalog";
import type { PreviewVariant } from "../../shared/domain";
import { parseHttpByteRange } from "./http-byte-range";
import { redactLocalPaths } from "./render-command-state";

export type PhonePicture = Extract<PreviewVariant, "THUMBNAIL" | "IMAGE_PREVIEW" | "VIDEO_PROXY">;

/** What a paired phone can do besides watching the render; the app provides it, the server checks who is asking. */
export interface PhoneBackend {
  /** Runs a command from the shared catalog as the phone. */
  run(name: string, args: unknown): Promise<unknown>;
  /** The preview file of a clip, or undefined while it is still being made. */
  picture(clipId: string, variant: PhonePicture): Promise<string | undefined>;
}

/** Longest a phone waits for a picture that is still being made before it is told to ask again. */
const PICTURE_WAIT_MS = 15_000;
/** Pictures made for the phone at the same time, so scrolling through a long film does not slow down the computer. */
const PICTURE_JOBS = 2;

export function createPhoneBackend(deps: {
  run: PhoneBackend["run"];
  find(clipId: string, variant: PhonePicture): Promise<string>;
  make(clipId: string, variant: PhonePicture): Promise<unknown>;
}): PhoneBackend {
  const jobs = new Map<string, Promise<unknown>>();
  return {
    run: deps.run,
    picture: async (clipId, variant) => {
      const ready = await deps.find(clipId, variant).catch(() => undefined);
      if (ready) return ready;
      const key = `${clipId}:${variant}`;
      let job = jobs.get(key);
      if (!job) {
        if (jobs.size >= PICTURE_JOBS) return undefined;
        job = deps.make(clipId, variant).finally(() => jobs.delete(key));
        job.catch(() => undefined);
        jobs.set(key, job);
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const patience = new Promise((resolve) => (timer = setTimeout(resolve, PICTURE_WAIT_MS)));
      await Promise.race([job, patience]).finally(() => clearTimeout(timer));
      return deps.find(clipId, variant).catch(() => undefined);
    },
  };
}

/** Pausing and cancelling have their own routes, which check that the phone means the job that is running now. */
export function assertPhoneCommand(name: unknown): asserts name is string {
  if (typeof name !== "string" || !isCommandName(name)) throw new Error("沒有這個指令。");
  if (COMMANDS[name].effect === "JOB" && name !== "render_start") throw new Error("請用輸出頁上的按鈕操作。");
}

/** Folder names on the computer are nobody's business on the phone. */
export function withoutLocalPaths(value: unknown): unknown {
  if (typeof value === "string") return redactLocalPaths(value);
  if (Array.isArray(value)) return value.map(withoutLocalPaths);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) =>
      key === "filePath" || key === "outputPath" ? [] : [[key, withoutLocalPaths(item)]],
    ),
  );
}

const PICTURES: Record<string, PhonePicture> = {
  thumbnail: "THUMBNAIL",
  photo: "IMAGE_PREVIEW",
  video: "VIDEO_PROXY",
};

export function pictureRequest(pathname: string): { clipId: string; variant: PhonePicture } | undefined {
  const match = /^\/media\/([a-f0-9]{64})\/([a-z]+)$/.exec(pathname);
  return match && Object.hasOwn(PICTURES, match[2]) ? { clipId: match[1], variant: PICTURES[match[2]] } : undefined;
}

export async function servePicture(
  backend: PhoneBackend,
  { clipId, variant }: { clipId: string; variant: PhonePicture },
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const filePath = await backend.picture(clipId, variant);
  if (!filePath) {
    response.writeHead(202, { "Cache-Control": "no-store", "Retry-After": "3" }).end();
    return;
  }
  const { size } = await stat(filePath);
  const range = parseHttpByteRange(request.headers.range ?? null, size);
  response.writeHead(range ? 206 : 200, {
    "Content-Type": variant === "VIDEO_PROXY" ? "video/mp4" : "image/jpeg",
    "Content-Length": range ? range.end - range.start + 1 : size,
    "Accept-Ranges": "bytes",
    ...(range ? { "Content-Range": `bytes ${range.start}-${range.end}/${size}` } : {}),
    "Cache-Control": "private, no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  // A phone drops the connection whenever it seeks; that is not an error.
  await pipeline(createReadStream(filePath, range), response).catch(() => undefined);
}
