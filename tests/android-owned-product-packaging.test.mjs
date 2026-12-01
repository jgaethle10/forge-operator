import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root='native/android';
const settings=fs.readFileSync(root+'/settings.gradle.kts','utf8');
assert.match(settings,/include\(":evernestAtlas", ":infiniteClassroom"\)/);

const products=[
 {module:'evernestAtlas',id:'com.evercraft.evernestatlas',source:'evernest-atlas',label:'EverNest Atlas'},
 {module:'infiniteClassroom',id:'com.evercraft.infiniteclassroom',source:'infinite-classroom\/play',label:'Infinite Classroom'}
];

for(const product of products){
 test(product.label+' has an isolated offline Android package',()=>{
  const dir=root+'/'+product.module;
  const gradle=fs.readFileSync(dir+'/build.gradle.kts','utf8');
  const manifest=fs.readFileSync(dir+'/src/main/AndroidManifest.xml','utf8');
  const javaPath=dir+'/src/main/java/'+product.id.replaceAll('.','/')+'/MainActivity.java';
  const activity=fs.readFileSync(javaPath,'utf8');
  assert.match(gradle,new RegExp('applicationId = "'+product.id.replaceAll('.','\\.')+'"'));
  assert.match(gradle,/compileSdk = 36/);
  assert.match(gradle,/targetSdk = 36/);
  assert.match(gradle,new RegExp(product.source));
  assert.doesNotMatch(manifest,/INTERNET|READ_|WRITE_|ACCESS_/);
  assert.match(manifest,/android:allowBackup="false"/);
  assert.match(manifest,/android:usesCleartextTraffic="false"/);
  assert.match(activity,/file:\/\/\/android_asset\/www\/index\.html/);
  assert.match(activity,/setMixedContentMode\(WebSettings\.MIXED_CONTENT_NEVER_ALLOW\)/);
  assert.doesNotMatch(activity,/https?:\/\//);
 });
}

test('packaging records exact separate identities and unsigned release boundary',()=>{
 const readme=fs.readFileSync(root+'/README.md','utf8');
 assert.match(readme,/com\.evercraft\.evernestatlas/);
 assert.match(readme,/com\.evercraft\.infiniteclassroom/);
 assert.match(readme,/unsigned build artifacts/i);
 assert.match(readme,/Credentials must never be committed/);
});
