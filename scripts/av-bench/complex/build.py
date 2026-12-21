"""Create two independently renderable projects. No reference frames or samples are imported."""
from bench import CASES, HERE
from pathlib import Path
import json, shutil, sys, wave
import numpy as np

root, ridge = map(Path, sys.argv[1:])
rate = 48000
sections = []
for j,case in enumerate(CASES):
    scan = json.loads((root/(case['id']+'.json')).read_text())
    audio = scan['audio']
    t = np.arange(rate*case['seconds'])/rate
    # Original synthetic bed and transients driven by coarse RMS and timing evidence.
    x = np.zeros_like(t)
    for n,ratio in enumerate([1,1.5,2,2.5,3,4]):
        x += np.sin(2*np.pi*t*[98,110,82.41,130.81][j]*ratio + .6*np.sin(t*(n+1)))/(n+1)
    for at in audio['onsets']:
        offset = round((at-case['start'])*rate)
        dt = t[:max(0,min(rate//4,len(t)-offset))]
        x[offset:offset+len(dt)] += 2*np.exp(-dt*29)*np.sin(2*np.pi*(665-320*dt)*dt)
    gains = [10**(max(-60,min(-17,l['rmsDbFS']))/20) for l in audio['levels']]
    x *= np.interp(t,np.arange(len(gains))+.5,gains)*np.minimum(1,np.minimum(t,case['seconds']-t)*10)
    sections.append(x)
for name in ['a','b']:
    dest=root/name
    (dest/'media').mkdir(parents=True)
    shutil.copyfile(ridge,dest/'media/ridge.mp4')
    data=(HERE/'film.tsx.in').read_text().replace('__GPU__',str(name=='b').lower())
    (dest/'film.tsx').write_text(data)
    with wave.open(str(dest/'media/score.wav'),'wb') as out:
        out.setparams((1,2,rate,0,'NONE',''))
        out.writeframes((np.tanh(np.concatenate(sections))*30000).astype('<i2').tobytes())
