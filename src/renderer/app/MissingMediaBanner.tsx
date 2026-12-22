import { useCallback, useEffect, useRef, useState } from "react";
import type { MissingMedia, ProjectManifest } from "../../shared/domain";
import { Modal } from "../ui/Modal";
import { errorMessage } from "./types";

interface MissingMediaBannerProps {
  project: ProjectManifest;
  setProject(project: ProjectManifest): void;
  setNotice(value: string | undefined): void;
}

/** Mount with `key={project.id}`. Says which files are gone (moved, renamed, drive unplugged) and lets the user point at them again. */
export function MissingMediaBanner({ project, setProject, setNotice }: MissingMediaBannerProps) {
  const [missing, setMissing] = useState<MissingMedia[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const paths = [...project.sources, ...project.bgmTracks].map((item) => item.sourcePath).join("\n");

  const check = useCallback(() => {
    void window.sourceApp
      .listMissingMedia?.()
      ?.then((items) => mounted.current && setMissing(items ?? []))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    check();
    // Coming back from Explorer, or after plugging a drive in.
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [check, paths]);

  const relink = async (mediaId?: string) => {
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await window.sourceApp.relinkMedia(mediaId);
      if (!result || !mounted.current) return;
      setProject(result.project);
      setMissing(result.missing);
      if (!result.missing.length) {
        setOpen(false);
        setNotice(`已找回全部 ${result.relinkedCount} 個檔案，剪輯內容都保留。`);
      } else
        setMessage(
          result.relinkedCount
            ? `已找回 ${result.relinkedCount} 個，還有 ${result.missing.length} 個找不到。`
            : `這裡沒有找到名稱和大小都相同的檔案。${result.stoppedEarly ? "資料夾太大，還沒找完就停止了，請選更裡面的資料夾。" : ""}`,
        );
    } catch (reason) {
      if (mounted.current) setMessage(errorMessage(reason));
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  if (!missing.length) return null;
  return (
    <>
      <div className="notice warning notice-with-action" role="alert">
        <span>
          找不到 {missing.length} 個檔案：{missing[0].fileName}
          {missing.length > 1 ? " 等" : ""}。可能是搬了位置，或硬碟還沒接上。
        </span>
        <button className="btn btn--secondary btn--sm" type="button" onClick={() => setOpen(true)}>
          重新連結…
        </button>
      </div>
      {open && (
        <Modal
          title="重新連結找不到的檔案"
          size="medium"
          busy={busy}
          closeDisabled={busy}
          onClose={() => setOpen(false)}
          onEscape={() => setOpen(false)}
          footer={
            <button
              className="btn btn--primary btn--md"
              type="button"
              disabled={busy}
              aria-busy={busy}
              onClick={() => void relink()}
            >
              {busy ? "正在尋找…" : "選擇資料夾，一次找回…"}
            </button>
          }
        >
          <p>剪輯、字幕和配樂設定都會保留。選擇檔案現在所在的資料夾，會連同子資料夾一起找。</p>
          {message && (
            <p className="notice warning" role="status">
              {message}
            </p>
          )}
          <ul className="missing-media-list">
            {missing.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.fileName}</strong>
                  <small>{item.filePath || "沒有可用的路徑"}</small>
                </div>
                <button
                  className="btn btn--secondary btn--sm"
                  type="button"
                  disabled={busy}
                  onClick={() => void relink(item.id)}
                >
                  指定這個檔案…
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}
