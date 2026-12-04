import test from 'node:test'
import assert from 'node:assert/strict'
import { CONDUCT_RULES, STUDY_COMPANION_RULES, assessTutorMessage } from '../server/conduct.mjs'
import { TUTOR_RULES } from '../server/policy.mjs'
import { teachingStyleInstruction } from '../server/teaching-style.mjs'

test('confidence and study motivation remain in scope, including Hinglish',()=>{
  for(const msg of ["I feel stupid because I cannot solve this question.", "Mujhse CAT nahi hoga, confidence nahi hai.", "I feel like giving up on this chapter.", "मुझे लगता है मैं गणित में कमजोर हूँ।"]){
    assert.ok(!assessTutorMessage(msg),msg)
  }
  assert.ok(CONDUCT_RULES.includes(STUDY_COMPANION_RULES))
  assert.match(STUDY_COMPANION_RULES,/low self-esteem/)
  assert.match(TUTOR_RULES,/Study confidence/)
  assert.match(teachingStyleInstruction('strict'),/low confidence/)
})
test('encouragement does not override security or academic honesty',()=>{
 assert.match(CONDUCT_RULES,/API keys, tokens, passwords/)
 assert.match(STUDY_COMPANION_RULES,/do not invent improvement/)
 assert.match(STUDY_COMPANION_RULES,/does not change answer access/)
})
