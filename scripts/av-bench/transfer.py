"""Deterministic OMS retargeting adapter. Only numeric observations enter the project."""
import json, subprocess, sys
from pathlib import Path
import numpy as np
from motion import decode, score_audio, soundtrack, FPS, N, W, H

cases = ['ease-0','rebound-1','arc-2','wave-3']
root, music, run, mode = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4]
for v in ['v2','v3']:
    dest = run/v
    mp4 = run/(v+'.mp4')
    if mode == 'build':
        (dest/'media').mkdir(exist_ok=True,parents=True)
        inputs = []
        for i,case in enumerate(cases):
            data = json.loads((root/f'{case}-{v}.json').read_text())
            inputs.append(dict(id=f'path{i}', label=case, seconds=6, sections=[], **data))
        # Same 12s analysis and beat-selection rule. The original API has no fitted phase.
        scan = json.loads(subprocess.check_output(['node','apps/cli/oms.mjs','reference',music,'--to','12']))
        a = scan['audio']
        peaks = a['onsets'] if v == 'v2' else a['attacks']
        pulse = a.get('pulse') if v == 'v3' else None
        period = 60 / (pulse['bpm'] if pulse else a['tempoCandidates'][0]['bpm'])
        phase = (pulse['phase'] if pulse else peaks[0]) % period
        grid = np.arange(phase,12,period)
        cues = [min(peaks,key=lambda p: abs(p-t)) for t in grid if min(abs(p-t) for p in peaks)<.05]
        # For intended zero-offset contacts only, use the same nearest-frame anchor in both layers.
        if '--raw' not in sys.argv:
            cues = [round(t*FPS)/FPS for t in cues]
        sections = [e['time'] for e in scan['video']['changes'] if e['kind']=='cut'][:2]
        inputs.append(dict(id='tide',label='Pulse study',seconds=12,sections=sections,path=[],cues=cues))
        for item in inputs:
            soundtrack(dest/'media'/(item['id']+'.wav'),item['cues'],0,523, item['seconds'])
        tpl = Path(__file__).with_name('transfer.tsx.in').read_text()
        (dest/'film.tsx').write_text(tpl.replace('__DATA__',json.dumps(inputs)))
    elif mode == 'render':
        subprocess.run(['node','apps/cli/oms.mjs','render',dest,'--out',mp4],check=True)
    elif mode == 'score':
        frames = decode(mp4)
        assert len(frames)==36*FPS
        # Independent target detector for isolated replacement clicks.
        pcm = np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',mp4,'-ac','1',
            '-ar','16000','-f','s16le','pipe:1']),dtype='<i2').astype(float)/32768
        level = np.max(np.abs(pcm[:3600*160].reshape(-1,160)),axis=1)
        assert level.max() > .01
        active = level > level.max()*.15
        sounds = np.flatnonzero(active & ~np.r_[False,active[:-1]]) / 100
        results = []
        for i,case in enumerate(cases+['music']):
            start = 6*i
            if case == 'music':
                truth = dict(cues=np.arange(0,12,.5))
            else:
                truth = json.loads((root/(case+'.json')).read_text())
            actual = [s-start for s in sounds if start <= s < start+(12 if case=='music' else 6)]
            row = dict(case=case,audio=score_audio(truth['cues'],actual))
            if case != 'music':
                err = []
                for j,frame in enumerate(frames[i*N:(i+1)*N]):
                    if not truth['visible'][j]:
                        continue
                    y,x = np.where((frame[:,:,0]<165)&(frame[:,:,1]>215)&(frame[:,:,2]>160))
                    assert len(x)>50
                    px,py = truth['positions'][j]
                    err.append(np.hypot((x.mean()+.5)-px*W,(y.mean()+.5)-py*H)/np.hypot(W,H))
                row.update(rmsePct=round(100*np.sqrt(np.mean(np.square(err))),4))
            else:
                colors = frames[4*N:,60,40].astype(float)
                cuts = (1+np.flatnonzero(np.linalg.norm(np.diff(colors,axis=0),axis=1)>50))/FPS
                expected = [4,*np.arange(8,12,.5)]
                row.update(cuts=score_audio(expected,cuts))
                # Only count anchors with both picture and audio present near the approved beat.
                offsets = []
                for beat in expected:
                    if not actual or not len(cuts):
                        continue
                    c = min(cuts, key=lambda x: abs(x-beat))
                    s = min(actual, key=lambda x: abs(x-beat))
                    if max(abs(c-beat),abs(s-beat)) <= .05:
                        offsets.append(round(1000*(s-c),1))
                row.update(avOffsetsMs=offsets)
            results.append(row)
        (run/(v+'.json')).write_text(json.dumps(results,indent=2)+'\n')
        print(v, results)
    else:
        raise ValueError(mode)
