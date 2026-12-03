/** Build a focused request from text recognized in a screenshot of a coding task. */
export function buildChallengePrompt(screenText) {
  const challenge = String(screenText || '').trim().slice(0, 12_000)
  if (!challenge) return ''
  return `The following text was extracted from a screenshot of a coding challenge or code on screen. OCR may contain mistakes; infer obvious formatting carefully and state any important ambiguity. Solve the task shown here:\n\n${challenge}`
}

export const CHALLENGE_INSTRUCTIONS = `You are helping a candidate solve a coding challenge during an English interview. Give a complete runnable solution in a fenced code block. Use the language requested in the challenge; if none is specified, use JavaScript. Briefly explain the approach and give time and space complexity. If the screenshot text is incomplete, state the missing requirement and show the best supported solution without inventing constraints.`
