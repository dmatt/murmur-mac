'use strict'
const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('murmur',{
  action:(name,value)=>ipcRenderer.send('action',name,value),
  init:()=>ipcRenderer.invoke('init'),
  segment:(name,epoch,pixels)=>ipcRenderer.send('segment',name,epoch,pixels),
  listen:callback=>ipcRenderer.on('update',(_,state)=>callback(state))
})
