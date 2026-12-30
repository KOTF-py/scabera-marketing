import React from 'react'
const series=(n:number)=>Array.from({length:n},(_,i)=>i)
export function Print({index}:{index:number}){
  const [ink,paper,base]=[
    ['#602914','#ffe6bd','#f2a378'],
    ['#243f35','#f4f3cd','#b9ce91'],
    ['#362759','#f9e9da','#beb0e5'],
    ['#15425c','#f5edcd','#95c7d9']
  ][index]
  return <svg className="print" viewBox="0 0 240 126" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style={{background:base,color:ink}}>
    <defs>
      <filter id={'grain'+index}><feTurbulence type="fractalNoise" baseFrequency=".67" numOctaves="3" stitchTiles="stitch"/></filter>
      <pattern id={'line'+index} patternUnits="userSpaceOnUse" width="3" height="3" patternTransform="rotate(32)"><path d="M1 0V3" stroke={ink} strokeWidth=".8"/></pattern>
    </defs>
    <g stroke={ink} fill={paper} strokeWidth="1.85" strokeLinejoin="round" strokeLinecap="round">
      {index===0&&<g transform="translate(117 61) rotate(-17)">
        <path d="M-89 2h13m-10 6h12m-5-13h8m109-32 19-9M49-27l28-11M58-19l23-4m-23 23 25 6M54 9l19 11M52-9h34" fill="none"/>
        <path d="M-55 10l5 33q1 7 11 7l13-1-12-36" fill={ink}/>
        <path d="M-47 15l4 26q1 5 5 5h10l-8-28"/>
        <path d="M-60-8q-13 0-13 8t13 8Z" fill={ink}/>
        <rect x="-63" y="-14" width="32" height="29" rx="5"/>
        <path d="M-62 7h30v7h-28Z" fill={'url(#line'+index+')'}/>
        <path d="M-57-10V5m4-15V5m4-15V5m4-15V5" strokeWidth="1.1"/>
        <path d="M-35-14Q-3-15 25-41V41Q-3 15-35 15Z"/>
        <path d="M-34 2Q-4 3 26-4V40Q-2 15-34 14Z" fill={'url(#line'+index+')'} stroke="none"/>
        <path d="M-35 11Q-6 10 17 26" fill="none"/>
        <ellipse cx="25" cy="0" rx="19" ry="42"/>
        <ellipse cx="27" cy="0" rx="15" ry="36" fill={ink}/>
        <path d="M13-7L26-4V6l-13 3Z" fill={base}/>
        <ellipse cx="26" cy="1" rx="3" ry="5"/>
      </g>}
      {index===1&&<g transform="translate(114 65)">
        {series(6).map(i=><path key={i} d="M-45 0 L-45-46 Q-45-50-41-50 H-16Q-12-50-12-46 V37H-45Z" transform={'translate(-8 9) rotate('+(i*18-12)+' -29 25)'} fill={i%3===0?ink:i%3===1?'url(#line'+index+')':paper}/>)}
        <g transform="rotate(-12)"><rect x="-31" y="-37" width="73" height="84" rx="3" fill={ink}/><rect x="-27" y="-40" width="73" height="84" rx="3"/>
        <path d="M-18 25h53m-53 6h33" strokeWidth="1.3"/>
        <path d="M10-30C12-9 17-6 35-5C15-3 11 5 10 17C7 0 1-3-15-5C3-7 7-14 10-30Z" fill={base}/>
        <circle cx="10" cy="-5" r="6" fill={ink}/></g>
        <path d="M-77-34q10 0 10-12 0 12 10 12-10 0-10 12 0-12-10-12M56 19q8 0 8-10 0 10 8 10-8 0-8 10 0-10-8-10" fill={ink} strokeWidth="1"/>
      </g>}
      {index===2&&<g transform="translate(115 58)">
        <path d="M-87 16Q-41-10-25 21C-10 54-57 61-55 38Q-52 17-7 37" fill="none" strokeDasharray="3 5"/>
        <path d="M-71 1L70-38L32 44 3 25-15 49-18 16Z" fill={ink} transform="translate(0 4)"/>
        <path d="M-71 1L70-38L32 44 3 25-15 49-18 16Z"/>
        <path d="M-18 16L70-38-4 20-15 49Z" fill={base}/>
        <path d="M-4 20L3 25-15 49Z" fill={ink}/>
        <path d="M-4 20L70-38 32 44Z" fill={'url(#line'+index+')'}/>
        <path d="M-45-18l-12-8m19 4-6-15m113 51 9-2m-13 10 15 5" fill="none"/>
      </g>}
      {index===3&&<g transform="translate(118 63) rotate(-9)">
        <path d="M-57-34H45L59 44H-45Z" fill={ink}/>
        <rect x="-52" y="-36" width="103" height="79" rx="4" fill={base}/>
        <rect x="-52" y="-39" width="103" height="76" rx="4"/>
        <path d="M-52-21H51V-34Q51-39 47-39H-47Q-52-39-52-35Z" fill={ink}/>
        {series(6).map(i=><rect key={i} x={i*15-40} y="-46" width="5" height="14" rx="2.5"/>)}
        {series(15).map(i=><rect key={i} x={i%5*18-43} y={Math.floor(i/5)*17-14} width="12" height="11" rx="1" strokeWidth="1.1" fill={[3,6,9,10].includes(i)?base:paper}/>)}
        <g transform="translate(38 18) rotate(20)"><circle r="24" fill={ink}/><circle cy="-3" r="23" fill={base}/><path d="M-10-4l8 9L12-11" strokeWidth="5" fill="none"/></g>
        <path d="M-60-14l-13-7m13 16-18 1m17 9-8 6M56-28l8-6m-7 15 14-1" fill="none"/>
      </g>}
    </g>
    <rect width="100%" height="100%" filter={'url(#grain'+index+')'} style={{mixBlendMode:'multiply',opacity:.23}}/>
  </svg>
}
