"""Real website footage to a new editable OMS title. Transfer the highlight envelope only."""
import json, subprocess, sys
from pathlib import Path
import numpy as np

web, run, mode = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
run.mkdir(parents=True, exist_ok=True)
variants = ['original', 'revised']
files = [web/'site/media'/f'{v}.mp4' for v in variants]
n = 6*24


def pixels(file,width):
    raw = subprocess.check_output(['ffmpeg','-v','error','-i',file,'-vf',f'scale={width}:-2,format=gray',
                                   '-f','rawvideo','pipe:1'])
    return np.frombuffer(raw,np.uint8).reshape(-1,width*9//16,width)


def normalize(curve):
    return np.clip((curve-curve[0])/(max(curve)-curve[0]),0,1)


def envelope(frames):
    # Independent, wider high-resolution title area for scoring decoded outputs.
    return normalize(np.percentile(frames[:,138:220,205:435],97,axis=(1,2)))


if mode == 'build':
    rows = []
    for file in files:
        frames = pixels(file,192)
        index = np.rint(np.linspace(0,n-1,12)).astype(int)
        patch = np.percentile(frames[index,47:62,89:104],95,axis=(1,2))
        sparse = np.interp(np.arange(n),index,normalize(patch))
        scan = json.loads(subprocess.check_output(['node','apps/cli/oms.mjs','reference',file,
                                                   '--to','6','--track','.5,.5']))
        samples = scan['video']['track']['samples']
        assert len(samples)==n and scan['audio'] is None
        dense = normalize(np.array([s['fixedP95'] for s in samples],dtype=float))
        rows.extend([sparse.round(4).tolist(),dense.round(4).tolist()])
    tpl = Path(__file__).with_name('titles.tsx.in').read_text()
    (run/'film.tsx').write_text(tpl.replace('__DATA__',json.dumps(rows)))
elif mode == 'score':
    frames = pixels(run.with_suffix('.mp4'),640)
    assert len(frames)==4*n
    scores = []
    for i,file in enumerate(files):
        reference = envelope(pixels(file,640)[:n])
        for j in range(2):
            k = 2*i+j
            output = envelope(frames[k*n:(k+1)*n])
            def crossing(signal):
                return int(np.argmax(signal>.5))
            scores.append(dict(case=variants[i],version=f'v{2+j}',
                               mae=round(float(np.abs(reference-output).mean()),5),
                               entranceMae=round(float(np.abs(reference[:36]-output[:36]).mean()),5),
                               halfRiseErrorFrames=crossing(output)-crossing(reference)))
    run.with_suffix('.json').write_text(json.dumps(scores,indent=2)+'\n')
    print(scores)
else:
    raise ValueError(mode)
