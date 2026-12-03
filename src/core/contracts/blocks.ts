import { type Static, Type } from "typebox";
import { InteractionBlockSchema } from "./interaction.js";
import { IdentifierSchema } from "./primitives.js";

/** 进程本地文件来源，入站媒体必须使用这种方式。 */
export const LocalPathSourceSchema = Type.Object(
  {
    kind: Type.Literal("localPath"),
    path: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);

export type LocalPathSource = Static<typeof LocalPathSourceSchema>;

/**
 * 媒体引用。`url` 只接受 https，`platform` 用于渠道侧文件键，
 * `localPath` 用于进程本地文件。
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
  LocalPathSourceSchema,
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

/**
 * 入站图片。适配器先把媒体下载到本地，网关再读取为 Base64，
 * 因此来源必须是 localPath 且必须提供 mimeType。
 */
export const InboundImageBlockSchema = Type.Object(
  {
    kind: Type.Literal("image"),
    source: LocalPathSourceSchema,
    mimeType: Type.String({ minLength: 1, maxLength: 128 }),
    alt: Type.Optional(Type.String({ maxLength: 512 })),
  },
  { additionalProperties: false },
);

export type InboundImageBlock = Static<typeof InboundImageBlockSchema>;

/** 入站文件。文件以本地路径加入模型输入文本。 */
export const InboundFileBlockSchema = Type.Object(
  {
    kind: Type.Literal("file"),
    source: LocalPathSourceSchema,
    name: Type.String({ minLength: 1, maxLength: 256 }),
    mimeType: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
    sizeBytes: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export type InboundFileBlock = Static<typeof InboundFileBlockSchema>;

/** 入站内容块。图片与文件只能引用本地路径。 */
export const InboundContentBlockSchema = Type.Union([
  TextBlockSchema,
  InboundImageBlockSchema,
  InboundFileBlockSchema,
]);

export type InboundContentBlock = Static<typeof InboundContentBlockSchema>;

/** 出站内容块。 */
export const ContentBlockSchema = Type.Union([TextBlockSchema, ImageBlockSchema, FileBlockSchema]);

export type ContentBlock = Static<typeof ContentBlockSchema>;

/** 出站消息由内容块和交互块组成。 */
export const OutboundBlockSchema = Type.Union([ContentBlockSchema, InteractionBlockSchema]);

export type OutboundBlock = Static<typeof OutboundBlockSchema>;
