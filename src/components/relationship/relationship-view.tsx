"use client";

import { useState } from "react";
import { Icon } from "@/components/shared/app-icon";
import { FileList } from "@/components/relationship/file-list";
import { relationshipTypes, userRoles } from "@/config/analysis-options";
import { sortFilesForAnalysis } from "@/lib/file-ordering";
import type { RelationshipMaterialMode } from "@/types/app-ui";

const maxRelationshipImages = 12;
const maxRelationshipImageBytes = 10 * 1024 * 1024;

export function RelationshipView({
  mode,
  setMode,
  relationshipType,
  setRelationshipType,
  userRole,
  setUserRole,
  materialNote,
  setMaterialNote,
  images,
  setImages,
  audio,
  setAudio,
  audioPreparing,
  loading,
  onNext,
}: {
  mode: RelationshipMaterialMode;
  setMode: (mode: RelationshipMaterialMode) => void;
  relationshipType: string;
  setRelationshipType: (value: string) => void;
  userRole: string;
  setUserRole: (value: string) => void;
  materialNote: string;
  setMaterialNote: (value: string) => void;
  images: File[];
  setImages: (files: File[]) => void;
  audio: File | null;
  setAudio: (file: File | null) => void;
  audioPreparing: boolean;
  loading: boolean;
  onNext: () => void;
}) {
  const [imageUploadError, setImageUploadError] = useState("");
  const needsImages = mode === "screenshots" || mode === "mixed";
  const needsAudio = mode === "audio" || mode === "mixed";
  const canReview =
    (!needsImages || images.length > 0) &&
    (!needsAudio || audio) &&
    !audioPreparing;
  const remainingImageSlots = Math.max(0, maxRelationshipImages - images.length);

  function appendImages(nextFiles: FileList | null) {
    const selectedFiles = Array.from(nextFiles || []);
    if (!selectedFiles.length) return;

    const validFiles = selectedFiles.filter((file) => {
      if (file.size > maxRelationshipImageBytes) {
        setImageUploadError(
          `图片 ${file.name} 超过 10MB，请压缩或换一张更小的截图。`,
        );
        return false;
      }
      return true;
    });

    const seen = new Set(
      images.map((file) => `${file.name}-${file.size}-${file.lastModified}`),
    );
    const dedupedFiles = validFiles.filter((file) => {
      const key = `${file.name}-${file.size}-${file.lastModified}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (!dedupedFiles.length) return;

    if (dedupedFiles.length > remainingImageSlots) {
      setImages(sortFilesForAnalysis([...images, ...dedupedFiles.slice(0, remainingImageSlots)]));
      setImageUploadError(`最多支持 ${maxRelationshipImages} 张图片，已保留前 ${maxRelationshipImages} 张。`);
      return;
    }

    setImages(sortFilesForAnalysis([...images, ...dedupedFiles]));
    setImageUploadError("");
  }

  function removeImage(indexToRemove: number) {
    setImages(images.filter((_, index) => index !== indexToRemove));
    setImageUploadError("");
  }

  return (
    <section className="stack">
      <div className="sectionIntro">
        <p className="eyebrow">看清一段关系</p>
        <h2>建立关系边界，上传真实材料</h2>
        <p className="muted">
          先标记关系位置，再上传聊天截图、电话/语音录音，或截图 + 录音混合材料。
        </p>
        <p className="privacyHint">
          上传材料只用于本次分析；历史记录只保留报告、追问上下文和文件名摘要，不会把原始截图或原始录音写入本地历史。
        </p>
      </div>

      <div className="relationshipSetupBoard">
        <div className="relationshipFieldGroup">
          <div className="relationshipFieldHeader">
            <span>关系类型</span>
            <small>用于限定分析边界</small>
          </div>
          <div
            className="relationshipOptionGrid"
            role="radiogroup"
            aria-label="关系类型"
          >
            {relationshipTypes.map((item) => (
              <button
                className={
                  relationshipType === item
                    ? "relationshipOption selected"
                    : "relationshipOption"
                }
                disabled={loading}
                key={item}
                onClick={() => setRelationshipType(item)}
                type="button"
              >
                {item}
              </button>
            ))}
          </div>
        </div>
        <div className="relationshipFieldGroup">
          <div className="relationshipFieldHeader">
            <span>你在材料中是谁</span>
            <small>以真实身份和聊天位置为准</small>
          </div>
          <div
            className="relationshipOptionGrid"
            role="radiogroup"
            aria-label="你在材料中是谁"
          >
            {userRoles.map((item) => (
              <button
                className={
                  userRole === item
                    ? "relationshipOption selected"
                    : "relationshipOption"
                }
                disabled={loading}
                key={item}
                onClick={() => setUserRole(item)}
                type="button"
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="modeGrid" role="radiogroup" aria-label="关系材料类型">
        <button
          className={mode === "screenshots" ? "modeCard selected" : "modeCard"}
          onClick={() => setMode("screenshots")}
          type="button"
        >
          <Icon name="image" />
          <strong>聊天截图</strong>
          <span>一张或多张图片</span>
        </button>
        <button
          className={mode === "audio" ? "modeCard selected" : "modeCard"}
          onClick={() => setMode("audio")}
          type="button"
        >
          <Icon name="audio" />
          <strong>电话/语音录音</strong>
          <span>mp3、m4a、wav、ogg、flac</span>
        </button>
        <button
          className={mode === "mixed" ? "modeCard selected" : "modeCard"}
          onClick={() => setMode("mixed")}
          type="button"
        >
          <Icon name="layers" />
          <strong>混合材料</strong>
          <span>截图 + 一段录音</span>
        </button>
      </div>

      <div className="relationshipGrid">
        <div className="uploadPanel">
          {needsImages ? (
            <div className="uploadBlock">
              <h3>聊天截图</h3>
              <label className="fileDrop">
                <Icon name="image" />
                <span>选择图片</span>
                <small>
                  支持 png、jpg、jpeg、webp，可多次添加，最多 {maxRelationshipImages} 张
                </small>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/jpg,image/webp,.png,.jpg,.jpeg,.webp"
                  multiple
                  disabled={loading}
                  onChange={(event) => {
                    appendImages(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
              <FileList
                files={images}
                emptyText="尚未选择截图"
                onRemove={loading ? undefined : removeImage}
              />
              {imageUploadError ? (
                <p className="fileUploadError">{imageUploadError}</p>
              ) : null}
            </div>
          ) : null}

          {needsImages ? (
            <label
              className="relationshipNoteField"
              htmlFor="setup-material-note"
            >
              <span>补充说明</span>
              <textarea
                id="setup-material-note"
                className="noteTextarea"
                value={materialNote}
                onChange={(event) => setMaterialNote(event.target.value)}
                placeholder="可描述材料背景、人物关系或你想补充的信息。不要在这里粘贴聊天全文。"
                maxLength={1200}
              />
            </label>
          ) : null}

          {needsAudio ? (
            <div className="uploadBlock">
              <h3>电话/语音录音</h3>
              <label className="fileDrop">
                <Icon name="audio" />
                <span>选择录音</span>
                <small>支持 mp3、m4a、wav、ogg、flac</small>
                <input
                  type="file"
                  accept="audio/mpeg,audio/mp3,audio/flac,audio/mp4,audio/m4a,audio/wav,audio/ogg,.mp3,.flac,.m4a,.wav,.ogg"
                  disabled={loading}
                  onChange={(event) =>
                    setAudio(event.target.files?.[0] || null)
                  }
                />
              </label>
              <FileList files={audio ? [audio] : []} emptyText="尚未选择录音" />
            </div>
          ) : null}

          {!needsImages ? (
            <label
              className="relationshipNoteField"
              htmlFor="setup-material-note"
            >
              <span>补充说明</span>
              <textarea
                id="setup-material-note"
                className="noteTextarea"
                value={materialNote}
                onChange={(event) => setMaterialNote(event.target.value)}
                placeholder="可描述材料背景、人物关系或你想补充的信息。不要在这里粘贴聊天全文。"
                maxLength={1200}
              />
            </label>
          ) : null}
        </div>
        <div className="processCard">
          <h3>下一步会发生什么</h3>
          <ol>
            <li>系统先读取截图文字和录音内容。</li>
            <li>你只核对系统读到的材料，不重写事实。</li>
            <li>确认后进入分析，完成后自动保存到历史记录。</li>
          </ol>
          <p className="muted">
            不提供粘贴文本入口，避免材料被改写成二手叙述。
          </p>
        </div>
      </div>

      <div className="actions">
        <button
          className="primary"
          disabled={loading || !canReview}
          onClick={onNext}
        >
          <Icon name="check" />
          进入材料核对
        </button>
      </div>
    </section>
  );
}
