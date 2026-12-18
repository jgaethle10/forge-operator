import React, {useState} from 'react';
import ForgeReconciler, {Text, Heading, Button, Stack, SectionMessage, Lozenge} from '@forge/react';
import {view, requestJira} from '@forge/bridge';
import {inspectDependencyGraph} from './graph.mjs';
import {buildReviewViewModel} from './presentation.mjs';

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
      setResult({...outcome,issueKey:key,reviewedAt:new Date().toISOString()});
    } catch {
      setResult({state:'unavailable',blockers:[],cycles:[],unknown:['Review could not be completed'],reads:0,edges:0,reviewedAt:new Date().toISOString()});
    } finally {setBusy(false);}
  }
  const summary=result?buildReviewViewModel(result):null;
  return <Stack space="space.200">
    <Heading size="medium">Evidence Review</Heading>
    <Text>Trace visible upstream blockers and subtasks before a decision. Read-only and permission-aware.</Text>
    <Button appearance="primary" onClick={review} isDisabled={busy}>{busy?'Reviewing visible work…':result?'Review again':'Run evidence review'}</Button>
    {summary&&<SectionMessage title={summary.title} appearance={summary.appearance}>
      <Stack space="space.100">
        <Lozenge appearance={summary.lozengeAppearance}>{summary.label}</Lozenge>
        {result.issueKey&&<Text>Issue reviewed: {result.issueKey}</Text>}
        <Text>Traversal: {summary.reads} issue reads · {summary.edges} relationships</Text>
        {summary.blockers.map(k=><Text key={'b'+k}>Unresolved dependency: {k}</Text>)}
        {summary.cycles.map(k=><Text key={'c'+k}>Dependency cycle: {k}</Text>)}
        {summary.unknown.map((message,index)=><Text key={'u'+index}>{message}</Text>)}
        <Text>{summary.guidance}</Text>
        {result.reviewedAt&&<Text>Reviewed: {result.reviewedAt}</Text>}
        <Text>Restricted links may be invisible, and Jira can change after this snapshot.</Text>
      </Stack>
    </SectionMessage>}
  </Stack>;
}
ForgeReconciler.render(<App/>);
