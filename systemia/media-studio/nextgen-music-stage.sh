#!/usr/bin/env bash
# Stage pinned V16 source workprints to NextGen. Never change live services.
set -Eeuo pipefail
umask 077
test "$#" -eq 2 && test "$1" = "--v16-zip" || { echo "Usage: $0 --v16-zip /path/to/V16.zip" >&2; exit 2; }
ZIP="$2"
test -f "$ZIP" && test ! -L "$ZIP"
command -v python3 >/dev/null
command -v node >/dev/null
HERE="$(cd "$(dirname "$0")" && pwd -P)"
REPO="$(cd "$HERE/../.." && pwd -P)"
echo "=== NEXTGEN MUSIC STAGING (NO PRODUCTION CHANGE) ==="
node --test "$REPO/tests/nextgen-music-heartbeat.test.mjs"
ROOT="$HOME/.local/state/evercraft/music-engineering"
mkdir -p "$ROOT"
chmod 700 "$ROOT"
test ! -L "$ROOT"
python3 - "$ZIP" "$ROOT" "$REPO/systemia/media-studio/nextgen-music-v16-source-pins.json" <<'PY'
import sys,hashlib,json,zipfile,tempfile,pathlib,shutil,stat
zip_path=pathlib.Path(sys.argv[1])
root=pathlib.Path(sys.argv[2])
pins=json.loads(pathlib.Path(sys.argv[3]).read_text())
assert pins["schema"]=="evercraft.music.nextgen.v16-source-pins.v1"
expected={
 "LISTEN_FIRST.txt","V16_REGISTER_QA_RECEIPT.json",
 "V16_bassoon_REGISTER_QA_UNAPPROVED.wav",
 "V16_cello_REGISTER_QA_UNAPPROVED.wav",
 "V16_double_bass_REGISTER_QA_UNAPPROVED.wav",
 "V16_eight_section_registered_UNAPPROVED.wav",
 "V16_five_registered_strings_UNAPPROVED.wav",
 "V16_flute_REGISTER_QA_UNAPPROVED.wav",
 "V16_harp_REGISTER_QA_UNAPPROVED.wav",
 "V16_seven_strings_and_winds_UNAPPROVED.wav",
 "V16_viola_REGISTER_QA_UNAPPROVED.wav",
 "V16_violin_II_REGISTER_QA_UNAPPROVED.wav",
 "V16_violin_I_REGISTER_QA_UNAPPROVED.wav"}
PIANO="630efc0e8206ec7a6f4f0dac41634ab2a34da7f518f9f90be0b339b4e5a2015e"
with zipfile.ZipFile(zip_path) as z:
 names=z.namelist()
 assert len(names)==len(set(names)) and set(names)==expected,"unexpected_archive_members"
 assert all(not stat.S_ISLNK(i.external_attr>>16) for i in z.infolist()),"symlink_not_allowed"
 raw_qa=z.read("V16_REGISTER_QA_RECEIPT.json")
 assert hashlib.sha256(raw_qa).hexdigest()==pins["qa_receipt_sha256"],"unpinned_v16_provenance_receipt"
 r=json.loads(raw_qa)
 assert r["schema"]=="evercraft.music.pitched-audition.v16"
 assert r["status"]=="AUDIBLE_PITCH_GATE_PASSED_ARTISTIC_HOLD"
 assert r["canonical_piano_sha256_reference"]==PIANO
 assert r["canonical_piano_imported"] is False
 assert r["human_listening_approved"] is False
 assert r["sample_based_events"]==17 and r["held_score_events"]==30
 wave_hashes=r["output_sha256"]
 assert wave_hashes==pins["output_sha256"],"unpinned_v16_audio_hash_list"
 assert len(wave_hashes)==11 and set(wave_hashes)==expected-{"LISTEN_FIRST.txt","V16_REGISTER_QA_RECEIPT.json"}
 for name,h in wave_hashes.items():
  assert hashlib.sha256(z.read(name)).hexdigest()==h,"source_wav_hash_drift:"+name
 target=root/"v16-registered-sources"
 if target.exists():
  assert target.is_dir() and not target.is_symlink()
  for name in expected:
   old=target/name
   assert old.is_file() and not old.is_symlink()
   assert hashlib.sha256(old.read_bytes()).digest()==hashlib.sha256(z.read(name)).digest(),"existing_asset_drift:"+name
  print("V16_PREVIOUSLY_STAGED_IDENTICAL=TRUE")
 else:
  tmp=pathlib.Path(tempfile.mkdtemp(prefix=".music-v16.",dir=root))
  try:
   for name in expected:
    file=tmp/name
    with file.open("xb") as dest,z.open(name) as src:
     shutil.copyfileobj(src,dest,128*1024)
    file.chmod(0o600)
   tmp.rename(target)
  finally:
   if tmp.exists():shutil.rmtree(tmp)
  print("V16_NEW_STAGING_VERIFIED=TRUE")
 print("MUSIC_PRIVATE_STATE="+str(root))
 print("MUSIC_QA_RECEIPT="+str(target/"V16_REGISTER_QA_RECEIPT.json"))
 print("MUSIC_AUDIO_DIR="+str(target))
 print("SOURCE_WAV_HASHES_VERIFIED=11")
print("LIVE_HEARTBEAT_LINKED=NOT_PROVEN")
print("NEW_SCHEDULER_CREATED=FALSE")
print("PRODUCTION_MODIFIED=FALSE")
PY
