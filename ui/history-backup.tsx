import {mac,device,protection} from './platform'
import React,{useState} from 'react'

type Props={legacy:boolean,backup:()=>Promise<string|null>}
export function HistoryBackup({legacy,backup}:Props){
  const [busy,setBusy]=useState(false)
  const [saved,setSaved]=useState('')
  const [error,setError]=useState('')
  async function create(){
    setBusy(true);setError('');setSaved('')
    try{setSaved(await backup()||'')}
    catch{setError('Backup failed. Check free disk space and folder permissions. Choose another folder and try again.')}
    finally{setBusy(false)}
  }
  return <>
    <div className="dialogScroll">
      <p className="note">{protection} protects the text of saved projects, brand profiles and draft versions. Model names, identifiers and timestamps remain visible.</p>
      {legacy&&<p className="note"><strong>Earlier history is still on this {device}.</strong> The old history.sqlite file is an unencrypted recovery copy. It can contain work you have since deleted.</p>}
      <p className="note">Back up all brands to a private folder. {mac?'The copy includes protected history and a wrapped key. The login Keychain stays on this Mac.':'The copy includes protected history and its Windows key.'} It excludes unsaved text, {legacy?'earlier recovery files, ':''}model files and exported documents.</p>
      <p className="note">{mac?'Restore on this Mac with the same account and original Keychain.':'Restore with the same Windows account on this computer.'} Protect backups separately. Deleting a project here leaves existing copies intact.</p>
      {error&&<p role="alert">{error}</p>}
      {saved&&<p role="status" style={{overflowWrap:'anywhere'}}>Backup verified in {saved}</p>}
    </div>
    <div className="dialogFoot flex between">
      <button data-focus className="dark" disabled={busy} onClick={create}>{busy?'Backing up…':'Choose backup folder'}</button>
    </div>
  </>
}
