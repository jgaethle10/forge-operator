// Shared, closed vocabulary for Client001 campaign source assertions.
// A tag describes a route a customer may have used, never a proven sale.
export const campaignSourceMap=Object.freeze({
 'fb-post':Object.freeze(['evercraft_social','client_social']),
 'fb-reel':Object.freeze(['evercraft_social','client_social']),
 'ig-reel':Object.freeze(['evercraft_social','client_social']),
 'qr':Object.freeze(['offline','referral']),
 'partner':Object.freeze(['referral'])
});
export function knownCampaignSource(source,campaign){
 return typeof source==='string'&&typeof campaign==='string'&&
  Object.hasOwn(campaignSourceMap,campaign)&&
  campaignSourceMap[campaign].includes(source);
}
