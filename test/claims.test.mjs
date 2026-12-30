import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewNotes} from '../ui/claims.ts'

test('Draft timing changes are brought to the reviewer in English and French',()=>{
  assert.match(reviewNotes('Launch the shared inbox next Monday','Try the shared inbox today')[0],/next Monday.*today/)
  assert.match(reviewNotes('Dès lundi prochain','Disponible aujourd’hui')[0],/lundi prochain.*aujourd’hui/)
  assert.deepEqual(reviewNotes('Opening next Monday','See you next Monday'),[])
  assert.deepEqual(reviewNotes('Launch the shared inbox next Monday','Explore the shared inbox'),[])
})
test('A recurring offer needs review even when the day itself stays the same',()=>{
  const brief='Bloom Cafe serves mint tea on Monday.'
  for(const time of ['every Monday','on Mondays','each Monday','weekly on Monday','every other Monday']){
    assert.match(reviewNotes(brief,'Try mint tea '+time+'.')[0],/Monday.*(?:Monday|Mondays)/)
  }
  assert.match(reviewNotes('Promote mint tea','Try mint tea every Monday.')[0],/every Monday/)
  assert.match(reviewNotes(brief,'Try mint tea every **Monday**.')[0],/every Monday/)
  assert.match(reviewNotes(brief,'Try mint tea every week.')[0],/every week/)
  assert.match(reviewNotes('Every Monday','This Monday only')[0],/Every Monday.*This Monday/)
  assert.match(reviewNotes('Disponible lundi','Disponible tous les lundis')[0],/lundi.*tous les lundis/)
  assert.match(reviewNotes('Disponible lundi','Disponible chaque lundi')[0],/lundi.*chaque lundi/)
  assert.deepEqual(reviewNotes(brief,'Try mint tea on Monday.'),[])
  assert.deepEqual(reviewNotes('Every Monday','On Mondays and each Monday'),[])
  assert.deepEqual(reviewNotes('Tous les lundis','Chaque lundi'),[])
  assert.deepEqual(reviewNotes('Toutes les semaines','Chaque semaine'),[])
  assert.match(reviewNotes('Every other Monday','Each Monday')[0],/Every other Monday.*Each Monday/)
})
test('Check added perks and guarantees against the brief and brand',()=>{
  const source='Mint tea on Monday.\nBloom Cafe'
  const notes=reviewNotes(source,'Enjoy outdoor seating, free delivery and guaranteed results.')
  assert.match(notes[0],/outdoor seating.*free delivery.*guaranteed results/)
  assert.match(reviewNotes(source,'Start a free trial.')[0],/free trial/)
  assert.match(reviewNotes(source,'Get a money-back guarantee.')[0],/money-back guarantee/)
  assert.match(reviewNotes(source,'Livraison gratuite et résultats garantis.')[0],/Livraison gratuite.*résultats garantis/)
  assert.deepEqual(reviewNotes(source+'\nFree delivery and outdoor seating.','Outdoor seating with FREE delivery.'),[])
  assert.match(reviewNotes('Free trial','Free shipping')[0],/Free shipping/)
})
test('Avoid treating restrictions as permission or ordinary uses of free as promises',()=>{
  assert.match(reviewNotes('No free delivery.','Free delivery available.')[0],/Free delivery/)
  assert.match(reviewNotes('Do not promise a free trial.','Start your free trial.')[0],/free trial/)
  assert.match(reviewNotes('Découvrez le service','Sans engagement et livraison gratuite.')[0],/livraison gratuite/)
  assert.match(reviewNotes('Promote the inbox','No commitment and a **free** trial.')[0],/free trial/)
  assert.deepEqual(reviewNotes('Promote the inbox','Feel free to try the inbox. Free up time for work.'),[])
  assert.deepEqual(reviewNotes('Promote the inbox','No free trial. Results are not guaranteed.'),[])
  assert.deepEqual(reviewNotes('Write a warm invite','Explore your shared inbox. Get started today.'),[])
})
test('Only new amounts and percentages are flagged',()=>{
  assert.deepEqual(reviewNotes('Save 5 % or pay € 23','Pay €23. Save 5%'),[])
  assert.match(reviewNotes('Save 5%','Save 50% or $20')[0],/50%.*\$20/)
})
test('Explicit word caps are advisory, tied to the brief and ignore pasted file instructions',()=>{
  assert.match(reviewNotes('Use at most six words','Invite your team to the shared inbox')[0],/6 words.*7/)
  assert.match(reviewNotes('4 mots maximum','Une grande fête demain matin')[0],/4 words.*5/)
  assert.deepEqual(reviewNotes('No more than 3 words',"You're well-prepared today"),[])
  assert.deepEqual(reviewNotes('Brand says up to 2 words','An ordinary draft','Write a post'),[])
  assert.deepEqual(reviewNotes('Try this\n\nnotes.txt\nUp to 2 words','An ordinary draft'),[])
  assert.deepEqual(reviewNotes('Up to 2 words plus a body of 10 words max','More than two words'),[])
})
test('A copied paragraph from the skill guide is a review warning even with new punctuation',()=>{
  const text='Review clarity, voice, reader benefit, supporting evidence, specificity, emotional relevance and perceived risk in separate passes.'
  const output=text.replace('and',', and').toLowerCase()
  assert.match(reviewNotes('Promote a tea',output,'Promote a tea',[text])[0],/skill guide/)
  assert.deepEqual(reviewNotes('Promote a tea','Try mint tea on Monday.','Promote a tea',[text]),[])
})
