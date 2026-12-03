const questionOpeners = /^(?:and |but |so |now )?(?:how|what|why|when|where|who|which|can|could|would|should|do|does|did|have|has|is|are|tell me|walk me through|describe|explain|give me an example)\b/i
const smallTalk = /^(?:hi|hello|hey|good (?:morning|afternoon|evening)|how are you|can you hear me|can you see my screen|are you there|okay|ok|right|sure|sounds good|thank you|thanks|you know|right)\s*[?!.]*$/i

/** Speech recognition may omit punctuation, so also recognize common interview openers. */
export function isLikelyInterviewQuestion(text) {
  const value = String(text || '').trim()
  if (value.length < 8 || smallTalk.test(value)) return false
  if (value.includes('?')) {
    const questions = value.match(/[^.!?]*\?/g) || []
    return questions.some((part) => {
      const sentence = part.replace(/\?$/, '').trim()
      return sentence.split(/\s+/).length >= 3 && !smallTalk.test(sentence)
    })
  }
  return questionOpeners.test(value)
}
