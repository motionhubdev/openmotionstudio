"""Run from repo root after building the CLI. Inputs stay outside the repository."""
import hashlib, json, subprocess, sys
from pathlib import Path

web, music, dest = map(Path, sys.argv[1:])
# Separate families, no previews of full films, no translated copies.
sources = {
    'studio-loop.en': [0, 32, 64], 'original': [0], 'revised': [0],
    'let-it-move/film': [0, 36, 70], 'moon-phases/film': [0, 48, 92],
    'city-impressions/film': [0, 8],
    **{'look-' + style: [0] for style in ['clay-world','ink-scroll','pixel-quest','riso-pop','stage-light']},
    'utmb/film': [0, 50, 98], 'the-oldest-light/en/film': [0, 160, 384],
}
rows = []
for name, starts in sources.items():
    file = web / 'site/media' / (name + '.mp4')
    sha = hashlib.sha256(file.read_bytes()).hexdigest()
    for start in starts:
        length = 6 if name in ('original','revised') else 8
        data = json.loads(subprocess.check_output(['node','apps/cli/oms.mjs','reference',file,
                           '--from',str(start),'--to',str(start + length)]))
        v, a = data['video'], data['audio']
        row = dict(source=name, sha256=sha, start=start, seconds=length,
                   split='holdout' if name in ('utmb/film','the-oldest-light/en/film','city-impressions/film') else 'dev',
                   frames=v['frames'], changes=len(v['changes']) + v['omitted'],
                   onsets=len(a['onsets']) + a['omitted'] if a else None,
                   tempo=[t['bpm'] for t in a['tempoCandidates']] if a else None)
        if a and 'spectrum' in a:
            row.update(attacks=len(a['attacks']) + a['attacksOmitted'], pulse=a['pulse'])
        rows.append(row)
        print(name, start, flush=True)
assert len(rows) == 24
control = json.loads(subprocess.check_output(['node','apps/cli/oms.mjs','reference',music]))
with dest.open('x') as f:
    json.dump(dict(windows=rows, musicControl=control), f, indent=2)
    f.write('\n')
