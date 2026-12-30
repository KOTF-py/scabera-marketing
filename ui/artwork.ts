export const sizes={post:[1080,1080],story:[1080,1920],banner:[1600,900]} as const
export const palettes=[
  ['Apricot','#ffdeb9','#321d2b','#fc6330','#dd335c','#81395f'],
  ['Lagoon','#d3f5e3','#073637','#10b08c','#057586','#06363c'],
  ['Iris','#242041','#f5effe','#c3a9ff','#a384ff','#fd849b'],
  ['Citrus','#f4f2dc','#233a30','#eab90a','#f07337','#345e44']
] as const
export type Design={format:keyof typeof sizes,style:'bloom'|'orbit'|'dusk',palette:number,headline:string,body:string,action:string,brand:string,photo:string}
export type Snapshot={design:Design|null,count:number,version:number}
function trimCopy(s:string,n:number){
  s=s.trim()
  if(s.length<=n)return s
  const part=s.slice(0,n-1).replace(/[\uD800-\uDBFF]$/,'')
  return (part.replace(/\s+\S*$/,'')||part)+'…'
}
// Read short, labelled copy when available. Model output is always plain text.
export function copyFrom(reply:string){
  const fields:Partial<Pick<Design,'headline'|'body'|'action'>>={}
  const other:string[]=[]
  for(const raw of reply.slice(0,12000).replace(/\s+(?=(?:body|cta|call to action|sous-titre|bouton|texte)\s*[:：])/gi,'\n').split(/\r?\n/)){
    const line=raw.replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]*)\]\([^)]*\)/g,'$1')
      .replace(/^[\s#>*•|_-]+/,'').replace(/^\d+[.)]\s+/,'').replace(/[*_\x60]/g,'').replace(/^[“"]|[”"]$/g,'').trim()
    if(!line||line.startsWith('<'))continue
    const hit=/^(headline|title|hook|titre|accroche|body|copy|caption|description|subhead(?:line)?|texte|sous-titre|cta|call to action|button|bouton|appel à l.action)\s*[:：-]\s*(.+)$/i.exec(line)
    if(!hit){if(!/^(here('|’)?s |sure[,!]|voici |option \d+:?$)/i.test(line))other.push(line);continue}
    const field=/^(headline|title|hook|titre|accroche)$/i.test(hit[1])?'headline':/^(cta|call to action|button|bouton|appel)/i.test(hit[1])?'action':'body'
    fields[field]??=hit[2].replace(/^[“"]|[”"]$/g,'')
  }
  const first=fields.headline||other.shift()||fields.body||''
  const phrase=fields.headline||first.split(/(?<=[.!?])\s+/)[0]
  const headline=trimCopy(phrase,86)
  const body=fields.body||first.slice(phrase.length).trim()||other[0]||''
  return {headline,body:body===headline?'':trimCopy(body,160),action:trimCopy(fields.action||'',30)}
}
export function designFrom(reply:string,brand:string,prompt:string):Design{
  // An explicit size wins over an ambiguous word like "cover".
  const ratio=prompt.match(/\b(?:1080\s*[x×]\s*(?:1080|1920)|1600\s*[x×]\s*900|1\s*:\s*1|9\s*:\s*16|16\s*:\s*9)\b/i)?.[0].replace(/\s/g,'')
  const format:Design['format']=ratio?(/(?:1920|:16)$/.test(ratio)?'story':/(?:900|:9)$/.test(ratio)?'banner':'post'):
    /\bsquare\b|\bcarrée?(?!\p{L})/iu.test(prompt)?'post':
    /\b(vertical|portrait)\b/i.test(prompt)?'story':
    /\b(banner|bannière|landscape|horizontal)\b/i.test(prompt)?'banner':
    /\b(story|stories)\b/i.test(prompt)?'story':'post'
  return {...copyFrom(reply),brand:brand==='My brand'?'':trimCopy(brand,48),photo:'',palette:0,style:'bloom',format}
}

export async function uploadPhoto(file:File){
  if(file.size>10000000||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Use a JPG, PNG or WebP under 10 MB.')
  const img=await createImageBitmap(file)
  try{
    const out=document.createElement('canvas')
    const ratio=Math.min(1,1600/Math.max(img.width,img.height))
    out.width=Math.max(1,Math.round(img.width*ratio));out.height=Math.max(1,Math.round(img.height*ratio))
    const ctx=out.getContext('2d')!
    ctx.fillStyle='white';ctx.fillRect(0,0,out.width,out.height);ctx.drawImage(img,0,0,out.width,out.height)
    return out.toDataURL('image/jpeg',.88)
  }finally{img.close()}
}

type Brush=CanvasRenderingContext2D
function art(c:Brush,d:Design,x:number,y:number,r:number){
  const [,bg,ink,a,b,z]=palettes[d.palette]
  c.save();c.translate(x,y);c.scale(r/500,r/500)
  function disc(x:number,y:number,r:number,color:string){
    c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()
  }
  if(d.style==='bloom'){
    const flower=(x:number,y:number,size:number,count:number,color:string,center:string)=>{
      c.save();c.translate(x,y);c.scale(size/100,size/100)
      for(let i=0;i<count;i++){
        c.rotate(2*Math.PI/count)
        c.fillStyle=color;c.beginPath();c.ellipse(0,48,Math.min(38,195/count),52,.18,0,2*Math.PI);c.fill()
      }
      disc(0,0,25,center);c.restore()
    }
    flower(60,40,492,16,a,ink)
    flower(-165,215,268,9,b,bg)
    flower(218,-150,199,7,z,bg)
    flower(-238,-263,93,12,ink,a)
  }else if(d.style==='orbit'){
    c.rotate(-.64)
    const g=c.createLinearGradient(-300,0,300,0)
    g.addColorStop(0,a);g.addColorStop(.58,b);g.addColorStop(1,z)
    c.fillStyle=g;c.beginPath();c.arc(0,0,285,0,Math.PI*2);c.fill()
    for(let i=0;i<14;i++){
      c.strokeStyle=i%4===0?bg:ink;c.lineWidth=7;c.beginPath()
      c.ellipse(0,0,490-i*15,112+i*17,0,0,Math.PI*2);c.stroke()
    }
    disc(-390,-196,56,ink);disc(375,210,90,a);disc(369,201,23,bg)
  }else{
    c.beginPath();c.arc(0,0,480,0,Math.PI*2);c.clip()
    const g=c.createLinearGradient(0,-452,0,268)
    g.addColorStop(0,z);g.addColorStop(.48,b);g.addColorStop(1,a)
    c.fillStyle=g;c.fillRect(-500,-500,1000,1000)
    disc(40,-90,183,'#fff5cd')
    for(let i=0;i<6;i++){
      c.fillStyle=[a,b,z,ink,bg,ink][i]
      const v=i*83-70
      c.beginPath();c.moveTo(-510,v);c.bezierCurveTo(-230,v+(i%2?278:-244),90,v+(i%2?-193:287),510,v-31)
      c.lineTo(510,501);c.lineTo(-510,501);c.fill()
    }
  }
  c.restore()
}
function typeset(c:Brush,text:string,width:number,height:number,weight:number,base:number,leading:number){
  const words=text.trim().split(/\s+/).filter(Boolean)
  const measure=(s:string)=>c.measureText(s).width
  for(let size=base;size>=10;size-=2){
    c.font=weight+' '+size+'px Poppins, sans-serif'
    c.letterSpacing=(weight>500?-.048:-.012)*size+'px'
    const lines:string[]=[]
    let line=''
    for(const word of words){
      const next=line?line+' '+word:word
      if(measure(next)<=width){line=next;continue}
      if(line)lines.push(line)
      line=''
      for(const ch of word){
        if(measure(line+ch)>width){lines.push(line);line=''}
        line+=ch
      }
    }
    if(line)lines.push(line)
    const step=size*leading
    if(step*lines.length<=height||size<=11)return {height:step*lines.length,font:c.font,spacing:c.letterSpacing,lines,step}
  }
  throw Error('Try shorter copy.')
}
export function draw(canvas:HTMLCanvasElement,d:Design,img?:HTMLImageElement){
  const [w,h]=sizes[d.format]
  canvas.width=w;canvas.height=h
  const c=canvas.getContext('2d')!
  const [,bg,ink]=palettes[d.palette]
  const wide=d.format==='banner',tall=d.format==='story'
  const margin=wide?88:78
  const width=wide?690:w-2*margin
  c.fillStyle=bg;c.fillRect(0,0,w,h)
  const brand=d.brand.trim(),body=d.body.trim(),action=d.action.trim()
  const top=(tall?160:65)+(brand?85:0)
  const bottom=wide?h-80:tall?920:655
  const copy=typeset(c,body,width,wide?210:tall?232:152,400,tall?50:wide?39:38,1.28)
  const gap=body?25:0
  const button=action?110:0
  const head=typeset(c,d.headline,width,bottom-top-copy.height-gap-button,600,tall?138:wide?110:115,1.09)
  const total=head.height+gap+copy.height+button
  const start=top+Math.max(0,(bottom-top-total)*(wide ? .45 : .1))
  const floor=Math.round(start+total+(action?20:52))
  if(img){
    const x=wide?855:0,y=wide?0:floor
    const sx=w-x,sy=h-y,scale=Math.max(sx/img.width,sy/img.height)
    c.drawImage(img,(img.width-sx/scale)/2,(img.height-sy/scale)/2,sx/scale,sy/scale,x,y,sx,sy)
  }else if(wide)art(c,d,1275,470,474)
  else{
    const r=tall?610:455
    art(c,d,w*.58,floor+r*.94,r)
    if(d.style==='bloom')art(c,d,-36,floor+r*.60,r*.49)
  }
  c.fillStyle=ink;c.textBaseline='top'
  if(brand){
    c.font='600 35px Poppins, sans-serif';c.letterSpacing='-1px'
    c.fillText(brand,margin,tall?151:61,width)
  }
  function print(block:typeof head,y:number){
    c.font=block.font;c.letterSpacing=block.spacing
    block.lines.forEach((s,i)=>c.fillText(s,margin,y+i*block.step,width))
  }
  print(head,start);print(copy,start+head.height+gap)
  if(action){
    c.font='600 30px Poppins, sans-serif';c.letterSpacing='-0.7px'
    const y=start+total-82
    const bw=Math.min(width,c.measureText(action).width+74)
    c.fillStyle=ink;c.beginPath();c.roundRect(margin,y,bw,76,38);c.fill()
    c.fillStyle=bg;c.textBaseline='middle'
    c.fillText(action,margin+37,y+39,bw-74)
  }
}
