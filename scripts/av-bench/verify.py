"""Check the stage-two regression report directory. Numbers are detector gates only."""
import json, sys
from pathlib import Path
from statistics import mean

root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/tech/benchmarks')


def read(name):
    return json.loads((root/(name+'.json')).read_text())


old, new = [read('real-'+v)['windows'] for v in ('v2','v3')]
assert len(old) == len(new) == 24
assert all(all(b[k] == v for k,v in a.items()) for a,b in zip(old,new))
assert len({x['sha256'] for x in new}) == 13
assert sum(x['frames'] for x in new) == 6192
assert sum(x['onsets'] is not None for x in new) == 17
assert not ({x['source'] for x in new if x['split']=='dev'} &
            {x['source'] for x in new if x['split']=='holdout'})


def check_audio(rows, expected):
    hits, extras, missed = [sum(col) for col in zip(*(x['audio'] for x in rows))]
    assert hits+missed == expected and 2*hits/(2*hits+extras+missed) >= .95


r = read('motion-v3')
assert len({x['case'] for x in r}) == len(r) == 24
assert max(x['rmsePct'] for x in r) < .5
assert sum(x['visibleHits'] for x in r) >= .95*4266
assert sum(x['falseVisible'] for x in r) == 0
assert all(x['cameraSamples'] >= 162 and x['cameraMaePct'] < .5 for x in r if x['case'].endswith('-2'))
check_audio(r,276)
outputs = read('transfer-v3')
assert len(outputs) == 5
assert mean(x['rmsePct'] for x in outputs[:-1]) < .3
assert outputs[-1]['cuts'] == [9,0,0]
assert len(outputs[-1]['avOffsetsMs']) == 9 and max(map(abs,outputs[-1]['avOffsetsMs'])) <= 40
check_audio(outputs,70)
titles = [x for x in read('transfer-titles') if x['version']=='v3']
assert len(titles) == 2 and all(abs(x['halfRiseErrorFrames']) <= 1 and x['entranceMae'] < .03 for x in titles)
print('Passed: real inputs, tracking, sound, encoded transfers and title fades.')
