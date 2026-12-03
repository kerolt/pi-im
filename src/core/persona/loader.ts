import { readdir, readFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import matter from 'gray-matter'
import {
  type PersonaFrontmatter,
  type PersonaPreset,
  parsePersonaFrontmatter,
  parsePersonaPreset,
} from '../domain/persona.js'
import { PersonaError } from './errors.js'

const PERSONA_EXTENSION = '.md'

/**
 * 读取单个人格文件。Frontmatter 提供 ID、名称和说明，正文是系统提示。
 * 文件名必须与 Frontmatter ID 一致，正文不能为空。
 */
export async function loadPersonaFile(filePath: string): Promise<PersonaPreset> {
  const raw = await readFile(filePath, 'utf8')
  const document = parseDocument(filePath, raw)
  const frontmatter = parseFrontmatter(filePath, document.data)

  const fileId = basename(filePath, extname(filePath))
  if (frontmatter.id !== fileId) {
    throw new PersonaError(
      filePath,
      `Frontmatter ID ${frontmatter.id} 与文件名 ${fileId} 不一致`,
    )
  }

  const systemPrompt = document.content.trim()
  if (systemPrompt === '') {
    throw new PersonaError(filePath, '正文为空')
  }

  try {
    return parsePersonaPreset({ ...frontmatter, systemPrompt })
  } catch (error) {
    throw new PersonaError(filePath, '内容不符合 PersonaPreset', { cause: error })
  }
}

/**
 * 读取人格目录中的全部 `.md` 文件，按文件名排序。
 * 目录不存在时返回空集合，ID 重复或任一文件解析失败直接报错。
 */
export async function loadPersonas(personasDir: string): Promise<Map<string, PersonaPreset>> {
  const files = await listPersonaFiles(personasDir)
  const presets = new Map<string, PersonaPreset>()
  const origins = new Map<string, string>()

  for (const filePath of files) {
    const preset = await loadPersonaFile(filePath)
    const existing = origins.get(preset.id)

    if (existing !== undefined) {
      throw new PersonaError(filePath, `ID ${preset.id} 与 ${existing} 重复`)
    }

    origins.set(preset.id, filePath)
    presets.set(preset.id, preset)
  }

  return presets
}

async function listPersonaFiles(personasDir: string): Promise<string[]> {
  let entries: Awaited<ReturnType<typeof readdir>>

  try {
    entries = await readdir(personasDir, { withFileTypes: true })
  } catch (error) {
    if (isMissingPath(error)) {
      return []
    }
    throw error
  }

  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(PERSONA_EXTENSION))
    .map((entry) => join(personasDir, entry.name))
    .sort()
}

function parseDocument(
  filePath: string,
  raw: string,
): { data: unknown; content: string } {
  try {
    const parsed = matter(raw)
    return { data: parsed.data, content: parsed.content }
  } catch (error) {
    throw new PersonaError(filePath, 'Frontmatter 解析失败', { cause: error })
  }
}

function parseFrontmatter(filePath: string, data: unknown): PersonaFrontmatter {
  try {
    return parsePersonaFrontmatter(data)
  } catch (error) {
    throw new PersonaError(filePath, 'Frontmatter 不符合 PersonaFrontmatter', { cause: error })
  }
}

function isMissingPath(error: unknown): boolean {
  return (
    error instanceof Error && 'code' in error && (error as NodeJS.ErrnoException).code === 'ENOENT'
  )
}
