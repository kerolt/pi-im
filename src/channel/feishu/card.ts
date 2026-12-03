import type {
  InteractionAnswerOutcome,
  InteractionBlock,
  InteractionInput,
  InteractionRequest,
  InteractionResponse,
} from "../../core/contracts/interaction.js";
import { parseInteractionResponse } from "../../core/contracts/interaction.js";

/** 卡片构造只关心交互块字段，请求与出站块共用同一结构。 */
export type InteractionCardInput = Pick<
  InteractionRequest,
  "requestId" | "prompt" | "input" | "expiresAt"
>;

/** 按钮回调写入卡片的 `value`。 */
export interface CardActionValue {
  piImRequestId: string;
  piImResponse: InteractionResponse;
}

interface CardActionButton {
  tag: "button";
  text: { tag: "plain_text"; content: string };
  type: "primary" | "default" | "danger";
  value: CardActionValue;
}

type CardElement =
  | { tag: "div"; text: { tag: "lark_md"; content: string } }
  | { tag: "action"; actions: CardActionButton[] }
  | { tag: "note"; elements: Array<{ tag: "plain_text"; content: string }> };

export interface InteractionCard {
  config: { update_multi: boolean };
  header: { title: { tag: "plain_text"; content: string } };
  elements: CardElement[];
}

export const CARD_TITLE = "需要你回答";
export const CARD_ANSWERED_TITLE = "已记录回答";
export const CARD_REJECTED_TITLE = "回答未被接受";

/** 构造提问卡片。confirm 与单选带按钮，多选与文本只给说明。 */
export function buildInteractionCard(input: InteractionCardInput): InteractionCard {
  const elements: CardElement[] = [
    { tag: "div", text: { tag: "lark_md", content: bodyOf(input) } },
  ];
  const buttons = buttonsOf(input);

  if (buttons.length > 0) {
    elements.push({ tag: "action", actions: buttons });
  }

  if (input.expiresAt !== undefined) {
    elements.push({
      tag: "note",
      elements: [{ tag: "plain_text", content: `有效期至 ${input.expiresAt}` }],
    });
  }

  return {
    config: { update_multi: true },
    header: { title: { tag: "plain_text", content: CARD_TITLE } },
    elements,
  };
}

/** 回答处理完成后替换原卡片：成功显示摘要，拒绝显示原因。 */
export function buildInteractionResultCard(outcome: InteractionAnswerOutcome): InteractionCard {
  const answered = outcome.kind === "answered";

  return {
    config: { update_multi: true },
    header: {
      title: {
        tag: "plain_text",
        content: answered ? CARD_ANSWERED_TITLE : CARD_REJECTED_TITLE,
      },
    },
    elements: [
      {
        tag: "div",
        text: {
          tag: "lark_md",
          content: answered ? outcome.summary : outcome.reason,
        },
      },
    ],
  };
}

/** 严格解析按钮 `value`，非本应用写入的结构返回 undefined。 */
export function parseCardActionValue(value: unknown): CardActionValue | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }

  const record = value as Record<string, unknown>;
  const requestId = record.piImRequestId;

  if (typeof requestId !== "string" || requestId === "") {
    return undefined;
  }

  try {
    return {
      piImRequestId: requestId,
      piImResponse: parseInteractionResponse(record.piImResponse),
    };
  } catch {
    return undefined;
  }
}

function bodyOf(input: InteractionCardInput): string {
  const lines = [input.prompt];

  if (input.input.kind === "select") {
    for (const [index, option] of input.input.options.entries()) {
      const description = option.description === undefined ? "" : ` — ${option.description}`;
      lines.push(`${index + 1}. ${option.label}${description}`);
    }
  }

  if (input.input.kind === "text") {
    const hint = input.input.placeholder === undefined ? "" : `（${input.input.placeholder}）`;
    const limit = input.input.maxLength === undefined ? "" : `，最多 ${input.input.maxLength} 字`;
    lines.push(`请直接回复文字内容${hint}${limit}。`);
  }

  return lines.join("\n");
}

function buttonsOf(input: InteractionCardInput): CardActionButton[] {
  switch (input.input.kind) {
    case "confirm":
      return [
        button(
          "primary",
          input.input.approveLabel ?? "是",
          {
            kind: "confirm",
            approved: true,
          },
          input.requestId,
        ),
        button(
          "danger",
          input.input.rejectLabel ?? "否",
          {
            kind: "confirm",
            approved: false,
          },
          input.requestId,
        ),
      ];
    case "select":
      if (input.input.multiple === true) {
        return [];
      }

      return input.input.options.map((option) =>
        button(
          "default",
          option.label,
          { kind: "select", optionIds: [option.id] },
          input.requestId,
        ),
      );
    case "text":
      return [];
  }
}

function button(
  type: "primary" | "default" | "danger",
  label: string,
  response: InteractionResponse,
  requestId: string,
): CardActionButton {
  return {
    tag: "button",
    text: { tag: "plain_text", content: label },
    type,
    value: { piImRequestId: requestId, piImResponse: response },
  };
}

/** 出站交互块转换为卡片输入。 */
export function cardInputOf(block: InteractionBlock): InteractionCardInput {
  return {
    requestId: block.requestId,
    prompt: block.prompt,
    input: block.input,
    ...(block.expiresAt === undefined ? {} : { expiresAt: block.expiresAt }),
  };
}

/** 回答本身的展示文本，回答摘要与卡片共用。 */
export function summaryOf(input: InteractionInput, response: InteractionResponse): string {
  switch (response.kind) {
    case "confirm":
      return response.approved ? "已记录：是" : "已记录：否";
    case "select": {
      const labels = response.optionIds.map((id) => {
        if (input.kind !== "select") {
          return id;
        }

        return input.options.find((option) => option.id === id)?.label ?? id;
      });

      return labels.length === 0 ? "已记录选择" : `已选择：${labels.join("、")}`;
    }
    case "text":
      return `已记录：${response.text}`;
    case "cancelled":
      return "提问已取消";
  }
}
