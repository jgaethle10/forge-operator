// Transport success must be bound to the exact materialized or deduped story.
// A matching receipt is not independent public availability or social publication proof.
export function matchesVisualIngestReceipt(body, {digest, slug, httpStatus}={}) {
  if (!/^[a-f0-9]{64}$/.test(digest||'') || typeof slug!=='string' || !slug) return false;
  return body?.ok===true && body.schema==='evercraft.visual-desk.ingest-receipt.v1' &&
    body.story_sha256===digest && body.slug===slug &&
    body.receipt_id==='visual-ingest:'+digest.slice(0,24) &&
    ((body.status==='materialized'&&httpStatus===201)||(body.status==='deduped'&&httpStatus===200)) &&
    body.publicationAuthority===false && body.external_social_publish_performed===false;
}
