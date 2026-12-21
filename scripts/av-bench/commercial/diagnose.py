"""Localize regressions after scoring. Never select submissions with this data."""
import json
import sys
from pathlib import Path
import numpy as np
from evaluate import read, radial_motion, FPS


def luma(path):
    return read(path,0,10)[0].astype(float) @ np.array([.2126,.7152,.0722])


def diagnose(work, old, new):
    out = {}
    for i, key in [(2,'build'),(4,'fios-on-demand')]:
        ref=luma(work/str(i)/'reference.mp4')
        def signal(f):
            if i==4:
                return radial_motion(f)
            return abs(np.diff(f,axis=1)).mean(axis=(1,2))
        truth=signal(ref)
        rows=[]
        for label,folder in [('previous',old),('agent',new)]:
            trial=luma(folder/f'{i}.mp4')
            delta=abs(signal(trial)-truth)
            grid=lambda x:x.reshape(len(x),5,18,8,20).mean(axis=(2,4))
            layout=abs(grid(ref)-grid(trial)).mean(axis=(1,2))/255
            rows.append(dict(version=label,
                probeMae=[round(float(delta[t:t+FPS].mean()),3) for t in range(0,len(delta),FPS)],
                gridMae=[round(float(x),4) for x in layout.reshape(-1,FPS).mean(axis=1)]))
        out[key]=rows
    return out


if __name__=='__main__':
    print(json.dumps(diagnose(*map(Path,sys.argv[1:])),indent=2))
