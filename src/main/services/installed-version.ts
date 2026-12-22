import path from "node:path";
import { realFs } from "./real-fs";
import { compareVersions } from "./version-number";

/**
 * Updates are installed next to the original folder, so the shortcut still opens the old program. This record lets it
 * hand over to the newest version that is known to start.
 */
interface InstalledVersion {
  version: string;
  executable: string;
  /** Set while the hand-over is under way; still set at the next start means the new version did not open. */
  starting?: boolean;
}

let pageVersion: string | undefined;

/** The version the user sees: newer than the program after an update that only changed the page. */
export const getPageVersion = (programVersion: string) => pageVersion ?? programVersion;
export const setPageVersion = (version: string | undefined) => {
  pageVersion = version;
};

const recordPath = (updatesRoot: string) => path.join(updatesRoot, "current.json");

function write(updatesRoot: string, record: InstalledVersion): void {
  realFs.mkdirSync(updatesRoot, { recursive: true });
  const target = recordPath(updatesRoot);
  realFs.writeFileSync(`${target}.partial`, JSON.stringify(record));
  realFs.renameSync(`${target}.partial`, target);
}

/** Call only for a version that has opened, or whose program code is the one running now. */
export function rememberInstalledVersion(updatesRoot: string, version: string, executable: string): void {
  write(updatesRoot, { version, executable });
}

/** The newer program to open instead of this one. Marks the attempt, so a version that fails is tried only once. */
export function takeNewerVersion(updatesRoot: string, currentVersion: string): string | undefined {
  try {
    const record = JSON.parse(realFs.readFileSync(recordPath(updatesRoot), "utf8")) as InstalledVersion;
    const versions = path.join(updatesRoot, "versions") + path.sep;
    if (
      record.starting ||
      compareVersions(record.version, currentVersion) <= 0 ||
      !path.normalize(record.executable).startsWith(versions) ||
      !realFs.statSync(record.executable).isFile()
    )
      return undefined;
    write(updatesRoot, { ...record, starting: true });
    return record.executable;
  } catch {
    return undefined;
  }
}

/** Keeps the running version, the recorded one and the one before; everything here was put here by the updater. */
export async function removeOldVersions(updatesRoot: string, keep: readonly string[]): Promise<void> {
  const versions = path.join(updatesRoot, "versions");
  const names = await realFs.promises.readdir(versions).catch(() => [] as string[]);
  const folders = await Promise.all(
    names
      .filter((name) => name.startsWith("version-"))
      .map(async (name) => {
        const folder = path.join(versions, name);
        return { folder, changed: (await realFs.promises.stat(folder)).mtimeMs };
      }),
  );
  const unused = folders
    .filter(({ folder }) => !keep.some((file) => path.normalize(file).startsWith(folder + path.sep)))
    .sort((a, b) => b.changed - a.changed)
    .slice(1);
  for (const { folder } of unused) await realFs.promises.rm(folder, { recursive: true, force: true });
}
