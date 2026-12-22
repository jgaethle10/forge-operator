import {GENERAL_PROFILE,FIELD_IDS,projectQuote} from "./quote-workflow.mjs";
const root=document.getElementById("quote-workspace");
if(root){
 const dossier=JSON.parse(document.getElementById("dossier-data").textContent);
 const chooser=document.getElementById("quote-system"),file=document.getElementById("quote-profile-file"),output=document.getElementById("quote-output"),status=document.getElementById("quote-status");
 let custom=null,page=0;
 function el(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
 function draw(){
  output.replaceChildren();
  const template=chooser.value==="general"?GENERAL_PROFILE:chooser.value==="custom"?custom:null;
  if(!template){status.textContent=chooser.value==="custom"?"Choose a locally authorized JSON template.":"Select a quote workflow.";return;}
  try{
   const workflow=projectQuote(dossier,template),p=workflow.pages[page];
   status.textContent=workflow.profile+" · "+workflow.version+" · Unverified template; independently confirm against your current quote system.";
   output.append(el("h3","Page "+(page+1)+" of "+workflow.pages.length+": "+p.title));
   const list=el("ol");
   for(const q of p.questions){
    const li=el("li");li.append(el("strong",q.prompt));
    li.append(el("p",q.value===null?"Answer not established":String(q.value)));
    li.append(el("p",q.status.replaceAll("_"," ")));
    if(q.candidates.length&&q.value===null)li.append(el("p","Evidence candidates: "+q.candidates.join(" | ")));
    if(q.source_ref)li.append(el("small","Source: "+q.source_ref+" · "+q.retrieved_at));
    if(q.notes)li.append(el("p",q.notes));
    list.append(li);
   }
   output.append(list);
   for(const [label,delta] of [["Previous page",-1],["Next page",1]]){
    const b=el("button",label);b.type="button";b.disabled=page+delta<0||page+delta>=workflow.pages.length;b.addEventListener("click",()=>{page+=delta;draw();});output.append(b,document.createTextNode(" "));
   }
  }catch{status.textContent="Template invalid. Check question IDs, field keys and page structure.";}
 }
 chooser.addEventListener("change",()=>{page=0;draw();});
 file.addEventListener("change",async()=>{
  custom=null;page=0;chooser.value="custom";
  try{const f=file.files[0];if(!f||f.size>100000)throw Error("file size");custom=JSON.parse(await f.text());draw();}
  catch{output.replaceChildren();status.textContent="Cannot read template. Use a JSON file under 100 KB.";}
 });
 const keys=document.getElementById("quote-field-keys");keys.textContent=FIELD_IDS.join(", ");
 const sample=document.getElementById("quote-profile-example");sample.textContent=JSON.stringify(GENERAL_PROFILE,null,2);
}
