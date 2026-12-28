// Owner-local opt-in. Credential values never enter Yard inputs or receipts.
import fs from 'node:fs';
import path from 'node:path';
import {validateOpenAiChallengeToken} from '../mcp/fabric-directory.mjs';

export function createResidentFabricCredentialProvider({root,port,enabled=false}={}){
  if(enabled!==true)return null;
  if(!Number.isInteger(port)||port<1024||port>65535||port===8787)throw new Error('resident Fabric credential binding requires stable loopback port');
  const file=path.join(root,'.secrets','fabric-edge-credentials.json');
  let fd,profile;
  try{
    fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    const st=fs.fstatSync(fd);
    if(!st.isFile()||st.uid!==process.getuid()||(st.mode&0o077)!==0||st.size<1||st.size>8192)throw Error();
    profile=JSON.parse(fs.readFileSync(fd,'utf8'));
    if(!profile||Object.keys(profile).sort().join(',')!=='openai_challenge_token,visual_ingest_token')throw Error();
    if(typeof profile.openai_challenge_token!=='string'||typeof profile.visual_ingest_token!=='string')throw Error();
    const challengeToken=validateOpenAiChallengeToken(profile.openai_challenge_token);
    const visualIngestToken=profile.visual_ingest_token.trim();
    if(!challengeToken||visualIngestToken.length<32||visualIngestToken.length>1024||/[\r\n\x00]/.test(visualIngestToken))throw Error();
    let pending={challengeToken,visualIngestToken};
    // Consumed once during local startup, before remote admission begins.
    // Other workloads and subsequent generic Fabric deployments receive nothing.
    return input=>{
      if(!pending||input?.port!==port||input.fabric_catalog!=null||input.openai_challenge_token!=null)return null;
      const result=pending;
      pending=null;
      return result;
    };
  }catch{
    throw new Error('resident Fabric credential profile unavailable or invalid');
  }finally{
    if(fd!==undefined)fs.closeSync(fd);
  }
}
