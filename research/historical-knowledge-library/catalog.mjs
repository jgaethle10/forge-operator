// EHK-001 public metadata seed and read-only query interface. Node.js built-ins only.
import { pathToFileURL } from 'node:url';
export const catalog = {
  "schema": "evercraft.ehk.catalog.v1",
  "program": "EHK-001",
  "version": "0.1.0",
  "access": "public-metadata-only",
  "sources": [
    {
      "id": "S01",
      "authority": "Library of Congress / National Library of China",
      "title": "Huang di nei jing su wen",
      "url": "https://www.loc.gov/item/2021666312/",
      "type": "catalog of historical edition",
      "locator": "LOC 2021666312",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S02",
      "authority": "University of California Press",
      "title": "Unschuld and Tessenow, Huang Di Nei Jing Su Wen (2011)",
      "url": "https://www.ucpress.edu/books/huang-di-nei-jing-su-wen/hardcover",
      "type": "annotated translation",
      "locator": "ISBN 9780520266988; chapter locator pending",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S03",
      "authority": "Global Indigenous Data Alliance",
      "title": "CARE Principles",
      "url": "https://www.gida-global.org/careprinciples",
      "type": "community-led governance framework",
      "locator": "CARE",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S04",
      "authority": "Local Contexts",
      "title": "Traditional Knowledge Labels",
      "url": "https://localcontexts.org/labels/traditional-knowledge-labels/",
      "type": "community-led governance framework",
      "locator": "TK Labels",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S05",
      "authority": "Indiana University",
      "title": "The Chymistry of Isaac Newton Project",
      "url": "https://webapp1.dlib.indiana.edu/newton/project/about.do",
      "type": "scholarly edition project",
      "locator": "specific manuscript locator pending",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S06",
      "authority": "Science History Institute",
      "title": "Al-Kimiya: Notes on Arabic Alchemy",
      "url": "https://www.sciencehistory.org/stories/magazine/al-kimiya-notes-on-arabic-alchemy/",
      "type": "historical secondary account",
      "locator": "planet-metal correspondence discussion",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S07",
      "authority": "Cuneiform Digital Library Initiative / British Museum",
      "title": "LBAT 0906 (P365007)",
      "url": "https://cdli.earth/artifacts/365007",
      "type": "artifact catalog",
      "locator": "P365007",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S08",
      "authority": "German Archaeological Institute excavation project",
      "title": "Tepe Telegrams FAQ",
      "url": "https://www.dainst.blog/the-tepe-telegrams/faq/",
      "type": "excavation team interpretation",
      "locator": "astronomical alignment FAQ",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S09",
      "authority": "Martin Sweatman",
      "title": "Representations of calendars and time at Göbekli Tepe and Karahan Tepe (2024)",
      "url": "https://doi.org/10.1080/1751696X.2024.2373876",
      "type": "published interpretive hypothesis",
      "locator": "DOI; Pillar 43",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S10",
      "authority": "SLUB Dresden",
      "title": "Dresden Maya Codex: Content",
      "url": "https://www.slub-dresden.de/en/explore/manuscripts/the-dresden-maya-codex/content",
      "type": "manuscript custodian interpretation",
      "locator": "astronomical tables; folio check pending",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S11",
      "authority": "Metropolitan Museum of Art",
      "title": "Before Fortune-Telling: The History and Structure of Tarot Cards",
      "url": "https://www.metmuseum.org/it/perspectives/tarot-2",
      "type": "museum historical account",
      "locator": "article",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    },
    {
      "id": "S12",
      "authority": "Yale University Library",
      "title": "Zodiac Man/Planetary Man",
      "url": "https://onlineexhibits.library.yale.edu/s/medicalastrology/item/15340",
      "type": "historical object exhibition",
      "locator": "item 15340",
      "checked": "2026-12-04",
      "review": "source discovery; full-text and rights review pending",
      "access": "public-bibliographic-metadata",
      "reuse": "links and original summaries only; no source reproduction"
    }
  ],
  "records": [
    {
      "id": "R01",
      "division": "Chinese medicine",
      "terms": "Huangdi Neijing; 黃帝內經; 素問; 氣 qi; 五行 wuxing",
      "context": "Classical Chinese medical traditions; composite text transmitted through later editions",
      "kind": "Historical framework",
      "summary": "Classical medical concepts organize bodily and cosmological relationships; do not equate qi with measured electricity or traditional organs with modern anatomical organs.",
      "sourceIds": [
        "S01",
        "S02"
      ],
      "limitations": "Historical organ-clock claims require separate dated textual attestation; the catalog alone does not establish them.",
      "hypothesisIds": [
        "H01"
      ],
      "access": "public-bibliographic-metadata",
      "review": "provisional editorial synthesis",
      "scientificStatus": "not experimentally validated by this library"
    },
    {
      "id": "R02",
      "division": "Indigenous knowledge governance",
      "terms": "CARE; Traditional Knowledge Labels",
      "context": "Living, distinct sovereign communities; not a single tradition",
      "kind": "Governance only",
      "summary": "Community authority determines whether research, disclosure and reuse are permitted. No community-specific knowledge has been collected.",
      "sourceIds": [
        "S03",
        "S04"
      ],
      "limitations": "No community-specific authorization; no observation or hypothesis admitted.",
      "hypothesisIds": [],
      "access": "public-bibliographic-metadata",
      "review": "provisional editorial synthesis",
      "scientificStatus": "not experimentally validated by this library"
    },
    {
      "id": "R03",
      "division": "Alchemy",
      "terms": "chymistry; al-kīmiyāʾ",
      "context": "Arabic alchemical traditions and early modern European manuscript traditions; distinct corpora",
      "kind": "Historical framework",
      "summary": "Material investigations coexisted with symbolic and spiritual interpretations; separate described operations from theories of transformation.",
      "sourceIds": [
        "S05",
        "S06"
      ],
      "limitations": "Specific manuscripts and operations require edition and passage verification. No hazardous replication.",
      "hypothesisIds": [
        "H04"
      ],
      "access": "public-bibliographic-metadata",
      "review": "provisional editorial synthesis",
      "scientificStatus": "not experimentally validated by this library"
    },
    {
      "id": "R04",
      "division": "Ancient astronomical calendars",
      "terms": "LBAT 0906; astronomical diaries",
      "context": "Late Babylonian cuneiform astronomical tradition",
      "kind": "Documented observation",
      "summary": "The catalog identifies an astronomical diary artifact. Historical observations require qualified transcription before numerical comparison.",
      "sourceIds": [
        "S07"
      ],
      "limitations": "Catalog classification is not a verified event transcription.",
      "hypothesisIds": [
        "H02"
      ],
      "access": "public-bibliographic-metadata",
      "review": "provisional editorial synthesis",
      "scientificStatus": "not experimentally validated by this library"
    },
    {
      "id": "R05",
      "division": "Göbekli Tepe",
      "terms": "Pillar 43; enclosure D",
      "context": "Pre-Pottery Neolithic southeastern Anatolia",
      "kind": "Disputed interpretation",
      "summary": "One published interpretation proposes calendrical symbolism; excavation-team FAQ reports no identified astronomical orientation link. These address different evidence and neither establishes a calendar.",
      "sourceIds": [
        "S08",
        "S09"
      ],
      "limitations": "Symbol interpretation, architectural orientation, chronology and reconstruction remain uncertain; do not conflate tests.",
      "hypothesisIds": [
        "H03"
      ],
      "access": "public-bibliographic-metadata",
      "review": "provisional editorial synthesis",
      "scientificStatus": "not experimentally validated by this library"
    },
    {
      "id": "R06",
      "division": "Maya astronomy",
      "terms": "Tzolk’in; Long Count; Venus",
      "context": "Maya manuscript tradition; living Maya communities remain distinct stakeholders",
      "kind": "Documented observation",
      "summary": "The Dresden Codex contains ritual almanacs and astronomical tables. Numerical structure and ritual significance can coexist.",
      "sourceIds": [
        "S10"
      ],
      "limitations": "No glyph-level transcription or cultural authorization beyond public catalog metadata; do not copy images or extrapolate to all Maya communities.",
      "hypothesisIds": [
        "H02"
      ],
      "access": "public-bibliographic-metadata",
      "review": "provisional editorial synthesis",
      "scientificStatus": "not experimentally validated by this library"
    },
    {
      "id": "R07",
      "division": "Tarot",
      "terms": "tarocchi; trump cards",
      "context": "Fifteenth-century European playing cards and later esoteric reception",
      "kind": "Symbolic framework",
      "summary": "Museum history distinguishes early card play from later occult associations.",
      "sourceIds": [
        "S11"
      ],
      "limitations": "Do not retrospectively assign later occult meanings to earlier decks.",
      "hypothesisIds": [
        "H05"
      ],
      "access": "public-bibliographic-metadata",
      "review": "provisional editorial synthesis",
      "scientificStatus": "not experimentally validated by this library"
    },
    {
      "id": "R08",
      "division": "Historical cosmology",
      "terms": "planetary metals; Zodiac Man; planetary man",
      "context": "Hellenistic/Arabic alchemical correspondences and European medical astrology; distinct sources",
      "kind": "Symbolic framework",
      "summary": "Historical metal-planet and zodiac-body mappings document systems of correspondence, not demonstrated physical effects.",
      "sourceIds": [
        "S06",
        "S12"
      ],
      "limitations": "Do not collapse elements, metals, humors and anatomical structures into a single universal system.",
      "hypothesisIds": [],
      "access": "public-bibliographic-metadata",
      "review": "provisional editorial synthesis",
      "scientificStatus": "not experimentally validated by this library"
    }
  ],
  "hypotheses": [
    {
      "id": "H01",
      "question": "Do independently attested traditional time windows predict physiological timing beyond modern circadian baselines?",
      "method": "Use authorized longitudinal datasets; preregister source edition, exact mapping and physiological endpoint; align local biological time.",
      "controls": "Shifted and permuted windows, sleep, meals, age, medication, chronotype and multiple comparisons.",
      "failure": "No reproducible incremental out-of-sample prediction over modern baseline.",
      "gate": "Textual attestation, ethics and data authorization first.",
      "route": "chronobiology",
      "status": "proposed-not-tested"
    },
    {
      "id": "H02",
      "question": "How accurately do independently transcribed historical astronomical tables reconstruct observed planetary or lunar cycles?",
      "method": "Compare dated, independently transcribed entries with historical ephemerides; quantify timing residuals by corpus.",
      "controls": "Date conversion uncertainty, visibility, missing entries, transcription uncertainty and simple periodic baseline.",
      "failure": "No improvement over baseline or dates cannot be independently established.",
      "gate": "Qualified transcription and permissions review.",
      "route": "planetary systems",
      "status": "proposed-not-tested"
    },
    {
      "id": "H03",
      "question": "Are independently documented enclosure orientations or predefined motifs more consistent with a specified astronomical model than archaeological null models?",
      "method": "Preregister orientation and motif tests separately, date ranges and target objects before fitting.",
      "controls": "Topography, construction constraints, preservation, horizon uncertainty, random orientations and correction for target search.",
      "failure": "Effect disappears under matched nulls or independent replication.",
      "gate": "Use authorized published measurements, no field disturbance.",
      "route": "geometry and planetary systems",
      "status": "proposed-not-tested"
    },
    {
      "id": "H04",
      "question": "Can a documented nonhazardous historical material observation be predicted by modern chemical models?",
      "method": "Identify an exact manuscript passage and model a safe physical property computationally.",
      "controls": "Alternative material identities, translation ambiguity and modern reference data.",
      "failure": "Model predictions inconsistent with independently reported observations.",
      "gate": "Computational only; no recipes or hazardous replication.",
      "route": "materials science",
      "status": "proposed-not-tested"
    },
    {
      "id": "H05",
      "question": "Can independent blinded coders distinguish motif frequencies across securely dated tarot corpora?",
      "method": "Preregister coding scheme and evaluate inter-rater reliability and chronology.",
      "controls": "Survival bias, workshop, region, deck completeness and later reinterpretation.",
      "failure": "Poor coder agreement or no robust period-specific signal.",
      "gate": "Rights and dating review; no divination efficacy claim.",
      "route": "historical semiotics",
      "status": "proposed-not-tested"
    }
  ],
  "governance": {
    "principles": [
      "Collective benefit",
      "Authority to control",
      "Responsibility",
      "Ethics"
    ],
    "rules": [
      "No restricted or uncertain-rights cultural content in this public catalog, Git history, embeddings, training, logs or public projection.",
      "Community authorization, purpose limits, benefit-sharing and withdrawal process precede collection; community assigns its own TK Labels.",
      "Public visibility is not reuse permission. Restricted metadata may itself be sensitive; store nothing until authorized.",
      "Keep original language, edition, translator, locator, time/place, competing readings, source claim and modern hypothesis separate; record amendments and negative results.",
      "Only validated scientific evidence with independent replication and documented methods may be promoted to supported physical relationship. No diagnosis or treatment recommendations."
    ],
    "continuity": {
      "status": "proposed-not-admitted",
      "route": "existing Systemia intake and authorized private all_rd export; existing Kaidance heartbeat only",
      "nextAction": "Reconcile canonical mission admission, then review source passages and authorization; no new scheduler or fabricated execution receipt."
    }
  }
};
export function validate(c){const errors=[]; const unique=(xs)=>new Set(xs.map(x=>x.id)).size===xs.length; if(c.schema!=="evercraft.ehk.catalog.v1")errors.push("schema"); for(const xs of [c.records,c.sources,c.hypotheses])if(!unique(xs))errors.push("duplicate-id");const sourceIds=new Set(c.sources.map(s=>s.id)), hypIds=new Set(c.hypotheses.map(h=>h.id)); for(const s of c.sources)if(s.access!=="public-bibliographic-metadata"||!s.locator||!s.authority||!s.checked||!s.reuse||!s.url.startsWith("https://"))errors.push(s.id+":source-gate");for(const r of c.records){if(r.access!=="public-bibliographic-metadata"||r.scientificStatus!=="not experimentally validated by this library"||!r.context||!r.limitations||!r.sourceIds.length||r.sourceIds.some(i=>!sourceIds.has(i))||r.hypothesisIds.some(i=>!hypIds.has(i)))errors.push(r.id+":record-gate");if(r.kind==="Governance only"&&r.hypothesisIds.length)errors.push(r.id+":governance-gate");}for(const h of c.hypotheses)if(h.status!=="proposed-not-tested"||!h.failure||!h.controls||!h.gate)errors.push(h.id+":hypothesis-gate");return errors;}
export function search(c,query="",kind=""){const errors=validate(c);if(errors.length)throw Error(errors.join(","));const words=query.normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean);return c.records.filter(r=>!kind||r.kind===kind).map(r=>({...r,sources:r.sourceIds.map(id=>c.sources.find(s=>s.id===id)),hypotheses:r.hypothesisIds.map(id=>c.hypotheses.find(h=>h.id===id))})).filter(r=>words.every(w=>JSON.stringify(r).normalize("NFKC").toLowerCase().includes(w)));}
export function selfTest(c){const checks=[["valid seed",validate(c).length===0],["all divisions",search(c).length===8],["original script",search(c,"黃帝內經").length===1],["source-linked search",search(c,"P365007").length===1],["disputed filter",search(c,"Pillar 43","Disputed interpretation").length===1],["unmatched",search(c,"zzzz-not-a-record").length===0],["governance only",search(c,"CARE")[0]?.hypotheses.length===0],["restricted metadata rejected",validate({...c,records:c.records.map((r,i)=>i? r:{...r,access:"restricted"})}).length>0],["broken link rejected",validate({...c,records:c.records.map((r,i)=>i?r:{...r,sourceIds:["NO"]})}).length>0],["scientific promotion rejected",validate({...c,records:c.records.map((r,i)=>i?r:{...r,scientificStatus:"validated"})}).length>0]];return {passed:checks.filter(x=>x[1]).length,total:checks.length,failed:checks.filter(x=>!x[1]).map(x=>x[0])};}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){ const args=process.argv.slice(2); if(args[0]==='--self-test'){const r=selfTest(catalog); console.log(JSON.stringify(r,null,2));if(r.failed.length)process.exitCode=1;}else{const k=args.indexOf('--kind'); const kind=k<0?'':args.splice(k,2)[1];console.log(JSON.stringify(search(catalog,args.join(' '),kind),null,2));}}
