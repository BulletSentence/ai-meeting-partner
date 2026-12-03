import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildCandidateContext } from '../src/main/candidateContext.js'

test('finds Portuguese experience for an English interview question from a preloaded index', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'candidate-context-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  const work = join(root, 'trabalho', 'historias')
  await mkdir(work, { recursive: true })
  await mkdir(join(root, 'vagas'))
  await writeFile(
    join(work, 'equipe.md'),
    'Orientei uma pessoa júnior a investigar falhas de integração. Ela corrigiu a causa.'
  )
  await writeFile(join(root, 'vagas', 'infra.txt'), 'Terraform, observabilidade e Kubernetes.')
  await writeFile(join(root, '.env'), 'PRIVATE_TEST_KEY=secret')
  await symlink(join(root, '.env'), join(root, 'linked.md'))

  const index = await buildCandidateContext(root)
  assert.equal(index.summary.files, 2)
  assert.equal(index.summary.skipped, 2)
  await rm(work, { recursive: true })

  const excerpts = index.search(
    'Describe a time you mentored a junior developer',
    'We discussed Terraform.'
  )
  assert.equal(excerpts[0].source, join('trabalho', 'historias', 'equipe.md'))
  assert.match(excerpts[0].content, /corrigiu a causa/)
  assert.deepEqual(index.search('private test key'), [])

  const refreshed = await buildCandidateContext(root)
  assert.equal(refreshed.summary.files, 1)
  assert.deepEqual(refreshed.search('Mentoring junior developers'), [])
})
