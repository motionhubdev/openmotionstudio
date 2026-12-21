"""Paired review. Reuse original visual gates and measure fine audio separately."""
import json
import sys
import subprocess
from tempfile import TemporaryDirectory
from pathlib import Path

import numpy as np
from evaluate import CASES, HERE, compare, failures, measure, read, validate

ALL = CASES + json.loads((HERE/'holdout.json').read_text())
PROBES = {c['id']:c['probes'] for c in ALL}
GATES = json.loads((HERE/'gates.json').read_text())


def events(pcm):
    db = 10*np.log10(np.maximum(1e-10,(pcm.reshape(-1,320)**2).mean(axis=1)))
    rises = np.diff(db)
    hits = []
    for i,d in enumerate(rises):
        if d<GATES['minRiseDb'] or db[i+1]<GATES['floorDb']:
            continue
        if d==max(rises[max(0,i-2):i+3]) and (not hits or (i+1)*20-hits[-1]>40):
            hits.append((i+1)*20)
    return hits


def match(ref, trial):
    # Earliest feasible pair in chronological order, no double counting.
    j = n = 0
    tol = GATES['toleranceMs']
    for x in ref:
        while j<len(trial) and trial[j]<x-tol:
            j += 1
        if j<len(trial) and trial[j]<=x+tol:
            j += 1
            n += 1
    return dict(matches=n, expected=len(ref), detected=len(trial),
                eventF1=round(2*n/(len(ref)+len(trial)),4) if ref or trial else None)


def assess(key, truth, hits, frames, pcm):
    values = compare(truth,measure(key,frames,pcm))
    values.update(match(hits,events(pcm)))
    return values


def ablation(d, audio):
    """Hold composition fixed. Compare 100 ms shaping and 100 + 20 ms before AAC."""
    def attack(a):
        return np.diff(np.log1p(1000*np.sqrt(np.mean(a.reshape(-1,320)**2,axis=1))))
    results = {}
    with TemporaryDirectory() as tmp:
        for micro in [0,1]:
            out = Path(tmp)/f'{micro}.wav'
            subprocess.run([sys.executable,HERE.parents[2]/'skills/oms-video-recreate/scripts/shape.py',
                            d/'report.json',d/'dry.wav',out,'--strength','1','--micro',str(micro)],check=True)
            raw = subprocess.check_output(['ffmpeg','-v','error','-i',out,'-ac','1','-ar','16000','-f','s16le','pipe:1'])
            pcm = np.frombuffer(raw,'<i2').astype(float)/32768
            result = match(events(audio),events(pcm))
            result['attack20ms'] = round(float(np.corrcoef(attack(audio),attack(pcm))[0,1]),4)
            results['fine' if micro else 'coarse'] = result
    return results


def run(work, renders, previous):
    data = {}
    for i,c in enumerate(ALL,1):
        key,seconds = c['id'],c['seconds']
        d = work/str(i)
        frames,audio = read(d/'reference.mp4',0,seconds)
        truth,hits = measure(key,frames,audio), events(audio)
        def check(f,a):
            return assess(key,truth,hits,f,a)
        def movie(folder):
            file = folder/f'{i}.mp4'
            validate(file,seconds)
            return check(*read(file,0,seconds))
        row = dict(self=check(frames,audio), slip=check(frames,np.roll(audio,16000)))
        if i<=len(CASES):
            row['previous'] = movie(previous)
        row['agent'] = movie(renders)
        trials = json.loads((d/'trial.json').read_text())
        assert len(trials['times'])>=3 and len(trials['trials'])>=2
        row['checkpoints'] = trials['times']
        row['candidates'] = [dict(name=Path(t['path']).name,loss=t['loss']) for t in trials['trials']]
        row['ablation'] = ablation(d,audio)
        data[key] = row
    return data


def review(data, strict):
    assert set(data)==set(PROBES)
    failed = False
    for key,row in data.items():
        def missing(v):
            return failures(key,v,PROBES)+[m for m in ('attack20ms','eventF1')
                if v[m] is None or v[m]<GATES[m]]
        assert not missing(row['self'])
        assert 'attack20ms' in missing(row['slip'])
        for version in ['previous','agent']:
            if version not in row and version=='previous' and key=='airpods':
                continue
            v=row[version]
            errors=missing(v)
            failed |= version=='agent' and bool(errors)
            print(key,version,v['layout'],v['motion'],v['attack20ms'],v['eventF1'],errors,file=sys.stderr)
    if failed and strict:
        raise SystemExit(1)


if __name__=='__main__':
    if sys.argv[1]=='review':
        review(json.loads(Path(sys.argv[2]).read_text()),'--strict' in sys.argv)
    else:
        result=run(*map(Path,sys.argv[1:]))
        review(result,False)
        print(json.dumps(result,indent=2,allow_nan=False))
