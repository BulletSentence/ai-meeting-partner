import assert from 'node:assert/strict'
import test from 'node:test'
import { isLikelyInterviewQuestion } from '../src/main/questionDetector.js'
import { isUsableTranscript } from '../src/main/transcriptFilter.js'

test('recognizes English interview questions with or without punctuation', () => {
  assert.equal(isLikelyInterviewQuestion('Tell me about your last project'), true)
  assert.equal(isLikelyInterviewQuestion('How would you design a cache?'), true)
  assert.equal(isLikelyInterviewQuestion('Can you explain the tradeoff?'), true)
  assert.equal(isLikelyInterviewQuestion('We used Redis for caching.'), false)
  assert.equal(isLikelyInterviewQuestion('Can you hear me?'), false)
  assert.equal(isLikelyInterviewQuestion('Thanks, sounds good.'), false)
})

test('rejects likely Whisper hallucinations and silence', () => {
  assert.equal(isUsableTranscript('Thanks for watching'), false)
  assert.equal(isUsableTranscript('What did you build?', { noSpeechProbability: 0.8 }), false)
  assert.equal(isUsableTranscript('What did you build?', { confidence: 0.9 }), true)
})
