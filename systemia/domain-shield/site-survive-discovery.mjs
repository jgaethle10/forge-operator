// SiteSurvive discovery policy: publication requires explicit operator approval.
// No network, deployment, DNS, or indexing side effects.
export function recoveryDiscovery({directoryUrl,mirrorUrl,publicationApproved=false}){
 const parse=value=>{
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('invalid_discovery_url');
  return u;
 };
 const directory=parse(directoryUrl),mirror=parse(mirrorUrl);
 if(directory.href===mirror.href)throw Error('directory_mirror_collision');
 if(typeof publicationApproved!=='boolean')throw Error('invalid_publication_approval');
 return Object.freeze({
  directoryCanonical:directory.href,
  directoryRobots:publicationApproved?'index,follow':'noindex,nofollow',
  mirrorRobots:'noindex,nofollow',
  sitemapLocations:Object.freeze(publicationApproved?[directory.href]:[]),
  dnsChangeAuthorized:false,
  publicationExecuted:false
 });
}
