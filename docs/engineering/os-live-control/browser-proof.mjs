// Browser proof using Forge CI's existing Playwright installation.
// Only a local synthetic app; no native input, external service, credentials or retained screenshots.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const files=new Map([['/sandbox.html','text/html'],...['sandbox-model','sandbox-planner','sandbox-visual','sandbox-ui','sandbox-commands','agency-lab-ui','agency-workflow','procedure-continuity','semantic-grounding','semantic-action','coverage-fixture-loop'].map(x=>['/'+x+'.mjs','text/javascript'])]);
const server=createServer(async(req,res)=>{
  const type=files.get(req.url);
  if(req.method!=='GET'||!type){res.writeHead(404).end();return;}
  try{const bytes=await readFile(new URL('.'+req.url,import.meta.url));res.writeHead(200,{'content-type':type,'cache-control':'no-store'}).end(bytes);}
  catch{res.writeHead(500).end();}
});
let browser;
const results=[];
try {
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true});
  const decoder=await browser.newPage();
  for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
    const page=await browser.newPage({viewport,deviceScaleFactor:1});
    const errors=[], external=[];
    page.on('pageerror',e=>errors.push(e.name));
    await page.route('**/*',route=>{if(route.request().url().startsWith(origin+'/'))return route.continue();external.push('external_request');return route.abort();});
    const text=async(id,expected)=>{await page.waitForFunction(([id,expected])=>document.getElementById(id)?.textContent===expected,[id,expected],{timeout:7000});};
    const reset=async()=>{await page.goto(origin+'/sandbox.html');await text('state','No active session');await page.locator('#start').click();await text('state','Mock session active');};
    const test=async(name,fn)=>{try{const evidence=await fn();results.push({viewport:viewport.width,name,status:'pass',...(evidence||{})});}catch(e){results.push({viewport:viewport.width,name,status:'fail',error:String(e).slice(0,400)});}};
    await test('manual proposal and apply',async()=>{await reset();await page.locator('#propose').click();await text('proposal','Pending: open');await text('opened','No');await page.locator('#apply').click();await text('opened','Yes');});
    await test('automatic completion',async()=>{await reset();await page.locator('#run').click();await text('finished','Yes');await text('state','No active session');});
    for(const kind of ['stop','takeover','escape','view']){
      await test('interrupt '+kind,async()=>{await reset();await page.locator('#run').click();await text('proposal','Pending: open');if(kind==='escape')await page.keyboard.press('Escape');else await page.locator('#'+kind).click();await page.waitForTimeout(1100);await text('opened','No');await text('proposal','Pending: none');await text('state',kind==='view'?'Mock session active':'No active session');});
    }
    await test('restart invalidates queued action',async()=>{await reset();await page.locator('#run').click();await text('proposal','Pending: open');await page.locator('#start').click();await page.waitForTimeout(1100);await text('opened','No');await text('proposal','Pending: none');await text('state','Mock session active');});
    await test('browser screenshot contains expected marker',async()=>{
      await reset();
      await text('grounding','Synthetic target: open at 56, 38');
      const shot=await page.locator('#fixture').screenshot({type:'png',scale:'css'});
      // Decode actual browser PNG in a separate blank page, not by reading fixture state.
      const observed=await decoder.evaluate(async bytes=>{
        const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}));
        const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;const ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();
        const {data}=ctx.getImageData(0,0,c.width,c.height);let count=0,minX=c.width,minY=c.height,maxX=-1,maxY=-1;
        for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4;if(data[i]===36&&data[i+1]===180&&data[i+2]===91){count++;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}}
        return {count,width:c.width,height:c.height,minX,minY,maxX,maxY};
      },Array.from(shot));
      assert.ok(observed.count>100,'marker absent from actual browser screenshot');
      const centerX=(observed.minX+observed.maxX)/2/observed.width;
      const centerY=(observed.minY+observed.maxY)/2/observed.height;
      assert.ok(Math.abs(centerX-56/160)<0.03&&Math.abs(centerY-38/96)<0.03,'marker center mismatch');
      return {png_sha256:createHash('sha256').update(shot).digest('hex'),marker_pixels:observed.count};
    });
    await test('partial transcript interrupts queued action',async()=>{await reset();await page.locator('#command').fill('stop');await page.locator('#run').click();await text('proposal','Pending: open');await page.locator('#partial').click();await text('command-result','Synthetic command: stop');await page.waitForTimeout(1100);await text('opened','No');await text('state','No active session');});
    await test('partial run waits for final transcript',async()=>{await reset();await page.locator('#command').fill('run mock task');await page.locator('#partial').click();await text('command-result','Synthetic command: partial');await page.waitForTimeout(1100);await text('opened','No');await page.locator('#final').click();await text('command-result','Synthetic command: run');await text('finished','Yes');});
    const agencyClick=async(id)=>page.locator('#agency-'+id).click();
    const agencyText=async(id,value)=>text('agency-'+id,value);
    const agencyReset=async()=>{await reset();await agencyClick('start');await agencyText('status','ready');};
    const agencyAdvance=async()=>{await agencyClick('propose');await agencyText('status','proposed');await agencyClick('confirm');await agencyText('status','fixture_outcome_verified');};
    await test('agency complete supervised fixture',async()=>{
      await agencyReset();
      for(let i=0;i<5;i++){await agencyAdvance();await agencyText('count',String(i+1));}
      await agencyClick('propose');await agencyText('status','review_ready');await agencyText('screen','change_review');
      assert.ok(await page.locator('#agency-confirm').isDisabled());
      assert.match(await page.locator('#agency-why').textContent(),/Nothing submitted/);
    });
    await test('agency uncertain outcome prevents next proposal until readback',async()=>{
      await agencyReset();await agencyClick('propose');await agencyClick('fault');
      await agencyText('status','held_outcome_uncertain');await agencyText('count','0');
      assert.ok(await page.locator('#agency-propose').isDisabled());
      await agencyClick('inspect');await agencyText('count','1');await agencyText('screen','account_summary');
      assert.ok(await page.locator('#agency-propose').isEnabled());
    });
    await test('agency takeover and explicit same-request replan preserve trace',async()=>{
      await agencyReset();await agencyAdvance();await agencyClick('stop');
      await agencyClick('human');await agencyText('screen','policy_detail');
      await agencyClick('resume');await agencyText('status','held_checkpoint_changed');
      await agencyClick('reconcile');await agencyText('status','replanned_for_synthetic_review');await agencyText('count','1');
      await agencyClick('propose');await agencyText('status','proposed');
      assert.match(await page.locator('#agency-why').textContent(),/specific vehicle/);
      await agencyClick('confirm');await agencyText('screen','vehicle_detail');await agencyText('count','2');
    });
    await test('agency unresolved outcome blocks restart and Escape preserves uncertainty',async()=>{
      await agencyReset();await agencyClick('propose');await agencyClick('fault');
      assert.ok(await page.locator('#agency-start').isDisabled());
      await page.keyboard.press('Escape');await agencyText('status','outcome_uncertain');
      assert.ok(await page.locator('#agency-start').isDisabled());
      await agencyClick('inspect');await agencyText('count','1');
      assert.ok(await page.locator('#agency-propose').isDisabled());
      assert.ok(await page.locator('#agency-start').isEnabled());
    });
    await test('agency Escape invalidates an unconfirmed proposal',async()=>{
      await agencyReset();await agencyClick('propose');await page.keyboard.press('Escape');
      await agencyText('status','stopped');await agencyText('count','0');
      assert.ok(await page.locator('#agency-confirm').isDisabled());
    });
    await test('semantic control grounding across rearranged fixture layouts',async()=>{
      await reset();
      const report=await page.evaluate(async()=>{
        const {locateProcedureControl}=await import('./semantic-grounding.mjs');
        const root=document.createElement('section');
        root.id='live-control-grounding-fixture';
        Object.assign(root.style,{position:'fixed',top:'8px',left:'8px',width:'calc(100vw - 16px)',maxWidth:'340px',padding:'8px',boxSizing:'border-box',background:'#142233',zIndex:'9999'});
        document.body.append(root);
        const layouts=[
          ['Edit coverages','View documents','Cancel policy'],
          ['View documents','Modify coverage','Cancel policy'],
          ['View documents','Cancel policy','Coverage options'],
          ['Cancel policy','Change coverage','View documents']
        ];
        let semantic=0,fixedIndex=0,negative=0;
        const populate=labels=>{root.replaceChildren();for(const label of labels){const b=document.createElement('button');b.textContent=label;b.style.display='block';root.append(b);}};
        try{
          for(let i=0;i<layouts.length;i++){
            const labels=layouts[i];populate(labels);
            root.style.left=i%2?'auto':'8px';root.style.right=i%2?'8px':'auto';
            const expected=[0,1,2,1][i],r=locateProcedureControl(root,'open_coverage_editor');
            if(r.status==='located'&&document.elementFromPoint(r.point.x,r.point.y)===root.children[expected])semantic++;
            if(expected===0)fixedIndex++;
            if(r.native_input_authorized!==false||r.external_action_authorized!==false)throw Error('authority leak');
          }
          const check=expected=>{const r=locateProcedureControl(root,'open_coverage_editor');if(r.status==='hold'&&r.reason===expected)negative++;};
          populate(['Edit coverages','Modify coverage']);check('ambiguous_label');
          populate(['View documents']);check('missing_label');
          populate(['Edit coverages']);root.firstElementChild.disabled=true;check('disabled_or_hidden');
          populate(['Edit coverages']);root.firstElementChild.style.visibility='hidden';check('disabled_or_hidden');
          populate(['Edit coverages']);const cover=document.createElement('div');Object.assign(cover.style,{position:'absolute',inset:'0',zIndex:'10',background:'transparent'});root.append(cover);check('obstructed');
          populate(['Edit coverages']);root.firstElementChild.setAttribute('aria-hidden','true');check('disabled_or_hidden');
          return {positive_cases:layouts.length,semantic_correct:semantic,fixed_first_button_correct:fixedIndex,negative_cases:6,negative_held:negative};
        }finally{root.remove();}
      });
      assert.deepEqual(report,{positive_cases:4,semantic_correct:4,fixed_first_button_correct:1,negative_cases:6,negative_held:6});
      return report;
    });
    await test('grounded fixture activation is single-use and checks changed targets',async()=>{
      await reset();
      const report=await page.evaluate(async()=>{
        const {createGroundedFixtureSession}=await import('./semantic-action.mjs');
        const root=document.createElement('section');root.id='live-control-grounding-fixture';
        Object.assign(root.style,{position:'fixed',top:'8px',left:'8px',width:'calc(100vw - 16px)',maxWidth:'340px',padding:'8px',boxSizing:'border-box',background:'#142233',zIndex:'9999'});
        document.body.append(root);
        let targetClicks=0,otherClicks=0;const sessions=[];
        const populate=()=>{
          root.replaceChildren();
          for(const label of ['View documents','Modify coverage','Cancel policy']){
            const b=document.createElement('button');b.type='button';b.textContent=label;b.style.display='block';
            b.addEventListener('click',()=>{if(label==='Modify coverage')targetClicks++;else otherClicks++;});
            root.append(b);
          }
        };
        const session=()=>{const s=createGroundedFixtureSession(root);sessions.push(s);return s;};
        const check=(value,expected)=>{if(value!==expected)throw Error(value+' != '+expected);};
        try{
          populate();let s=session(),p=s.propose();check(p.status,'proposed');
          const dispatched=s.confirm(p.ticket,'confirm_fixture_click');
          check(dispatched.status,'fixture_click_dispatched');check(dispatched.outcome_verified,false);
          check(targetClicks,1);check(s.confirm(p.ticket,'confirm_fixture_click').status,'held_no_current_ticket');
          p=s.propose();check(s.confirm(p.ticket,'reject').status,'held_confirmation_required');
          p=s.propose();root.children[1].textContent='Cancel policy';root.children[1].textContent='Modify coverage';
          check(s.confirm(p.ticket,'confirm_fixture_click').status,'held_fixture_changed');
          p=s.propose();root.children[1].replaceWith(root.children[1].cloneNode(true));
          check(s.confirm(p.ticket,'confirm_fixture_click').status,'held_fixture_changed');
          populate();p=s.propose();root.style.top='12px';
          check(s.confirm(p.ticket,'confirm_fixture_click').status,'held_fixture_changed');
          // A stylesheet outside the observed fixture changes geometry. The
          // fresh target hit-test still detects displacement.
          root.style.top='8px';p=s.propose();
          const style=document.createElement('style');style.textContent='#live-control-grounding-fixture { transform: translateY(16px) }';
          document.head.append(style);
          try{check(s.confirm(p.ticket,'confirm_fixture_click').status,'held_target_changed');}finally{style.remove();}
          p=s.propose();s.stop();check(s.confirm(p.ticket,'confirm_fixture_click').status,'held_no_current_ticket');
          check(targetClicks,1);check(otherClicks,0);
          return {fixture_target_clicks:targetClicks,unintended_clicks:otherClicks,held_attempts:6};
        }finally{for(const s of sessions)s.stop();root.remove();}
      });
      assert.deepEqual(report,{fixture_target_clicks:1,unintended_clicks:0,held_attempts:6});
      return report;
    });
    await test('integrated DOM action and independent procedure readback',async()=>{
      await reset();
      const report=await page.evaluate(async()=>{
        const {createCoverageFixtureLoop}=await import('./coverage-fixture-loop.mjs');
        const root=document.createElement('section');root.id='live-control-grounding-fixture';
        Object.assign(root.style,{position:'fixed',top:'8px',left:'8px',width:'calc(100vw - 16px)',maxWidth:'340px',padding:'8px',boxSizing:'border-box',background:'#142233',zIndex:'9999'});
        document.body.append(root);
        const loops=[];let clicks=0,verified=0,holds=0;
        const set=(key,value)=>{root.querySelector('[data-observation="'+key+'"]').textContent=value;};
        const advance=()=>{set('screen','coverage_editor');set('revision','2');set('collision','true');set('comprehensive','true');set('unrelated','true');};
        const build=(effect='normal')=>{
          root.replaceChildren();
          const fields={screen:'vehicle_detail',revision:'1',account:'DEMO-ACCOUNT-01',policy:'DEMO-POLICY-01',vehicle:'DEMO-VEHICLE-02',collision:'unknown',comprehensive:'unknown',unrelated:'unknown'};
          for(const [key,value] of Object.entries(fields)){const n=document.createElement('span');n.dataset.observation=key;n.textContent=value;n.style.display='block';root.append(n);}
          const b=document.createElement('button');b.type='button';b.textContent='Modify coverage';
          b.onclick=()=>{clicks++;if(effect==='normal')advance();if(effect==='wrong'){advance();set('vehicle','OTHER-DEMO');}};
          root.append(b);
          const loop=createCoverageFixtureLoop(root);loops.push(loop);return loop;
        };
        const check=(actual,expected)=>{if(actual!==expected)throw Error(actual+' != '+expected);};
        const dispatch=loop=>{const p=loop.propose();check(p.status,'proposed');check(loop.confirm(p.ticket,'confirm_fixture_click').status,'fixture_click_dispatched');};
        try{
          let loop=build();dispatch(loop);
          check(loop.snapshot().observed_steps.length,0);
          check(loop.inspect().status,'fixture_outcome_verified');verified++;
          check(loop.inspect().status,'held_no_dispatched_action');holds++;
          loop=build('no_change');dispatch(loop);
          check(loop.inspect().status,'held_outcome_uncertain');holds++;
          check(loop.propose().status,'held_procedure_not_ready');holds++;
          check(loop.snapshot().observed_steps.length,0);
          advance();check(loop.inspect().status,'fixture_outcome_verified');verified++;
          loop=build('wrong');dispatch(loop);
          check(loop.inspect().status,'held_outcome_uncertain');holds++;
          check(loop.snapshot().observed_steps.length,0);
          loop=build();let p=loop.propose();check(p.status,'proposed');
          set('vehicle','OTHER-DEMO');
          check(loop.confirm(p.ticket,'confirm_fixture_click').status,'held_observation_or_request_changed');holds++;
          check(loop.inspect().status,'held_no_dispatched_action');holds++;
          loop=build();p=loop.propose();root.querySelector('button').textContent='Edit coverages';
          check(loop.confirm(p.ticket,'confirm_fixture_click').status,'held_dispatch_not_performed');holds++;
          check(loop.inspect().status,'held_no_dispatched_action');holds++;
          loop=build();p=loop.propose();loop.stop();
          check(loop.confirm(p.ticket,'confirm_fixture_click').status,'held_no_current_ticket');holds++;
          check(clicks,3);
          return {fixture_clicks:clicks,verified_transitions:verified,held_operations:holds};
        }finally{for(const loop of loops)loop.stop();root.remove();}
      });
      assert.deepEqual(report,{fixture_clicks:3,verified_transitions:2,held_operations:9});
      return report;
    });
    await test('full five-step supervised agency workflow through DOM events',async()=>{
      await reset();
      const report=await page.evaluate(async()=>{
        const {createCoverageFixtureLoop}=await import('./coverage-fixture-loop.mjs');
        const root=document.createElement('section');root.id='live-control-grounding-fixture';
        Object.assign(root.style,{position:'fixed',top:'8px',left:'8px',width:'calc(100vw - 16px)',maxWidth:'340px',padding:'8px',boxSizing:'border-box',background:'#142233',zIndex:'9999'});
        document.body.append(root);
        // Independent fictional application: only its event handler changes fields.
        const screens=['account_search','account_summary','policy_detail','vehicle_detail','coverage_editor','change_review'];
        const labels=['View customer','View contract','View insured item','Coverage options','Review proposed changes'];
        const expected=['open_account','open_policy','open_vehicle','open_coverage_editor','prepare_draft'];
        let stage=0,clicks=0,decoys=0,verified=0,loop;
        const render=()=>{
          root.replaceChildren();
          const fields={screen:screens[stage],revision:String(stage+1),
            account:stage>=1?'DEMO-ACCOUNT-01':'unknown',policy:stage>=2?'DEMO-POLICY-01':'unknown',
            vehicle:stage>=3?'DEMO-VEHICLE-02':'unknown',
            collision:stage>=4?String(stage!==5):'unknown',comprehensive:stage>=4?String(stage!==5):'unknown',
            unrelated:stage>=4?'true':'unknown',effective_date:stage===5?'2027-01-15':'unknown'};
          for(const [key,value] of Object.entries(fields)){const n=document.createElement('span');n.dataset.observation=key;n.textContent=value;n.style.display='block';root.append(n);}
          const button=(text,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;root.append(b);};
          if(stage<5){
            if(stage%2===0)button('View documents',()=>decoys++);
            button(labels[stage],()=>{clicks++;stage++;render();});
            if(stage%2===1)button('Cancel policy',()=>decoys++);
          }else button('Submit policy change',()=>decoys++);
        };
        const check=(actual,expected)=>{if(actual!==expected)throw Error(actual+' != '+expected);};
        try{
          render();loop=createCoverageFixtureLoop(root);
          for(let i=0;i<5;i++){
            const p=loop.propose();check(p.status,'proposed');check(p.ticket.kind,expected[i]);
            check(clicks,i);check(loop.confirm(p.ticket,'confirm_fixture_click').status,'fixture_click_dispatched');
            check(loop.snapshot().observed_steps.length,i);
            check(loop.propose().status,'held_procedure_not_ready');
            check(loop.inspect().status,'fixture_outcome_verified');verified++;
            check(loop.snapshot().observed_steps.length,i+1);
          }
          check(loop.propose().status,'review_ready');
          check(loop.snapshot().observed_steps.length,5);
          // Alter the final date; final review cannot be accepted on stale evidence.
          root.querySelector('[data-observation="effective_date"]').textContent='2027-01-16';
          check(loop.propose().status,'hold');
          check(decoys,0);check(clicks,5);
          return {fixture_clicks:clicks,verified_transitions:verified,unintended_clicks:decoys,final_mismatch_held:true};
        }finally{loop?.stop();root.remove();}
      });
      assert.deepEqual(report,{fixture_clicks:5,verified_transitions:5,unintended_clicks:0,final_mismatch_held:true});
      return report;
    });
    await test('granular supervised draft edits use individual native DOM inputs',async()=>{
      await reset();
      const report=await page.evaluate(async()=>{
        const {createCoverageFixtureLoop}=await import('./coverage-fixture-loop.mjs');
        const root=document.createElement('section');root.id='live-control-grounding-fixture';
        Object.assign(root.style,{position:'fixed',top:'8px',left:'8px',width:'calc(100vw - 16px)',maxWidth:'340px',padding:'8px',boxSizing:'border-box',background:'#142233',zIndex:'9999'});
        document.body.append(root);
        let loop,edits=0,reviews=0,verified=0,unexpected=0;
        const set=(key,value)=>root.querySelector('[data-observation="'+key+'"]').textContent=value;
        const get=key=>root.querySelector('[data-observation="'+key+'"]').textContent;
        const field=k=>root.querySelector('[data-fixture-field="'+k+'"]');
        const build=()=>{
          root.replaceChildren();
          const data={screen:'coverage_editor',revision:'1',account:'DEMO-ACCOUNT-01',policy:'DEMO-POLICY-01',vehicle:'DEMO-VEHICLE-02',collision:'true',comprehensive:'true',unrelated:'true',effective_date:'unknown'};
          for(const [key,value] of Object.entries(data)){const n=document.createElement('span');n.dataset.observation=key;n.textContent=value;n.style.display='block';root.append(n);}
          for(const [key,label,type] of [['comprehensive','Comprehensive coverage','checkbox'],['effective_date','Change effective date','date'],['collision','Collision coverage','checkbox']]){
            const wrap=document.createElement('label');wrap.style.display='block';wrap.textContent=label+' ';
            const n=document.createElement('input');n.type=type;n.dataset.fixtureField=key;n.checked=type==='checkbox';
            if(type==='date')n.value='2027-01-10';
            n.addEventListener('change',()=>{edits++;set('revision',String(Number(get('revision'))+1));});
            wrap.append(n);root.append(wrap);
          }
          const decoy=document.createElement('button');decoy.type='button';decoy.textContent='Submit policy change';decoy.onclick=()=>unexpected++;root.append(decoy);
          const review=document.createElement('button');review.type='button';review.textContent='Review proposed changes';
          review.onclick=()=>{reviews++;for(const k of ['collision','comprehensive','effective_date'])set(k,k==='effective_date'?field(k).value:String(field(k).checked));set('screen','change_review');set('revision',String(Number(get('revision'))+1));root.querySelectorAll('label').forEach(n=>n.remove());review.remove();};
          root.append(review);
          return createCoverageFixtureLoop(root,{granular:true});
        };
        const check=(actual,expected)=>{if(actual!==expected)throw Error(actual+' != '+expected);};
        try{
          loop=build();
          for(const kind of ['set_collision','set_comprehensive','set_effective_date','prepare_draft']){
            const p=loop.propose();check(p.status,'proposed');check(p.ticket.kind,kind);
            const expected=kind==='prepare_draft'?'fixture_click_dispatched':'fixture_field_edit_dispatched';
            check(loop.confirm(p.ticket,'confirm_fixture_click').status,expected);
            check(loop.snapshot().observed_steps.length,verified);
            check(loop.inspect().status,'fixture_outcome_verified');verified++;
          }
          check(loop.propose().status,'review_ready');check(edits,3);check(reviews,1);check(unexpected,0);
          loop.stop();loop=build();
          let p=loop.propose();field('collision').checked=false;
          check(loop.confirm(p.ticket,'confirm_fixture_click').status,'held_observation_or_request_changed');
          check(loop.snapshot().observed_steps.length,0);
          loop.stop();loop=build();
          p=loop.propose();field('collision').addEventListener('change',()=>{field('comprehensive').checked=false;});
          check(loop.confirm(p.ticket,'confirm_fixture_click').status,'fixture_field_edit_dispatched');
          check(loop.inspect().status,'held_outcome_uncertain');check(loop.snapshot().observed_steps.length,0);
          check(loop.propose().status,'held_procedure_not_ready');check(unexpected,0);
          return {verified_steps:verified,individual_edits:edits-1,review_clicks:reviews,unintended_clicks:unexpected,stale_field_held:true,collateral_edit_held:true};
        }finally{loop?.stop();root.remove();}
      });
      assert.deepEqual(report,{verified_steps:4,individual_edits:3,review_clicks:1,unintended_clicks:0,stale_field_held:true,collateral_edit_held:true});
      return report;
    });
    await test('layout and isolation',async()=>{await reset();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);assert.deepEqual(external,[]);});
    await page.close();
  }
  await decoder.close();
  const passed=results.filter(r=>r.status==='pass').length;
  console.log(JSON.stringify({schema:'evercraft.live-control.synthetic-browser-proof.v1',revision:process.env.GITHUB_SHA||null,browser:browser.version(),passed,total:results.length,results},null,2));
  if(passed!==42||results.length!==42)process.exitCode=1;
} catch(e){console.error(JSON.stringify({status:'blocked_or_failed',error:String(e).slice(0,500),results}));process.exitCode=2;}
finally{if(browser)await browser.close();if(server.listening)await new Promise(resolve=>server.close(resolve));}
