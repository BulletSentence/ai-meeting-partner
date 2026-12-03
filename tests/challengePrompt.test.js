import assert from 'node:assert/strict'
import test from 'node:test'
import { buildChallengePrompt, CHALLENGE_INSTRUCTIONS } from '../src/main/challengePrompt.js'

test('screen challenge request preserves the recognized task and code requirements', () => {
  const request = buildChallengePrompt('Return the two indices.\nUse Python.')
  assert.match(request, /Return the two indices\./)
  assert.match(request, /Use Python\./)
  assert.match(CHALLENGE_INSTRUCTIONS, /complete runnable solution in a fenced code block/)
  assert.match(CHALLENGE_INSTRUCTIONS, /time and space complexity/)
})

test('empty captures are not sent to an AI provider', () => {
  assert.equal(buildChallengePrompt(' \n\t '), '')
  assert.ok(buildChallengePrompt('x'.repeat(20_000)).length < 13_000)
})
