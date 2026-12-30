// Design versions are explicit snapshots. Never add photos or designs to model context.
const sizes=[[1080,1080],[1080,1920],[1600,900]]
const fields={brand:48,headline:86,body:160,action:30}
function validate(d){
  const validText=Object.entries(fields).every(([k,n])=>typeof d?.[k]==='string'&&d[k].length<=n)
  if(!validText||!d.headline.trim()||!['post','story','banner'].includes(d.format)||
    !['bloom','orbit','dusk'].includes(d.style)||!Number.isInteger(d.palette)||d.palette<0||d.palette>3||
    (d.photo!==''&&(typeof d.photo!=='string'||d.photo.length>3000000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(d.photo))))
    throw Error('Check the image and design fields.')
  const {brand,headline,body,action,format,style,palette,photo}=d
  return {brand,headline,body,action,format,style,palette,photo}
}

export function designStore(db,checkProject){
  db.exec('CREATE TABLE IF NOT EXISTS designs(chat TEXT NOT NULL REFERENCES projects(chat) ON DELETE CASCADE, revision INTEGER NOT NULL, content TEXT NOT NULL, PRIMARY KEY(chat,revision))')
  const last=db.prepare('SELECT coalesce(max(revision),0) AS n FROM designs WHERE chat=?')
  const read=db.prepare('SELECT sc_read(content) AS content FROM designs WHERE chat=? AND revision=?')
  const add=db.prepare('INSERT INTO designs VALUES(?,?,sc_pack(?))')
  return {
    loadDesign(id,brand,revision){
      checkProject(id,brand)
      const count=last.get(id).n
      const version=revision??count
      if(!count&&!version)return {version:0,count:0,design:null}
      if(!Number.isSafeInteger(version)||version<1||version>count)throw Error('Choose a saved design.')
      return {version,count,design:validate(JSON.parse(read.get(id,version).content))}
    },
    saveDesign(id,brand,expected,d){
      checkProject(id,brand)
      const design=validate(d)
      const count=last.get(id).n
      if(count!==expected)throw Error('A newer design was saved. Reopen this project.')
      add.run(id,count+1,JSON.stringify(design))
      return {version:count+1,count:count+1,design}
    }
  }
}

export function validPNG(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<33||bytes.length>10000000)throw Error('Export a valid design.')
  const b=Buffer.from(bytes)
  if(b.toString('hex',0,16)!=='89504e470d0a1a0a0000000d49484452'||!sizes.some(([w,h])=>b.readUInt32BE(16)===w&&b.readUInt32BE(20)===h))
    throw Error('Choose a supported design size.')
  return b
}
