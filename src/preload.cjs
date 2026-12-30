const {ipcRenderer,contextBridge}=require('electron')
const api={}
for(const key of ['open','theme','editionDocuments','backup','probe','setCloudEnabled','refreshUsage','openClaudeUsage','send','stop','copy','remove','catalog','saveBrand','saveDraft','draftRevision','hideWorkflow','resetHiddenWorkflows','loadDesign','saveDesign','exportDesign','exportDraft','studioKey','loadModel','cancelLoad','unloadModel']){
  api[key]=(...args)=>ipcRenderer.invoke(key,...args)
}
api.subscribe=callback=>{
  const listener=(_,value)=>callback(value)
  ipcRenderer.on('event',listener)
  return ()=>ipcRenderer.removeListener('event',listener)
}
contextBridge.exposeInMainWorld('relay',api)
