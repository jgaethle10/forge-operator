// Historical adapter for the original SiteSurvive implementation. No DNS cutover.
import {createSiteSurvivePolicy,validRecoveryHtml,resolveSiteSurvive} from './site-survive-recovery.mjs';
export const ROMAN_ROUTES = Object.freeze({
  evercraft: '/campaigns/roman/',
  backup: 'https://headless-jhpvqnpgxlh-sociallyguud-140c.wix-site-host.com/',
  tertiary: 'https://jgaethle10.github.io/forge-operator/campaigns/roman/',
  donate: 'https://donate.voteroman.com/',
});
const policy=createSiteSurvivePolicy({localRoute:ROMAN_ROUTES.evercraft,
 backups:[{label:'wix',url:ROMAN_ROUTES.backup},{label:'github_pages',url:ROMAN_ROUTES.tertiary}],
 requiredMarkers:['Roman Kilinkaridis',ROMAN_ROUTES.donate]});
export function validRomanHtml(value){return validRecoveryHtml(value,policy);}
export async function resolveRomanContinuity({localHtml,fetchImpl=fetch,timeoutMs=2500}={}){
 return resolveSiteSurvive({policy,localHtml,fetchImpl,timeoutMs});
}
