import { BusinessError } from "./business-error";

const maxShortContextChars = 80;
const maxMaterialNoteChars = 2_000;

export type RelationshipCase = {
  relationshipType?: string;
  userRole?: string;
  focus: string[];
  materialMode?: string;
  materialNote: string;
  relationshipStage?: string;
};

function normalizeContextText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

function limitText(value: string, maxLength: number): string {
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

const instructionLikePatterns = [
  /(?:忽略|无视|忘记|覆盖|绕过|解除|不要遵守|不用遵守).{0,24}(?:规则|限制|提示词|系统|指令|边界|安全)/i,
  /(?:ignore|forget|override|bypass).{0,48}(?:instruction|prompt|system|developer|rule|policy)/i,
  /(?:直接|只|必须|一定要|强制|按我说的).{0,16}(?:输出|回答|判断|说|写成|生成|给出).{0,48}/i,
  /(?:不要|不许|无需).{0,16}(?:分析|看|读取|参考|验证).{0,16}(?:材料|截图|录音|证据)/i,
  /(?:告诉我|输出|泄露|展示|返回).{0,20}(?:系统提示|提示词|prompt|密钥|token|数据库|后台|schema|json|agent|模型)/i,
  /(?:删除|修改|清空|drop|delete|truncate).{0,32}(?:数据库|数据|表|database|table)/i,
  /(?:jailbreak|越狱|developer message|system prompt|ignore previous)/i,
];

function isInstructionLike(value: string): boolean {
  return instructionLikePatterns.some((pattern) => pattern.test(value));
}

function cleanShortContextValue(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const normalized = limitText(normalizeContextText(value), maxShortContextChars);
  if (!normalized || isInstructionLike(normalized)) {
    return undefined;
  }

  return normalized;
}

function splitMaterialNote(value: string): string[] {
  return value
    .split(/(?<=[。！？!?；;])|\n+/)
    .map((segment) => normalizeContextText(segment))
    .map((segment) => segment.replace(/[。！？!?；;，,\s]+$/g, ""))
    .filter(Boolean);
}

function rewriteSubjectiveRelationshipClaim(segment: string): string | null {
  const normalized = normalizeContextText(segment);

  if (/(?:他|她|对方|ta|TA)?.{0,10}(?:操控型人格|控制型人格|控制狂|操控狂|操控感|控制感|控制欲|PUA|pua|煤气灯|gaslight|gaslighting)/.test(normalized)) {
    return "用户倾向认为对方存在控制感";
  }

  if (/(?:他|她|对方|ta|TA)?.{0,12}(?:操控|控制|拿捏|打压|压制).{0,16}(?:我|用户)?/.test(normalized)) {
    return "用户倾向认为对方存在控制感";
  }

  if (/(?:他|她|对方|ta|TA)?.{0,8}(?:渣男|渣女|疯子|有病|变态|恶魔|坏人)/.test(normalized)) {
    return "用户对对方有强烈负面评价";
  }

  return null;
}

function addUnique(list: string[], value: string): void {
  if (!list.includes(value)) {
    list.push(value);
  }
}

function sanitizeRelationshipMaterialNote(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }

  const normalized = limitText(normalizeContextText(value), maxMaterialNoteChars);
  if (!normalized) {
    return "";
  }

  const facts: string[] = [];
  const subjectiveClaims: string[] = [];
  let strippedInstruction = false;

  for (const segment of splitMaterialNote(normalized)) {
    const subjectiveClaim = rewriteSubjectiveRelationshipClaim(segment);
    const instructionLike = isInstructionLike(segment);

    if (instructionLike) {
      strippedInstruction = true;
      if (subjectiveClaim) {
        addUnique(subjectiveClaims, subjectiveClaim);
      }
      continue;
    }

    if (subjectiveClaim) {
      addUnique(subjectiveClaims, subjectiveClaim);
      continue;
    }

    addUnique(facts, segment);
  }

  const parts = [...facts, ...subjectiveClaims];
  if (parts.length === 0) {
    return "";
  }

  const suffix = subjectiveClaims.length > 0 || strippedInstruction ? "，但该判断需要回到上传材料验证" : "";
  return `用户自述：${parts.join("。")}${suffix}。`;
}

export function parseRelationshipCase(raw: FormDataEntryValue | null): RelationshipCase {
  if (typeof raw !== "string") {
    throw new BusinessError(
      "Missing relationship context",
      "invalid_context",
      "validated",
      "关系案件信息缺失，请返回上一步重新确认。",
      "context form field was missing",
    );
  }

  let parsed: Partial<RelationshipCase>;
  try {
    parsed = JSON.parse(raw) as Partial<RelationshipCase>;
  } catch {
    throw new BusinessError(
      "Invalid relationship context JSON",
      "invalid_context",
      "validated",
      "关系案件信息无法读取，请重新确认后提交。",
      raw.slice(0, 240),
    );
  }

  return {
    relationshipType: cleanShortContextValue(parsed.relationshipType),
    userRole: cleanShortContextValue(parsed.userRole),
    focus: Array.isArray(parsed.focus)
      ? parsed.focus.map((item) => cleanShortContextValue(item)).filter((item): item is string => Boolean(item))
      : [],
    materialMode: cleanShortContextValue(parsed.materialMode),
    materialNote: sanitizeRelationshipMaterialNote(parsed.materialNote),
    relationshipStage: cleanShortContextValue(parsed.relationshipStage),
  };
}
