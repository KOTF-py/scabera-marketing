import React,{useState} from 'react'
import {Moon,Sun} from 'lucide-react'
import './theme.css'

const root=document.documentElement
function apply(dark:boolean){
  root.dataset.theme=dark?'dark':'light'
  void window.relay.theme(dark)
}
apply(localStorage.getItem('appearance')==='dark')

export function ThemeToggle(){
  const [dark,setDark]=useState(root.dataset.theme==='dark')
  const label=dark?'Switch to light mode':'Switch to dark mode'
  return <button type="button" className="themeToggle" aria-label={label} title={label} onClick={()=>{
    apply(!dark)
    setDark(!dark)
    localStorage.setItem('appearance',root.dataset.theme!)
  }}>{dark?<Sun/>:<Moon/>}</button>
}
