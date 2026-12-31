// Browser DOM grounding experiment for the existing synthetic procedure lab.
// Known vocabulary only. No OCR, vision model, native input or action execution.
const aliases=Object.freeze({
 open_account:Object.freeze(['open account','view customer']),
 open_policy:Object.freeze(['open policy','view contract']),
 open_vehicle:Object.freeze(['open vehicle','view insured item']),
 open_coverage_editor:Object.freeze(['edit coverages','modify coverage','coverage options','change coverage']),
 prepare_draft:Object.freeze(['prepare coverage draft','review proposed changes']),
 set_collision:Object.freeze(['collision','collision coverage']),
 set_comprehensive:Object.freeze(['comprehensive','comprehensive coverage']),
 set_effective_date:Object.freeze(['effective date','change effective date'])
});
const normalize=s=>String(s??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
export function locateProcedureControl(root,kind){
 const base={native_input_authorized:false,external_action_authorized:false,learned_visual_recognition:false};
 const hold=reason=>({...base,status:'hold',reason});
 if(!root||root.id!=='live-control-grounding-fixture'||!root.isConnected||!Object.hasOwn(aliases,kind))return hold('unsupported_scope_or_intent');
 const doc=root.ownerDocument,win=doc.defaultView;
 // Restrict to native buttons inside the isolated fixture. Never read or act on
 // page instructions. Label vocabulary is an explicit reviewed fixture mapping.
 const fieldType=kind==='set_effective_date'?'date':['set_collision','set_comprehensive'].includes(kind)?'checkbox':null;
 const buttons=[...root.querySelectorAll(fieldType?'input[type="'+fieldType+'"]':'button')];
 const label=b=>normalize(fieldType?b.getAttribute('aria-label')??Array.from(b.labels??[]).map(l=>l.textContent).join(' '):b.getAttribute('aria-label')??b.textContent);
 if(buttons.length>32)return hold('control_budget_exceeded');
 const matches=buttons.filter(b=>aliases[kind].includes(label(b)));
 if(matches.length!==1)return hold(matches.length?'ambiguous_label':'missing_label');
 const b=matches[0];
 if(b.readOnly||b.matches(':disabled')||b.closest('[aria-disabled="true"],[inert],[hidden],[aria-hidden="true"]'))return hold('disabled_or_hidden');
 for(let p=b;p;p=p.parentElement){
   const s=win.getComputedStyle(p);
   if(s.display==='none'||s.visibility!=='visible'||Number(s.opacity)===0||s.pointerEvents==='none')return hold('disabled_or_hidden');
 }
 const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
 if(r.width<1||r.height<1||x<0||y<0||x>=win.innerWidth||y>=win.innerHeight)return hold('outside_viewport');
 const top=doc.elementFromPoint(x,y);
 if(!top||!b.contains(top))return hold('obstructed');
 return {...base,status:'located',kind,label:label(b),
   ...(fieldType?{field_type:fieldType,current_value:fieldType==='checkbox'?b.checked:b.value}:{}),
   point:{x,y},requires_fresh_observation_and_confirmation:true};
}
