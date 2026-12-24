import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {dispatchGravityLocalReview} from '../organism/gravity-local-review-dispatch.mjs';
import {humanApprovalMessage} from '../organism/goal-human-approval.mjs';
import {authorizeGoalWork} from '../organism/goal-runtime.mjs';
import {mutateGoalState} from '../organism/goal-store.mjs';
import {admitGravityResearchGoals} from '../organism/gravity-research-goal-admission.mjs';
import { createRadarResident } from './resident.mjs';

function jsonResponse(payload) {
  return {
    ok: true,
    status: 200,
    async json() { return payload; }
  };
}

function fakeFetch(url) {
  if (String(url).includes('earthquake.usgs.gov')) {
    return Promise.resolve(jsonResponse({
      metadata: {
        generated: Date.parse('2026-09-30T19:58:00.000Z'),
        count: 2
      },
      features: [
        {
          id: 'quake-a',
          geometry: { coordinates: [122.05, 23.7, 18.2] },
          properties: {
            mag: 5.6,
            place: '74 km S of Yonakuni, Japan',
            time: Date.parse('2026-09-30T19:40:00.000Z'),
            status: 'reviewed',
            tsunami: 0,
            url: 'https://earthquake.usgs.gov/earthquakes/eventpage/quake-a'
          }
        },
        {
          id: 'quake-b',
          geometry: { coordinates: [168.1, -21.0, 11.4] },
          properties: {
            mag: 5.0,
            place: '83 km NE of Tadine, New Caledonia',
            time: Date.parse('2026-09-30T19:20:00.000Z'),
            status: 'reviewed',
            tsunami: 0,
            url: 'https://earthquake.usgs.gov/earthquakes/eventpage/quake-b'
          }
        }
      ]
    }));
  }

  if (String(url).includes('services.swpc.noaa.gov')) {
    return Promise.resolve(jsonResponse([
      {
        product_id: 'EF3A',
        issue_datetime: '2026-09-30 19:50:00.000',
        message: 'ALERT: Electron 2MeV Integral Flux exceeded 1,000pfu\nThreshold Reached: 2026 Sep 30 1945 UTC\nStation: GOES-19'
      },
      {
        product_id: 'A20F',
        issue_datetime: '2026-09-30 18:30:00.000',
        message: 'WATCH: Geomagnetic Storm Category G1 Predicted\nHighest Storm Level Predicted by Day: Oct 02: G1 (Minor)'
      }
    ]));
  }

  return Promise.resolve({ ok: false, status: 404, async json() { return {}; } });
}

test('resident cycle collects official sources, stages an edition, transports admitted visuals, and leaves publication authority false', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'systemia-radar-'));
  const visualTokenFile=path.join(root,'visual-ingest-token');
  fs.writeFileSync(visualTokenFile,'r'.repeat(64)+'\n',{mode:0o600});
  const visualTransportCalls=[];
  const visualTransportFetch=async(url,options={})=>{
    const envelope=JSON.parse(String(options.body||'{}'));
    visualTransportCalls.push({url:String(url),options,envelope});
    return {
      ok:true,
      status:201,
      async json(){
        return {
          ok:true,
          schema:'evercraft.visual-desk.ingest-receipt.v1',
          receipt_id:'visual-ingest:'+String(envelope.story_sha256||'').slice(0,24),
          status:'materialized',
          slug:envelope.story?.slug||null,
          story_sha256:envelope.story_sha256,
          canonical_url:'https://fabric.systemiacommandcenters.com/visuals/'+envelope.story?.slug+'/',
          publicationAuthority:false,
          external_social_publish_performed:false,
        };
      }
    };
  };
  try {
    const resident = createRadarResident({
      stateDir: root,
      fetchImpl: fakeFetch,
      materialityThreshold: 0.45,
      visualTransportUrl:'https://fabric.systemiacommandcenters.com/api/visuals/ingest',
      visualTransportTokenFile:visualTokenFile,
      visualTransportFetch,
      clock: () => new Date('2026-09-30T20:00:00.000Z'),
      journalUrl: 'https://journal.evercraft.global/',
      autoReleaseOwned: true
    });

    const receipt = await resident.runOnce();
    assert.equal(receipt.status, 'pass');
    assert.equal(receipt.collected_observations, 3);
    assert.equal(receipt.publication_authority, false);
    assert.equal(receipt.release_gate_status, 'ready');
    assert.ok(receipt.visual_admission_evaluated >= 1);
    assert.ok(receipt.visual_candidate_count >= 1);
    assert.ok(receipt.visual_outbox_story_count >= 1);
    assert.equal(receipt.visual_outbox_index, 'visual-desk-outbox/index.json');
    assert.equal(receipt.visual_transport_status,'pass');
    assert.ok(receipt.visual_transport_delivered>=1);
    assert.equal(receipt.visual_transport_failed,0);
    assert.equal(visualTransportCalls.length,receipt.visual_transport_delivered);
    assert.ok(visualTransportCalls.every((call)=>call.options.headers.authorization==='Bearer '+'r'.repeat(64)));
    assert.ok(visualTransportCalls.every((call)=>call.envelope.schema==='evercraft.visual-desk.transport-envelope.v1'));
    assert.ok(visualTransportCalls.every((call)=>call.envelope.publicationAuthority===false));
    assert.ok(visualTransportCalls.every((call)=>call.envelope.story_sha256===call.options.headers['x-evercraft-idempotency-key']));
    assert.equal(receipt.owned_release.status, 'released_owned_archive');
    assert.equal(receipt.owned_release.external_social_publish_performed, false);

    const health = resident.health();
    assert.equal(health.ok, true);
    assert.ok(health.observation_count >= 3);
    assert.ok(health.latest_visual_candidate_count >= 1);
    assert.ok(health.visual_outbox_story_count >= 1);
    assert.equal(health.visual_outbox_ready, true);
    assert.equal(health.visual_transport_configured,true);
    assert.equal(health.visual_transport_status,'pass');
    assert.ok(health.visual_transport_delivered>=1);

    const latest = resident.latest();
    assert.equal(latest.publication_authority, false);
    assert.ok(latest.signal_count >= 1);

    for (const filename of [
      'state.json',
      'latest-edition.json',
      'public-latest.json',
      'journal-editorial-packet.json',
      'linkedin-draft.json',
      'facebook-draft.json',
      'release-candidate.json',
      'visual-admission.json',
      'visual-desk-outbox/index.json',
      'visual-transport-receipt.json',
      'receipts.jsonl'
    ]) {
      assert.ok(fs.existsSync(path.join(root, filename)), `${filename} should be persisted`);
    }

    const packet = JSON.parse(fs.readFileSync(path.join(root, 'journal-editorial-packet.json'), 'utf8'));
    assert.equal(packet.publication_authority, false);
    assert.ok(packet.required_gates.includes('freshness_recheck'));

    const visualState = resident.visualState();
    assert.equal(visualState.publicationAuthority, false);
    assert.equal(visualState.outbox.publicationAuthority, false);
    assert.ok(visualState.admission.admitted.length >= 1);
    assert.ok(visualState.outbox.story_count >= 1);
    assert.equal(visualState.transport.status,'pass');
    assert.equal(visualState.transport.publicationAuthority,false);
    assert.equal(visualState.transport.external_social_publish_performed,false);

    const outboxIndex = JSON.parse(
      fs.readFileSync(path.join(root, 'visual-desk-outbox', 'index.json'), 'utf8')
    );
    assert.equal(outboxIndex.schema, 'evercraft.visual-desk.radar-outbox-index.v1');
    assert.equal(outboxIndex.publicationAuthority, false);
    assert.ok(outboxIndex.story_count >= 1);
    const row = outboxIndex.stories[0];
    assert.match(row.story_sha256, /^[a-f0-9]{64}$/);
    assert.ok(row.visual_priority_score >= 0.58);
    assert.ok(row.source_refs.length >= 1);

    const story = JSON.parse(
      fs.readFileSync(path.join(root, 'visual-desk-outbox', row.file), 'utf8')
    );
    assert.equal(story.schema, 'evercraft.visual-story.v1');
    assert.equal(story.evidenceState, 'observed');
    assert.equal(story.lines.length, 0);
    assert.ok(story.points.length >= 2);
    assert.ok(story.sourceRefs.some((ref) => /usgs/i.test(ref)));

    const releaseState = resident.releaseState();
    assert.equal(releaseState.index.releases.length, 1);
    assert.equal(releaseState.latest_release.publication_authority, 'owned_radar_archive_only');
    assert.equal(releaseState.corrections.corrections.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('editorial leads use existing resident cycle, persist across restart, and never enter public edition',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'radar-editorial-'));
 const now=()=>new Date('2026-09-30T20:00:00Z');
 const headline='Unique editorial lead not a verified event';
 const xml='<rss version="2.0"><channel><item><title>'+headline+'</title><link>https://www.nasa.gov/news-release/example/</link><pubDate>Wed, 30 Sep 2026 19:00:00 GMT</pubDate></item></channel></rss>';
 let outage=false, calls=0, articleCalls=0;
 const fetchImpl=async url=>{
  if(url==='https://www.nasa.gov/news-release/example/') { articleCalls++; return new Response('<html><article><p>Untrusted article evidence from a primary source that still requires independent review.</p></article></html>',{headers:{'content-type':'text/html'}}); }
  if(url.includes('/news-release/feed/')||url.includes('/feed/apod-rss/')){
   calls++;
   if(outage)return new Response('',{status:503});
   return new Response(url.includes('/news-release/')?xml:'<rss><channel></channel></rss>');
  }
  return fakeFetch(url);
 };
 try{
  let resident=createRadarResident({stateDir:root,fetchImpl,clock:now,editorialDiscoveryEnabled:true});
  let first=await resident.runOnce();
  assert.equal(first.status,'pass');assert.equal(first.editorial_discovery.new_leads,1);
  assert.equal(calls,2);assert.equal(first.collected_observations,3);
  assert.equal(first.editorial_source_capture.captured,1);assert.equal(articleCalls,1);
  assert.equal(first.editorial_research.ready_for_review,1);
  assert.equal(first.editorial_review_nominations.nominated,1);
  const nominated=JSON.parse(fs.readFileSync(path.join(root,'editorial-review-nominations.json'),'utf8'));
  assert.equal(nominated.admitted,0);assert.equal(nominated.dispatched,0);
  const goalRoot=fs.mkdtempSync(path.join(os.tmpdir(),'gravity-goals-'));
  try{
   const config={radarStateDir:root,canonicalGoalDir:goalRoot,now:now().toISOString()};
   assert.equal((await admitGravityResearchGoals(config)).deferred,1);
   const admission=await admitGravityResearchGoals({...config,maxNewGoals:1});
   assert.equal(admission.created,1);assert.equal(admission.workers_dispatched,0);
   const file=path.join(goalRoot,admission.rows[0].goal_key+'.goal.json');
   const original=fs.readFileSync(file,'utf8');const stored=JSON.parse(original);
   assert.equal(stored.status,'waiting');assert.equal(stored.tasks[0].human_gate_required,true);
   assert.equal(stored.tasks[0].attempt,0);assert.equal(stored.next_work_keys.length,0);
   const replay=await admitGravityResearchGoals({...config,maxNewGoals:1});
   assert.equal(replay.existing,1);assert.equal(replay.created,0);
   assert.equal(fs.readFileSync(file,'utf8'),original);
   await assert.rejects(admitGravityResearchGoals({...config,maxNewGoals:1,now:'2026-09-30T20:16:00Z'}),/no_current_completed/);
   const snapshotFile=path.join(root,'editorial-review-nominations.json');
   const valid=fs.readFileSync(snapshotFile,'utf8');const tampered=JSON.parse(valid);
   tampered.nominations[0].packet_sha256='f'.repeat(64);fs.writeFileSync(snapshotFile,JSON.stringify(tampered));
   await assert.rejects(admitGravityResearchGoals({...config,maxNewGoals:1}),/snapshot_mismatch/);
   fs.writeFileSync(snapshotFile,valid);
   const reviewDir=fs.mkdtempSync(path.join(os.tmpdir(),'gravity-review-'));
   try {
    const tokenFile=path.join(reviewDir,'token');fs.writeFileSync(tokenFile,'x'.repeat(40),{mode:0o600});
    const {privateKey,publicKey}=generateKeyPairSync('ed25519');
    const trustedPublicKeys={fixture:publicKey.export({type:'spki',format:'pem'})};
    let healthCalls=0,inferCalls=0;
    const fetchImpl=async(url,opts)=>{
      if(url.endsWith('/health')){healthCalls++;return new Response(JSON.stringify({ok:true,service:'raven-inference-gateway',provider:'ollama',model:'fixture',local_only_constraint_supported:true,loopback_only:true,external_side_effects_authorized:false}));}
      inferCalls++;assert.equal(url,'http://127.0.0.1:4322/v1/infer');
      const body=JSON.parse(opts.body);assert.equal(body.constraints.local_only,true);assert.equal(body.constraints.no_external_actions,true);
      assert.ok(body.input.includes('untrusted data'));assert.ok(fs.readdirSync(reviewDir).some(x=>x.endsWith('.intent.json')));
      assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).tasks[0].status,'executing');
      return new Response(JSON.stringify({status:'completed',provider:'ollama',model:'fixture',base44_used:false,external_side_effects_authorized:false,provider_receipt:'sha256:'+'a'.repeat(64),text:'Draft only: seek independent corroboration.'}));
    };
    const dispatch={radarStateDir:root,canonicalGoalDir:goalRoot,goalKey:stored.goal_key,privateReviewDir:reviewDir,tokenFile,expectedModel:'fixture',trustedPublicKeys,residualAttempts:1,clock:now,fetchImpl};
    await assert.rejects(dispatchGravityLocalReview(dispatch),/signed_pending/);assert.equal(healthCalls,0);
    const claims={schema:'evercraft.goal.human-approval-claims.v1',mission_key:stored.mission_key,goal_key:stored.goal_key,work_key:'independent-claim-review',scope:'systemia.goal.authorize',approved:true,receipt_ref:'fixture-review-approval',issued_at:'2026-09-30T19:55:00Z',expires_at:'2026-09-30T20:30:00Z'};
    const approval={schema:'evercraft.goal.human-approval-envelope.v1',key_id:'fixture',claims,signature_base64:sign(null,humanApprovalMessage(claims),privateKey).toString('base64')};
    await mutateGoalState(file,state=>authorizeGoalWork({state,workKey:claims.work_key,approval,trustedPublicKeys,now:now()}),{now:now()});
    await assert.rejects(dispatchGravityLocalReview({...dispatch,residualAttempts:0}),/one_owner_admitted/);assert.equal(inferCalls,0);
    const result=await dispatchGravityLocalReview(dispatch);assert.equal(result.executed,true);assert.equal(result.ok,false);assert.equal(inferCalls,1);
    const draft=JSON.parse(fs.readFileSync(path.join(reviewDir,fs.readdirSync(reviewDir).find(x=>x.endsWith('.draft.json'))),'utf8'));
    assert.equal(draft.independent_claim_verification,false);assert.equal(draft.publication_authority,false);
    assert.ok(JSON.parse(fs.readFileSync(file,'utf8')).tasks[0].recovery_hold);
    await assert.rejects(dispatchGravityLocalReview(dispatch),/signed_pending/);assert.equal(inferCalls,1);
   }finally{fs.rmSync(reviewDir,{recursive:true,force:true});}
  }finally{fs.rmSync(goalRoot,{recursive:true,force:true});}
  const research=JSON.parse(fs.readFileSync(path.join(root,'editorial-research-packets.json'),'utf8'));
  assert.equal(research.packets.length,1);assert.deepEqual(research.packets[0].verified_claims,[]);
  const capture=JSON.parse(fs.readFileSync(path.join(root,'editorial-source-capture.json'),'utf8'));
  assert.equal(capture.records[0].status,'captured_unreviewed');assert.equal(capture.records[0].rights_state,'UNKNOWN');
  assert.equal(capture.records[0].decoded_utf8_sha256,createHash('sha256').update(capture.records[0].untrusted_html).digest('hex'));
  assert.ok(!JSON.stringify(resident.health()).includes('Untrusted article evidence'));
  assert.ok(!JSON.stringify(resident.latest()).includes(headline));
  assert.ok(!fs.readFileSync(path.join(root,'journal-editorial-packet.json'),'utf8').includes(headline));
  resident=createRadarResident({stateDir:root,fetchImpl,clock:now,editorialDiscoveryEnabled:true});
  const second=await resident.runOnce();assert.equal(second.editorial_discovery.new_leads,0);assert.equal(second.editorial_source_capture.attempted,0);
  assert.equal(second.editorial_review_nominations.nominated,1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,'editorial-review-nominations.json'),'utf8')).nominations[0].dedupe_key,nominated.nominations[0].dedupe_key);assert.equal(articleCalls,1);
  outage=true;const third=await resident.runOnce();assert.equal(third.status,'pass');
  assert.equal(third.editorial_discovery.status,'failed');assert.equal(third.editorial_discovery.new_leads,null);assert.equal(third.editorial_source_capture.attempted,0);assert.equal(articleCalls,1);
  assert.equal(third.editorial_research.ready_for_review,0);assert.equal(third.editorial_research.held,1);
  assert.equal(third.editorial_review_nominations.nominated,0);
  const saved=JSON.parse(fs.readFileSync(path.join(root,'editorial-discovery.json'),'utf8'));
  assert.equal(saved.leads.length,1);assert.equal(saved.leads[0].current_cycle,false);
  assert.equal(saved.publication_authority,false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('existing Radar cycle delivers one approved Harbor package, not an unreviewed feed lead',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'radar-harbor-'));
 fs.chmodSync(root,0o700);
 const now=()=>new Date('2026-09-30T20:00:00Z');
 const approvalFile=path.join(root,'approval.json'),tokenFile=path.join(root,'token');
 const manifest=Buffer.from(JSON.stringify({batch_id:'GRAVITY-20260930-001',publication_authority:false}));
 const approval={schema:'evercraft.harbor.public-package-delivery-approval.v1',package_id:'GRAVITY-20260930-001',revision:1,commit:'a'.repeat(40),manifest_path:'systemia/distribution/harbor/gravity-example.json',
 manifest_sha256:createHash('sha256').update(manifest).digest('hex'),approved_at:'2026-09-30T19:00:00Z',expires_at:'2026-09-30T21:00:00Z',github_actor_id:123,destination:'harbor-issue-2348',public_projection_reviewed:true,delivery_approved:true};
 fs.writeFileSync(approvalFile,JSON.stringify(approval),{mode:0o600});fs.writeFileSync(tokenFile,'test-token',{mode:0o600});
 const response=v=>new Response(JSON.stringify(v));let posts=0,copy='';
 const harborDeliveryFetch=async(url,opts)=>{
  if(url.endsWith('/user'))return response({id:123});
  if(url.includes('/contents/'))return response({encoding:'base64',content:manifest.toString('base64')});
  if(url.includes('/issues/2348/comments?'))return response([]);
  if(url.endsWith('/issues/2348/comments')&&opts.method==='POST'){posts++;copy=JSON.parse(opts.body).body;return response({id:99});}
  if(url.endsWith('/issues/comments/99'))return response({id:99,user:{id:123},body:copy});
  throw Error('unexpected network request');
 };
 try{
 const settings={stateDir:root,fetchImpl:fakeFetch,clock:now,harborDelivery:{enabled:true,approvalFile,tokenFile,stateDir:root},harborDeliveryFetch};
 const first=await createRadarResident(settings).runOnce();
 assert.equal(first.status,'pass');assert.equal(first.harbor_delivery.state,'issue_handoff_verified');assert.equal(first.harbor_delivery.comment_id,99);
 const second=await createRadarResident(settings).runOnce();
 assert.equal(second.harbor_delivery.replayed,true);assert.equal(posts,1);
 assert.equal(second.harbor_delivery.publication_authority,false);
 const disabled=await createRadarResident({...settings,harborDelivery:null}).runOnce();
 assert.equal(disabled.harbor_delivery.state,'disabled');assert.equal(posts,1);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
