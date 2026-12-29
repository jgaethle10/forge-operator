# Evercraft OpenAI plugin submission

## Intended listing

- Name: **Evercraft**
- Developer: **Evercraft LLC**
- Category: **Business & Operations**
- Short description: **Find the right Evercraft path**
- Source package: `plugins/evercraft-fabric/`
- Submission type: **With MCP**
- MCP: `https://fabric.systemiacommandcenters.com/mcp`
- Package version: **1.0.7**

Evercraft is the umbrella front door. Specialist plugins remain useful direct routes, but users should not need to know the portfolio before asking for help.

## Candidate package contents (source verification only)

The v1.0.7 candidate contains the portable and compatibility manifests, owned remote MCP configuration, problem-first routing skill, directory artwork, public website/support/privacy/terms URLs, five positive and three negative review cases, release notes, and a reviewer-accessible walkthrough recording. Source/package CI passed for the pinned candidate, but production deployment, current live canary and current provider Tools scan remain separate, unverified gates.

The owned Fabric MCP exposes:

- `match_evercraft_capability`
- `list_evercraft_capabilities`
- `get_evercraft_connection_options`

All three are read-only and non-transactional. Their tool definitions declare the OpenAI review annotations for read-only, destructive, idempotent, and open-world behavior.

The private ChatGPT installation has been exercised against the owned Fabric endpoint, including a natural-language discontinued-part request that routes to FindMyPart without performing an external action.

## Transport truth

The OpenAI package now uses the Evercraft-owned Fabric MCP at `fabric.systemiacommandcenters.com`. The Base44 compatibility transport is inactive for this package. External canary evidence for the owned origin records trusted public HTTPS and independent health verification.

Do not change the submitted MCP origin casually. OpenAI treats MCP configuration as submission metadata, and a server-origin change can require a new submission/update path.

## Existing public listing upgrade gates

The founder's OpenAI Platform screenshot dated 2026-11-10 shows **Evercraft LLC / Evercraft** already **Listed publicly** at version **1.0.2**, with its owned Fabric MCP configured, domain verified and no findings in the latest scan. Do not create a replacement public listing, or infer that the private 1.0.6 package has been published. The exact provider listing identifier and independent outside-account discovery receipt were not confirmed by this screenshot.

Update the **existing** listing using the authenticated OpenAI Platform flow:

1. Open `https://platform.openai.com/plugins` and select the existing **Evercraft** listing belonging to **Evercraft LLC**.
2. Capture its current v1.0.2 metadata and MCP configuration as the pre-upgrade rollback/reference receipt.
3. Use the provider-supported **update existing listing** workflow to upload or select the tested v1.0.7 package only after production deployment, live canary and current Tools scan pass. Do not submit it as another public plugin.
4. Confirm the owned `https://fabric.systemiacommandcenters.com/mcp` route, domain verification, MCP scan results and exact tool declarations.
5. Verify five positive and three negative review cases, the walkthrough, artwork and current policies.
6. Follow the portal's review/approval path if required, then explicitly publish the update when authorized.
7. Record the actually published version and provider receipt. Then verify a fresh search, install and read-only routing invocation on an independent account without a privately installed Evercraft plugin.

**Status:** screenshot-observed public v1.0.2; publisher-reported v1.0.6 (not independently reconciled); source candidate v1.0.7 prepared but NOT READY TO SUBMIT until production policy canary and current provider Tools scan pass; account-side upgrade and independent consumer test not yet confirmed. This document records no automatic provider action.

## Publication receipt

The publication receipt should capture the OpenAI plugin/listing identifier, published version, submitted MCP origin, verified domain, review/approval state, publication timestamp, directory discovery observation, one successful read-only invocation observation, source commit SHA, and supporting evidence references.

Until those fields are observed, public-directory status remains **not proven**.
