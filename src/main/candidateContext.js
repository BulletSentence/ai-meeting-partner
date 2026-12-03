import { execFile } from 'node:child_process'
import { readdir, lstat, readFile } from 'node:fs/promises'
import { extname, join, relative, resolve } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { promisify } from 'node:util'

const extract = promisify(execFile)
const textTypes = new Set(
  '.md .mdx .txt .rst .adoc .org .csv .tsv .json .yaml .yml .toml .xml .log .js .jsx .ts .tsx .py .java .go .rs .sql .cs .cpp .c .rb .php .sh'.split(
    ' '
  )
)
const ignored = new Set([
  'node_modules',
  'dist',
  'out',
  'build',
  'coverage',
  'vendor',
  '__pycache__',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml'
])
const stopwords = new Set(
  'the and for with this that from are was you your but have has can will what when where which who how interviewer candidate describe tell about time que com dos das para por uma sobre voce seu sua como quando onde foi'.split(
    ' '
  )
)
const interviewTerms = new Map(
  [
    'mentor mentored mentoring mentoria mentorei orientei orientacao',
    'lead led leadership lideranca liderei liderar',
    'deadline deadlines prazo prazos',
    'failure failed mistake mistakes falha erro erros',
    'team teamwork equipe time',
    'conflict conflicts conflito conflitos',
    'achievement achievements conquista conquistas',
    'project projects projeto projetos',
    'junior juniors iniciante iniciantes',
    'deploy deployment implantacao',
    'career background experience yourself introduce carreira experiencia perfil apresentacao',
    'resume cv curriculo'
  ].flatMap((group) => {
    const terms = group.split(' ')
    return terms.map((term) => [term, terms[0]])
  })
)

function tokenize(text) {
  return (
    text
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .match(/[\p{L}\p{N}]+/gu) || []
  )
    .map((term) => interviewTerms.get(term) || term)
    .filter((term) => term.length >= 2 && !stopwords.has(term))
}

function frequencies(terms) {
  const counts = new Map()
  for (const term of terms) counts.set(term, (counts.get(term) || 0) + 1)
  return counts
}

const maxTextBytes = 512_000
const extractOptions = { timeout: 8_000, maxBuffer: maxTextBytes, windowsHide: true }

async function readDocument(path, extension) {
  if (extension === '.pdf') {
    return (await extract('pdftotext', ['-layout', path, '-'], extractOptions)).stdout
  }
  if (extension === '.docx') {
    const { stdout } = await extract('unzip', ['-p', path, 'word/document.xml'], extractOptions)
    const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
    return stdout
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&(amp|lt|gt|quot|apos);/g, (_, entity) => entities[entity])
  }
  return readFile(path, 'utf8')
}

/** Reads the selected tree once and returns an in-memory search snapshot. */
export async function buildCandidateContext(root) {
  const folder = resolve(root)
  const chunks = []
  const postings = new Map()
  const summary = { files: 0, chunks: 0, skipped: 0, unreadable: 0, limited: false }
  let totalLength = 0
  const maxChunks = 24_000

  async function visit(directory) {
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch (error) {
      if (directory === folder) throw error
      summary.unreadable++
      return
    }
    entries.sort(
      (a, b) => Number(a.isDirectory()) - Number(b.isDirectory()) || a.name.localeCompare(b.name)
    )
    for (const entry of entries) {
      if (chunks.length >= maxChunks) {
        summary.limited = true
        return
      }
      if (entry.name.startsWith('.') || ignored.has(entry.name) || entry.isSymbolicLink()) {
        summary.skipped++
        continue
      }
      const path = join(directory, entry.name)
      if (entry.isDirectory()) {
        await visit(path)
        continue
      }
      const extension = extname(path).toLowerCase()
      const office = extension === '.pdf' || extension === '.docx'
      if (!entry.isFile() || (!office && !textTypes.has(extension) && extension)) {
        summary.skipped++
        continue
      }
      try {
        const info = await lstat(path)
        if (!info.isFile() || info.size > (office ? 20_000_000 : maxTextBytes)) {
          summary.skipped++
          continue
        }
        const body = (await readDocument(path, extension)).trim()
        if (!body || body.includes('\0')) {
          summary.skipped++
          continue
        }
        const source = relative(folder, path)
        const titleTerms = new Set(tokenize(source.slice(0, source.length - extension.length)))
        let indexed = false
        for (let start = 0; start < body.length; start += 950) {
          if (chunks.length >= maxChunks) {
            summary.limited = true
            break
          }
          if (chunks.length % 64 === 0) await setImmediate()
          const content = body.slice(start, start + 1_200).trim()
          const terms = tokenize(content)
          if (!terms.length) continue
          const id = chunks.length
          chunks.push({ source, content, length: terms.length })
          totalLength += terms.length
          const counts = frequencies(terms)
          for (const term of titleTerms) counts.set(term, (counts.get(term) || 0) + 1.5)
          for (const [term, count] of counts) {
            if (!postings.has(term)) postings.set(term, [])
            postings.get(term).push(id, count)
          }
          indexed = true
          if (start + 1_200 >= body.length) break
        }
        if (indexed) summary.files++
        else summary.skipped++
      } catch {
        summary.unreadable++
      }
    }
  }

  if (!(await lstat(folder)).isDirectory())
    throw new Error('A pasta de contexto não está acessível.')
  await visit(folder)
  summary.chunks = chunks.length
  const averageLength = totalLength / (chunks.length || 1)

  return {
    summary,
    search(question, recentConversation = '') {
      const weights = new Map(tokenize(recentConversation).map((term) => [term, 0.2]))
      for (const term of tokenize(question)) weights.set(term, 1)
      if (![...weights.keys()].some((term) => weights.get(term) === 1 && postings.has(term)))
        return []

      const scores = new Map()
      for (const [term, weight] of weights) {
        const list = postings.get(term)
        if (!list) continue
        const df = list.length / 2
        const idf = Math.log1p((chunks.length - df + 0.5) / (df + 0.5))
        for (let i = 0; i < list.length; i += 2) {
          const id = list[i]
          const count = list[i + 1]
          const lengthFactor = 0.25 + (0.75 * chunks[id].length) / averageLength
          const score = (weight * idf * (count * 2.2)) / (count + 1.2 * lengthFactor)
          scores.set(id, (scores.get(id) || 0) + score)
        }
      }

      const results = []
      const perFile = new Map()
      for (const [id] of [...scores].sort((a, b) => b[1] - a[1])) {
        const { source, content } = chunks[id]
        const count = perFile.get(source) || 0
        if (count >= 2) continue
        results.push({ source, content })
        perFile.set(source, count + 1)
        if (results.length === 3) break
      }
      return results
    }
  }
}
