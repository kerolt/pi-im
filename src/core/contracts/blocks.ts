import { type Static, Type } from "typebox";
import { InteractionBlockSchema } from "./interaction.js";
import { IdentifierSchema } from "./primitives.js";

/**
 * 媒体引用。`url` 只接受 https，`platform` 用于渠道侧文件键，
 * `localPath` 用于进程本地文件，由适配器负责上传。
 */
export const MediaSourceSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("url"),
      url: Type.String({ minLength: 1, pattern: "^https://" }),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    { kind: Type.Literal("platform"), key: IdentifierSchema },
    { additionalProperties: false },
  ),
  Type.Object(
    { kind: Type.Literal("localPath"), path: Type.String({ minLength: 1 }) },
    { additionalProperties: false },
  ),
]);

export type MediaSource = Static<typeof MediaSourceSchema>;

/** 文本块。`markdown` 需要渠道具备 markdown 能力。 */
export const TextBlockSchema = Type.Object(
  {
    kind: Type.Literal("text"),
    text: Type.String({ minLength: 1 }),
    format: Type.Optional(Type.Union([Type.Literal("plain"), Type.Literal("markdown")])),
  },
  { additionalProperties: false },
);

export type TextBlock = Static<typeof TextBlockSchema>;

export const ImageBlockSchema = Type.Object(
  {
    kind: Type.Literal("image"),
    source: MediaSourceSchema,
    alt: Type.Optional(Type.String({ maxLength: 512 })),
  },
  { additionalProperties: false },
);

export type ImageBlock = Static<typeof ImageBlockSchema>;

export const FileBlockSchema = Type.Object(
  {
    kind: Type.Literal("file"),
    source: MediaSourceSchema,
    name: Type.String({ minLength: 1, maxLength: 256 }),
    mimeType: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
    sizeBytes: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export type FileBlock = Static<typeof FileBlockSchema>;

/** 入站与出站共用的内容块。 */
export const ContentBlockSchema = Type.Union([TextBlockSchema, ImageBlockSchema, FileBlockSchema]);

export type ContentBlock = Static<typeof ContentBlockSchema>;

/** 出站消息由内容块和交互块组成。 */
export const OutboundBlockSchema = Type.Union([ContentBlockSchema, InteractionBlockSchema]);

export type OutboundBlock = Static<typeof OutboundBlockSchema>;
