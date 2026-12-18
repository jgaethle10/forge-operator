import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {admitPubmed} from '../systemia/research/spark-pubmed-admission.mjs';
const article=(id,title,body,type='Journal Article')=>'<PubmedArticle><MedlineCitation><PMID>'+id+'</PMID><Article><ArticleTitle>'+title+'</ArticleTitle><Abstract><AbstractText>'+body+'</AbstractText></Abstract><PublicationTypeList><PublicationType>'+type+'</PublicationType></PublicationTypeList></Article></MedlineCitation></PubmedArticle>';
const a=article('101','Synthetic renal filtration','Synthetic renal marker.');
const b=article('102','Synthetic canopy','Synthetic plant marker.');
const c=article('103','Synthetic correction','Synthetic renal marker.','Retracted Publication');
const xml=(...articles)=>Buffer.from('<PubmedArticleSet>'+articles.join('')+'</PubmedArticleSet>');
const manifest=(bytes,pmids=['101','102','103'])=>({snapshot:'synthetic-fixture-only',authorizationRef:'synthetic-test',sha256:createHash('sha256').update(bytes).digest('hex'),pmids});
const bytes=xml(a,b,c),m=manifest(bytes);
test('frozen source produces deterministic search and source-bound receipt',()=>{
 const corpus=admitPubmed(bytes,m);
 assert.equal(corpus.search('canopy',1)[0].id,'102');
 const citation=corpus.cite({id:'101',start:0,end:9,quote:'Synthetic'});
 assert.equal(citation.pmid,'101');
 assert.equal(citation.sourceSha256,m.sha256);
 assert.equal(citation.recordSha256,corpus.records[0].recordSha256);
 assert.equal(citation.status,'exact_span_only_not_entailment');
 assert.deepEqual(admitPubmed(bytes,m).records,corpus.records);
});
test('reject invented IDs, quotes and held correction records',()=>{
 const corpus=admitPubmed(bytes,m);
 assert.equal(corpus.cite({id:'999',start:0,end:9,quote:'Synthetic'}),null);
 assert.equal(corpus.cite({id:'101',start:0,end:9,quote:'Invented'}),null);
 assert.equal(corpus.cite({id:'103',start:0,end:9,quote:'Synthetic'}),null);
});
test('reject tampered bytes, missing admission reference and duplicate expected IDs',()=>{
 assert.throws(()=>admitPubmed(xml(a,b),m),/unverified_manifest_or_hash/);
 assert.throws(()=>admitPubmed(bytes,{...m,authorizationRef:''}),/unverified_manifest_or_hash/);
 assert.throws(()=>admitPubmed(bytes,{...m,pmids:['101','101','103']}),/invalid_expected_ids/);
});
test('reject missing, duplicate and unexpected source records',()=>{
 for(const changed of [xml(a,b),xml(a,a,c),xml(a,b,c,article('104','Extra','Extra'))])
  assert.throws(()=>admitPubmed(changed,manifest(changed)),/corpus_membership_mismatch/);
});
test('admitted metadata and records are immutable',()=>{
 const corpus=admitPubmed(bytes,m);
 assert.throws(()=>{corpus.records[0].text='Changed';},TypeError);
 assert.throws(()=>{corpus.records.push({});},TypeError);
 assert.equal(corpus.cite({id:'101',start:0,end:9,quote:'Synthetic'}).snapshot,'synthetic-fixture-only');
});
