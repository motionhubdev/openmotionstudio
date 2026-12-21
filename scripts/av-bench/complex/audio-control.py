"""Compare the same original arrangement before and after envelope processing, before OMS mastering."""
from pathlib import Path
import json
import subprocess
import sys
import numpy as np
from bench import CASES, features, compare

samples, tasks = map(Path,sys.argv[1:])
results = {}
for i,(case,raw) in enumerate(zip(CASES,['keys.wav','keys.wav','music.wav','raw.wav']),1):
    key = case['id']
    with np.load(samples/(key+'.npz')) as data:
        frames = data['frames']
        truth = features(key,frames,data['pcm'])
    results[key] = {}
    for phase,file in [('before',raw),('after','film/media/score.wav')]:
        buf = subprocess.check_output(['ffmpeg','-v','error','-i',tasks/str(i)/file,
            '-ar','16000','-ac','1','-f','s16le','pipe:1'])
        wave = np.frombuffer(buf,'<i2').astype(float)/32768
        assert len(wave)==case['seconds']*16000
        measures = compare(truth, features(key,frames,wave))
        results[key][phase] = {k:measures[k] for k in ['levelDb','levelMaeDb','bandDistance']}
print(json.dumps(results,indent=2))
