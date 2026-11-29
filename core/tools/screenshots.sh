#!/bin/zsh
# Regenerates the README screenshots (docs/images) from the built web client with a seeded, realistic progress state.
# macOS only (renders offscreen with WebKit). Usage: core/tools/screenshots.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
W=clients/web/dist; OUT=docs/images; TMP="$(mktemp -d)"
clients/web/build.sh >/dev/null
node core/tools/seed-state.mjs "$TMP/state.json"
swiftc -O -o "$TMP/snap" core/tools/snap.swift -framework Cocoa -framework WebKit
export SNAP_STATE="$TMP/state.json"; mkdir -p "$OUT"
snap() { local wait="$1"; shift; SNAP_WAIT="$wait" "$TMP/snap" "$W" "$1" "$TMP/$2.png" "${3:-}" "1" "${4:-1400}" "${5:-900}" "${6:-}" >/dev/null 2>&1; }

# highlight the first long paragraph of a lesson (selection + the real toolbar), once its body has loaded
HL="await new Promise(r=>{const i=setInterval(()=>{if(document.querySelector('#lesson-body p')){clearInterval(i);r()}},100);setTimeout(r,5000)});
const p=[...document.querySelectorAll('#lesson-body > p')].find(p=>p.textContent.length>120); const r=document.createRange(); r.selectNodeContents(p);
const s=getSelection(); s.removeAllRanges(); s.addRange(r); p.dispatchEvent(new MouseEvent('mouseup',{bubbles:true})); await new Promise(r=>setTimeout(r,200));
document.querySelector('#hl-toolbar [data-color=yellow]').click(); getSelection().removeAllRanges(); document.querySelector('#hl-toolbar').classList.add('hidden');"
CODE="await new Promise(r=>{const i=setInterval(()=>{if(document.querySelector('figure.code')){clearInterval(i);r()}},100);setTimeout(r,5000)}); await new Promise(r=>setTimeout(r,800));
const f=document.querySelectorAll('figure.code')[2], m=document.querySelector('#main'); m.scrollTop=f.getBoundingClientRect().top+m.scrollTop-110;"

snap 2.5 "#/"                      dashboard
snap 3.5 "#/lesson/cc-hooks"       lesson           "(async()=>{ $HL })()" 1400 900 dark
snap 4.5 "#/lesson/cc-hooks"       lesson-code      "(async()=>{ $CODE })()"
snap 2.5 "#/exam/CCAR-F/quick"     exam             "setTimeout(()=>document.querySelector('.quiz-opt[data-j]').click(),300)"
snap 2.5 "#/cert/CCAR-F"           certs
snap 2.5 "#/review"                flashcards       "" 1400 900 dark
snap 2.5 "#/"                      mobile-dashboard "" 390 844
snap 3.5 "#/lesson/agents-patterns" mobile-lesson   "(async()=>{ $HL })()" 390 844 dark

for n in dashboard lesson lesson-code exam certs flashcards; do sips -Z 1600 "$TMP/$n.png" --out "$OUT/$n.png" >/dev/null; done
for n in mobile-dashboard mobile-lesson; do sips -Z 640 "$TMP/$n.png" --out "$OUT/$n.png" >/dev/null; done
rm -rf "$TMP"; echo "✓ Screenshots written to $OUT"; du -sh "$OUT"
