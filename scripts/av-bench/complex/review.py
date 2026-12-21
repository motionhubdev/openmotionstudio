"""Independent gates for real transfers. No weighted total can hide a failed channel."""
import json
import sys
from pathlib import Path

PROBES = {
    'orbit': ['illuminatedArea','satelliteX','satelliteY'],
    'ridge': ['routeSpread','insetLight','insetMotion'],
    'vortex': ['arms','core','verticalExtent'],
    'interface': ['editor','cards','cursorAndType'],
}


def failures(key, values, probes=PROBES):
    def reaches(metric, minimum):
        return values[metric] is not None and values[metric]>=minimum
    checks = {p:reaches(p,.7) for p in probes[key]}
    checks.update(layout=reaches('layout',.6) and values['gridMae']<=.15,
                  motion=reaches('motion',.45) and .4<=values['motionRatio']<=2.5,
                  dynamics=reaches('levelDb',.6) and values['levelMaeDb']<=6,
                  spectrum=values['bandDistance']<=.35)
    return [k for k,v in checks.items() if not v]


if __name__=='__main__':
    results = json.loads(Path(sys.argv[1]).read_text())
    assert set(results)==set(PROBES)
    failed = False
    candidates = 0
    for case, trials in results.items():
        assert not failures(case,trials['self'])
        for control in ['frozen','delayed']:
            assert 'motion' in failures(case,trials[control])
        for control in ['muted','audioSlip']:
            assert 'dynamics' in failures(case,trials[control])
            assert trials[control]['motion']==1
        assert trials['frozen']['levelDb']==1
        for name,values in trials.items():
            if name not in ('self','frozen','delayed','muted','audioSlip'):
                candidates += 1
                missing = failures(case,values)
                failed |= bool(missing)
                print(case,name, 'failed: '+', '.join(missing) if missing else 'numeric gates passed')
    if '--strict' in sys.argv and (failed or not candidates):
        raise SystemExit(1)
