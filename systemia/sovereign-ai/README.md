# Evercraft Sovereign AI Deployment Kit — R0

Status: experimental design and preflight candidate; not a distributable or validated institutional deployment. Tracking: [#2908](https://github.com/jgaethle10/forge-operator/issues/2908).

## Delivery model
Self-deployment is the flagship: customer's IT team deploys on customer-controlled infrastructure. Remote assistance, on-site deployment and annual assurance are optional services. Customer owns operational authority, data and keys. Pricing and distribution rights require review.

## Initial component inventory
| Capability | Source evidence | Admission status |
| --- | --- | --- |
| Raven private runtime and provider-neutral inference | [Raven README](../raven/README.md), existing local bootstrap and inference gateway documented there | Source documentation inspected; clean-host installation, offline inference and recovery remain unverified for this kit |
| Saban allocation | [compute exchange proof](../saban/compute-exchange.proof.mjs), [resource acquisition proof](../saban/resource-acquirer.proof.mjs) | Search-index candidates only; inspect implementation and test current revision before admission |
| Systemia authority | Raven documentation identifies Systemia as mission authority | Verify canonical installation and authority contract |
| Kaidance coordination | Candidate | Locate and verify existing heartbeat integration; no additional scheduler |
| University evaluation, Black Box, institutional memory | Candidates | Locate pinned sources, verify tests, dependencies and redistribution rights |

The initial profile is a proposed Linux single-node lab using a locally provisioned model and loopback inference. Hardware minima must be measured, not invented. No remote provider fallback, public listener, production mutation, or existing-user state reuse is permitted in the lab profile. Multi-node and non-Linux profiles are separate future acceptance lanes.

## First acceptance experiment
1. Pin source commit and dependency manifest; review licenses and inventory model artifacts.
2. Provision a clean disposable host with synthetic data and new customer-owned keys. Record OS, architecture, CPU, RAM, storage and model checksum.
3. Run the read-only preflight; do not equate host compatibility with installation readiness.
4. Install using reviewed canonical component entrypoints. Deny external egress during offline acceptance; verify model requests cannot silently fall back to remote services.
5. Prove local inference, unauthorized request denial, least privilege, resource limits, no public bind, restart continuity, integrity checking, backup/restore and rollback with positive and negative controls.
6. Have an independent operator reproduce from instructions alone. Record pinned versions, wall time, peak resources, test output, defects and unresolved limitations.
7. Admit a release candidate only after evidence and distribution rights review. Never publish credentials, private state, or institutional data.

## R0 preflight
Run `node systemia/sovereign-ai/preflight.mjs` on the proposed host. This records basic host facts and evaluates an explicit local-only inference configuration, without installing packages, opening sockets, reading credentials or altering state. It cannot attest to actual network isolation, model presence, security, resource ceilings or deployment success.

## Commercial boundary
Follow [recognition-first sales](../proof-first-sales/README.md). A public introduction can describe development intent, not availability, certification or security guarantees. Before institution-specific outreach, establish a verified buyer need, bounded proof, authorized contact and scope. No customer commitment, checkout or spend is granted by this document.
