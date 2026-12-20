// Private invitation token lives in the URL fragment only; never in request URLs or storage.
const $=id=>document.getElementById(id);
const form=$('pilot'),status=$('status'),photoStatus=$('photo-status'),send=$('send');
const token=location.hash.slice(1);
if(location.hash)history.replaceState(null,'',location.pathname);
const photos=[];let busy=false,uploading=false,confirmed=false;
let attemptedBody=null;
function message(text,error=false){status.textContent=text;status.dataset.error=String(error)}
function update(){
 const locked=busy||uploading||confirmed||attemptedBody!==null;
 for(const id of ['camera','gallery'])$(id).disabled=locked||photos.length>=3;
 for(const id of ['description','equipment','email','consent'])$(id).disabled=locked;
 send.disabled=busy||uploading||confirmed||photos.length===0;
 $('photos').replaceChildren();
 photos.forEach((photo,i)=>{
  const row=document.createElement('div');row.className='photo';
  const img=document.createElement('img');img.src='data:image/jpeg;base64,'+photo;img.alt='Selected photo '+(i+1);
  const label=document.createElement('span');label.textContent='Photo '+(i+1);
  const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Remove';remove.disabled=locked;
  remove.onclick=()=>{photos.splice(i,1);update()};
  row.append(img,label,remove);$('photos').append(row);
 });
 photoStatus.textContent=photos.length+' of 3 photos added.';
}
async function compress(file){
 if(!file.size||file.size>30*1024*1024)throw Error('size');
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();
  await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url});
  if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>64_000_000)throw Error('dimensions');
  const ratio=Math.min(1,2000/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
  const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('canvas');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for(const q of [.9,.8,.65,.5]){
   const result=canvas.toDataURL('image/jpeg',q);
   if(result.startsWith('data:image/jpeg;base64,')&&result.length<1_398_100)return result.split(',')[1];
  }
  throw Error('size');
 }finally{URL.revokeObjectURL(url)}
}
async function addFiles(files){
 if(busy||uploading||confirmed||attemptedBody!==null)return;
 uploading=true;update();let failed=0;
 const excess=files.length>3-photos.length;
 try{for(const file of files.slice(0,3-photos.length)){
  try{photos.push(await compress(file))}catch{failed++}
 }}finally{
  uploading=false;update();
  if(failed||excess)photoStatus.textContent+=' '+(failed?'Some photos could not be opened. Try a new camera photo or JPEG. ':'')+(excess?'Only three photos are accepted.':'');
 }
}
for(const id of ['camera','gallery']){
 $(id).onclick=()=>$(id+'-input').click();
 $(id+'-input').onchange=event=>{const files=Array.from(event.target.files||[]);event.target.value='';void addFiles(files)};
}
async function init(){
 if(!/^[a-f0-9]{64}$/.test(token)){message('This private invitation is missing or invalid. Ask your FindMyPart contact for a new link.',true);return}
 try{
  const response=await fetch('/api/findmypart/readiness',{credentials:'omit',cache:'no-store',headers:{'x-fmp-pilot-token':token},signal:AbortSignal.timeout(7000)});
  const data=await response.json();
  if(!response.ok||data.intake_available!==true||data.pilot_intake_available!==true)throw Error('not_ready');
  message('Your private invitation is ready.');form.hidden=false;update();
 }catch{message('This invitation is not ready or has expired. Please contact FindMyPart before sending any details.',true)}
}
form.addEventListener('submit',async event=>{
 event.preventDefault();
 if(busy||uploading||confirmed)return;
 if(!attemptedBody){
  if(!form.reportValidity()||!photos.length)return;
  attemptedBody=JSON.stringify({part_description:$('description').value.trim(),equipment_context:$('equipment').value.trim()||'Unknown fixture',email:$('email').value.trim(),consent:true,photo_consent:true,photos:[...photos]});
 }
 busy=true;update();message('Sending your repair request securely…');
 try{
  const response=await fetch('/api/findmypart/inquiry',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',headers:{'content-type':'application/json','x-fmp-pilot-token':token},body:attemptedBody,signal:AbortSignal.timeout(35000)});
  const data=await response.json();
  if(response.ok&&data.received===true&&data.research_fee_cents===0&&/^FMP-[A-F0-9]{24}$/.test(data.reference)){
   confirmed=true;attemptedBody=null;photos.length=0;form.reset();form.hidden=true;$('reference').textContent=data.reference;$('success').hidden=false;message('Your request has been received.');return;
  }
  if(response.status===422||response.status===413){attemptedBody=null;message('The request could not be accepted. Check your details and try new, clear photos.',true)}
  else if(response.status===403||response.status===409){confirmed=true;message('This invitation is no longer available for a new request. Contact FindMyPart for help.',true)}
  else message('We could not confirm receipt. Retry the same request; do not close this page yet.',true);
 }catch{message('We could not confirm receipt. Retry the same request; do not close this page yet.',true)}
 finally{busy=false;update()}
});
void init();
