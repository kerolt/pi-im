import { type Static, Type } from "typebox";
import { type OutboundBlock, OutboundBlockSchema } from "./blocks.js";
import { IdentifierSchema, IsoTimestampSchema } from "./primitives.js";
import { DeliveryTargetSchema } from "./target.js";
import { createParser } from "./validation.js";

const receiptBaseProperties = {
  id: IdentifierSchema,
  target: DeliveryTargetSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: Type.Optional(IsoTimestampSchema),
};

/** 投递成功，平台返回了消息 ID。 */
export const DeliveredReceiptSchema = Type.Object(
  {
    ...receiptBaseProperties,
    status: Type.Literal("delivered"),
    platformMessageId: IdentifierSchema,
  },
  { additionalProperties: false },
);

/** 投递明确失败，可以安全地由人工决定是否重发。 */
export const FailedReceiptSchema = Type.Object(
  {
    ...receiptBaseProperties,
    status: Type.Literal("failed"),
    error: Type.Object(
      {
        code: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
        message: Type.String({ minLength: 1, maxLength: 1024 }),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

/** 投递结果未知，不得自动重发。 */
export const UnknownReceiptSchema = Type.Object(
  {
    ...receiptBaseProperties,
    status: Type.Literal("unknown"),
    platformMessageId: Type.Optional(IdentifierSchema),
    error: Type.Optional(
      Type.Object(
        {
          code: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
          message: Type.String({ minLength: 1, maxLength: 1024 }),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

/**
 * 出站投递回执。按 ADR 0012 区分成功、明确失败和结果未知，
 * 结果未知时不触发自动重发。
 */
export const DeliveryReceiptSchema = Type.Union([
  DeliveredReceiptSchema,
  FailedReceiptSchema,
  UnknownReceiptSchema,
]);

export type DeliveryReceipt = Static<typeof DeliveryReceiptSchema>;
export type DeliveryStatus = DeliveryReceipt["status"];

export const parseDeliveryReceipt = createParser(DeliveryReceiptSchema, "DeliveryReceipt");

/** 流式投递更新，指向已经发出的那条平台消息。 */
export const DeliveryUpdateSchema = Type.Object(
  {
    target: DeliveryTargetSchema,
    platformMessageId: IdentifierSchema,
    blocks: Type.Array(OutboundBlockSchema, { maxItems: 64 }),
    final: Type.Boolean(),
  },
  { additionalProperties: false },
);

export type DeliveryUpdate = Static<typeof DeliveryUpdateSchema>;
export type { OutboundBlock };

export const parseDeliveryUpdate = createParser(DeliveryUpdateSchema, "DeliveryUpdate");
