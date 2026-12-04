import React, {useState} from 'react';
import ForgeReconciler, {Text, Heading, Button, Stack, SectionMessage} from '@forge/react';
import {view, requestJira} from '@forge/bridge';
import {inspectDependencyGraph} from './graph.mjs';

function App() {
  const [result,setResult]=useState(null);
  const [busy,setBusy]=useState(false);
  async function review(){
    if(busy)return;
    setBusy(true);setResult(null);
    try {
      const ctx=await view.getContext();
      const key=ctx?.extension?.issue?.key;
      const outcome=await inspectDependencyGraph(key,path=>requestJira(path));
      setResult(outcome);
    } catch {
      setResult({state:'unavailable',blockers:[],cycles:[],unknown:['Review could not be completed'],reads:0});
    } finally {setBusy(false);}
  }
  const titles={blocked:'Blockers found',incomplete:'Review incomplete',unavailable:'Review unavailable',done_no_visible_blockers:'Done; no visible blockers',open_no_visible_blockers:'Open; no visible blockers'};
  return <Stack space="space.200">
    <Heading size="medium">Evidence Review</Heading>
    <Text>Read-only review of visible upstream dependencies and subtasks. Not a release approval.</Text>
    <Button appearance="primary" onClick={review} isDisabled={busy}>{busy?'Reviewing…':'Review dependencies'}</Button>
    {result&&<SectionMessage title={titles[result.state]||'Review unavailable'} appearance={result.state==='blocked'?'warning':'information'}>
      <Stack space="space.100">
        <Text>Issue reads: {result.reads}</Text>
        {result.blockers.map(k=><Text key={'b'+k}>Unresolved: {k}</Text>)}
        {result.cycles.map(k=><Text key={'c'+k}>Dependency cycle: {k}</Text>)}
        {result.unknown.map(k=><Text key={'u'+k}>{k}</Text>)}
        <Text>Restricted or omitted links may be invisible. Refresh before relying on this review.</Text>
      </Stack>
    </SectionMessage>}
  </Stack>;
}
ForgeReconciler.render(<App/>);
