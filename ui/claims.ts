// These checks highlight phrases for human review. They cannot verify facts.
const timing=/\b(?:(?:(?:next|this|each|every(?: other)?|weekly on) )?(?:mon|tues|wednes|thurs|fri|satur|sun)days?|(?:every|each) (?:day|week|month)|today|tomorrow|tonight|yesterday|(?:(?:chaque|(?:tous )?les) )?(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?(?: prochain)?|chaque (?:jour|semaine|mois)|tous les (?:jours|mois)|toutes les semaines|aujourd['’]hui|demain|hier|ce soir)\b/giu
const amounts=/(?:[$€£]\s?\d+(?:[.,]\d+)*|\b\d+(?:[.,]\d+)*\s?[%€£$])/gu
const plain=(s:string)=>s.replace(/[*_`]/g,'').replace(/[ \t\u00a0]+/g,' ')
const norm=(s:string)=>s.toLowerCase().replaceAll('’',"'").replace(/\s/g,'')
// “Mondays”, “every Monday” and “each Monday” express the same schedule.
function schedule(s:string){
  const key=norm(s)
  const period=key.replace(/^(?:every|each|weeklyon|chaque|tousles|toutesles|les)/,'').replace(/s$/,'')
  return period===key?key:'recurring:'+period
}
function additions(source:string[],draft:string[],key=norm){
  const seen=new Set(source.map(key))
  return draft.filter(s=>{
    const id=key(s)
    if(seen.has(id))return false
    seen.add(id)
    return true
  })
}
// Prefer concrete offers to generic words like “free” in “free up time”.
const benefits=[
  /\b(?:outdoor seating|patio seating|free (?:shipping|delivery|returns?|trials?|samples?|gifts?|drinks?|refills?|access|admission|parking|wifi)|for free|at no cost|(?:same|next)[ -]day delivery|24\/7 support)\b/giu,
  /\b(?:money[ -]back guarantee|risk[ -]free|guaranteed (?:results|returns|savings|delivery)|guarantees?|guaranteed)\b/giu,
  /(?<!\p{L})(?:en terrasse|(?:livraison|entrée) gratuite|(?:essai|accès|stationnement) gratuit|sans frais|résultats garantis|satisfait ou remboursé)(?!\p{L})/giu
]
// A restriction in the brief, e.g. “Do not promise free shipping”, is not approval.
const negative=/(?<!\p{L})(?:no|never|not|without|avoid|don['’]t|pas de|sans|aucune?|éviter)(?: (?!(?:and|but|et|mais)\b)[\p{L}’']+){0,3} $/iu
function offers(text:string){
  const phrases:string[]=[]
  for(const pattern of benefits){
    for(const match of text.matchAll(pattern)){
      const before=text.slice(Math.max(0,match.index-64),match.index)
      if(!negative.test(before))phrases.push(match[0])
    }
  }
  return phrases
}
const quote=(xs:string[])=>xs.slice(0,4).map(s=>'“'+s+'”').join(', ')+(xs.length>4?' and more':'')
// Deliberately ignore ambiguous limits (for example separate headline and body limits).
function wordLimit(brief:string){
  const explicit=/\b(?:(?:at most|no more than|up to|max(?:imum)?(?: of)?|au plus)\s+(\d{1,5}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)\s+(?:words?|mots?)|(\d{1,5})\s+(?:words?|mots?)\s+(?:max(?:imum)?|or less|or fewer|au plus))\b/giu
  const matches=[...brief.split(/\n\n[^\n]+\.(?:csv|md|txt|json)\r?\n/i)[0].matchAll(explicit)]
  if(matches.length!==1)return
  const n=matches[0][1]||matches[0][2]
  const written:Record<string,number>={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twelve:12,fifteen:15,twenty:20}
  return Number(n)||written[n.toLowerCase()]
}
// Flag a long sequence of identical words from any agent guide.
// Punctuation, capitalization and Markdown formatting can change between steps.
function guideEcho(value:string,guides:string[]){
  if(!guides.length)return false
  const tokens=(s:string)=>s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
  const text=tokens(value)
  if(text.length<12)return false
  const starts=new Set<string>(),phrases=new Set<string>()
  for(const guide of guides){
    const words=tokens(guide)
    for(let i=0;i+12<=words.length;i++){
      starts.add(words[i])
      phrases.add(words.slice(i,i+12).join(' '))
    }
  }
  for(let i=0;i+12<=text.length;i++){
    if(starts.has(text[i])&&phrases.has(text.slice(i,i+12).join(' ')))return true
  }
  return false
}
export function reviewNotes(source:string,value:string,brief=source,guides:string[]=[]){
  const notes:string[]=[]
  if(guideEcho(value,guides))notes.push('This draft repeats part of a skill guide. Check that the copy is meant for your audience.')
  const limit=wordLimit(brief)
  if(limit){
    const words=value.match(/[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu)?.length||0
    if(words>limit)notes.push('Check length. The brief mentions a limit of '+limit+' words. The full draft contains about '+words+'.')
  }
  const reference=plain(source),draft=plain(value)
  const dates=[...new Set(reference.match(timing)||[])]
  const changed=additions(dates,draft.match(timing)||[],schedule)
  if(changed.length&&dates.length)notes.push('Check timing. The brief or brand mentions '+quote(dates)+'. The draft introduces '+quote(changed)+'.')
  if(!dates.length){
    const repeats=changed.filter(s=>schedule(s).startsWith('recurring:'))
    if(repeats.length)notes.push('Check the new recurring schedule. The draft mentions '+quote(repeats)+'.')
  }
  const claims=additions(offers(reference),offers(draft))
  if(claims.length)notes.push('Check these promises against the brief and brand before approval. '+quote(claims))
  const figures=additions(source.match(amounts)||[],value.match(amounts)||[])
  if(figures.length)notes.push('Verify these amounts or percentages against your sources. They appear only in the draft in this form. '+quote(figures))
  return notes
}
