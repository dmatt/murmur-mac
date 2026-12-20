const $=selector=>document.querySelector(selector)
const all=selector=>document.querySelectorAll(selector)
function menu(open){
  document.querySelector('#nav').classList.toggle('open',open)
  $('#menu').setAttribute('aria-expanded',open)
}
$('#menu').onclick=()=>menu(!$('#nav').classList.contains('open'))
document.addEventListener('keydown',e=>{if(e.key==='Escape')menu(false)})
document.addEventListener('click',e=>{if(!e.target.closest('#menu'))menu(false)})
for(const button of all('[data-download]'))button.onclick=()=>$('#get').showModal()
for(const button of all('[data-practice]'))button.onclick=async()=>{
  const {openPractice}=await import('./practice.mjs')
  if(!$('#practice').open) openPractice()
}
for(const dialog of all('dialog')){
  dialog.querySelector('.dismiss').onclick=()=>dialog.close()
  dialog.onclick=e=>{
    if(e.target!==dialog)return
    const b=dialog.getBoundingClientRect()
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close()
  }
}
const screens=[
 ['setup','English model download'],
 ['ready','Ready to start direct typing'],
 ['result','Example text after a phrase']
]
all('.steps button').forEach((button,i)=>{
  button.onclick=()=>{
    for(const item of all('.steps button'))item.setAttribute('aria-pressed',item===button)
    const shot=$('#example img')
    shot.src='/web/'+screens[i][0]+'.png'
    shot.alt=screens[i][1]
  }
})
