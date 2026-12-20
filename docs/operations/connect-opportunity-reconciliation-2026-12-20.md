# Connect and Opportunity Fabric source reconciliation

Source-only candidate on main f53cf90fb251b7554c194acc67b333652ec2c1be. Reuse existing #1126 head be159ac77e45ada3b39c84551b69292c7c4577e3 and #1212 head 264dd91b43ecf4c53675e3f6976e064e376f7168; each passed 7/7 prior CI workflows. The 13 exact source, documentation, test and existing CI blobs below were checked absent on pinned main. Retain current Capability Mesh and Lineage implementations; their exported dependencies exist. Extend existing Opportunity Fabric workflow with native-connect test instead of replacing protection tests. No new scheduler.

- .github/workflows/evercraft-connect.yml — 83b97d01b8d8731bbbb28e64c1ecb81c22181786
- systemia/connect/OPPORTUNITY_FABRIC_V1_6_RECEIPT.md — 68c6109f5b4a7a35f1c35a9c3c24f0c20e122783
- systemia/connect/OPPORTUNITY_FABRIC_V1_7_RECEIPT.md — 35c27624fb5fd751c0da64b7d14575fc16e2873c
- systemia/connect/OPPORTUNITY_FABRIC_V1_7_1_RECEIPT.md — 5255deb7071ddbc6847f845bb11dc84a9e72a350
- systemia/connect/OPPORTUNITY_FABRIC_V1_7_2_RECEIPT.md — 8e551d742841424c8cd18d2305bd63030bb2a82a
- systemia/connect/README.md — 5fca874cb12410a6934c581bef82aab4fccc547b
- systemia/connect/connection-desk.mjs — 936ccb0218fd0d73879adac69925cb62649f3c74
- systemia/connect/connection-desk.test.mjs — cda99eea8a4a7f3bcc77e9d9997e0e8c0ee6d077
- systemia/connect/fabric-bridge.mjs — cb300395b0e73fbee8bc33e8a774d86b415a28e6
- systemia/connect/fabric-bridge.test.mjs — 2e78238a8df77b2f9270f99f39c313d9a177d6b0
- systemia/opportunity-fabric/NATIVE_CONNECT_MIGRATION.md — d15656300fb315dbeb7a843b8e4b1256b188000a
- systemia/opportunity-fabric/native-connect.mjs — 4454a17e1bfaa52534f4243a838391a97366b9ce
- systemia/opportunity-fabric/native-connect.test.mjs — 270f93ca140163d5e02ceb3f4cf7f3bc5c6236f9

## Scope
- Connect routes EXECUTE / PARTNER / CONNECT / MONITOR, with metadata-first disclosure, consent, regulated economics review and duplicate-outreach boundaries. Capability Mesh declaration is not execution proof.
- Native Opportunity Fabric normalizes owner-scoped legacy case and provider metadata, creates proposals, rechecks current state for review, and records redacted Lineage transactions. These are distinct contracts, not a new shared runtime. Combined tests required; no end-to-end bridge claim.
- Career Command public discovery already exists on main; no duplicate directory or claim of a job board. #2650 existing opportunity directory remains held after two prior workflow failures; #2166 help paths already exist in a separate tested draft, not copied into this candidate.
- Historical Base44 checkpoint receipts preserve provenance only. Any historical compatibility guidance in those files is subordinate to current read-only legacy recovery doctrine: no Base44 mutation, new coupling, export of protected records or paid credits.

No production deployment, credentials, private records, outreach, employment placement, referral obligation, payment, provider enrollment, or Systemia execution authority. Review privacy and current authority independently before enabling any path. Do not independently merge overlapping #1126/#1212. Fresh current-main CI required.