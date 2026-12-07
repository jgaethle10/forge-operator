// Evercraft-owned, read-only change-impact advisor over Systemia's existing topology.
// This intentionally never reads live source, runs application code, or trusts a provider.
export const IMPACT_VERSION = 'systemia-owned-impact/0.1';
const EXT = ['', '.mjs', '.js', '.cjs', '.ts', '.tsx', '.jsx', '.py',
  '/index.mjs', '/index.js', '/index.ts', '/index.tsx', '/index.py'];

function safePath(value) {
  if (typeof value !== 'string' || !value || value.includes('\\') ||
      value.includes('\0') || value.startsWith('/') || /^[A-Za-z]:/.test(value)) return null;
  const stack = [];
  for (const part of value.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!stack.length) return null;
      stack.pop();
    } else stack.push(part);
  }
  return stack.length ? stack.join('/') : null;
}

function resolveLocal(importer, specifier, files) {
  if (!specifier.startsWith('.')) return {state:'external'};
  const base = safePath(importer.split('/').slice(0, -1).concat(specifier.split('/')).join('/'));
  if (!base) return {state:'unsafe_path'};
  const matches = [...new Set(EXT.map(ext => base + ext).filter(p => files.has(p)))];
  if (matches.length === 1) return {state:'resolved', file:matches[0]};
  return {state:matches.length ? 'ambiguous' : 'not_in_snapshot', candidates:matches};
}

const byPath = (a,b) => a.file_path < b.file_path ? -1 : a.file_path > b.file_path ? 1 : 0;
export function planOwnedImpact(topology, changedFiles, {maxDepth=3, maxFiles=120}={}) {
  if (!topology || typeof topology !== 'object' ||
      typeof topology.source_revision !== 'string' || !topology.source_revision ||
      !Array.isArray(topology.nodes) || !Array.isArray(topology.edges)) {
    throw new Error('invalid_architecture_snapshot');
  }
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 10 ||
      !Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > 500) {
    throw new Error('invalid_impact_bounds');
  }
  if (!Array.isArray(changedFiles) || changedFiles.length < 1 || changedFiles.length > 20) {
    throw new Error('expected_1_to_20_changed_paths');
  }
  const changed = [...new Set(changedFiles.map(p => {
    const safe = safePath(p);
    if (!safe || safe !== p) throw new Error('unsafe_changed_path');
    return safe;
  }))].sort();
  const nodes = new Map(topology.nodes.filter(n => n && typeof n.node_key === 'string')
    .map(n => [n.node_key, n]));
  const files = new Set(topology.nodes.filter(n => n?.node_type === 'file' &&
    typeof n.file_path === 'string').map(n => n.file_path));
  const missing = changed.filter(p => !files.has(p));
  const boundary = {
    source:'systemia_architecture_scan_snapshot',
    source_revision:topology.source_revision,
    source_revision_is_live_verified:false,
    evidence_kind:'static_literal_imports',
    executes_application_code:false,
    executes_tests:false,
    authorizes_changes:false,
    authorizes_deployment:false,
    complete_call_graph:false,
    code_coverage:'partial',
  };
  if (missing.length) return {
    impact_version:IMPACT_VERSION, state:'HOLD_CHANGED_PATH_NOT_INDEXED', changed,
    missing, boundary, candidates:[], suggested_tests:[], unresolved:[], truncated:false,
  };
  const reverse = new Map();
  const unresolved = [];
  let unresolvedCount = 0;
  for (const edge of topology.edges) {
    if (edge?.relation_type !== 'imports') continue;
    const importer = nodes.get(edge.from_node_key);
    const module = nodes.get(edge.to_node_key);
    if (importer?.node_type !== 'file' || module?.node_type !== 'module' ||
        typeof importer.file_path !== 'string' || !files.has(importer.file_path) ||
        typeof module.display_name !== 'string' ||
        typeof edge.source_location !== 'string' ||
        !edge.source_location.startsWith(importer.file_path + ':')) continue;
    if (!module.display_name.startsWith('.')) continue;
    const r = resolveLocal(importer.file_path, module.display_name, files);
    if (r.state === 'resolved') {
      if (!reverse.has(r.file)) reverse.set(r.file, []);
      reverse.get(r.file).push({
        file_path:importer.file_path,
        import_specifier:module.display_name,
        source_location:edge.source_location,
        source_excerpt:edge.source_excerpt ?? '',
        parser_mode:edge.parser_mode ?? 'unknown',
        edge_key:edge.edge_key ?? null,
      });
    } else {
      unresolvedCount++;
      if (unresolved.length < 50) unresolved.push({
        importer:importer.file_path, import_specifier:module.display_name,
        location:edge.source_location, reason:r.state,
      });
    }
  }
  for (const rows of reverse.values()) rows.sort((a,b) => byPath(a,b) ||
    a.source_location.localeCompare(b.source_location));
  const visited = new Map(changed.map(p => [p,{file_path:p,depth:0,chain:[]}]));
  let frontier = [...changed];
  let truncated = false;
  for (let depth=1; depth<=maxDepth && frontier.length; depth++) {
    const next = [];
    for (const dependency of frontier) {
      for (const relation of reverse.get(dependency) || []) {
        if (visited.has(relation.file_path)) continue;
        if (visited.size >= maxFiles) { truncated = true; continue; }
        visited.set(relation.file_path, {
          file_path:relation.file_path,
          depth,
          chain:[...visited.get(dependency).chain, {
            dependent:relation.file_path, depends_on:dependency,
            import_specifier:relation.import_specifier,
            source_location:relation.source_location,
            source_excerpt:relation.source_excerpt,
            parser_mode:relation.parser_mode,
            edge_key:relation.edge_key,
          }],
        });
        next.push(relation.file_path);
      }
    }
    frontier = next.sort();
  }
  // Reaching maxDepth is a coverage limit when additional unvisited dependents exist.
  if (frontier.some(p => (reverse.get(p) || []).some(r => !visited.has(r.file_path))))
    truncated = true;
  const candidates = [...visited.values()].filter(row => row.depth > 0)
    .sort((a,b) => a.depth - b.depth || byPath(a,b));
  const suggested_tests = candidates.filter(row =>
    /(^|\/)(tests?|__tests__)\//.test(row.file_path) ||
    /\.(test|spec)\.[a-z]+$/.test(row.file_path));
  return {
    impact_version:IMPACT_VERSION, state:'ADVISORY_PARTIAL_STATIC',
    changed, boundary, bounds:{max_depth:maxDepth,max_files:maxFiles},
    counts:{indexed_files:files.size, resolved_reverse_import_targets:reverse.size,
      impacted_candidates:candidates.length, suggested_tests:suggested_tests.length,
      unresolved_relative_imports:unresolvedCount},
    candidates, suggested_tests, unresolved, unresolved_truncated:unresolvedCount>50,
    truncated,
    limitations:[
      'Candidates are static import dependents, not observed runtime effects.',
      'Suggested tests are not executed and are not a complete test selection.',
      'Only literal imports in the supplied Systemia snapshot are traversed.',
      'Missing/unresolved/ambiguous imports cannot be interpreted as no impact.',
      'Do not grant code-write, deployment or production authority from this output.',
    ],
  };
}
