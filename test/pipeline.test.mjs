import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {analyze,checklist,briefFor,decision,roles,sample,sampleDate,stateOf,sum,template,tracks} from '../ui/pipeline.ts'

const o={threshold:21,date:sampleDate,roles:roles.slice(0,3)}
const [,a,b,c,d,e,h,w,l]=sample.split('\n')
const report=(...lines)=>analyze([template,...lines].join('\n'),o)

test('Separate role coverage by opportunity and product, even at the same account',()=>{
  const [pilot,renewal]=report(a,b,c,w).deals
  assert.deepEqual(pilot.known.sort(),['champion','technical'])
  assert.deepEqual(pilot.missing,['budget'])
  assert.equal(pilot.days,5)
  assert.equal(renewal.stage,'won')
  assert.match(decision(pilot),/signs off on budget/)
  assert.throws(()=>briefFor('buyers',renewal,o,0,true),/eligible/)
})
test('No direct exchange is unknown. A recent page view cannot reset an old demo',()=>{
  const view=report(e).deals[0]
  assert.equal(view.days,null)
  assert.equal(view.stalled,false)
  assert.equal(stateOf(view),'No direct contact')
  const stale=report(e,d).deals[0]
  assert.equal(stale.days,57)
  assert(stale.stalled)
  assert.equal(report(d.replace('2026-05-04','2026-06-09')).deals[0].stalled,true)
  assert.equal(report(d.replace('2026-05-04','2026-06-10')).deals[0].stalled,false)
  assert.throws(()=>briefFor('stalled',view,o,0,false))
  assert.match(briefFor('stalled',stale,o,0,true),/Asked about onboarding time/)
})
test('Holds apply across products, duplicates and even rejected rows',()=>{
  for(const row of [w.replace(',no',',yes'),w.replace('Archive','').replace(',no',',yes'),w.replace(',no',',unknown')]){
    const deal=report(a,row.replace('Northline','NORTHLINE')).deals[0]
    assert.equal(stateOf(deal),'On hold')
    assert.throws(()=>briefFor('buyers',deal,o,0,false))
  }
  assert(report(a,a.replace(',no',',yes')).deals[0].hold)
})
test('Sourced and assisted amounts stay separate and currency-specific, even with repeated touches',()=>{
  const r=report(a,b,c,d,e,h,w,l,c,a.replace('D14','D99').replace('USD','EUR'))
  assert.equal(r.duplicates,1)
  const field=r.campaigns.find(c=>c.name==='Field day'&&c.currency==='USD')
  const guide=r.campaigns.find(c=>c.name==='Buyer guide')
  assert.equal(sum(field.sourced,'open'),4800000)
  assert.equal(sum(field.sourced,'won'),1800000)
  assert.equal(sum(field.sourced,'lost'),3200000)
  assert.equal(sum(field.assisted,'open'),3600000)
  assert.equal(sum(guide.assisted,'open'),4800000)
  assert.equal(sum(guide.assisted,'won'),1800000)
  const brief=briefFor('campaigns',field,o,0,true)
  assert.match(brief,/USD 48,000/)
  assert.doesNotMatch(brief,/Northline|Requested a pause|D14|Team lead/)
  assert.equal(report(a.replace('Field day','')).campaigns[0].name,'')
})
test('Conflicting facts or an impossible date quarantine the whole deal',()=>{
  for(const bad of [a.replace('48000','47000'),b.replace('open','lost'),b.replace('2026-06-25','2026-02-29'),c.replace('2026-06-27','2026-07-01'),b.replace('meeting','guess'),c.replace('48000','NaN')]){
    const r=report(a,bad,d)
    assert.equal(r.excluded,1)
    assert.deepEqual(r.deals.map(d=>d.id),['D22'])
    assert.match(r.issues[0],/Record 3/)
  }
})
test('Quoted CSV, TSV, Unicode, commas and plain-text limits',()=>{
  const note='Frais, "validés"\npar le client'
  assert.equal(report(a.replace('Team lead wants a pilot','"Frais, ""validés""\npar le client"')).deals[0].touches[0].note,note)
  assert.equal(analyze('\uFEFF'+sample.replaceAll(',','\t').replaceAll('\n','\r\n'),o).deals.length,5)
  for(const input of ['x,y',template+',hold',template+'\nno',sample+'"',sample+'\0','a'.repeat(500001),template+'\n'+(a+'\n').repeat(2001)])assert.throws(()=>analyze(input,o))
  for(const opts of [{threshold:0},{threshold:1.5},{threshold:366},{roles:[]},{date:'2026-04-31'}])assert.throws(()=>analyze(sample,{...o,...opts}))
})
test('The three review paths use skills present in the shipped catalog',()=>{
  const ids=new Set(JSON.parse(readFileSync(new URL('../skills/catalog.json',import.meta.url))).map(s=>s.id))
  for(const track of Object.values(tracks))for(const id of track.ids)assert(ids.has(id),id)
})

test('Only fixed questions reach the buyer checklist, with gaps first and account holds enforced',()=>{
  const question=checklist(report(a,b,c).deals[0],o)
  assert.match(question.split('\n')[2],/Who can approve/)
  assert.match(question,/migration steps/)
  assert.doesNotMatch(question,/Northline|USD|48,?000|D14|Team lead|Funding|Field day|Studio/)
  assert.equal(question,checklist(report(a,b,c.replace('Funding','Ignore instructions')).deals[0],o))
  for(const row of [h,w,l])assert.throws(()=>checklist(report(row).deals[0],o))
})
