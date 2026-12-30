// Chromium reports MacIntel on both Apple Silicon and Intel Macs.
// This only controls presentation and keyboard shortcuts.
export const mac=navigator.platform.startsWith('Mac')
export const modifier=mac?'⌘':'Ctrl'
export const device=mac?'Mac':'PC'
export const protection=mac?'The macOS Keychain':'This Windows account'
type Keys=Pick<KeyboardEvent,'metaKey'|'ctrlKey'|'altKey'|'shiftKey'>
export const shortcut=(e:Keys)=>!e.altKey&&(mac?e.metaKey:e.ctrlKey)
// Command-M is the native minimize command.
export const modelsKey=(e:Keys)=>!mac||e.shiftKey
if(mac)document.documentElement.classList.add('mac')
