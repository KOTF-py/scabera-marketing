import {restoreBackup} from '../src/backup.mjs'

const args=process.argv.slice(2)
if(args.length!==2){
  console.error('Usage: node scripts/restore-backup.mjs "<absolute snapshot directory>" "<absolute NEW profile directory>"')
  process.exitCode=2
}else{
  try{
    const dest=await restoreBackup(...args)
    console.log('History files copied and checksums verified in '+dest)
    const account=process.platform==='darwin'?'original Mac user account with access to the original Keychain entry':'original Windows account'
    console.log('Open the matching Scabera app on the original computer under the '+account+'.')
    console.log('Pass --user-data-dir pointing to this folder. The app will verify access to the protected history on startup.')
  }catch(error){
    console.error('Restore failed. '+error.message)
    process.exitCode=1
  }
}
