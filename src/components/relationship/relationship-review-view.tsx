"use client";

import { Icon } from "@/components/shared/app-icon";
import { FileList } from "@/components/relationship/file-list";
import type { RelationshipMaterialMode } from "@/types/app-ui";

export function RelationshipReviewView({
  mode,
  images,
  audio,
  relationshipType,
  userRole,
  materialNote,
  loading,
  onBack,
  onAnalyze,
}: {
  mode: RelationshipMaterialMode;
  images: File[];
  audio: File | null;
  relationshipType: string;
  userRole: string;
  materialNote: string;
  loading: boolean;
  onBack: () => void;
  onAnalyze: () => void;
}) {
  return (
    <section className="stack">
      <div className="sectionIntro">
        <p className="eyebrow">Material Review</p>
        <h2>材料核对：只确认系统将读取什么</h2>
        <p>
          这里不判断谁对谁错，只确认材料类型、文件和案件边界。确认后才进入系统分析。
        </p>
      </div>
      <div className="reviewGrid">
        <div className="contextPanel">
          <h3>材料清单</h3>
          <div className="digestList">
            <div>
              <span>材料类型</span>
              <strong>
                {mode === "screenshots"
                  ? "聊天截图"
                  : mode === "audio"
                    ? "电话/语音录音"
                    : "截图 + 录音混合材料"}
              </strong>
            </div>
            <div>
              <span>图片</span>
              <strong>{images.length ? `${images.length} 张` : "无"}</strong>
            </div>
            <div>
              <span>录音</span>
              <strong>{audio ? audio.name : "无"}</strong>
            </div>
          </div>
          <FileList
            files={[...images, ...(audio ? [audio] : [])]}
            emptyText="尚未选择材料"
          />
        </div>
        <div className="contextPanel">
          <h3>案件边界</h3>
          <div className="digestList">
            <div>
              <span>关系类型</span>
              <strong>{relationshipType}</strong>
            </div>
            <div>
              <span>你在材料中是谁</span>
              <strong>{userRole}</strong>
            </div>
          </div>
          {materialNote ? (
            <p className="reviewNote">{materialNote}</p>
          ) : (
            <p className="muted">未填写补充说明。</p>
          )}
        </div>
      </div>
      <div className="processCard">
        <h3>核对规则</h3>
        <p>
          下一步系统会读取截图文字、说话人位置、时间顺序、非文字消息提示，以及录音中的内容和语音行为。
          材料补充说明只作为低权重参考，不会覆盖截图/录音本身。
        </p>
        <p className="muted">
          确认后才会开始分析；历史记录中不会保存原始上传文件。
        </p>
      </div>
      <div className="actions">
        <button className="primary" disabled={loading} onClick={onAnalyze}>
          <Icon name="check" />
          {loading ? "正在提交材料" : "确认材料并开始分析"}
        </button>
        <button className="secondary" disabled={loading} onClick={onBack}>
          <Icon name="refresh" />
          返回重传
        </button>
      </div>
    </section>
  );
}
